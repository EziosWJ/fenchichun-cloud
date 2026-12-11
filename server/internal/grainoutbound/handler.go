package grainoutbound

import (
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
	qrcode "github.com/skip2/go-qrcode"
	"gorm.io/gorm"
)

var historyBeijing = time.FixedZone("Asia/Shanghai", 8*60*60)

func historyFrom(value string) (*time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	parsed, err := time.ParseInLocation("2006-01-02", value, historyBeijing)
	if err != nil {
		return nil, err
	}
	utc := parsed.UTC()
	return &utc, nil
}

func historyTo(value string) (*time.Time, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	parsed, err := time.ParseInLocation("2006-01-02", value, historyBeijing)
	if err != nil {
		return nil, err
	}
	utc := parsed.AddDate(0, 0, 1).UTC()
	return &utc, nil
}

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

// Register exposes the authenticated mobile endpoints.
func (h *Handler) Register(router gin.IRouter) {
	group := router.Group("/grain-outbound")
	group.GET("/me", h.me)
	group.GET("/current", h.current)
	group.GET("/weight", h.weight)
	group.GET("/plate-candidates", h.plateCandidates)
	group.GET("/weighings", h.history)
	group.POST("/weighings/first-qr", h.firstQR)
	group.POST("/weighings/second-qr", h.secondQR)
	group.DELETE("/weighings/pending", h.cancel)
	group.GET("/weighings/:id/print-status", h.printStatus)
	group.POST("/weighings/:id/print", h.startInitialPrint)
	group.POST("/weighings/:id/print-scan", h.startPrintScan)
	group.POST("/weighings/:id/print-verify", h.verifyPrint)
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

func (h *Handler) me(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	current, err := h.repo.Current(c.Request.Context(), account)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅状态失败", nil)
		return
	}
	admission, hold, err := h.admissionAndHold(c, account)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取称重码状态失败", nil)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, Profile{Account: account, Admission: admission, Hold: hold, Current: current})
}

func (h *Handler) current(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	current, err := h.repo.Current(c.Request.Context(), account)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅状态失败", nil)
		return
	}
	admission, hold, err := h.admissionAndHold(c, account)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取称重码状态失败", nil)
		return
	}
	markExpiredMessage(current)
	platformhttp.OK(c, gin.H{"current": current, "admission": admission, "hold": hold})
}

func (h *Handler) admissionAndHold(c *gin.Context, account Account) (*Admission, *ScaleHoldView, error) {
	admission, err := h.repo.Admission(c.Request.Context(), account)
	if err != nil {
		return nil, nil, err
	}
	hold, err := h.repo.HoldStatus(c.Request.Context(), account.SiteCode, account.ScaleCode, account.UserID)
	if err != nil {
		return nil, nil, err
	}
	return admission, hold, nil
}

func (h *Handler) weight(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	current, err := h.repo.Current(c.Request.Context(), account)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅状态失败", nil)
		return
	}
	stage := "first"
	if current != nil && (current.Status == statusFirstRecorded || current.Status == statusSecondQRReady || current.Status == statusSecondScanning) {
		stage = "second"
	}
	reading, _ := h.scale.Read(c.Request.Context(), account.ScaleCode, stage)
	platformhttp.OK(c, reading)
}

// plateCandidates godoc
// @Summary 获取酒糟过磅车牌识别候选
// @Description 代理厂端地磅识别候选并合并账号近期使用过的车牌与默认车牌
// @Tags 酒糟手机过磅
// @Produce json
// @Success 200 {object} PlateCandidatesResponse
// @Router /api/v1/grain-outbound/plate-candidates [get]
func (h *Handler) plateCandidates(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	res := h.scale.PlateCandidates(c.Request.Context(), account.ScaleCode)
	recent, err := h.repo.RecentPlates(c.Request.Context(), account.UserID, 6)
	if err == nil && recent != nil {
		res.RecentPlates = recent
	}
	if res.Items == nil {
		res.Items = []PlateCandidate{}
	}
	if res.RecentPlates == nil {
		res.RecentPlates = []string{}
	}
	res.DefaultPlate = NormalizePlate(account.Plate)
	platformhttp.OK(c, res)
}

func (h *Handler) history(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	page, err := strconv.Atoi(c.DefaultQuery("page", "1"))
	if err != nil || page < 1 {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "页码参数错误", nil)
		return
	}
	pageSize, err := strconv.Atoi(c.DefaultQuery("pageSize", "10"))
	if err != nil || pageSize < 1 || pageSize > 50 {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "分页参数错误", nil)
		return
	}
	historyType := strings.TrimSpace(c.Query("type"))
	if historyType != "" && historyType != "first" && historyType != "second" {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "单据类型参数错误", nil)
		return
	}
	status := strings.TrimSpace(c.Query("status"))
	if status != "" && status != "pending" && status != "completed" && status != "expired" {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "状态参数错误", nil)
		return
	}
	from, err := historyFrom(c.Query("from"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "开始日期参数错误", nil)
		return
	}
	to, err := historyTo(c.Query("to"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "结束日期参数错误", nil)
		return
	}
	if from != nil && to != nil && !from.Before(*to) {
		platformhttp.WriteError(c, http.StatusBadRequest, http.StatusBadRequest, "日期范围参数错误", nil)
		return
	}
	result, err := h.repo.History(c.Request.Context(), account.UserID, HistoryQuery{
		Page: page, PageSize: pageSize, Type: historyType, Status: status, From: from, To: to,
	})
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅历史失败", nil)
		return
	}
	platformhttp.OK(c, result)
}

// firstQR godoc
// @Summary 生成或原地刷新首磅二维码
// @Description 按选定车牌与当前地磅稳定读数生成首磅二维码；已持有本人首磅占用时原地更新车牌与读数而不释放称重台
// @Tags 酒糟手机过磅
// @Accept json
// @Produce json
// @Param body body FirstQRRequest false "可选车牌号"
// @Success 200 {object} Weighing
// @Router /api/v1/grain-outbound/weighings/first-qr [post]
func (h *Handler) firstQR(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	var req FirstQRRequest
	if err := c.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "首磅请求参数错误", nil)
		return
	}
	if err := h.qrPrecheck(c, account, "first"); err != nil {
		writeWeighingError(c, err)
		return
	}
	reading, _ := h.scale.Read(c.Request.Context(), account.ScaleCode, "first")
	if !reading.Available {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, reading.Message, nil)
		return
	}
	current, err := h.repo.CreateFirstQR(c.Request.Context(), account, req.Plate, reading.WeightMilliTonne, time.Now())
	if err != nil {
		writeWeighingError(c, err)
		return
	}
	platformhttp.OK(c, current)
}

func (h *Handler) secondQR(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	if err := h.qrPrecheck(c, account, "second"); err != nil {
		writeWeighingError(c, err)
		return
	}
	reading, _ := h.scale.Read(c.Request.Context(), account.ScaleCode, "second")
	if !reading.Available {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, reading.Message, nil)
		return
	}
	current, err := h.repo.CreateSecondQR(c.Request.Context(), account, reading.WeightMilliTonne, time.Now())
	if err != nil {
		writeWeighingError(c, err)
		return
	}
	platformhttp.OK(c, current)
}

// qrPrecheck keeps the user-facing error order clear: another account's hold is
// reported as busy before the admission requirement. Refreshing an existing own
// hold does not ask for admission again, but the fresh scale reading is still
// required so the QR can re-lock the latest stable weight.
func (h *Handler) qrPrecheck(c *gin.Context, account Account, action string) error {
	hold, err := h.repo.HoldStatus(c.Request.Context(), account.SiteCode, account.ScaleCode, account.UserID)
	if err != nil {
		return err
	}
	if hold != nil {
		if !hold.Mine {
			return &ScaleBusyError{Remaining: time.Duration(hold.RemainingSeconds) * time.Second}
		}
		if hold.Action != action {
			return ErrActive
		}
		return nil
	}

	// 首磅已由厂端确认后，司机直接点击“回磅”生成回磅二维码，
	// 不再要求重新扫描固定的称重二维码。首磅扫码本身已经完成进场确认。
	if action == "second" {
		current, err := h.repo.Current(c.Request.Context(), account)
		if err != nil {
			return err
		}
		if current != nil &&
			current.Status == statusFirstRecorded &&
			current.SiteCode == account.SiteCode &&
			current.ScaleCode == account.ScaleCode {
			return nil
		}
	}

	admission, err := h.repo.Admission(c.Request.Context(), account)
	if err != nil {
		return err
	}
	if admission == nil || !admission.Admitted {
		return ErrAdmission
	}
	return nil
}

func (h *Handler) cancel(c *gin.Context) {
	account, ok := h.account(c)
	if !ok {
		return
	}
	if err := h.repo.Cancel(c.Request.Context(), account); err != nil {
		writeWeighingError(c, err)
		return
	}
	platformhttp.OK(c, nil)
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

func (h *Handler) account(c *gin.Context) (Account, bool) {
	principal, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return Account{}, false
	}
	hasRole, err := h.repo.HasRole(c.Request.Context(), principal.UserID, outboundRoleCode)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验权限失败", nil)
		return Account{}, false
	}
	if !hasRole {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, ErrForbidden.Error(), nil)
		return Account{}, false
	}
	account, err := h.repo.Account(c.Request.Context(), principal.UserID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, ErrNoAccount.Error(), nil)
		return Account{}, false
	}
	return account, true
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
