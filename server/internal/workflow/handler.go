package workflow

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

func (h *Handler) Register(router gin.IRouter) {
	g := router.Group("/workflow")
	g.GET("/flows", h.listFlows)
	g.POST("/flows", h.createFlow)
	g.PUT("/flows/:id", h.updateFlow)
	g.PATCH("/flows/:id/active", h.setFlowActive)

	g.GET("/tasks/pending", h.pendingTasks)
	g.GET("/tasks/done", h.doneTasks)
	g.POST("/tasks/:id/approve", h.approveTask)
	g.POST("/tasks/:id/reject", h.rejectTask)

	g.GET("/instances/:id", h.instanceDetail)
}

func (h *Handler) listFlows(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:workflow:config")
	if !ok {
		return
	}
	_ = principal
	page, pageSize := queryPage(c)
	res, err := h.service.ListFlows(c.Request.Context(), c.Query("bizType"), page, pageSize)
	writeOut(c, res, err)
}

func (h *Handler) createFlow(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:workflow:config")
	if !ok {
		return
	}
	var in FlowInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.CreateFlow(c.Request.Context(), principal.UserID, in)
	writeOut(c, res, err)
}

func (h *Handler) updateFlow(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:workflow:config")
	if !ok {
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var in FlowInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	res, err := h.service.UpdateFlow(c.Request.Context(), principal.UserID, id, in)
	writeOut(c, res, err)
}

func (h *Handler) setFlowActive(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:workflow:config")
	if !ok {
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var body struct {
		IsActive bool `json:"isActive"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.SetFlowActive(c.Request.Context(), principal.UserID, id, body.IsActive))
}

func (h *Handler) pendingTasks(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:approvals")
	if !ok {
		return
	}
	page, pageSize := queryPage(c)
	res, err := h.service.ListPendingTasks(c.Request.Context(), principal.UserID, page, pageSize)
	writeOut(c, res, err)
}

func (h *Handler) doneTasks(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:approvals")
	if !ok {
		return
	}
	page, pageSize := queryPage(c)
	res, err := h.service.ListDoneTasks(c.Request.Context(), principal.UserID, page, pageSize)
	writeOut(c, res, err)
}

type taskActionBody struct {
	Comment string `json:"comment"`
}

func (h *Handler) approveTask(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:approvals")
	if !ok {
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var body taskActionBody
	_ = c.ShouldBindJSON(&body)
	writeOut(c, nil, h.service.ApproveTask(c.Request.Context(), id, principal.UserID, body.Comment))
}

func (h *Handler) rejectTask(c *gin.Context) {
	principal, ok := h.requirePerm(c, "finance:approvals")
	if !ok {
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	var body taskActionBody
	if err := c.ShouldBindJSON(&body); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	writeOut(c, nil, h.service.RejectTask(c.Request.Context(), id, principal.UserID, body.Comment))
}

func (h *Handler) instanceDetail(c *gin.Context) {
	p, ok := h.requireLogin(c)
	if !ok {
		return
	}
	id, ok := parseID(c)
	if !ok {
		return
	}
	res, err := h.service.FindInstance(c.Request.Context(), id)
	if err != nil {
		writeOut(c, nil, err)
		return
	}
	allowed := res.ApplicantID == p.UserID
	if !allowed {
		for _, task := range res.Tasks {
			if task.AssigneeID == p.UserID {
				allowed = true
				break
			}
		}
	}
	if !allowed {
		ctx := c.Request.Context()
		hasScopeAll, permErr := h.service.HasPermission(ctx, p.UserID, "finance:scope:all")
		if permErr != nil {
			writeOut(c, nil, permErr)
			return
		}
		if hasScopeAll {
			allowed = true
		} else {
			hasFlowConfig, cfgErr := h.service.HasPermission(ctx, p.UserID, "finance:workflow:config")
			if cfgErr != nil {
				writeOut(c, nil, cfgErr)
				return
			}
			allowed = hasFlowConfig
		}
	}
	if !allowed {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该审批实例", nil)
		return
	}
	writeOut(c, res, nil)
}

func (h *Handler) requireLogin(c *gin.Context) (auth.Principal, bool) {
	p, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok || p.UserID <= 0 {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return auth.Principal{}, false
	}
	return p, true
}

func (h *Handler) requirePerm(c *gin.Context, permCode string) (auth.Principal, bool) {
	p, ok := h.requireLogin(c)
	if !ok {
		return auth.Principal{}, false
	}
	allowed, err := h.service.HasPermission(c.Request.Context(), p.UserID, permCode)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "权限检查失败", nil)
		return auth.Principal{}, false
	}
	if !allowed {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该资源", nil)
		return auth.Principal{}, false
	}
	return p, true
}

func parseID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "ID 不合法", nil)
		return 0, false
	}
	return id, true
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
	case errors.Is(err, ErrForbidden), errors.Is(err, ErrSelfApprove):
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, err.Error(), nil)
	case errors.Is(err, ErrInvalidState), errors.Is(err, ErrConflict):
		platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, err.Error(), nil)
	case errors.Is(err, ErrInvalid), errors.Is(err, ErrNoMatchedFlow), errors.Is(err, ErrNoDeptLeader), errors.Is(err, ErrNoApprovers):
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
	default:
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "系统错误", nil)
	}
}
