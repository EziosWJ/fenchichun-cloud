package weighbridge

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"
	"github.com/gin-gonic/gin"
)

type Handler struct{ service *Service }

type ApiEnvelope struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data"`
}

type MasterResponse struct {
	Code    int            `json:"code"`
	Message string         `json:"message"`
	Data    MasterSnapshot `json:"data"`
}
type ChangeResponse struct {
	Code    int           `json:"code"`
	Message string        `json:"message"`
	Data    ChangeReceipt `json:"data"`
}

func bindStrict(c *gin.Context, target any) error {
	decoder := json.NewDecoder(c.Request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return ErrInvalid
	}
	return nil
}

func NewHandler(service *Service) *Handler { return &Handler{service: service} }

// RegisterRoutes registers factory synchronization endpoints. Site codes are not authentication.
func RegisterRoutes(api gin.IRouter, handler *Handler) {
	api.POST("/weighbridge/sync/tasks", handler.receiveTasks)
	api.POST("/weighbridge/sync/changes", handler.change)
	api.GET("/weighbridge/sync/master", handler.master)
	api.POST("/weighbridge/sync/temporary-parties", handler.registerTemporaryParty)
	RegisterSyncV4Routes(api, handler)
	RegisterSyncV5Routes(api, handler)
}

func RegisterManagementRoutes(authenticated gin.IRouter, handler *Handler, authz ...auth.Authorizer) {
	authenticated.POST("/weighbridge/sites", auth.WithPermission(authz, handler.createSite, "weighbridge:sites")...)
	authenticated.GET("/weighbridge/sites", auth.WithEmployee(authz, handler.sites)...)
	authenticated.PUT("/weighbridge/sites/:code", auth.WithPermission(authz, handler.updateSite, "weighbridge:sites")...)
	authenticated.GET("/weighbridge/tasks", auth.WithPermission(authz, handler.taskPage, "weighbridge:tasks")...)
	authenticated.GET("/weighbridge/task-sync-status", auth.WithPermission(authz, handler.taskStatus, "weighbridge:tasks")...)
	authenticated.GET("/weighbridge/tickets", auth.WithPermission(authz, handler.ticketPage, "weighbridge:tickets")...)
	ticketDetailPerms := []string{
		"weighbridge:tickets",
		"distiller-grains",
		"material-stats:other",
		"material-stats:wood-chips",
		"material-stats:koji",
		"weighbridge:analytics:statement",
		"grain-intake:trips",
	}
	authenticated.GET("/weighbridge/tickets/:siteCode/:ticketNo", auth.WithPermission(authz, handler.ticketDetail, ticketDetailPerms...)...)
	authenticated.GET("/weighbridge/tickets/:siteCode/:ticketNo/print-sheet", auth.WithPermission(authz, handler.ticketPrintSheet, ticketDetailPerms...)...)
	authenticated.GET("/weighbridge/ticket-totals", auth.WithPermission(authz, handler.ticketTotals, "weighbridge:tickets")...)
	authenticated.GET("/weighbridge/statements/parties", auth.WithPermission(authz, handler.statementParties, "weighbridge:analytics:statement")...)
	authenticated.GET("/weighbridge/statements/parties/detail", auth.WithPermission(authz, handler.statementDetail, "weighbridge:analytics:statement")...)
	authenticated.GET("/weighbridge/statements/parties/export", auth.WithPermission(authz, handler.statementPartiesExport, "weighbridge:analytics:statement")...)
	authenticated.GET("/weighbridge/statements/parties/detail/export", auth.WithPermission(authz, handler.statementDetailExport, "weighbridge:analytics:statement")...)
	authenticated.GET("/customer-settlement/parties", auth.WithPermission(authz, handler.csParties, "customer-settlement:view")...)
	authenticated.GET("/customer-settlement/prices", auth.WithPermission(authz, handler.csPrices, "customer-settlement:view")...)
	authenticated.POST("/customer-settlement/prices", auth.WithPermission(authz, handler.csCreatePrice, "customer-settlement:price")...)
	authenticated.PUT("/customer-settlement/prices", auth.WithPermission(authz, handler.csUpdatePrice, "customer-settlement:price")...)
	authenticated.GET("/customer-settlement/tickets", auth.WithPermission(authz, handler.csTickets, "customer-settlement:view")...)
	authenticated.GET("/customer-settlement/requests", auth.WithPermission(authz, handler.csRequests, "customer-settlement:view")...)
	authenticated.POST("/customer-settlement/requests", auth.WithPermission(authz, handler.csCreateRequest, "customer-settlement:request")...)
	authenticated.GET("/customer-settlement/requests/:id", auth.WithPermission(authz, handler.csRequest, "customer-settlement:view")...)
	authenticated.POST("/customer-settlement/requests/:id/withdraw", auth.WithPermission(authz, handler.csWithdraw, "customer-settlement:request")...)
	authenticated.POST("/customer-settlement/requests/:id/resubmit", auth.WithPermission(authz, handler.csResubmit, "customer-settlement:request")...)
	authenticated.POST("/customer-settlement/requests/:id/approve", auth.WithPermission(authz, handler.csApprove, "customer-settlement:approve")...)
	authenticated.POST("/customer-settlement/requests/:id/reject", auth.WithPermission(authz, handler.csReject, "customer-settlement:approve")...)
	authenticated.POST("/customer-settlement/requests/:id/pay", auth.WithPermission(authz, handler.csPay, "customer-settlement:cashier")...)
	authenticated.GET("/customer-settlement/rankings", auth.WithPermission(authz, handler.csRankings, "customer-settlement:view")...)
	authenticated.GET("/customer-settlement/ledger", auth.WithPermission(authz, handler.csLedger, "customer-settlement:view")...)
	authenticated.GET("/customer-settlement/ledger/export", auth.WithPermission(authz, handler.csLedgerExport, "customer-settlement:view")...)
	RegisterAnalyticsRoutes(authenticated, handler, authz...)
	RegisterDistillerGrainsRoutes(authenticated, handler, authz...)
	RegisterMaterialStatsRoutes(authenticated, handler, authz...)
	master := authenticated.Group("/weighbridge/master")
	master.GET("/categories", auth.WithEmployee(authz, handler.categories)...)
	master.POST("/categories", auth.WithPermission(authz, handler.saveCategory, "weighbridge:master")...)
	master.PUT("/categories/:code", auth.WithPermission(authz, handler.saveCategory, "weighbridge:master")...)
	master.GET("/materials", auth.WithEmployee(authz, handler.materials)...)
	master.POST("/materials", auth.WithPermission(authz, handler.saveMaterial, "weighbridge:materials")...)
	master.PUT("/materials/:code", auth.WithPermission(authz, handler.saveMaterial, "weighbridge:materials")...)
	master.GET("/parties", auth.WithEmployee(authz, handler.parties)...)
	master.POST("/parties", auth.WithPermission(authz, handler.saveParty, "weighbridge:parties")...)
	master.PUT("/parties/:code", auth.WithPermission(authz, handler.saveParty, "weighbridge:parties")...)
	master.GET("/temporary-parties", auth.WithPermission(authz, handler.temporaryParties, "weighbridge:parties")...)
	master.POST("/temporary-parties/:id/decision", auth.WithPermission(authz, handler.decideTemporaryParty, "weighbridge:parties")...)
	RegisterSyncV4ManagementRoutes(authenticated, handler, authz...)
}

// createSite godoc
// @Summary 创建厂区
// @Tags 厂云同步
// @Security BearerAuth
// @Param request body SiteInput true "厂区"
// @Success 200 {object} ApiEnvelope
// @Router /api/v1/weighbridge/sites [post]
func (h *Handler) createSite(c *gin.Context) {
	principal, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return
	}
	var input SiteInput
	if err := bindStrict(c, &input); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	meta, _ := platformhttp.RequestMetaFromContext(c.Request.Context())
	event := audit.Event{Action: "weighbridge.site.create", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: principal.UserID, RequestID: meta.RequestID, ClientIP: meta.ClientIP, UserAgent: meta.UserAgent, RequestMethod: c.Request.Method, RequestURL: c.Request.URL.Path}}
	result, err := h.service.CreateSite(c.Request.Context(), input, event)
	switch {
	case err == nil:
		platformhttp.OK(c, result)
	case errors.Is(err, ErrForbidden):
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, err.Error(), nil)
	case errors.Is(err, ErrInvalid):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
	case errors.Is(err, ErrConflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, err.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "厂区创建失败", nil)
	}
}

// master godoc
// @Summary 厂端读取完整基础资料
// @Tags 厂云同步
// @Description 以启用的厂区编码读取版本 2 一致性快照；编码不提供来源认证。
// @Param siteCode query string true "厂区编码"
// @Success 200 {object} MasterResponse
// @Failure 401 {object} ApiEnvelope
// @Router /api/v1/weighbridge/sync/master [get]
func (h *Handler) master(c *gin.Context) {
	snapshot, err := h.service.MasterSnapshot(c.Request.Context(), c.Query("siteCode"))
	if errors.Is(err, ErrUnauthorized) {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, err.Error(), nil)
		return
	}
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "同步失败", nil)
		return
	}
	platformhttp.OK(c, snapshot)
}

// change godoc
// @Summary 厂端上传过磅单变化
// @Tags 厂云同步
// @Description 兼容版本 2 和 3，按厂区编码归属，重开使用 previousSiteCode 和 previousTicketNo 定位原单；版本 3 携带净重调整并以其 finalNet 作为统计净重。
// @Param request body Change true "单据变化"
// @Success 200 {object} ChangeResponse
// @Failure 400 {object} ApiEnvelope
// @Failure 401 {object} ApiEnvelope
// @Failure 409 {object} ApiEnvelope
// @Router /api/v1/weighbridge/sync/changes [post]
func (h *Handler) change(c *gin.Context) {
	var input Change
	if err := bindStrict(c, &input); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	receipt, err := h.service.ApplyChange(c.Request.Context(), input)
	switch {
	case err == nil:
		platformhttp.OK(c, receipt)
	case errors.Is(err, ErrUnauthorized):
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, err.Error(), nil)
	case errors.Is(err, ErrInvalid):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
	case errors.Is(err, ErrConflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, err.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "同步失败", nil)
	}
}
