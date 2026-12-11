package grainoutbound

import (
	"context"
	"crypto/subtle"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
)

const (
	webEntryKeyEnv    = "GRAIN_OUTBOUND_WEB_ENTRY_KEY"
	webSiteCodeEnv    = "GRAIN_OUTBOUND_WEB_SITE_CODE"
	webScaleCodeEnv   = "GRAIN_OUTBOUND_WEB_SCALE_CODE"
	webSessionTTLEnv  = "GRAIN_OUTBOUND_WEB_SESSION_TTL_MINUTES"
	webSessionTTL     = 12 * time.Hour
	webSessionTTLMin  = 10 * time.Minute
	webSessionTTLMax  = 7 * 24 * time.Hour
	webLocalEntryKey  = "fc-web-local-entry"
	webLocalSiteCode  = "SITE01"
	webLocalScaleCode = "WB01"
)

type webConfig struct {
	EntryKey   string
	SiteCode   string
	ScaleCode  string
	SessionTTL time.Duration
}

func loadWebConfig() webConfig {
	cfg := webConfig{
		EntryKey:   strings.TrimSpace(os.Getenv(webEntryKeyEnv)),
		SiteCode:   strings.TrimSpace(os.Getenv(webSiteCodeEnv)),
		ScaleCode:  strings.TrimSpace(os.Getenv(webScaleCodeEnv)),
		SessionTTL: webSessionTTL,
	}
	if raw := strings.TrimSpace(os.Getenv(webSessionTTLEnv)); raw != "" {
		if minutes, err := strconv.Atoi(raw); err == nil {
			ttl := time.Duration(minutes) * time.Minute
			if ttl >= webSessionTTLMin && ttl <= webSessionTTLMax {
				cfg.SessionTTL = ttl
			}
		}
	}
	if strings.EqualFold(os.Getenv("APP_ENV"), "dev") {
		if cfg.EntryKey == "" {
			cfg.EntryKey = webLocalEntryKey
		}
		if cfg.SiteCode == "" {
			cfg.SiteCode = webLocalSiteCode
		}
		if cfg.ScaleCode == "" {
			cfg.ScaleCode = webLocalScaleCode
		}
	}
	if cfg.SiteCode == "" {
		cfg.SiteCode = "FCC02"
	}
	if cfg.ScaleCode == "" {
		cfg.ScaleCode = "WB01"
	}
	return cfg
}

type webBootWindow struct {
	Count int
	Reset time.Time
}

func (h *Handler) allowWebBootstrap(clientIP string) bool {
	now := time.Now()
	key := strings.TrimSpace(clientIP)
	if key == "" {
		key = "unknown"
	}
	h.webBootMu.Lock()
	defer h.webBootMu.Unlock()
	if h.webBoot == nil {
		h.webBoot = map[string]webBootWindow{}
	}
	if len(h.webBoot) > 1000 {
		for ip, window := range h.webBoot {
			if now.After(window.Reset) {
				delete(h.webBoot, ip)
			}
		}
	}
	window := h.webBoot[key]
	if window.Reset.IsZero() || now.After(window.Reset) {
		window = webBootWindow{Reset: now.Add(10 * time.Minute)}
	}
	if window.Count >= 20 {
		return false
	}
	window.Count++
	h.webBoot[key] = window
	return true
}

type webSessionContextKey struct{}

func webSessionFromContext(ctx context.Context) (*WebSession, bool) {
	session, ok := ctx.Value(webSessionContextKey{}).(*WebSession)
	return session, ok
}

func (h *Handler) webSessionAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		token, ok := webBearerToken(c.GetHeader("Authorization"))
		if !ok {
			platformhttp.AbortError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效，请重新进入", nil)
			return
		}
		session, err := h.repo.FindWebSession(c.Request.Context(), token)
		if err != nil {
			platformhttp.AbortError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验网页会话失败", nil)
			return
		}
		if session == nil {
			platformhttp.AbortError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效，请重新进入", nil)
			return
		}
		ctx := context.WithValue(c.Request.Context(), webSessionContextKey{}, session)
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	}
}

// webClientIP prefers the proxy-provided client address because production
// routes through Caddy on 127.0.0.1. The bootstrap limiter is a soft abuse
// guard, not an authentication boundary.
func webClientIP(c *gin.Context) string {
	if forwarded := strings.TrimSpace(c.GetHeader("X-Forwarded-For")); forwarded != "" {
		if first := strings.TrimSpace(strings.Split(forwarded, ",")[0]); first != "" {
			return first
		}
	}
	if realIP := strings.TrimSpace(c.GetHeader("X-Real-IP")); realIP != "" {
		return realIP
	}
	return c.ClientIP()
}

func webBearerToken(value string) (string, bool) {
	parts := strings.Fields(value)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || parts[1] == "" {
		return "", false
	}
	return parts[1], true
}

func (h *Handler) entryKeyMatches(value string) bool {
	expected := h.web.EntryKey
	actual := strings.TrimSpace(value)
	if expected == "" || actual == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(expected), []byte(actual)) == 1
}

func (r *Repository) CreateWebSession(ctx context.Context, siteCode, scaleCode string, ttl time.Duration, clientIP, userAgent string) (*WebSession, error) {
	token, err := randomToken()
	if err != nil {
		return nil, err
	}
	now := time.Now()
	expiresAt := now.Add(ttl)
	session := WebSession{
		SiteCode:  siteCode,
		ScaleCode: scaleCode,
		ExpiresAt: expiresAt,
		Token:     token,
		CreatedAt: now,
	}
	_ = r.db.WithContext(ctx).Table("wb_cloud_site").Select("COALESCE(name, '')").
		Where("code = ?", siteCode).Scan(&session.SiteName).Error
	err = r.db.WithContext(ctx).Exec(`INSERT INTO grain_outbound_web_session
		(token_hash, site_code, scale_code, status, expires_at, created_at, last_seen_at, client_ip, user_agent)
		VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
		hashToken(token), siteCode, scaleCode, expiresAt, now, now,
		truncateText(clientIP, 100), truncateText(userAgent, 500)).Error
	if err != nil {
		return nil, err
	}
	if err := r.db.WithContext(ctx).Table("grain_outbound_web_session").
		Select("id").Where("token_hash = ?", hashToken(token)).Scan(&session.ID).Error; err != nil {
		return nil, err
	}
	return &session, nil
}

func (r *Repository) FindWebSession(ctx context.Context, token string) (*WebSession, error) {
	now := time.Now()
	var row struct {
		ID         int64
		SiteCode   string
		ScaleCode  string
		ExpiresAt  time.Time
		Status     string
		LastSeenAt *time.Time
	}
	result := r.db.WithContext(ctx).Table("grain_outbound_web_session").
		Select("id, site_code, scale_code, expires_at, status, last_seen_at").
		Where("token_hash = ?", hashToken(token)).Limit(1).Find(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	if row.Status != "active" || !row.ExpiresAt.After(now) {
		if row.Status == "active" {
			_ = r.db.WithContext(ctx).Table("grain_outbound_web_session").Where("id = ?", row.ID).
				Updates(map[string]any{"status": "expired", "updated_at": now}).Error
		}
		return nil, nil
	}
	// last_seen_at is diagnostic only; throttle writes to at most once a minute
	// so the 1s weight poll does not turn every read into a write.
	if row.LastSeenAt == nil || now.Sub(*row.LastSeenAt) > time.Minute {
		_ = r.db.WithContext(ctx).Table("grain_outbound_web_session").Where("id = ?", row.ID).
			Update("last_seen_at", now).Error
	}
	return &WebSession{
		ID:        row.ID,
		SiteCode:  row.SiteCode,
		ScaleCode: row.ScaleCode,
		ExpiresAt: row.ExpiresAt,
		LastSeen:  row.LastSeenAt,
	}, nil
}

func (r *Repository) WebCustomers(ctx context.Context, keyword string) ([]WebCustomer, error) {
	keyword = strings.TrimSpace(keyword)
	query := r.db.WithContext(ctx).Table("wb_cloud_party").
		Select("code, name, COALESCE(short_name, '') AS short_name").
		Where("enabled = TRUE AND is_customer = TRUE")
	if keyword != "" {
		like := "%" + keyword + "%"
		query = query.Where("(name ILIKE ? OR code ILIKE ? OR short_name ILIKE ?)", like, like, like)
	}
	items := []WebCustomer{}
	err := query.Order("name").Limit(500).Scan(&items).Error
	return items, err
}

func (r *Repository) WebCustomer(ctx context.Context, code string) (*WebCustomer, error) {
	var customer WebCustomer
	result := r.db.WithContext(ctx).Table("wb_cloud_party").
		Select("code, name, COALESCE(short_name, '') AS short_name").
		Where("code = ? AND enabled = TRUE AND is_customer = TRUE", strings.TrimSpace(code)).
		Limit(1).Find(&customer)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, nil
	}
	return &customer, nil
}

func truncateText(value string, max int) string {
	value = strings.TrimSpace(value)
	if len(value) <= max {
		return value
	}
	return value[:max]
}
