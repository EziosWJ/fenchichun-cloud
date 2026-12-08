package patrol

import (
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"fenchichun.local/server/internal/auth"
	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var (
	codePattern = regexp.MustCompile(`^NFC[0-9]{1,6}$`)
	uidPattern  = regexp.MustCompile(`^[0-9A-F]{8,64}$`)
	patrolZone  = time.FixedZone("Asia/Shanghai", 8*60*60)
)

type Handler struct{ repo *Repository }

func NewHandler(db *gorm.DB) *Handler { return &Handler{repo: NewRepository(db)} }

func (h *Handler) Register(router gin.IRouter) {
	group := router.Group("/patrol")
	group.GET("/points", h.listPoints)
	group.GET("/points/next-code", h.nextCode)
	group.POST("/points", h.createPoint)
	group.PATCH("/points/:id", h.updatePoint)
	group.PATCH("/points/:id/tag", h.replaceTag)
	group.DELETE("/points/:id", h.deletePoint)
	group.GET("/sites", h.sites)
	group.GET("/operators", h.operators)
	group.GET("/plans", h.listPlans)
	group.PATCH("/plans/:pointId", h.updatePlan)
	group.GET("/records", h.listRecords)
	group.POST("/records", h.punch)
}

func (h *Handler) listPoints(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	points, err := h.repo.ListPoints(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡更点失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"points": points})
}

func (h *Handler) nextCode(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	code, err := h.repo.NextPointCode(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "生成编号失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"code": code})
}

// sites godoc
// @Summary 巡更厂区列表
// @Description 返回启用中的厂区，供巡更点配置选择归属厂区。
// @Tags 巡更
// @Security BearerAuth
// @Success 200 {object} map[string][]Site
// @Router /api/v1/patrol/sites [get]
func (h *Handler) sites(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	sites, err := h.repo.Sites(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取厂区列表失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"sites": sites})
}

func (h *Handler) createPoint(c *gin.Context) {
	principal, ok := h.requireAdmin(c)
	if !ok {
		return
	}
	var in PointInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 100 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请填写巡更点名称（100字以内）", nil)
		return
	}
	uid, err := normalizeUID(in.TagUID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	in.TagUID = uid
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	if in.Code == "" {
		if in.Code, err = h.repo.NextPointCode(c.Request.Context()); err != nil {
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "生成编号失败", nil)
			return
		}
	}
	if !codePattern.MatchString(in.Code) {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "巡更点编号格式应为 NFC001", nil)
		return
	}
	if err := validateLocation(in.Latitude, in.Longitude, in.Accuracy, false); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	in.SiteCode = strings.TrimSpace(in.SiteCode)
	if in.SiteCode != "" {
		if _, err := h.repo.SiteExists(c.Request.Context(), in.SiteCode); err != nil {
			if errors.Is(err, ErrInvalidSite) {
				platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrInvalidSite.Error(), nil)
				return
			}
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验厂区失败", nil)
			return
		}
	}
	point, err := h.repo.CreatePoint(c.Request.Context(), in, principal.UserID)
	if err != nil {
		if errors.Is(err, ErrConflict) {
			platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "该编号或标签已被占用", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "保存巡更点失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"point": point})
}

func (h *Handler) updatePoint(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "巡更点编号无效", nil)
		return
	}
	var in PointUpdate
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" || utf8.RuneCountInString(name) > 100 {
			platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请填写巡更点名称（100字以内）", nil)
			return
		}
		in.Name = &name
	}
	if err := validateLocation(in.Latitude, in.Longitude, in.Accuracy, false); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	if in.SiteCode != nil {
		siteCode := strings.TrimSpace(*in.SiteCode)
		if siteCode != "" {
			if _, err := h.repo.SiteExists(c.Request.Context(), siteCode); err != nil {
				if errors.Is(err, ErrInvalidSite) {
					platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, ErrInvalidSite.Error(), nil)
					return
				}
				platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验厂区失败", nil)
				return
			}
		}
		in.SiteCode = &siteCode
	}
	point, err := h.repo.UpdatePoint(c.Request.Context(), id, in)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "巡更点不存在", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "更新巡更点失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"point": point})
}

func (h *Handler) replaceTag(c *gin.Context) {
	principal, ok := h.requireAdmin(c)
	if !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "巡更点编号无效", nil)
		return
	}
	var in TagReplaceInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	uid, err := normalizeUID(in.TagUID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	point, err := h.repo.ReplaceTag(c.Request.Context(), id, uid, principal.UserID)
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "巡更点不存在", nil)
		case errors.Is(err, ErrConflict):
			platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, "该标签已绑定其他巡更点", nil)
		default:
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "更换标签失败", nil)
		}
		return
	}
	platformhttp.OK(c, gin.H{"point": point})
}

func (h *Handler) deletePoint(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "巡更点编号无效", nil)
		return
	}
	if err := h.repo.DeletePoint(c.Request.Context(), id); err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "巡更点不存在", nil)
		case errors.Is(err, ErrHasRecords):
			platformhttp.WriteError(c, http.StatusConflict, http.StatusConflict, ErrHasRecords.Error(), nil)
		default:
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "删除巡更点失败", nil)
		}
		return
	}
	platformhttp.OK(c, nil)
}

func (h *Handler) operators(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	operators, err := h.repo.ListOperators(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡更人员失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"operators": operators})
}

func (h *Handler) listPlans(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	plans, err := h.repo.ListPlans(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取排班设置失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"plans": plans})
}

func (h *Handler) updatePlan(c *gin.Context) {
	principal, ok := h.requireAdmin(c)
	if !ok {
		return
	}
	pointID, err := parseID(c.Param("pointId"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "巡更点编号无效", nil)
		return
	}
	var in PlanUpdate
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if in.YellowHours <= 0 || in.RedHours <= 0 || in.RedHours <= in.YellowHours || in.RedHours > 2000 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "红色提醒小时数必须大于黄色提醒", nil)
		return
	}
	plan, err := h.repo.UpsertPlan(c.Request.Context(), pointID, in, principal.UserID)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "巡更点不存在", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "保存排班设置失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"plan": plan})
}

func (h *Handler) punch(c *gin.Context) {
	principal, ok := h.requirePunch(c)
	if !ok {
		return
	}
	var in PunchInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	uid, err := normalizeUID(in.TagUID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	if !codePattern.MatchString(in.Code) {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "标签编号无效", nil)
		return
	}
	in.ClientRequestID = strings.TrimSpace(in.ClientRequestID)
	if len(in.ClientRequestID) < 8 || len(in.ClientRequestID) > 64 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请求编号无效", nil)
		return
	}
	if err := validateLocation(in.Latitude, in.Longitude, in.Accuracy, true); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	ctx := c.Request.Context()
	point, err := h.repo.PointByCode(ctx, in.Code)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "该标签尚未绑定巡更点", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡更点失败", nil)
		return
	}
	if !point.Enabled {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "该巡更点已停用", nil)
		return
	}
	if point.TagUID != uid {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "标签与巡更点不匹配", nil)
		return
	}
	userName, err := h.repo.UserName(ctx, principal.UserID)
	if err != nil || userName == "" {
		userName = fmt.Sprintf("用户%d", principal.UserID)
	}
	now := time.Now()
	siteCode := ""
	if point.SiteCode != nil {
		siteCode = *point.SiteCode
	}
	record := Record{
		UserID: principal.UserID, UserName: userName,
		PointID: point.ID, PointCode: point.Code, PointName: point.Name,
		TagUID: point.TagUID, SiteCode: siteCode, SiteName: point.SiteName,
		DeviceTime: in.DeviceTime, ServerTime: now,
		Latitude: in.Latitude, Longitude: in.Longitude, Accuracy: in.Accuracy,
		ClientRequestID: in.ClientRequestID,
	}
	saved, created, err := h.repo.CreateRecord(ctx, record)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "保存打卡记录失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"record": saved, "created": created})
}

func (h *Handler) listRecords(c *gin.Context) {
	if _, ok := h.requireAdmin(c); !ok {
		return
	}
	query := RecordQuery{Page: 1, PageSize: 20}
	if value := c.Query("page"); value != "" {
		if parsed, err := parseID(value); err == nil {
			query.Page = int(parsed)
		}
	}
	if value := c.Query("pageSize"); value != "" {
		if parsed, err := parseID(value); err == nil {
			query.PageSize = int(parsed)
		}
	}
	if value := c.Query("pointId"); value != "" {
		if parsed, err := parseID(value); err == nil {
			query.PointID = parsed
		}
	}
	if value := c.Query("userId"); value != "" {
		if parsed, err := parseID(value); err == nil {
			query.UserID = parsed
		}
	}
	if value := c.Query("from"); value != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", value, patrolZone); err == nil {
			query.From = &parsed
		}
	}
	if value := c.Query("to"); value != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", value, patrolZone); err == nil {
			next := parsed.AddDate(0, 0, 1)
			query.To = &next
		}
	}
	records, total, err := h.repo.ListRecords(c.Request.Context(), query)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取打卡记录失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{
		"records": records, "total": total,
		"page": query.Page, "pageSize": query.PageSize,
		"hasMore": int64(query.Page*query.PageSize) < total,
	})
}

func (h *Handler) requireAdmin(c *gin.Context) (auth.Principal, bool) {
	principal, ok := h.principal(c)
	if !ok {
		return principal, false
	}
	for _, role := range []string{adminRoleCode, patrolAdminRoleCode} {
		allowed, err := h.repo.HasRole(c.Request.Context(), principal.UserID, role)
		if err != nil {
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验权限失败", nil)
			return principal, false
		}
		if allowed {
			return principal, true
		}
	}
	platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "需要巡更管理员权限", nil)
	return principal, false
}

func (h *Handler) requirePunch(c *gin.Context) (auth.Principal, bool) {
	principal, ok := h.principal(c)
	if !ok {
		return principal, false
	}
	for _, role := range []string{patrolRoleCode, patrolAdminRoleCode, adminRoleCode} {
		allowed, err := h.repo.HasRole(c.Request.Context(), principal.UserID, role)
		if err != nil {
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验权限失败", nil)
			return principal, false
		}
		if allowed {
			return principal, true
		}
	}
	platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "没有巡更打卡权限", nil)
	return principal, false
}

func (h *Handler) principal(c *gin.Context) (auth.Principal, bool) {
	principal, ok := auth.PrincipalFromContext(c.Request.Context())
	if !ok {
		platformhttp.WriteError(c, http.StatusUnauthorized, platformhttp.CodeUnauthorized, "未登录", nil)
		return principal, false
	}
	return principal, true
}

func normalizeUID(value string) (string, error) {
	uid := strings.ToUpper(strings.TrimSpace(value))
	uid = strings.NewReplacer(" ", "", ":", "", "-", "").Replace(uid)
	if !uidPattern.MatchString(uid) {
		return "", errors.New("无法读取标签 UID，请重新扫描")
	}
	return uid, nil
}

func validateLocation(latitude, longitude, accuracy *float64, required bool) error {
	if latitude == nil || longitude == nil {
		if required {
			return errors.New("请等待定位成功后再打卡")
		}
		if latitude != nil || longitude != nil {
			return errors.New("经纬度必须同时提供")
		}
		return nil
	}
	if *latitude < -90 || *latitude > 90 || *longitude < -180 || *longitude > 180 {
		return errors.New("定位坐标无效")
	}
	if accuracy != nil && *accuracy < 0 {
		return errors.New("定位精度无效")
	}
	return nil
}

func parseID(value string) (int64, error) {
	id, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil || id <= 0 {
		return 0, errors.New("invalid id")
	}
	return id, nil
}
