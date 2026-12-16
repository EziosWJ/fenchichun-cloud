package grainoutbound

import (
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
	qrcode "github.com/skip2/go-qrcode"
	"gorm.io/gorm"
)

type Handler struct {
	repo  *Repository
	scale *ScaleClient
	web   webConfig

	webBootMu sync.Mutex
	webBoot   map[string]webBootWindow
}

func NewHandler(db *gorm.DB) *Handler {
	return &Handler{
		repo:    NewRepository(db),
		scale:   NewScaleClient(),
		web:     loadWebConfig(),
		webBoot: map[string]webBootWindow{},
	}
}

// RegisterFactory exposes the token-authenticated handoff endpoints used by the
// factory scanner. They are intentionally outside the mobile user session:
// the one-time token plus site/scale is the handoff proof.
func (h *Handler) RegisterFactory(router gin.IRouter) {
	group := router.Group("/grain-outbound/handoffs")
	group.POST("/claim", h.claim)
	group.POST("/result", h.result)
	group.POST("/terminate", h.terminate)
	group.GET("/qr", h.qrImage)

	admissions := router.Group("/grain-outbound/admissions")
	admissions.POST("/claim", h.claimAdmission)

	holds := router.Group("/grain-outbound/holds")
	holds.GET("/current", h.holdCurrent)
	holds.POST("/release", h.holdRelease)
	holds.POST("/reconcile", h.reconcileResult)

	prints := router.Group("/grain-outbound/factory")
	prints.POST("/mobile-prints/claim", h.claimPrintCommands)
	prints.POST("/mobile-prints/scan", h.claimPrintScan)
	prints.POST("/mobile-prints/:id/result", h.printCommandResult)
	prints.POST("/print-attempts", h.syncPrintAttempt)
}

// qrImage renders the same one-time handoff value as a PNG so the mini program
// does not depend on a canvas QR component. The value is already a one-time
// secret token; the image endpoint is intentionally public for the phone image
// request.
func (h *Handler) qrImage(c *gin.Context) {
	value := strings.TrimSpace(c.Query("value"))
	if value == "" || len(value) > 512 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "二维码内容无效", nil)
		return
	}
	png, err := qrcode.Encode(value, qrcode.Medium, 512)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "生成二维码失败", nil)
		return
	}
	c.Header("Cache-Control", "no-store")
	c.Data(http.StatusOK, "image/png", png)
}

func (h *Handler) claim(c *gin.Context) {
	var in ClaimRequest
	if c.ShouldBindJSON(&in) != nil || in.Token == "" || in.SiteCode == "" || in.ScaleCode == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "扫码参数错误", nil)
		return
	}
	result, err := h.repo.Claim(c.Request.Context(), in.Token, in.SiteCode, in.ScaleCode)
	if err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, result)
}

func (h *Handler) result(c *gin.Context) {
	var in ResultRequest
	if c.ShouldBindJSON(&in) != nil || in.Token == "" || in.SiteCode == "" || in.ScaleCode == "" || in.Action == "" || in.Status == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "扫码结果参数错误", nil)
		return
	}
	if err := h.repo.Result(c.Request.Context(), in); err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, nil)
}

func (h *Handler) terminate(c *gin.Context) {
	var in TerminateRequest
	if c.ShouldBindJSON(&in) != nil || in.SiteCode == "" || in.FactoryTaskNo == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "终止参数错误", nil)
		return
	}
	if err := h.repo.TerminateByTask(c.Request.Context(), in.SiteCode, in.FactoryTaskNo, in.Reason); err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, nil)
}

func (h *Handler) claimAdmission(c *gin.Context) {
	var in AdmissionClaimRequest
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.Token) == "" || strings.TrimSpace(in.SiteCode) == "" || strings.TrimSpace(in.ScaleCode) == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "称重码参数错误", nil)
		return
	}
	result, err := h.repo.ClaimAdmission(c.Request.Context(), in.Token, in.SiteCode, in.ScaleCode)
	if err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, result)
}

func (h *Handler) holdCurrent(c *gin.Context) {
	siteCode := strings.TrimSpace(c.Query("siteCode"))
	scaleCode := strings.TrimSpace(c.Query("scaleCode"))
	if siteCode == "" || scaleCode == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "厂区或地磅参数错误", nil)
		return
	}
	hold, err := h.repo.HoldStatus(c.Request.Context(), siteCode, scaleCode, 0)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取称重台占用失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"hold": hold})
}

func (h *Handler) holdRelease(c *gin.Context) {
	var in HoldReleaseRequest
	if c.ShouldBindJSON(&in) != nil || strings.TrimSpace(in.SiteCode) == "" || strings.TrimSpace(in.ScaleCode) == "" || strings.TrimSpace(in.Reason) == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "强制释放参数错误", nil)
		return
	}
	if err := h.repo.ForceReleaseHold(c.Request.Context(), in.SiteCode, in.ScaleCode, in.Reason, in.Operator); err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, nil)
}

// reconcileResult lets the factory push an already-created local task/ticket
// back to the cloud before a supervisor releases a stuck claimed hold. The same
// locked-weight checks as the token result path apply.
func (h *Handler) reconcileResult(c *gin.Context) {
	var in ResultRequest
	if c.ShouldBindJSON(&in) != nil || in.WeighingID <= 0 || strings.TrimSpace(in.SiteCode) == "" ||
		strings.TrimSpace(in.ScaleCode) == "" || strings.TrimSpace(in.Action) == "" || strings.TrimSpace(in.Status) == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "厂端结果补传参数错误", nil)
		return
	}
	if in.Action != "first" && in.Action != "second" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "厂端结果补传参数错误", nil)
		return
	}
	if err := h.repo.Result(c.Request.Context(), in); err != nil {
		writeHandoffError(c, err)
		return
	}
	platformhttp.OK(c, nil)
}

func writeWeighingError(c *gin.Context, err error) {
	var busy *ScaleBusyError
	var claim *ClaimNotExpiredError
	switch {
	case errors.As(err, &busy):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, busy.Error(), nil)
	case errors.As(err, &claim):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, claim.Error(), nil)
	case errors.Is(err, ErrAdmission):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrAdmission.Error(), nil)
	case errors.Is(err, ErrActive):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrActive.Error(), nil)
	case errors.Is(err, ErrNoFirst):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrNoFirst.Error(), nil)
	case errors.Is(err, ErrWeight):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrWeight.Error(), nil)
	case errors.Is(err, ErrPlateRequired):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrPlateRequired.Error(), nil)
	case errors.Is(err, ErrInvalidPlate):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrInvalidPlate.Error(), nil)
	case errors.Is(err, ErrNoWeight):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrNoWeight.Error(), nil)
	case errors.Is(err, ErrExpired):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrExpired.Error(), nil)
	case errors.Is(err, ErrTerminated):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrTerminated.Error(), nil)
	case errors.Is(err, ErrConflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrConflict.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "过磅操作失败", nil)
	}
}

func writeHandoffError(c *gin.Context, err error) {
	var busy *ScaleBusyError
	var claim *ClaimNotExpiredError
	switch {
	case errors.As(err, &busy):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, busy.Error(), nil)
	case errors.As(err, &claim):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, claim.Error(), nil)
	case errors.Is(err, ErrAdmission):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrAdmission.Error(), nil)
	case errors.Is(err, ErrHandoff):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrHandoff.Error(), nil)
	case errors.Is(err, ErrConflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrConflict.Error(), nil)
	case errors.Is(err, ErrLockedWeight):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrLockedWeight.Error(), nil)
	case errors.Is(err, ErrWeight):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrWeight.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "厂端扫码处理失败", nil)
	}
}

func markExpiredMessage(current *Weighing) {
	if current == nil || current.ExpiresAt == nil || current.Message != "" {
		return
	}
	if current.Status != statusFirstRecorded && current.Status != statusSecondQRReady && current.Status != statusSecondScanning {
		return
	}
	if current.ExpiresAt.Before(time.Now()) {
		current.Message = ErrExpired.Error()
	}
}
