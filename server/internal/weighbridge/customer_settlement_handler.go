package weighbridge

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"

	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
)

func csResult(c *gin.Context, value any, err error) {
	if err == nil {
		platformhttp.OK(c, value)
		return
	}
	var conflict *CSConflictError
	switch {
	case errors.As(err, &conflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, conflict.Message, nil)
	case errors.Is(err, ErrTicketNotFound):
		platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "付款申请单不存在", nil)
	case errors.Is(err, ErrInvalid):
		message := err.Error()
		if message == ErrInvalid.Error() {
			message = "参数错误"
		} else {
			message = strings.TrimPrefix(message, ErrInvalid.Error()+": ")
		}
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, message, nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "操作失败", nil)
	}
}

func csPageParams(c *gin.Context) (int, int) {
	page, pageSize := 1, 20
	if v, err := strconv.Atoi(c.Query("page")); err == nil && v > 0 {
		page = v
	}
	if v, err := strconv.Atoi(c.Query("pageSize")); err == nil && v > 0 && v <= 100 {
		pageSize = v
	}
	return page, pageSize
}

func csActor(c *gin.Context) (int64, bool) {
	principal, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return 0, false
	}
	return principal.UserID, true
}

func csID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		csResult(c, nil, ErrInvalid)
		return 0, false
	}
	return id, true
}

// csParties godoc
// @Summary 查询客户结算可选往来主体（包含已过磅的未归并暂存主体）
// @Tags 客户结算
// @Security BearerAuth
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/customer-settlement/parties [get]
func (h *Handler) csParties(c *gin.Context) {
	value, err := h.service.CSParties(c.Request.Context())
	csResult(c, value, err)
}

// csPrices godoc
// @Summary 查询日期与物料单价
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/prices [get]
func (h *Handler) csPrices(c *gin.Context) {
	page, pageSize := csPageParams(c)
	value, err := h.service.CSPrices(c.Request.Context(), CSPriceQuery{
		From: strings.TrimSpace(c.Query("from")), To: strings.TrimSpace(c.Query("to")),
		MaterialCode: strings.TrimSpace(c.Query("materialCode")), Keyword: strings.TrimSpace(c.Query("keyword")),
		Page: page, PageSize: pageSize,
	})
	csResult(c, value, err)
}

// csCreatePrice godoc
// @Summary 维护日期与物料单价
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/prices [post]
func (h *Handler) csCreatePrice(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	var in CSPriceInput
	if err := bindStrict(c, &in); err != nil {
		csResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.CSCreatePrice(c.Request.Context(), in, actor)
	csResult(c, value, err)
}

// csUpdatePrice godoc
// @Summary 按日期与物料新增或修改单价
// @Tags 客户结算
// @Security BearerAuth
// @Param request body CSPriceInput true "日期、物料与单价"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/customer-settlement/prices [put]
func (h *Handler) csUpdatePrice(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	var in CSPriceInput
	if err := bindStrict(c, &in); err != nil {
		csResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.CSUpdatePrice(c.Request.Context(), in, actor)
	csResult(c, value, err)
}

// csTickets godoc
// @Summary 查询客户可结算过磅单
// @Tags 客户结算
// @Security BearerAuth
// @Param partyCode query string false "客户编码；为空或 ALL 查询全部客户"
// @Param direction query string false "inbound/outbound；为空或 ALL 查询全部方向"
// @Param keyword query string false "单号/车牌/客户/物料/厂区关键词"
// @Router /api/v1/customer-settlement/tickets [get]
func (h *Handler) csTickets(c *gin.Context) {
	page, pageSize := csPageParams(c)
	value, err := h.service.CSTickets(c.Request.Context(), CSTicketQuery{
		PartyCode: strings.TrimSpace(c.Query("partyCode")), Direction: strings.TrimSpace(c.Query("direction")),
		Status: strings.TrimSpace(c.Query("status")), From: strings.TrimSpace(c.Query("from")), To: strings.TrimSpace(c.Query("to")),
		MaterialCode: strings.TrimSpace(c.Query("materialCode")), Keyword: strings.TrimSpace(c.Query("keyword")), Sort: strings.TrimSpace(c.Query("sort")),
		Page: page, PageSize: pageSize,
	})
	csResult(c, value, err)
}

// csCreateRequest godoc
// @Summary 创建客户结算付款申请单
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/requests [post]
func (h *Handler) csCreateRequest(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	var in CSCreateRequestInput
	if err := bindStrict(c, &in); err != nil {
		csResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.CSCreateRequest(c.Request.Context(), in, actor, "")
	csResult(c, value, err)
}

// csRequests godoc
// @Summary 查询客户结算付款申请单
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/requests [get]
func (h *Handler) csRequests(c *gin.Context) {
	page, pageSize := csPageParams(c)
	value, err := h.service.CSRequests(c.Request.Context(), CSRequestQuery{
		Status: strings.TrimSpace(c.Query("status")), PartyCode: strings.TrimSpace(c.Query("partyCode")),
		Direction: strings.TrimSpace(c.Query("direction")), Keyword: strings.TrimSpace(c.Query("keyword")),
		Page: page, PageSize: pageSize,
	})
	csResult(c, value, err)
}

// csRequest godoc
// @Summary 客户结算付款申请单详情
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/requests/{id} [get]
func (h *Handler) csRequest(c *gin.Context) {
	id, ok := csID(c)
	if !ok {
		return
	}
	value, err := h.service.CSRequest(c.Request.Context(), id)
	csResult(c, value, err)
}

func (h *Handler) csWithdraw(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	value, err := h.service.CSWithdrawRequest(c.Request.Context(), id, actor, "")
	csResult(c, value, err)
}

func (h *Handler) csApprove(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	value, err := h.service.CSApproveRequest(c.Request.Context(), id, actor, "")
	csResult(c, value, err)
}

func (h *Handler) csReject(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	var in CSRejectInput
	if err := bindStrict(c, &in); err != nil {
		csResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.CSRejectRequest(c.Request.Context(), id, actor, "", in.Reason)
	csResult(c, value, err)
}

// csResubmit godoc
// @Summary 重新提交客户结算付款申请（可修改过磅单与临时单价）
// @Tags 客户结算
// @Security BearerAuth
// @Param id path int true "付款申请ID"
// @Param request body CSResubmitInput false "修改后的过磅单与单价；为空时按原明细重新提交"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/customer-settlement/requests/{id}/resubmit [post]
func (h *Handler) csResubmit(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	var in *CSResubmitInput
	if c.Request.Body != nil {
		var body CSResubmitInput
		err := bindStrict(c, &body)
		if err == nil {
			in = &body
		} else if !errors.Is(err, io.EOF) {
			csResult(c, nil, ErrInvalid)
			return
		}
	}
	value, err := h.service.CSResubmitRequest(c.Request.Context(), id, actor, "", in)
	csResult(c, value, err)
}

// csPay godoc
// @Summary 出纳上传支付凭证并完成支付
// @Tags 客户结算
// @Security BearerAuth
// @Param id path int true "付款申请ID"
// @Param request body CSPayInput true "支付凭证与付款方式"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/customer-settlement/requests/{id}/pay [post]
func (h *Handler) csPay(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	var in CSPayInput
	if err := bindStrict(c, &in); err != nil {
		csResult(c, nil, ErrInvalid)
		return
	}
	value, err := h.service.CSPayRequest(c.Request.Context(), id, actor, "", in.VoucherFileIDs, in.PaymentMethod)
	csResult(c, value, err)
}

// csLedger godoc
// @Summary 客户往来台账（货款、付款抵扣与逐行余额）
// @Tags 客户结算
// @Security BearerAuth
// @Param partyCode query string true "客户编码"
// @Param direction query string true "inbound/outbound"
// @Param from query string false "开始日期 YYYY-MM-DD"
// @Param to query string false "结束日期 YYYY-MM-DD"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/customer-settlement/ledger [get]
func (h *Handler) csLedger(c *gin.Context) {
	value, err := h.service.CSLedger(c.Request.Context(), CSLedgerQuery{
		PartyCode: strings.TrimSpace(c.Query("partyCode")),
		Direction: strings.TrimSpace(c.Query("direction")),
		From:      strings.TrimSpace(c.Query("from")),
		To:        strings.TrimSpace(c.Query("to")),
	})
	csResult(c, value, err)
}

// csLedgerExport godoc
// @Summary 导出客户往来台账 CSV
// @Tags 客户结算
// @Security BearerAuth
// @Produce text/csv
// @Success 200 {file} file
// @Router /api/v1/customer-settlement/ledger/export [get]
func (h *Handler) csLedgerExport(c *gin.Context) {
	ledger, err := h.service.CSLedger(c.Request.Context(), CSLedgerQuery{
		PartyCode: strings.TrimSpace(c.Query("partyCode")),
		Direction: strings.TrimSpace(c.Query("direction")),
		From:      strings.TrimSpace(c.Query("from")),
		To:        strings.TrimSpace(c.Query("to")),
	})
	if err != nil {
		csResult(c, nil, err)
		return
	}
	data, err := csLedgerCSV(ledger)
	if err != nil {
		csResult(c, nil, err)
		return
	}
	filename := fmt.Sprintf("客户往来台账-%s-%s.csv", ledger.PartyCode, csDirectionLabel(ledger.Direction))
	c.Header("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": filename}))
	c.Data(http.StatusOK, "text/csv; charset=utf-8", data)
}

func csDirectionLabel(direction string) string {
	if direction == "inbound" {
		return "入厂"
	}
	return "出厂"
}

func csStatusLabel(status string) string {
	switch status {
	case "UNSETTLED":
		return "未结算"
	case CSStatusPending:
		return "待审核"
	case CSStatusRejected:
		return "已驳回"
	case CSStatusApproved:
		return "待支付"
	case CSStatusPaid:
		return "已支付"
	case CSStatusWithdrawn:
		return "已撤销"
	default:
		return status
	}
}

func csLedgerCSV(ledger CSLedger) ([]byte, error) {
	rows := [][]string{{
		"日期", "类型", "过磅单号", "付款申请单号", "物料", "规格", "结算重量(吨)", "单价(元/吨)",
		"金额(元)", "累计已付(元)", "未结账余额(元)", "状态", "付款方式", "备注",
	}}
	for _, row := range ledger.Rows {
		rowType := "货款"
		if row.RowType == "payment" {
			rowType = "付款"
		}
		weight := ""
		if row.RowType == "charge" {
			weight = FormatMilliTonne(row.WeightMilliTonne)
		}
		rows = append(rows, []string{
			row.Date, rowType, statementCSVText(row.TicketNo), statementCSVText(row.RequestNo),
			statementCSVText(row.MaterialName), statementCSVText(row.MaterialSpec), weight,
			row.UnitPrice, row.Amount, row.PaidToDate, row.Balance,
			csStatusLabel(row.Status), statementCSVText(row.PaymentMethod), statementCSVText(row.Remark),
		})
	}
	rows = append(rows, []string{
		"本期合计", "", "", "", "", "", FormatMilliTonne(ledger.Summary.ChargeWeightMilliTonne), "",
		ledger.Summary.ChargeAmount, ledger.Summary.PaidAmount, ledger.Summary.ClosingBalance, "", "",
		fmt.Sprintf("期初 %s；未维护单价 %d 笔", ledger.Summary.OpeningBalance, ledger.Summary.UnpricedCount),
	})
	var buffer strings.Builder
	buffer.Write([]byte{0xef, 0xbb, 0xbf})
	writer := csv.NewWriter(&buffer)
	if err := writer.WriteAll(rows); err != nil {
		return nil, err
	}
	return []byte(buffer.String()), nil
}

func (h *Handler) csRankings(c *gin.Context) {
	value, err := h.service.CSRankings(c.Request.Context(),
		strings.TrimSpace(c.Query("from")), strings.TrimSpace(c.Query("to")),
		strings.TrimSpace(c.Query("direction")), strings.TrimSpace(c.Query("partyCode")))
	csResult(c, value, err)
}
