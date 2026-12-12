package settlement

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"fenchichun.local/server/internal/auth"
	api "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

type Handler struct{ db *gorm.DB }

func New(db *gorm.DB) *Handler { return &Handler{db} }
func (h *Handler) Register(g *gin.RouterGroup) {
	// Auth bootstrap and logout are mounted separately. A customer role always overrides employee privileges.
	g.Use(func(c *gin.Context) {
		p, _ := auth.PrincipalFromContext(c.Request.Context())
		var external bool
		err := h.db.WithContext(c.Request.Context()).Raw(`SELECT EXISTS(SELECT FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id
 WHERE ur.user_id=? AND r.role_code='DG_CUSTOMER') OR EXISTS(SELECT FROM dg_customer WHERE user_id=?)`, p.UserID, p.UserID).Scan(&external).Error
		if err != nil {
			fail(c, err)
			return
		}
		if external && !strings.HasPrefix(c.FullPath(), "/api/v1/grain-settlement/") {
			fail(c, forbidden)
			return
		}
		c.Next()
	})
	g.GET("/grain-settlement/ledger", h.ledger)
	g.GET("/grain-settlement/proofs/:id", h.proof)
	g.POST("/grain-settlement/commands", h.command)
}

func access(db *gorm.DB, id int64) (Access, error) {
	var a Access
	err := db.Raw(`SELECT bool_or(r.role_code='DG_CUSTOMER') AS customer,bool_or(r.role_code='DG_OWNER') AS owner,
 bool_or(r.role_code='FINANCE') AS finance,bool_or(r.role_code='ADMIN') AS admin,
 coalesce(max(p.code),'') AS party,coalesce(max(c.account),'') AS account
 FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
 LEFT JOIN dg_customer c ON c.user_id=u.id LEFT JOIN wb_cloud_party p ON p.code=c.party AND p.is_customer AND p.enabled
 WHERE u.id=? AND u.status=1 AND u.deleted=0 AND r.status=1 AND r.deleted=0`, id).Scan(&a).Error
	if err != nil {
		return a, err
	}
	if a.Customer || a.Account != "" {
		if !a.Customer || a.Party == "" {
			return Access{}, problem("账号未绑定有效酒糟客户，请联系管理员")
		}
		return Access{Customer: true, Party: a.Party, Account: a.Account}, nil
	}
	if !a.Owner && !a.Finance && !a.Admin {
		return a, forbidden
	}
	return a, nil
}

func fail(c *gin.Context, err error) {
	var msg problem
	var pg *pgconn.PgError
	switch {
	case errors.Is(err, forbidden):
		api.AbortError(c, 403, 403, err.Error(), nil)
	case errors.Is(err, stale):
		api.AbortError(c, 409, 409, err.Error(), nil)
	case errors.As(err, &msg):
		api.AbortError(c, 400, 400, err.Error(), nil)
	case errors.As(err, &pg) && pg.Code == "23505":
		api.AbortError(c, 409, 409, "记录重复，请检查客户绑定、磅单或银行流水号", nil)
	default:
		_ = c.Error(err)
		api.AbortError(c, 500, 500, "结算服务异常", nil)
	}
}

type response struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

// @Summary 酒糟结算台账（过磅业务日及到账自然日）
// @Tags 酒糟结算
// @Security BearerAuth
// @Param from query string false "起始日"
// @Param to query string false "截止日"
// @Param party query string false "正式客户编码"
// @Param history query boolean false "启用前历史磅单"
// @Success 200 {object} response{data=Ledger}
// @Router /api/v1/grain-settlement/ledger [get]
func (h *Handler) ledger(c *gin.Context) {
	f := filter{c.Query("party"), c.Query("from"), c.Query("to"), c.Query("history") == "true"}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || f.to < f.from) {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var l Ledger
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if f.history && !a.Finance {
			return forbidden
		}
		if a.Customer {
			f.party = a.Party
		}
		l, e = readLedger(tx, a, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, l)
}

// @Summary 查看本人或财务核对的付款截图
// @Tags 酒糟结算
// @Security BearerAuth
// @Param id path int true "转账记录 ID"
// @Success 200 {object} response{data=Transfer}
// @Router /api/v1/grain-settlement/proofs/{id} [get]
func (h *Handler) proof(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	db := h.db.WithContext(c.Request.Context())
	a, err := access(db, p.UserID)
	if err != nil {
		fail(c, err)
		return
	}
	var v Transfer
	if !a.Customer && !a.Finance {
		fail(c, forbidden)
		return
	}
	if err := db.Raw("SELECT t.proof FROM dg_transfer t JOIN dg_payment b ON b.id=t.payment_id WHERE t.id=? AND (? OR b.party=?)", c.Param("id"), a.Finance, a.Party).Scan(&v).Error; err != nil || len(v.Proof) == 0 {
		fail(c, forbidden)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, v)
}

// @Summary 酒糟结算操作（绑定、启用、定价、申报、审核、下账）
// @Tags 酒糟结算
// @Security BearerAuth
// @Param Idempotency-Key header string true "请求 UUID"
// @Param input body Command true "结算操作"
// @Success 200 {object} response{data=map[string]bool}
// @Router /api/v1/grain-settlement/commands [post]
func (h *Handler) command(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	key, err := uuid.Parse(c.GetHeader("Idempotency-Key"))
	var in Command
	d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 40<<20))
	d.DisallowUnknownFields()
	if err != nil || d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		fail(c, problem("请求格式无效或截图总量过大"))
		return
	}
	if err := execute(h.db.WithContext(c.Request.Context()), p.UserID, key.String(), in); err != nil {
		fail(c, err)
		return
	}
	api.OK(c, gin.H{"ok": true})
}
