package grainoutbound

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
)

// webHistory returns recent completed mobile-web tickets for the printer sheet.
// The page is anonymous, so access stays scoped to the session's site/scale and
// a short recent window.
func (h *Handler) webHistory(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	days := 3
	if raw := strings.TrimSpace(c.Query("days")); raw != "" {
		if value, err := strconv.Atoi(raw); err == nil {
			days = value
		}
	}
	if days < 1 {
		days = 1
	}
	if days > 30 {
		days = 30
	}
	from := time.Now().AddDate(0, 0, -days)
	items, err := h.repo.WebHistory(c.Request.Context(), session.SiteCode, session.ScaleCode, from,
		c.Query("plate"), c.Query("partyCode"), 50)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取历史过磅单失败", nil)
		return
	}
	if items == nil {
		items = []WebHistoryItem{}
	}
	for index := range items {
		if items[index].PrintStatus == "initiated" {
			items[index].PrintStatus = printUnknown
		}
	}
	platformhttp.OK(c, WebHistoryResponse{Items: items, MaxReprints: h.repo.MaxReprints(c.Request.Context())})
}

// webHistoryReprint creates a direct reprint command for a recent completed
// ticket. The factory records a system reason and does not require a scan or a
// user-entered reason.
func (h *Handler) webHistoryReprint(c *gin.Context) {
	session, ok := webSessionFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "网页会话已失效", nil)
		return
	}
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id < 1 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "单据参数错误", nil)
		return
	}
	ctx := c.Request.Context()
	row, err := h.repo.WebHistoryWeighingByID(ctx, session.SiteCode, session.ScaleCode, id, time.Now().AddDate(0, 0, -30))
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取历史过磅单失败", nil)
		return
	}
	if row == nil {
		platformhttp.WriteError(c, http.StatusNotFound, http.StatusNotFound, "历史过磅单不存在或已超出可补打时间", nil)
		return
	}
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
	if reprintCount >= maxReprints {
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, fmt.Sprintf("补打次数已达上限，最多补打%d次", maxReprints), nil)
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
		DriverName: row.PartyName, Origin: "history", Action: "print",
		Reason: "手机网页历史单据补打", Status: printPending,
	}
	if err := h.repo.db.WithContext(ctx).Create(&command).Error; err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建打印请求失败", nil)
		return
	}
	platformhttp.OK(c, printCommandView(command))
}
