package finance

import (
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	platformhttp "fenchichun.local/server/internal/platform/http"
)

func (h *Handler) registerM2(g *gin.RouterGroup) {
	// 资金账户与流水
	g.GET("/bank-accounts", h.listBankAccounts)
	g.POST("/bank-accounts", h.saveBankAccount)
	g.PUT("/bank-accounts/:id", h.saveBankAccount)
	g.POST("/bank-accounts/:id/receipt", h.recordBankReceipt)
	g.POST("/bank-accounts/transfer", h.transferBankAccounts)
	g.GET("/bank-accounts/:id/txns", h.listAccountTxns)

	// 出纳队列、实付、记账与红冲
	g.GET("/cashier/queue", h.listCashierQueue)
	g.POST("/payment-requests/:id/cashier-return", h.cashierReturnRequest)
	g.PATCH("/payment-requests/:id/invoice-required", h.setRequestInvoiceRequired)
	g.POST("/payment-requests/:id/chase-invoice", h.chaseInvoice)

	g.GET("/payment-records", h.listPaymentRecords)
	g.POST("/payment-records", h.createPaymentRecord)
	g.POST("/payment-records/:id/confirm-bookkeeping", h.confirmBookkeeping)
	g.POST("/payment-records/:id/reverse", h.reversePaymentRecord)

	// 发票台账与多对多核销
	g.GET("/invoices", h.listInvoices)
	g.GET("/invoices/:id", h.getInvoice)
	g.POST("/invoices", h.saveInvoice)
	g.PUT("/invoices/:id", h.saveInvoice)
	g.DELETE("/invoices/:id", h.deleteInvoice)
	g.POST("/invoices/:id/allocations", h.allocateInvoice)
	g.DELETE("/invoice-allocations/:id", h.deleteInvoiceAllocation)

	// 汇总看板、欠票报表与 Excel 导出
	g.GET("/dashboard/summary", h.dashboardSummary)
	g.GET("/reports/unbilled", h.unbilledReport)
	g.GET("/exports/bookkeeping", h.exportBookkeeping)
	g.GET("/exports/unbilled", h.exportUnbilled)
}

func (h *Handler) listBankAccounts(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:accounts", "finance:cashier", "finance:reports", "finance:dashboard"); !ok {
		return
	}
	res, err := h.service.ListBankAccounts(c.Request.Context(), queryInt64Ptr(c, "companyId"), c.Query("accountType"))
	writeOut(c, res, err)
}

func (h *Handler) saveBankAccount(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:accounts")
	if !ok {
		return
	}
	var id int64
	if c.Param("id") != "" {
		parsed, ok := parseIDParam(c, "id")
		if !ok {
			return
		}
		id = parsed
	}
	var in BankAccountInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.SaveBankAccount(c.Request.Context(), p.UserID, id, in)
	writeOut(c, res, err)
}

func (h *Handler) recordBankReceipt(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:accounts")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var in BankReceiptInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.RecordBankReceipt(c.Request.Context(), p.UserID, id, in)
	writeOut(c, res, err)
}

func (h *Handler) transferBankAccounts(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:accounts")
	if !ok {
		return
	}
	var in BankTransferInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.TransferBankAccounts(c.Request.Context(), p.UserID, in))
}

func (h *Handler) listAccountTxns(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:accounts", "finance:dashboard", "finance:cashier", "finance:reports"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	page, pageSize := queryPage(c)
	res, err := h.service.ListAccountTxns(c.Request.Context(), id, page, pageSize)
	writeOut(c, res, err)
}

func (h *Handler) listCashierQueue(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:cashier", "finance:dashboard", "finance:reports", "finance:approvals", "finance:bookkeeping"); !ok {
		return
	}
	page, pageSize := queryPage(c)
	res, err := h.service.ListCashierQueue(c.Request.Context(), queryInt64Ptr(c, "companyId"), page, pageSize)
	writeOut(c, res, err)
}

func (h *Handler) cashierReturnRequest(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:cashier")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.CashierReturnRequest(c.Request.Context(), p.UserID, id, body.Reason))
}

func (h *Handler) setRequestInvoiceRequired(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:invoices"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Required bool `json:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.SetRequestInvoiceRequired(c.Request.Context(), id, body.Required))
}

func (h *Handler) chaseInvoice(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:invoices", "finance:requests")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.ChaseInvoice(c.Request.Context(), p.UserID, id))
}

// @Summary 实付流水与红冲记录
// @Tags 业财一体化
// @Security BearerAuth
// @Param currentMonth query bool false "按北京时间当月付款日过滤"
// @Param companyId query int false "公司"
// @Param requestId query int false "申请"
// @Param bankAccountId query int false "资金账户"
// @Param paymentMethod query string false "付款方式"
// @Param bookkeepingStatus query string false "记账状态"
// @Param page query int false "页码"
// @Param pageSize query int false "每页条数"
// @Success 200 {object} paymentRecordsResponse
// @Router /api/v1/finance/payment-records [get]
func (h *Handler) listPaymentRecords(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:cashier", "finance:bookkeeping", "finance:reports", "finance:dashboard", "finance:approvals"); !ok {
		return
	}
	page, pageSize := queryPage(c)
	q := PaymentRecordQuery{CurrentMonth: c.Query("currentMonth") == "true",
		CompanyID:         queryInt64Ptr(c, "companyId"),
		RequestID:         queryInt64Ptr(c, "requestId"),
		BankAccountID:     queryInt64Ptr(c, "bankAccountId"),
		PaymentMethod:     c.Query("paymentMethod"),
		BookkeepingStatus: c.Query("bookkeepingStatus"),
		Page:              page,
		PageSize:          pageSize,
	}
	res, err := h.service.ListPaymentRecords(c.Request.Context(), q)
	writeOut(c, res, err)
}

func (h *Handler) createPaymentRecord(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:cashier")
	if !ok {
		return
	}
	var in PaymentRecordInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.CreatePaymentRecord(c.Request.Context(), p.UserID, c.GetHeader("Idempotency-Key"), in)
	writeOut(c, res, err)
}

func (h *Handler) confirmBookkeeping(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:bookkeeping")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	res, err := h.service.ConfirmBookkeeping(c.Request.Context(), p.UserID, id)
	writeOut(c, res, err)
}

func (h *Handler) reversePaymentRecord(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:bookkeeping")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.ReversePaymentRecord(c.Request.Context(), p.UserID, id, body.Reason, c.GetHeader("Idempotency-Key"))
	writeOut(c, res, err)
}

func (h *Handler) listInvoices(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:invoices", "finance:reports"); !ok {
		return
	}
	page, pageSize := queryPage(c)
	q := InvoiceQuery{
		CompanyID:     queryInt64Ptr(c, "companyId"),
		SellerPartyID: queryInt64Ptr(c, "sellerPartyId"),
		Unallocated:   c.Query("unallocated") == "true",
		Keyword:       c.Query("keyword"),
		Page:          page,
		PageSize:      pageSize,
	}
	res, err := h.service.ListInvoices(c.Request.Context(), q)
	writeOut(c, res, err)
}

func (h *Handler) getInvoice(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:invoices", "finance:reports"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	res, err := h.service.GetInvoice(c.Request.Context(), id)
	writeOut(c, res, err)
}

func (h *Handler) saveInvoice(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:invoices")
	if !ok {
		return
	}
	var id int64
	if c.Param("id") != "" {
		parsed, ok := parseIDParam(c, "id")
		if !ok {
			return
		}
		id = parsed
	}
	var in InvoiceInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.SaveInvoice(c.Request.Context(), p.UserID, id, in)
	writeOut(c, res, err)
}

func (h *Handler) deleteInvoice(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:invoices"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.DeleteInvoice(c.Request.Context(), id))
}

func (h *Handler) allocateInvoice(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:invoices")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Items []AllocationItemInput `json:"items"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.AllocateInvoice(c.Request.Context(), p.UserID, id, body.Items)
	writeOut(c, res, err)
}

func (h *Handler) deleteInvoiceAllocation(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:invoices"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.DeleteInvoiceAllocation(c.Request.Context(), id))
}

func (h *Handler) dashboardSummary(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:dashboard", "finance:reports", "finance:approvals"); !ok {
		return
	}
	res, err := h.service.GetDashboardSummary(c.Request.Context(), queryInt64Ptr(c, "companyId"))
	writeOut(c, res, err)
}

func (h *Handler) unbilledReport(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:reports", "finance:invoices"); !ok {
		return
	}
	res, err := h.service.ListUnbilledReport(c.Request.Context(), queryInt64Ptr(c, "companyId"))
	writeOut(c, res, err)
}

func (h *Handler) exportBookkeeping(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:bookkeeping", "finance:reports"); !ok {
		return
	}
	data, err := h.service.ExportBookkeepingXLSX(c.Request.Context(), queryInt64Ptr(c, "companyId"))
	if err != nil {
		writeOut(c, nil, err)
		return
	}
	filename := fmt.Sprintf("bookkeeping-%s.xlsx", time.Now().Format("20060102"))
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}

func (h *Handler) exportUnbilled(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:reports", "finance:invoices"); !ok {
		return
	}
	data, err := h.service.ExportUnbilledXLSX(c.Request.Context(), queryInt64Ptr(c, "companyId"))
	if err != nil {
		writeOut(c, nil, err)
		return
	}
	filename := fmt.Sprintf("unbilled-report-%s.xlsx", time.Now().Format("20060102"))
	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data)
}
