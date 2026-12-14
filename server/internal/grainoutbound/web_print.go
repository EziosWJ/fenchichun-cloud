package grainoutbound

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func (h *Handler) webPrintRecord(c *gin.Context) (*Weighing, *WebSession, bool) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return nil, nil, false
	}
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id < 1 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "单据参数错误", nil)
		return nil, nil, false
	}
	row, err := func() (*Weighing, error) {
		if c.Query("context") == "history" {
			return h.repo.WebHistoryWeighingByID(c.Request.Context(), session.SiteCode, session.ScaleCode, id, time.Now().AddDate(0, 0, -30))
		}
		return h.repo.WebWeighingByID(c.Request.Context(), session.ID, session.SiteCode, session.ScaleCode, id)
	}()
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取过磅记录失败", nil)
		return nil, nil, false
	}
	if row == nil {
		platformhttp.WriteError(c, http.StatusNotFound, http.StatusNotFound, "过磅记录不存在", nil)
		return nil, nil, false
	}
	if row.Status != statusCompleted || row.TicketNo == "" {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "厂端尚未出单，暂不能打印", nil)
		return nil, nil, false
	}
	return row, session, true
}

func (h *Handler) webPrintStatus(c *gin.Context) {
	row, session, ok := h.webPrintRecord(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	h.expireStalePrintCommands(ctx, row.SiteCode, row.TicketNo)
	command, err := h.repo.latestPrintCommand(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印状态失败", nil)
		return
	}
	active, err := h.repo.activePrintCommand(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印状态失败", nil)
		return
	}
	attempts, err := h.repo.printAttempts(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印记录失败", nil)
		return
	}
	pendingScan, err := h.repo.pendingPrintScanWeb(ctx, row.ID, session.ID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取补打二维码失败", nil)
		return
	}
	contextValue := c.Query("context")
	if contextValue != "history" && contextValue != "completion" {
		contextValue = "completion"
	}
	platformhttp.OK(c, buildPrintStatus(row, contextValue, command, active, attempts, pendingScan, h.repo.MaxReprints(ctx)))
}

func (h *Handler) webStartInitialPrint(c *gin.Context) {
	row, session, ok := h.webPrintRecord(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	h.expireStalePrintCommands(ctx, row.SiteCode, row.TicketNo)
	active, err := h.repo.activePrintCommand(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印状态失败", nil)
		return
	}
	if active != nil {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "打印任务正在处理中", nil)
		return
	}
	attempts, err := h.repo.printAttempts(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, http.StatusInternalServerError, "读取打印记录失败", nil)
		return
	}
	if len(attempts) > 0 {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "已有打印记录，请扫码补打", nil)
		return
	}
	var priorCommands int64
	if err := h.repo.db.WithContext(ctx).Model(&cloudPrintCommand{}).
		Where("site_code = ? AND ticket_no = ?", row.SiteCode, row.TicketNo).
		Count(&priorCommands).Error; err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印状态失败", nil)
		return
	}
	if priorCommands > 0 {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "首次打印已发起过，请扫码补打", nil)
		return
	}
	requestID, err := newPrintRequestID()
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建打印请求失败", nil)
		return
	}
	command := cloudPrintCommand{
		RequestID: requestID, SiteCode: row.SiteCode, TicketNo: row.TicketNo,
		WeighingID: row.ID, UserID: 0, WebSessionID: &session.ID,
		DriverName: row.PartyName, Origin: "completion", Action: "print", Status: printPending,
	}
	if err := h.repo.db.WithContext(ctx).Create(&command).Error; err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建打印请求失败", nil)
		return
	}
	platformhttp.OK(c, printCommandView(command))
}

func (h *Handler) webStartPrintScan(c *gin.Context) {
	row, _, ok := h.webPrintRecord(c)
	if !ok {
		return
	}
	var in PrintScanInput
	if c.ShouldBindJSON(&in) != nil || !validPrintReason(in.Reason) {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请填写补打原因", nil)
		return
	}
	ctx := c.Request.Context()
	h.expireStalePrintCommands(ctx, row.SiteCode, row.TicketNo)
	active, err := h.repo.activePrintCommand(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印状态失败", nil)
		return
	}
	if active != nil {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "打印任务正在处理中", nil)
		return
	}
	attempts, err := h.repo.printAttempts(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印记录失败", nil)
		return
	}
	reprintCount := 0
	for _, attempt := range attempts {
		if attempt.Intent == "reprint" {
			reprintCount++
		}
	}
	maxReprints := h.repo.MaxReprints(ctx)
	if len(attempts) > 0 {
		if unresolvedPrintStatus(attempts[0].Status) {
			platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "上次打印结果未知，请先核实", nil)
			return
		}
		if reprintCount >= maxReprints {
			platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, fmt.Sprintf("补打次数已达上限，最多补打%d次", maxReprints), nil)
			return
		}
	}
	token, tokenHash, err := newHandoffToken()
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "生成补打二维码失败", nil)
		return
	}
	now := time.Now()
	scan := cloudPrintScan{
		TokenHash: tokenHash, SiteCode: row.SiteCode, TicketNo: row.TicketNo,
		WeighingID: row.ID, UserID: row.UserID, WebSessionID: row.WebSessionID,
		DriverName: row.PartyName, Reason: in.Reason, ExpiresAt: now.Add(mobileScanTTL), CreatedAt: now,
	}
	err = h.repo.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("UPDATE wb_cloud_print_scan SET used_at = ? WHERE weighing_id = ? AND web_session_id IS NOT DISTINCT FROM ? AND used_at IS NULL", now, row.ID, row.WebSessionID).Error; err != nil {
			return err
		}
		return tx.Create(&scan).Error
	})
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "生成补打二维码失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{
		"value":     "fc-print:" + token,
		"expiresAt": scan.ExpiresAt,
	})
}

func (h *Handler) webVerifyPrint(c *gin.Context) {
	row, session, ok := h.webPrintRecord(c)
	if !ok {
		return
	}
	var in PrintVerifyInput
	if c.ShouldBindJSON(&in) != nil || (in.Result != "printed" && in.Result != "not_printed") {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "核实结果无效", nil)
		return
	}
	ctx := c.Request.Context()
	h.expireStalePrintCommands(ctx, row.SiteCode, row.TicketNo)
	attempts, err := h.repo.printAttempts(ctx, row.SiteCode, row.TicketNo)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打印记录失败", nil)
		return
	}
	if len(attempts) == 0 || !unresolvedPrintStatus(attempts[0].Status) {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "当前没有待核实的打印记录", nil)
		return
	}
	active, err := h.repo.activePrintCommand(ctx, row.SiteCode, row.TicketNo)
	if err != nil || active != nil {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "打印任务正在处理中", nil)
		return
	}
	requestID, err := newPrintRequestID()
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建核实请求失败", nil)
		return
	}
	command := cloudPrintCommand{
		RequestID: requestID, SiteCode: row.SiteCode, TicketNo: row.TicketNo,
		WeighingID: row.ID, UserID: 0, WebSessionID: &session.ID,
		DriverName: row.PartyName, Origin: "verify", Action: "verify",
		VerifyResult: in.Result, Status: printPending,
	}
	if err := h.repo.db.WithContext(ctx).Create(&command).Error; err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建核实请求失败", nil)
		return
	}
	platformhttp.OK(c, printCommandView(command))
}
