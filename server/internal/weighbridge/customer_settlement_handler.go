package weighbridge

import (
	"errors"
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

// csTickets godoc
// @Summary 查询客户可结算过磅单
// @Tags 客户结算
// @Security BearerAuth
// @Router /api/v1/customer-settlement/tickets [get]
func (h *Handler) csTickets(c *gin.Context) {
	page, pageSize := csPageParams(c)
	value, err := h.service.CSTickets(c.Request.Context(), CSTicketQuery{
		PartyCode: strings.TrimSpace(c.Query("partyCode")), Direction: strings.TrimSpace(c.Query("direction")),
		Status: strings.TrimSpace(c.Query("status")), From: strings.TrimSpace(c.Query("from")), To: strings.TrimSpace(c.Query("to")),
		MaterialCode: strings.TrimSpace(c.Query("materialCode")), Sort: strings.TrimSpace(c.Query("sort")),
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

func (h *Handler) csResubmit(c *gin.Context) {
	actor, ok := csActor(c)
	if !ok {
		return
	}
	id, ok := csID(c)
	if !ok {
		return
	}
	value, err := h.service.CSResubmitRequest(c.Request.Context(), id, actor, "")
	csResult(c, value, err)
}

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
	value, err := h.service.CSPayRequest(c.Request.Context(), id, actor, "", in.VoucherFileIDs)
	csResult(c, value, err)
}

func (h *Handler) csRankings(c *gin.Context) {
	value, err := h.service.CSRankings(c.Request.Context(),
		strings.TrimSpace(c.Query("from")), strings.TrimSpace(c.Query("to")),
		strings.TrimSpace(c.Query("direction")), strings.TrimSpace(c.Query("partyCode")))
	csResult(c, value, err)
}
