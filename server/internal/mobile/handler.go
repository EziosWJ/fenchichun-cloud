package mobile

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/grainintake"
	api "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type Handler struct{ s service }

func New(db *gorm.DB) *Handler {
	return &Handler{service{repo: repository{db}, grain: grainintake.NewService(grainintake.NewRepository(db))}}
}
func (h *Handler) Register(g gin.IRouter) {
	g.GET("/app/me/preferences", h.preferences)
	g.PUT("/app/me/preferences", h.save)
	g.GET("/app/workspace", h.workspace)
}

type envelope struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

func respond(c *gin.Context, data any, err error) {
	c.Header("Cache-Control", "no-store")
	switch {
	case err == nil:
		api.OK(c, data)
	case errors.Is(err, errForbidden):
		api.AbortError(c, 403, 403, err.Error(), nil)
	case errors.Is(err, errInvalid):
		api.AbortError(c, 400, 400, err.Error(), nil)
	default:
		_ = c.Error(err)
		api.AbortError(c, 500, 500, "工作台服务异常", nil)
	}
}

// @Summary 当前员工应用偏好（未设置时 moduleIds 为 null）
// @Tags APP
// @Security BearerAuth
// @Success 200 {object} envelope{data=Preferences}
// @Router /api/v1/app/me/preferences [get]
func (h *Handler) preferences(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	result, err := h.s.repo.preferences(c.Request.Context(), p.UserID, nil)
	respond(c, result, err)
}

// @Summary 保存当前员工常用模块及首选操作
// @Tags APP
// @Security BearerAuth
// @Accept json
// @Param input body Preferences true "有序模块数组（允许空数组），首选操作为可用模块 ID 或 null"
// @Success 200 {object} envelope{data=Preferences}
// @Failure 400 {object} envelope
// @Failure 403 {object} envelope
// @Router /api/v1/app/me/preferences [put]
func (h *Handler) save(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	var input Preferences
	decoder := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF {
		respond(c, nil, errInvalid)
		return
	}
	result, err := h.s.repo.preferences(c.Request.Context(), p.UserID, &input)
	respond(c, result, err)
}

// @Summary 员工岗位队列总数与前两条预览
// @Tags APP
// @Security BearerAuth
// @Param siteCode query string false "仅过滤原粮队列，缺省为所有启用厂区"
// @Success 200 {object} envelope{data=Workspace}
// @Failure 403 {object} envelope
// @Router /api/v1/app/workspace [get]
func (h *Handler) workspace(c *gin.Context) {
	p, _ := auth.PrincipalFromContext(c.Request.Context())
	site := strings.TrimSpace(c.Query("siteCode"))
	if c.Request.URL.Query().Has("siteCode") && (site == "" || utf8.RuneCountInString(site) > 80) {
		api.AbortError(c, 400, 400, "厂区编码无效", nil)
		return
	}
	result, err := h.s.workspace(c.Request.Context(), p.UserID, site)
	respond(c, result, err)
}
