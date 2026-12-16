package finance

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"
	"fenchichun.local/server/internal/workflow"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

func (h *Handler) Register(router gin.IRouter) {
	g := router.Group("/finance")

	// 主数据
	g.GET("/companies", h.listCompanies)
	g.POST("/companies", h.saveCompany)
	g.PUT("/companies/:id", h.saveCompany)

	g.GET("/expense-types", h.listExpenseTypes)
	g.POST("/expense-types", h.saveExpenseType)
	g.PUT("/expense-types/:id", h.saveExpenseType)

	g.GET("/parties", h.listParties)
	g.POST("/parties", h.createParty)
	g.GET("/parties/:partyId/bank-accounts", h.listPartyBankAccounts)
	g.POST("/parties/:partyId/bank-accounts", h.savePartyBankAccount)
	g.PUT("/parties/:partyId/bank-accounts/:id", h.savePartyBankAccount)
	g.DELETE("/parties/:partyId/bank-accounts/:id", h.deletePartyBankAccount)

	// 合同与分期计划
	g.GET("/contracts", h.listContracts)
	g.GET("/contracts/:id", h.getContract)
	g.POST("/contracts", h.saveContract)
	g.PUT("/contracts/:id", h.saveContract)
	g.POST("/contracts/:id/plans", h.replacePlans)
	g.PATCH("/contracts/:id/status", h.updateContractStatus)

	// 付款申请
	g.GET("/payment-requests", h.listPaymentRequests)
	g.GET("/payment-requests/:id", h.getPaymentRequest)
	g.POST("/payment-requests", h.savePaymentRequest)
	g.PUT("/payment-requests/:id", h.savePaymentRequest)
	g.POST("/payment-requests/:id/submit", h.submitPaymentRequest)
	g.POST("/payment-requests/:id/withdraw", h.withdrawPaymentRequest)

	h.registerM2(g)
}

func (h *Handler) listCompanies(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:dashboard", "finance:contracts", "finance:requests", "finance:approvals", "finance:cashier", "finance:accounts", "finance:invoices", "finance:bookkeeping", "finance:reports", "finance:master"); !ok {
		return
	}
	res, err := h.service.ListCompanies(c.Request.Context())
	writeOut(c, res, err)
}

func (h *Handler) saveCompany(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:master"); !ok {
		return
	}
	var in Company
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if idStr := c.Param("id"); idStr != "" {
		id, ok := parseIDParam(c, "id")
		if !ok {
			return
		}
		in.ID = id
	}
	res, err := h.service.SaveCompany(c.Request.Context(), in)
	writeOut(c, res, err)
}

func (h *Handler) listExpenseTypes(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:requests", "finance:approvals", "finance:cashier", "finance:invoices", "finance:reports", "finance:master"); !ok {
		return
	}
	enabledOnly := c.Query("enabledOnly") == "true"
	res, err := h.service.ListExpenseTypes(c.Request.Context(), enabledOnly)
	writeOut(c, res, err)
}

func (h *Handler) saveExpenseType(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:master"); !ok {
		return
	}
	var in ExpenseType
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if idStr := c.Param("id"); idStr != "" {
		id, ok := parseIDParam(c, "id")
		if !ok {
			return
		}
		in.ID = id
	}
	res, err := h.service.SaveExpenseType(c.Request.Context(), in)
	writeOut(c, res, err)
}

func (h *Handler) listParties(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:requests", "finance:invoices", "finance:master"); !ok {
		return
	}
	res, err := h.service.ListParties(c.Request.Context(), c.Query("keyword"))
	writeOut(c, res, err)
}

func (h *Handler) createParty(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:master"); !ok {
		return
	}
	var in Party
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.CreateParty(c.Request.Context(), in)
	writeOut(c, res, err)
}

func (h *Handler) listPartyBankAccounts(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:requests", "finance:cashier", "finance:master"); !ok {
		return
	}
	partyID, ok := parseIDParam(c, "partyId")
	if !ok {
		return
	}
	res, err := h.service.ListPartyBankAccounts(c.Request.Context(), partyID)
	writeOut(c, res, err)
}

func (h *Handler) savePartyBankAccount(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:master"); !ok {
		return
	}
	partyID, ok := parseIDParam(c, "partyId")
	if !ok {
		return
	}
	var in PartyBankAccount
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	in.PartyID = partyID
	if idStr := c.Param("id"); idStr != "" {
		id, ok := parseIDParam(c, "id")
		if !ok {
			return
		}
		in.ID = id
	}
	res, err := h.service.SavePartyBankAccount(c.Request.Context(), in)
	writeOut(c, res, err)
}

func (h *Handler) deletePartyBankAccount(c *gin.Context) {
	if _, ok := h.requireAnyPerm(c, "finance:contracts", "finance:master"); !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.DeletePartyBankAccount(c.Request.Context(), id))
}

func (h *Handler) listContracts(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:contracts", "finance:requests", "finance:reports")
	if !ok {
		return
	}
	page, pageSize := queryPage(c)
	q := ContractQuery{
		CompanyID: queryInt64Ptr(c, "companyId"),
		PartyID:   queryInt64Ptr(c, "partyId"),
		Status:    c.Query("status"),
		Keyword:   c.Query("keyword"),
		Page:      page,
		PageSize:  pageSize,
	}
	res, err := h.service.ListContracts(c.Request.Context(), p.UserID, q)
	writeOut(c, res, err)
}

func (h *Handler) getContract(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:contracts", "finance:requests", "finance:approvals", "finance:cashier", "finance:reports")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	res, err := h.service.GetContract(c.Request.Context(), p.UserID, id)
	writeOut(c, res, err)
}

func (h *Handler) saveContract(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:contracts")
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
	var in ContractInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.SaveContract(c.Request.Context(), p.UserID, id, in)
	writeOut(c, res, err)
}

func (h *Handler) replacePlans(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:contracts")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Plans []PlanItemInput `json:"plans"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.ReplacePaymentPlans(c.Request.Context(), p.UserID, id, body.Plans)
	writeOut(c, res, err)
}

func (h *Handler) updateContractStatus(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:contracts")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.UpdateContractStatus(c.Request.Context(), p.UserID, id, body.Status))
}

// @Summary 付款申请列表（可仅查本人）
// @Tags 业财一体化
// @Security BearerAuth
// @Param mine query bool false "仅当前登录人发起，默认按数据权限"
// @Param page query int false "页码"
// @Param pageSize query int false "每页条数"
// @Param companyId query int false "公司"
// @Param contractId query int false "合同"
// @Param partyId query int false "收款方"
// @Param auditStatus query string false "审批状态"
// @Param payStatus query string false "付款状态"
// @Param invoiceStatus query string false "发票状态"
// @Param isOverBudget query bool false "超预算"
// @Param keyword query string false "关键词"
// @Success 200 {object} paymentPageResponse
// @Router /api/v1/finance/payment-requests [get]
func (h *Handler) listPaymentRequests(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:requests", "finance:cashier", "finance:invoices", "finance:reports")
	if !ok {
		return
	}
	page, pageSize := queryPage(c)
	var overBudget *bool
	if raw := c.Query("isOverBudget"); raw != "" {
		v := raw == "true"
		overBudget = &v
	}
	q := PaymentRequestQuery{
		Mine:          c.Query("mine") == "true",
		CompanyID:     queryInt64Ptr(c, "companyId"),
		ContractID:    queryInt64Ptr(c, "contractId"),
		PartyID:       queryInt64Ptr(c, "partyId"),
		AuditStatus:   c.Query("auditStatus"),
		PayStatus:     c.Query("payStatus"),
		InvoiceStatus: c.Query("invoiceStatus"),
		IsOverBudget:  overBudget,
		Keyword:       c.Query("keyword"),
		Page:          page,
		PageSize:      pageSize,
	}
	res, err := h.service.ListPaymentRequests(c.Request.Context(), p.UserID, q)
	writeOut(c, res, err)
}

func (h *Handler) getPaymentRequest(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:requests", "finance:approvals", "finance:cashier", "finance:bookkeeping", "finance:invoices", "finance:reports")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	res, err := h.service.GetPaymentRequest(c.Request.Context(), p.UserID, id)
	writeOut(c, res, err)
}

func (h *Handler) savePaymentRequest(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:requests")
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
	var in PaymentRequestInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	idemKey := c.GetHeader("Idempotency-Key")
	res, err := h.service.SavePaymentRequest(c.Request.Context(), p.UserID, id, idemKey, in)
	writeOut(c, res, err)
}

func (h *Handler) submitPaymentRequest(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:requests")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.SubmitPaymentRequest(c.Request.Context(), p.UserID, id))
}

func (h *Handler) withdrawPaymentRequest(c *gin.Context) {
	p, ok := h.requireAnyPerm(c, "finance:requests")
	if !ok {
		return
	}
	id, ok := parseIDParam(c, "id")
	if !ok {
		return
	}
	writeOut(c, nil, h.service.WithdrawPaymentRequest(c.Request.Context(), p.UserID, id))
}

func (h *Handler) requireAnyPerm(c *gin.Context, perms ...string) (auth.Principal, bool) {
	p, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok || p.UserID <= 0 {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return auth.Principal{}, false
	}
	for _, perm := range perms {
		allowed, err := h.service.HasPermission(c.Request.Context(), p.UserID, perm)
		if err != nil {
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "权限检查失败", nil)
			return auth.Principal{}, false
		}
		if allowed {
			return p, true
		}
	}
	platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
	return auth.Principal{}, false
}

func parseIDParam(c *gin.Context, name string) (int64, bool) {
	id, err := strconv.ParseInt(c.Param(name), 10, 64)
	if err != nil || id <= 0 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "ID 不合法", nil)
		return 0, false
	}
	return id, true
}

func queryInt64Ptr(c *gin.Context, name string) *int64 {
	raw := c.Query(name)
	if raw == "" {
		return nil
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v <= 0 {
		return nil
	}
	return &v
}

func queryPage(c *gin.Context) (int, int) {
	page, _ := strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ := strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	return page, pageSize
}

func writeOut(c *gin.Context, data any, err error) {
	if err == nil {
		platformhttp.OK(c, data)
		return
	}
	switch {
	case errors.Is(err, ErrNotFound):
		platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, err.Error(), nil)
	case errors.Is(err, ErrForbidden), errors.Is(err, ErrSepOfDuties):
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, err.Error(), nil)
	case errors.Is(err, ErrConflict), errors.Is(err, ErrInvalidState),
		errors.Is(err, ErrOverPay), errors.Is(err, ErrBalanceInsufficient),
		errors.Is(err, ErrLocked), errors.Is(err, ErrAlreadyReversed),
		errors.Is(err, ErrDuplicateInvoice), errors.Is(err, ErrOverAllocate):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, err.Error(), nil)
	case errors.Is(err, ErrInvalid), errors.Is(err, ErrContractRequired), errors.Is(err, ErrOverBudgetReasonReq),
		errors.Is(err, workflow.ErrNoMatchedFlow), errors.Is(err, workflow.ErrNoDeptLeader), errors.Is(err, workflow.ErrNoApprovers):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "系统错误", nil)
	}
}
