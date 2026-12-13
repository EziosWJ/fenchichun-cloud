package settlement

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"
	"time"

	"fenchichun.local/server/internal/auth"
	api "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

type Message struct {
	ID          int64     `json:"id"`
	Source      string    `json:"source"`
	Category    string    `json:"category"`
	Title       string    `json:"title"`
	Content     string    `json:"content"`
	PublishedAt time.Time `json:"publishedAt"`
	IsRead      bool      `json:"isRead"`
	Target      string    `json:"target,omitempty"`
}

type MessagePage struct {
	Records     []Message `json:"records"`
	Total       int64     `json:"total"`
	UnreadCount int64     `json:"unreadCount"`
	Page        int       `json:"page"`
	PageSize    int       `json:"pageSize"`
}

func (h *Handler) registerMessages(g *gin.RouterGroup) {
	if h.events != nil {
		g.GET("/grain-settlement/messages/events", h.customerEvents)
	}
	for _, prefix := range []string{"/app/messages", "/grain-settlement/messages"} {
		group := g.Group(prefix)
		group.GET("", h.messagePage)
		group.POST("/:source/:id/read", h.readMessage)
		group.POST("/read-all", h.readAllMessages)
	}
}

// @Summary 当前酒糟客户消息变化提示 SSE
// @Tags APP 消息
// @Security BearerAuth
// @Produce text/event-stream
// @Success 200 {string} string "ready/settlement/heartbeat"
// @Router /api/v1/grain-settlement/messages/events [get]
func (h *Handler) customerEvents(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	identity, err := auth.ResolveAppIdentity(h.db.WithContext(c.Request.Context()), p.UserID)
	if err != nil {
		fail(c, err)
		return
	}
	if identity.Kind != "customer" {
		fail(c, forbidden)
		return
	}
	h.events.CustomerStream(c, p.UserID, identity.Party, h.verifier)
}

// All reads and writes use the same visibility relation. A repeatable snapshot
// keeps filters, count and the two employee read stores consistent.
type inbox struct {
	db    *gorm.DB
	user  int64
	party string
}

func (i inbox) visible() *gorm.DB {
	var query *gorm.DB
	if i.party != "" {
		query = i.db.Raw(`SELECT m.id,'settlement' AS source,'business' AS category,m.title,m.content,m.published_at,m.read_at IS NOT NULL AS is_read,
            CASE WHEN m.kind IN ('open','due','overdue') THEN 'ticket/' ELSE 'payment/' END || m.object_id::text AS target
            FROM dg_message m WHERE m.user_id=? AND m.party=? AND m.visible`, i.user, i.party)
	} else {
		query = i.db.Raw(`SELECT n.id,'notification' AS source,
            CASE n.source_type WHEN 'BUSINESS' THEN 'business' WHEN 'ROLE_CHANGE' THEN 'system' ELSE 'notice' END AS category,
            n.title,n.content,n.publish_time AS published_at,r.is_read=1 AS is_read,
            CASE WHEN n.source_type='BUSINESS' THEN n.jump_path ELSE '' END AS target
            FROM sys_notification_recipient r JOIN sys_notification n ON n.id=r.notification_id WHERE r.user_id=?
            UNION ALL
            SELECT a.id,'announcement','notice',a.title,a.content,a.publish_time,ar.user_id IS NOT NULL,''
            FROM sys_announcement a LEFT JOIN app_announcement_read ar ON ar.announcement_id=a.id AND ar.user_id=?
            WHERE a.status='PUBLISHED' AND a.scope='INTERNAL' AND (a.expires_at IS NULL OR a.expires_at>now())`, i.user, i.user)
	}
	return i.db.Table("(?) AS inbox", query)
}

func (h *Handler) withInbox(c *gin.Context, fn func(inbox) (any, error)) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var out any
	var err error
	for attempt := 0; attempt < 3; attempt++ {
		err = h.db.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			identity, e := auth.ResolveAppIdentity(tx, p.UserID)
			if e != nil {
				return e
			}
			i := inbox{db: tx, user: p.UserID}
			if strings.HasPrefix(c.FullPath(), "/api/v1/grain-settlement/") {
				if identity.Kind != "customer" || identity.Party == "" {
					return forbidden
				}
				i.party = identity.Party
				if _, e = reconcileReminders(tx, i.user, i.party); e != nil {
					return e
				}
			} else if identity.Kind != "employee" {
				return forbidden
			}
			out, e = fn(i)
			return e
		}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})
		var pg *pgconn.PgError
		if !errors.As(err, &pg) || (pg.Code != "40001" && pg.Code != "40P01") {
			break
		}
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	if c.Request.Method == "POST" {
		h.events.InboxChanged([]int64{p.UserID}, c.GetBool("appCustomer"))
	}
	api.OK(c, out)
}

// @Summary 当前身份消息及全部分类合计未读数
// @Tags APP 消息
// @Security BearerAuth
// @Param category query string false "分类，不传为全部" Enums(business,notice,system)
// @Param unread query boolean false "仅未读"
// @Param page query int false "页码，默认 1"
// @Param pageSize query int false "每页 1 至 100 条，默认 20"
// @Success 200 {object} response{data=MessagePage}
// @Router /api/v1/app/messages [get]
// @Router /api/v1/grain-settlement/messages [get]
func (h *Handler) messagePage(c *gin.Context) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	size, _ := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	cat := c.Query("category")
	if page < 1 || page > 10000000 || size < 1 || size > 100 || (cat != "" && cat != "business" && cat != "notice" && cat != "system") {
		fail(c, problem("请检查消息分类或分页参数"))
		return
	}
	h.withInbox(c, func(i inbox) (any, error) {
		result := MessagePage{Page: page, PageSize: size, Records: []Message{}}
		if err := i.visible().Where("NOT is_read").Count(&result.UnreadCount).Error; err != nil {
			return nil, err
		}
		q := i.visible()
		if cat != "" {
			q = q.Where("category=?", cat)
		}
		if c.Query("unread") == "true" {
			q = q.Where("NOT is_read")
		}
		if err := q.Count(&result.Total).Error; err != nil {
			return nil, err
		}
		err := q.Select("id,source,category,title,left(content,150) AS content,published_at,is_read").Order("published_at DESC,source,id DESC").Offset((page - 1) * size).Limit(size).Scan(&result.Records).Error
		return result, err
	})
}

// @Summary 查看消息详情并标记已读
// @Tags APP 消息
// @Security BearerAuth
// @Param source path string true "消息来源" Enums(notification,announcement,settlement)
// @Param id path int true "来源内的消息编号"
// @Success 200 {object} response{data=Message}
// @Router /api/v1/app/messages/{source}/{id}/read [post]
// @Router /api/v1/grain-settlement/messages/{source}/{id}/read [post]
func (h *Handler) readMessage(c *gin.Context) {
	id, _ := strconv.ParseInt(c.Param("id"), 10, 64)
	h.withInbox(c, func(i inbox) (any, error) {
		var m Message
		if err := i.visible().Where("source=? AND id=?", c.Param("source"), id).Scan(&m).Error; err != nil {
			return nil, err
		}
		if m.ID == 0 {
			return nil, forbidden
		}
		if !m.IsRead {
			if err := i.mark(m.Source, m.ID); err != nil {
				return nil, err
			}
			m.IsRead = true
		}
		return m, nil
	})
}

// @Summary 将当前身份全部分类可见消息标记为已读
// @Tags APP 消息
// @Security BearerAuth
// @Success 200 {object} response{data=map[string]bool}
// @Router /api/v1/app/messages/read-all [post]
// @Router /api/v1/grain-settlement/messages/read-all [post]
func (h *Handler) readAllMessages(c *gin.Context) {
	h.withInbox(c, func(i inbox) (any, error) {
		return gin.H{"ok": true}, i.mark("", 0)
	})
}

func (i inbox) mark(source string, id int64) error {
	if i.party != "" {
		return i.db.Exec(`UPDATE dg_message SET read_at=now() WHERE user_id=? AND party=? AND visible AND read_at IS NULL AND (?::bigint=0 OR id=?)`, i.user, i.party, id, id).Error
	}
	if source == "" || source == "notification" {
		if err := i.db.Exec(`UPDATE sys_notification_recipient SET is_read=1,read_time=now() WHERE user_id=? AND is_read=0 AND (?::bigint=0 OR notification_id=?)`, i.user, id, id).Error; err != nil {
			return err
		}
	}
	if source == "" || source == "announcement" {
		return i.db.Exec(`INSERT INTO app_announcement_read(user_id,announcement_id)
            SELECT ?,id FROM (?) a WHERE source='announcement' AND NOT is_read AND (?::bigint=0 OR id=?) ON CONFLICT DO NOTHING`, i.user, i.visible().Select("id,source,is_read"), id, id).Error
	}
	return nil
}
