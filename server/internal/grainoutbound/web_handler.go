package grainoutbound

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
)

// RegisterWeb exposes the anonymous driver-page API. Only the session
// bootstrap endpoint is reachable before a token exists; every business route
// requires the short-lived anonymous Bearer token.
func (h *Handler) RegisterWeb(router gin.IRouter) {
	group := router.Group("/grain-outbound/web")
	group.POST("/sessions", h.webCreateSession)

	authed := group.Group("")
	authed.Use(h.webSessionAuth())
	authed.GET("/customers", h.webCustomers)
	authed.GET("/weight", h.webWeight)
	authed.GET("/plate-candidates", h.webPlateCandidates)
	authed.GET("/current", h.webCurrent)
	authed.GET("/history", h.webHistory)
	authed.POST("/history/:id/reprint", h.webHistoryReprint)
	authed.GET("/weighings/:id", h.webWeighing)
	authed.POST("/weighings/first-qr", h.webFirstQR)
	authed.POST("/weighings/second-qr", h.webSecondQR)
	authed.DELETE("/weighings/pending", h.webCancel)
	authed.GET("/weighings/:id/print-status", h.webPrintStatus)
	authed.POST("/weighings/:id/print", h.webStartInitialPrint)
	authed.POST("/weighings/:id/print-scan", h.webStartPrintScan)
	authed.POST("/weighings/:id/print-verify", h.webVerifyPrint)
}

func (h *Handler) webCreateSession(c *gin.Context) {
	if h.web.EntryKey == "" {
		platformhttp.WriteError(c, http.StatusServiceUnavailable, platformhttp.CodeInternalError, "网页入口未配置", nil)
		return
	}
	var in WebBootstrapRequest
	if err := c.ShouldBindJSON(&in); err != nil {
		in = WebBootstrapRequest{}
	}
	if strings.TrimSpace(in.EntryKey) == "" {
		in.EntryKey = c.GetHeader("X-Web-Entry-Key")
	}
	if !h.entryKeyMatches(in.EntryKey) {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "入口链接无效或已过期", nil)
		return
	}
	if !h.allowWebBootstrap(webClientIP(c)) {
		platformhttp.WriteError(c, http.StatusTooManyRequests, http.StatusTooManyRequests, "打开过于频繁，请稍后再试", nil)
		return
	}
	session, err := h.repo.CreateWebSession(c.Request.Context(), h.web.SiteCode, h.web.ScaleCode,
		h.web.SessionTTL, webClientIP(c), c.Request.UserAgent())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建网页会话失败", nil)
		return
	}
	platformhttp.OK(c, session)
}

func (h *Handler) webCustomers(c *gin.Context) {
	items, err := h.repo.WebCustomers(c.Request.Context(), c.Query("keyword"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取客户资料失败", nil)
		return
	}
	platformhttp.OK(c, WebCustomersResponse{Items: items})
}

func (h *Handler) webWeight(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	reading, _ := h.scale.Read(c.Request.Context(), session.ScaleCode, "first")
	platformhttp.OK(c, reading)
}

func (h *Handler) webPlateCandidates(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	result := h.scale.PlateCandidates(c.Request.Context(), session.ScaleCode)
	if result.Items == nil {
		result.Items = []PlateCandidate{}
	}
	if result.RecentPlates == nil {
		result.RecentPlates = []string{}
	}
	result.DefaultPlate = ""
	platformhttp.OK(c, result)
}

func (h *Handler) webCurrent(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	plate := NormalizePlate(c.Query("plate"))
	if plate == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请先选择车牌", nil)
		return
	}
	current, err := h.repo.ActiveWebByPlate(c.Request.Context(), session.SiteCode, session.ScaleCode, plate)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅状态失败", nil)
		return
	}
	hold, err := h.repo.HoldStatusWeb(c.Request.Context(), session.SiteCode, session.ScaleCode, plate, session.ID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取称重台占用失败", nil)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, WebCurrentResponse{Current: current, Hold: hold})
}

func (h *Handler) webWeighing(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id < 1 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "过磅记录参数错误", nil)
		return
	}
	current, err := h.repo.WebWeighingByID(c.Request.Context(), session.ID, session.SiteCode, session.ScaleCode, id)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅状态失败", nil)
		return
	}
	if current == nil {
		platformhttp.WriteError(c, http.StatusNotFound, http.StatusNotFound, "过磅记录不存在或已结束", nil)
		return
	}
	hold, err := h.repo.HoldStatusWeb(c.Request.Context(), session.SiteCode, session.ScaleCode, current.Plate, session.ID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取称重台占用失败", nil)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, WebCurrentResponse{Current: current, Hold: hold})
}

func (h *Handler) webFirstQR(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	var in WebFirstQRRequest
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "首磅请求参数错误", nil)
		return
	}
	plate := NormalizePlate(in.Plate)
	if plate == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrPlateRequired.Error(), nil)
		return
	}
	if err := ValidatePlate(plate); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	customer, err := h.repo.WebCustomer(c.Request.Context(), in.PartyCode)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取客户资料失败", nil)
		return
	}
	if customer == nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请选择已有客户", nil)
		return
	}
	reading, _ := h.scale.Read(c.Request.Context(), session.ScaleCode, "first")
	if !reading.Available || !reading.Stable {
		message := reading.Message
		if message == "" {
			message = "地磅读数不可用，请把车停稳"
		}
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, message, nil)
		return
	}
	current, err := h.repo.CreateWebFirstQR(c.Request.Context(), session, plate, customer.Code, reading.WeightMilliTonne, time.Now())
	if err != nil {
		writeWeighingError(c, err)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, current)
}

func (h *Handler) webSecondQR(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, http.StatusUnauthorized, "网页会话已失效", nil)
		return
	}
	var in WebSecondQRRequest
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "回磅请求参数错误", nil)
		return
	}
	plate := NormalizePlate(in.Plate)
	if plate == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrPlateRequired.Error(), nil)
		return
	}
	reading, _ := h.scale.Read(c.Request.Context(), session.ScaleCode, "second")
	if !reading.Available || !reading.Stable {
		message := reading.Message
		if message == "" {
			message = "地磅读数不可用，请把车停稳"
		}
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, message, nil)
		return
	}
	current, err := h.repo.CreateWebSecondQR(c.Request.Context(), session, plate, reading.WeightMilliTonne, time.Now())
	if err != nil {
		writeWeighingError(c, err)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, current)
}

func (h *Handler) webCancel(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	plate := NormalizePlate(c.Query("plate"))
	if plate == "" {
		var in WebSecondQRRequest
		if err := c.ShouldBindJSON(&in); err == nil {
			plate = NormalizePlate(in.Plate)
		}
	}
	if plate == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请先选择车牌", nil)
		return
	}
	if err := h.repo.CancelWeb(c.Request.Context(), session, plate); err != nil {
		writeWeighingError(c, err)
		return
	}
	platformhttp.OK(c, nil)
}
