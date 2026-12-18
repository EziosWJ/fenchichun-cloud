package settlement

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/notification"
	api "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

type Handler struct {
	db             *gorm.DB
	events         *notification.Service
	verifier       auth.Authenticator
	fingerprintKey []byte
}

func (h *Handler) WithRealtime(events *notification.Service, verifier auth.Authenticator) *Handler {
	h.events = events
	h.verifier = verifier
	return h
}

func (h *Handler) WithFingerprintKey(secret string) *Handler {
	if secret != "" {
		sum := sha256.Sum256([]byte("grain-settlement:idempotency:" + secret))
		h.fingerprintKey = sum[:]
	}
	return h
}

func New(db *gorm.DB) *Handler {
	key := make([]byte, 32)
	_, _ = rand.Read(key)
	return &Handler{db: db, fingerprintKey: key}
}
func (h *Handler) Register(g *gin.RouterGroup) {
	// Auth bootstrap and logout are mounted separately. A customer role always overrides employee privileges.
	g.Use(func(c *gin.Context) {
		p, _ := auth.PrincipalFromContext(c.Request.Context())
		identity, err := auth.ResolveAppIdentity(h.db.WithContext(c.Request.Context()), p.UserID)
		if err != nil {
			fail(c, err)
			return
		}
		if identity.Kind != "employee" && (identity.Kind != "customer" || !customerRoute(c.Request.Method, c.FullPath())) {
			fail(c, forbidden)
			return
		}
		if identity.Kind == "customer" {
			c.Set("appCustomer", true)
		}
		c.Next()
	})
	h.registerMessages(g)
	g.GET("/grain-settlement/ledger", h.ledger)
	g.GET("/grain-settlement/price-history", h.priceHistory)
	g.GET("/grain-settlement/proofs/:id", h.proof)
	g.POST("/grain-settlement/commands", h.command)
	g.GET("/grain-settlement/payments/:id/events", h.paymentEvents)
	g.GET("/grain-settlement/receipts", h.receipts)
	g.POST("/grain-settlement/customer-accounts", h.createCustomerAccount)
	g.GET("/grain-settlement/exports/summary", h.exportSummary)
	g.GET("/grain-settlement/exports/tickets", h.exportTickets)
	g.GET("/grain-settlement/exports/receipts", h.exportReceipts)
	g.GET("/grain-settlement/exports/statement", h.exportStatement)
}

// Keep this list exact: adding another system or settlement endpoint must
// never make it available to an external account by default.
func customerRoute(method, path string) bool {
	switch method + " " + path {
	case "GET /api/v1/grain-settlement/messages/events", "PUT /api/v1/system/user/me/avatar", "PUT /api/v1/system/user/me/password",
		"GET /api/v1/grain-settlement/ledger", "GET /api/v1/grain-settlement/proofs/:id",
		"POST /api/v1/grain-settlement/commands", "GET /api/v1/grain-settlement/messages",
		"POST /api/v1/grain-settlement/messages/:source/:id/read",
		"POST /api/v1/grain-settlement/messages/read-all":
		return true
	}
	return false
}

func access(db *gorm.DB, id int64) (Access, error) {
	var raw struct {
		Customer    bool
		IsAdmin     bool
		HasRoot     bool
		CanSummary  bool
		CanTickets  bool
		CanPayments bool
		CanReceipts bool
		CanPrices   bool
		CanAccounts bool
		CanOpening  bool
		Owner       bool
		Confirm     bool
		Finance     bool
		Admin       bool
		Party       string
		Account     string
	}
	err := db.Raw(`SELECT
 bool_or(r.role_code='DG_CUSTOMER') AS customer,
 bool_or(r.role_code='ADMIN') AS is_admin,
 bool_or(m.permission_code='grain-settlement') AS has_root,
 bool_or(m.permission_code='grain-settlement:summary') AS can_summary,
 bool_or(m.permission_code='grain-settlement:tickets') AS can_tickets,
 bool_or(m.permission_code='grain-settlement:payments') AS can_payments,
 bool_or(m.permission_code='grain-settlement:receipts') AS can_receipts,
 bool_or(m.permission_code='grain-settlement:prices') AS can_prices,
 bool_or(m.permission_code='grain-settlement:accounts') AS can_accounts,
 bool_or(m.permission_code='grain-settlement:opening') AS can_opening,
 bool_or(r.role_code='ADMIN' OR m.permission_code='grain-settlement:price') AS owner,
 bool_or(r.role_code='ADMIN' OR m.permission_code='grain-settlement:confirm') AS confirm,
 bool_or(r.role_code='ADMIN' OR m.permission_code='grain-settlement:audit') AS finance,
 bool_or(r.role_code='ADMIN' OR m.permission_code='grain-settlement:bind') AS admin,
 coalesce(max(p.code),'') AS party,coalesce(max(c.account),'') AS account
 FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
 LEFT JOIN sys_role_menu rm ON rm.role_id=r.id LEFT JOIN sys_menu m ON m.id=rm.menu_id AND m.status=1 AND m.deleted=0
 LEFT JOIN dg_customer c ON c.user_id=u.id LEFT JOIN wb_cloud_party p ON p.code=c.party AND p.is_customer AND p.enabled
 WHERE u.id=? AND u.status=1 AND u.deleted=0 AND r.status=1 AND r.deleted=0`, id).Scan(&raw).Error
	if err != nil {
		return Access{}, err
	}
	if raw.Customer || raw.Account != "" {
		if !raw.Customer || raw.Party == "" {
			return Access{}, problem("账号未绑定有效酒糟客户，请联系管理员")
		}
		return Access{Customer: true, Party: raw.Party, Account: raw.Account}, nil
	}
	hasExplicit := raw.CanSummary || raw.CanTickets || raw.CanPayments ||
		raw.CanReceipts || raw.CanPrices || raw.CanAccounts || raw.CanOpening ||
		raw.Owner || raw.Confirm || raw.Finance || raw.Admin
	legacyRoot := !raw.IsAdmin && raw.HasRoot && !hasExplicit
	a := Access{
		Owner:       raw.Owner,
		Confirm:     raw.Confirm,
		Finance:     raw.Finance,
		Admin:       raw.Admin,
		CanSummary:  raw.IsAdmin || raw.CanSummary || legacyRoot,
		CanTickets:  raw.IsAdmin || raw.CanTickets || legacyRoot,
		CanPayments: raw.IsAdmin || raw.CanPayments || raw.Confirm || raw.Finance || legacyRoot,
		CanReceipts: raw.IsAdmin || raw.CanReceipts,
		CanPrices:   raw.IsAdmin || raw.CanPrices || raw.Owner || legacyRoot,
		CanAccounts: raw.IsAdmin || raw.CanAccounts || raw.Admin,
		CanOpening:  raw.IsAdmin || raw.CanOpening || raw.Finance,
		LegacyRoot:  legacyRoot,
	}
	a.View = a.CanSummary || a.CanTickets || a.CanPayments || a.CanReceipts ||
		a.CanPrices || a.CanAccounts || a.CanOpening || a.Owner || a.Confirm || a.Finance || a.Admin
	if !a.View {
		return Access{}, forbidden
	}
	return a, nil
}

type conflict string

func (e conflict) Error() string { return string(e) }

type notFound string

func (e notFound) Error() string { return string(e) }

func fail(c *gin.Context, err error) {
	var msg problem
	var cnf conflict
	var nf notFound
	var pg *pgconn.PgError
	switch {
	case errors.Is(err, forbidden):
		api.AbortError(c, 403, 403, err.Error(), nil)
	case errors.Is(err, stale):
		api.AbortError(c, 409, 409, err.Error(), nil)
	case errors.As(err, &cnf):
		api.AbortError(c, 409, 409, err.Error(), nil)
	case errors.As(err, &nf):
		api.AbortError(c, 404, 404, err.Error(), nil)
	case errors.As(err, &msg):
		api.AbortError(c, 400, 400, err.Error(), nil)
	case errors.Is(err, gorm.ErrDuplicatedKey):
		api.AbortError(c, 409, 409, "记录重复，请检查客户绑定、磅单或银行流水号", nil)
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
// @Param history query boolean false "期初候选历史磅单"
// @Param opening query boolean false "启用时补入的期初磅单"
// @Success 200 {object} response{data=Ledger}
// @Router /api/v1/grain-settlement/ledger [get]
func (h *Handler) ledger(c *gin.Context) {
	f := filter{c.Query("party"), c.Query("from"), c.Query("to"), c.Query("history") == "true", c.Query("opening") == "true"}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || f.to < f.from) || (f.history && f.opening) {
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
		if (f.history || f.opening) && (!a.Finance || !a.CanOpening) {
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

func parsePriceHistoryQuery(party, scope, from, to, pageRaw, pageSizeRaw string) (priceHistoryFilter, error) {
	f := priceHistoryFilter{
		party: strings.TrimSpace(party),
		scope: strings.TrimSpace(scope),
		from:  strings.TrimSpace(from),
		to:    strings.TrimSpace(to),
	}
	if f.scope == "" {
		f.scope = "all"
	}
	if f.scope != "all" && f.scope != "uniform" && f.scope != "exclusive" {
		return f, invalid
	}
	if f.scope == "uniform" && f.party != "" {
		return f, invalid
	}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || (f.from != "" && f.to < f.from)) {
		return f, invalid
	}
	f.page, f.pageSize = 1, 20
	if pageRaw != "" {
		page, err := strconv.Atoi(pageRaw)
		if err != nil || page < 1 {
			return f, invalid
		}
		f.page = page
	}
	if pageSizeRaw != "" {
		pageSize, err := strconv.Atoi(pageSizeRaw)
		if err != nil || pageSize < 1 || pageSize > 100 {
			return f, invalid
		}
		f.pageSize = pageSize
	}
	return f, nil
}

// @Summary 分页查询历史调价记录
// @Tags 酒糟结算
// @Security BearerAuth
// @Param party query string false "正式客户编码"
// @Param scope query string false "范围：all 全部、uniform 仅统一价、exclusive 仅专属价"
// @Param from query string false "生效起始日"
// @Param to query string false "生效截止日"
// @Param page query int false "页码，默认 1"
// @Param pageSize query int false "每页条数，1-100，默认 20"
// @Success 200 {object} response{data=PriceHistoryPage}
// @Router /api/v1/grain-settlement/price-history [get]
func (h *Handler) priceHistory(c *gin.Context) {
	f, err := parsePriceHistoryQuery(c.Query("party"), c.Query("scope"), c.Query("from"), c.Query("to"), c.Query("page"), c.Query("pageSize"))
	if err != nil {
		fail(c, err)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var out PriceHistoryPage
	err = h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || (!a.CanPrices && !a.Owner) {
			return forbidden
		}
		out, e = readPriceHistory(tx, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, out)
}

// @Summary 查看本人或审批/财务核对的付款凭证图片
// @Tags 酒糟结算
// @Security BearerAuth
// @Param id path int true "凭证图片 ID"
// @Success 200 {object} response{data=Transfer}
// @Router /api/v1/grain-settlement/proofs/{id} [get]
func (h *Handler) proof(c *gin.Context) {
	proofID, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || proofID <= 0 {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	db := h.db.WithContext(c.Request.Context())
	a, err := access(db, p.UserID)
	if err != nil {
		fail(c, err)
		return
	}
	var v Transfer
	if !a.Customer && !a.Confirm && !a.Finance {
		fail(c, forbidden)
		return
	}
	if err := db.Raw("SELECT pr.proof FROM dg_proof pr JOIN dg_payment b ON b.id=pr.payment_id WHERE pr.id=? AND (? OR b.party=?)", proofID, a.Confirm || a.Finance, a.Party).Scan(&v).Error; err != nil || len(v.Proof) == 0 {
		fail(c, forbidden)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, v)
}

// @Summary 查询付款凭证操作时间线
// @Tags 酒糟结算
// @Security BearerAuth
// @Param id path int true "付款凭证 ID"
// @Success 200 {object} response{data=[]PaymentEvent}
// @Router /api/v1/grain-settlement/payments/{id}/events [get]
func (h *Handler) paymentEvents(c *gin.Context) {
	paymentID, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || paymentID <= 0 {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var events []PaymentEvent
	err = h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if a.Customer || (!a.CanPayments && !a.Finance) {
			return forbidden
		}
		events, e = readPaymentEvents(tx, a, paymentID)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, events)
}

// @Summary 查询已确认到账的银行实收流水（财务专用）
// @Tags 酒糟结算
// @Security BearerAuth
// @Param from query string false "到账起始日"
// @Param to query string false "到账截止日"
// @Param party query string false "正式客户编码"
// @Param account query string false "收款账户标识"
// @Param serial query string false "银行流水号关键字"
// @Success 200 {object} response{data=ReceiptsResponse}
// @Router /api/v1/grain-settlement/receipts [get]
func (h *Handler) receipts(c *gin.Context) {
	f := receiptFilter{
		from:    c.Query("from"),
		to:      c.Query("to"),
		party:   c.Query("party"),
		account: c.Query("account"),
		serial:  c.Query("serial"),
	}
	if f.from != "" && !validDate(f.from) || f.to != "" && (!validDate(f.to) || (f.from != "" && f.to < f.from)) {
		fail(c, invalid)
		return
	}
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var out ReceiptsResponse
	err := h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		a, e := access(tx, p.UserID)
		if e != nil {
			return e
		}
		if !a.Finance || (!a.CanReceipts && !a.LegacyRoot) {
			return forbidden
		}
		out, e = readReceipts(tx, f)
		return e
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	api.OK(c, out)
}

// @Summary 一步新建酒糟客户账号并绑定正式客户与收款账户（管理员专用）
// @Tags 酒糟结算
// @Security BearerAuth
// @Param Idempotency-Key header string true "请求 UUID"
// @Param input body CreateCustomerAccountInput true "建号与绑定信息"
// @Success 200 {object} response{data=CreateCustomerAccountResult}
// @Router /api/v1/grain-settlement/customer-accounts [post]
func (h *Handler) createCustomerAccount(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	key, err := uuid.Parse(c.GetHeader("Idempotency-Key"))
	var in CreateCustomerAccountInput
	d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20))
	d.DisallowUnknownFields()
	if err != nil || d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		fail(c, problem("请求参数无效"))
		return
	}
	res, err := createCustomerAccount(h.db.WithContext(c.Request.Context()), h.fingerprintKey, p.UserID, key.String(), in)
	if err != nil {
		fail(c, err)
		return
	}
	api.OK(c, res)
}

// @Summary 酒糟结算操作（绑定、启用、调整启用日与期初、账期配置、定价、申报、撤回、收款确认、退回）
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
	d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 80<<20))
	d.DisallowUnknownFields()
	if err != nil || d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF {
		fail(c, problem("请求格式无效或截图总量过大"))
		return
	}
	if err := execute(h.db.WithContext(c.Request.Context()), p.UserID, key.String(), in); err != nil {
		fail(c, err)
		return
	}
	if h.events != nil {
		var recipients []int64
		db := h.db.WithContext(c.Request.Context())
		switch in.Action {
		case "confirm", "return", "reverse", "review", "withdraw":
			db.Raw("SELECT c.user_id FROM dg_customer c JOIN dg_payment b ON b.party=c.party WHERE b.id=?", in.PaymentID).Scan(&recipients)
		case "submit":
			db.Raw("SELECT user_id FROM dg_customer WHERE party=(SELECT party FROM dg_customer WHERE user_id=?)", p.UserID).Scan(&recipients)
		case "price":
			db.Raw("SELECT user_id FROM dg_customer WHERE ?='' OR party=?", in.Party, in.Party).Scan(&recipients)
		case "start", "update_start", "set_days":
			db.Raw("SELECT user_id FROM dg_customer").Scan(&recipients)
		}
		h.events.InboxChanged(recipients, true)
	}
	api.OK(c, gin.H{"ok": true})
}
