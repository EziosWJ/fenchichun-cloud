package patrol

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/filemgmt"
	platformhttp "fenchichun.local/server/internal/platform/http"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var (
	codePattern = regexp.MustCompile(`^NFC[0-9]{1,6}$`)
	uidPattern  = regexp.MustCompile(`^[0-9A-F]{8,64}$`)
	patrolZone  = time.FixedZone("Asia/Shanghai", 8*60*60)
)

type Handler struct {
	repo  *Repository
	files *filemgmt.Service
}

func NewHandler(db *gorm.DB) *Handler { return &Handler{repo: NewRepository(db)} }

// WithFileService injects the shared file management service for patrol photos.
func (h *Handler) WithFileService(files *filemgmt.Service) *Handler {
	h.files = files
	return h
}

func (h *Handler) Register(router gin.IRouter) {
	group := router.Group("/patrol")
	group.GET("/points", h.listPoints)
	group.GET("/points/next-code", h.nextCode)
	group.POST("/points", h.createPoint)
	group.PATCH("/points/:id", h.updatePoint)
	group.PATCH("/points/:id/tag", h.replaceTag)
	group.DELETE("/points/:id", h.deletePoint)
	group.GET("/sites", h.sites)
	group.GET("/dashboard", h.dashboard)
	group.GET("/my/records", h.myRecords)
	group.GET("/operators", h.operators)
	group.GET("/plans", h.listPlans)
	group.PATCH("/plans/:pointId", h.updatePlan)
	group.GET("/schedule-templates", h.listScheduleTemplates)
	group.POST("/schedule-templates", h.createScheduleTemplate)
	group.PATCH("/schedule-templates/:id", h.updateScheduleTemplate)
	group.DELETE("/schedule-templates/:id", h.deleteScheduleTemplate)
	group.POST("/schedule-templates/:id/bind-points", h.bindTemplatePoints)
	group.POST("/photos", h.uploadPhoto)
	group.GET("/photos/:fileId", h.getPhoto)
	group.GET("/records", h.listRecords)
	group.GET("/records/export", h.exportRecords)
	group.POST("/records", h.punch)
	group.GET("/stats/summary", h.statsSummary)
	group.GET("/stats/missed", h.statsMissed)
	group.GET("/routes/timeline", h.routeTimeline)
}

func (h *Handler) listPoints(c *gin.Context) {
	if _, ok := h.requirePermission(c, "无巡更点查询权限", "patrol:config", "patrol:dashboard", "patrol:records", "patrol:timeline"); !ok {
		return
	}
	points, err := h.repo.ListPoints(c.Request.Context(), c.Query("siteCode"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡更点失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"points": points})
}

func (h *Handler) nextCode(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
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
	if _, ok := h.requirePermission(c, "无巡更厂区访问权限", "patrol:dashboard", "patrol:config", "patrol:records", "patrol:timeline", "patrol:punch"); !ok {
		return
	}
	sites, err := h.repo.Sites(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取厂区列表失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"sites": sites})
}

func (h *Handler) dashboard(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更看板权限", "patrol:dashboard", "patrol:punch"); !ok {
		return
	}
	points, err := h.repo.ListDashboard(c.Request.Context(), c.Query("siteCode"), time.Now())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡更看板失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"points": points})
}

func (h *Handler) myRecords(c *gin.Context) {
	principal, ok := h.requirePermission(c, "没有巡更打卡权限", "patrol:punch")
	if !ok {
		return
	}
	query := parseRecordQuery(c)
	query.UserID = principal.UserID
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

func (h *Handler) createPoint(c *gin.Context) {
	principal, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config")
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
	if in.PhotoPolicy != "" && normalizePhotoPolicy(in.PhotoPolicy) == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "拍照策略无效", nil)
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
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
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
	if in.PhotoPolicy != nil && normalizePhotoPolicy(*in.PhotoPolicy) == "" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "拍照策略无效", nil)
		return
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
	principal, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config")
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
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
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
	if _, ok := h.requirePermission(c, "无巡更人员查询权限", "patrol:dashboard", "patrol:config", "patrol:records", "patrol:timeline"); !ok {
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
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
		return
	}
	plans, err := h.repo.ListPlans(c.Request.Context(), c.Query("siteCode"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取排班设置失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"plans": plans})
}

func (h *Handler) updatePlan(c *gin.Context) {
	principal, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config")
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
	principal, ok := h.requirePermission(c, "没有巡更打卡权限", "patrol:punch")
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
	if err := validateLocation(in.Latitude, in.Longitude, in.Accuracy, false); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	locationStatus := normalizeLocationStatus(in.LocationStatus, in.Latitude != nil && in.Longitude != nil)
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
	if point.PhotoPolicy == "required" && len(in.PhotoFileIDs) == 0 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "该巡更点要求拍照打卡", nil)
		return
	}
	remark := strings.TrimSpace(in.Remark)
	if utf8.RuneCountInString(remark) > 500 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "备注不能超过500字", nil)
		return
	}
	photoIDs := Int64List(in.PhotoFileIDs)
	if photoIDs == nil {
		photoIDs = Int64List{}
	}
	if len(photoIDs) > 0 {
		validPhotos, err := h.repo.ValidatePatrolPhotoIDs(ctx, photoIDs)
		if err != nil {
			platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验巡更照片失败", nil)
			return
		}
		if !validPhotos {
			platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "包含无效的巡更照片", nil)
			return
		}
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
		LocationStatus:  locationStatus,
		IsAbnormal:      in.IsAbnormal,
		Remark:          remark,
		PhotoFileIDs:    photoIDs,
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
	if _, ok := h.requirePermission(c, "需要巡更记录权限", "patrol:records", "patrol:dashboard"); !ok {
		return
	}
	query := parseRecordQuery(c)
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

func parseRecordQuery(c *gin.Context) RecordQuery {
	query := RecordQuery{
		Page:     1,
		PageSize: 20,
		SiteCode: strings.TrimSpace(c.Query("siteCode")),
	}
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
	if value := strings.TrimSpace(c.Query("isAbnormal")); value != "" {
		b := value == "true" || value == "1"
		query.IsAbnormal = &b
	}
	return query
}

func (h *Handler) requirePermission(c *gin.Context, forbiddenMsg string, perms ...string) (auth.Principal, bool) {
	principal, ok := h.principal(c)
	if !ok {
		return principal, false
	}
	allowed, err := h.repo.HasAnyPermission(c.Request.Context(), principal.UserID, perms...)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验权限失败", nil)
		return principal, false
	}
	if !allowed {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, forbiddenMsg, nil)
		return principal, false
	}
	return principal, true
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

func normalizeLocationStatus(raw string, hasCoords bool) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "ok":
		if hasCoords {
			return "ok"
		}
		return "unavailable"
	case "cached":
		if hasCoords {
			return "cached"
		}
		return "unavailable"
	case "unavailable":
		return "unavailable"
	default:
		if hasCoords {
			return "ok"
		}
		return "unavailable"
	}
}

func (h *Handler) uploadPhoto(c *gin.Context) {
	principal, ok := h.requirePermission(c, "没有巡更打卡权限", "patrol:punch")
	if !ok {
		return
	}
	if h.files == nil {
		platformhttp.WriteError(c, http.StatusServiceUnavailable, platformhttp.CodeInternalError, "文件服务未配置", nil)
		return
	}
	const maxPhotoBytes = 2 * 1024 * 1024
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPhotoBytes+128*1024)
	header, err := c.FormFile("file")
	if err != nil || header == nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请选择要上传的照片（不超过 2MB）", nil)
		return
	}
	if header.Size <= 0 || header.Size > maxPhotoBytes {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "单张照片大小不能超过 2MB", nil)
		return
	}
	src, openErr := header.Open()
	if openErr != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "无法读取照片内容", nil)
		return
	}
	headBuf := make([]byte, 512)
	n, _ := io.ReadFull(src, headBuf)
	_ = src.Close()
	detectedMime := http.DetectContentType(headBuf[:n])
	if detectedMime != "image/jpeg" && detectedMime != "image/png" {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "仅支持 JPEG 或 PNG 格式照片", nil)
		return
	}
	meta := filemgmt.AuditMetadata{
		ActorID:       principal.UserID,
		ClientIP:      c.ClientIP(),
		UserAgent:     c.Request.UserAgent(),
		RequestMethod: c.Request.Method,
		RequestURL:    c.Request.RequestURI,
	}
	uploaded, err := h.files.Upload(c.Request.Context(), meta, header, "patrol", "巡更打卡照片")
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	platformhttp.OK(c, gin.H{
		"fileId": uploaded.ID,
		"url":    fmt.Sprintf("/api/v1/patrol/photos/%d", uploaded.ID),
	})
}

func (h *Handler) getPhoto(c *gin.Context) {
	principal, ok := h.requirePermission(c, "无权查看巡更照片", "patrol:punch", "patrol:dashboard", "patrol:records", "patrol:timeline")
	if !ok {
		return
	}
	if h.files == nil {
		platformhttp.WriteError(c, http.StatusServiceUnavailable, platformhttp.CodeInternalError, "文件服务未配置", nil)
		return
	}
	fileID, err := parseID(c.Param("fileId"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "照片编号无效", nil)
		return
	}
	res, err := h.files.Open(c.Request.Context(), fileID, false)
	if err != nil {
		platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "照片不存在", nil)
		return
	}
	defer func() { _ = res.Reader.Close() }()
	if res.File.BusinessModule != "patrol" || res.File.Status != filemgmt.StatusEnabled {
		platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该照片", nil)
		return
	}
	canViewAll, accessErr := h.repo.HasAnyPermission(c.Request.Context(), principal.UserID, "patrol:dashboard", "patrol:records", "patrol:timeline")
	if accessErr != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "校验权限失败", nil)
		return
	}
	if !canViewAll {
		allowed, accessErr := h.repo.CanAccessPatrolPhoto(c.Request.Context(), principal.UserID, fileID)
		if accessErr != nil || !allowed {
			platformhttp.WriteError(c, http.StatusForbidden, platformhttp.CodeForbidden, "无权访问该照片", nil)
			return
		}
	}
	contentType := res.File.MimeType
	if contentType == "" {
		contentType = "image/jpeg"
	}
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "private, max-age=300")
	c.Status(http.StatusOK)
	_, _ = io.Copy(c.Writer, res.Reader)
}

func (h *Handler) listScheduleTemplates(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
		return
	}
	templates, err := h.repo.ListScheduleTemplates(c.Request.Context())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取排班模板失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"templates": templates})
}

func validateScheduleTemplateInput(in *ScheduleTemplateInput) error {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 80 {
		return errors.New("请填写模板名称（80字以内）")
	}
	in.Mode = strings.ToLower(strings.TrimSpace(in.Mode))
	if in.Mode != "interval" && in.Mode != "windows" {
		return errors.New("模板模式只能为 interval 或 windows")
	}
	if in.Weekdays <= 0 || in.Weekdays > 127 {
		return errors.New("生效星期设置无效")
	}
	if in.YellowLeadMinutes < 0 || in.YellowLeadMinutes > 180 {
		return errors.New("提前提醒分钟数无效")
	}
	if in.Mode == "interval" {
		if in.YellowMinutes <= 0 || in.RedMinutes <= in.YellowMinutes {
			return errors.New("红色提醒时间必须大于黄色提醒时间")
		}
	} else {
		if in.YellowMinutes <= 0 {
			in.YellowMinutes = 120
		}
		if in.RedMinutes <= in.YellowMinutes {
			in.RedMinutes = 240
		}
		if len(in.Windows) == 0 {
			return errors.New("时段窗口模式至少需要一个巡检窗口")
		}
		for i := range in.Windows {
			in.Windows[i].Name = strings.TrimSpace(in.Windows[i].Name)
			if in.Windows[i].Name == "" || utf8.RuneCountInString(in.Windows[i].Name) > 60 {
				return errors.New("巡检窗口名称不能为空且不超过60字")
			}
			if in.Windows[i].StartMinute < 0 || in.Windows[i].StartMinute > 1439 ||
				in.Windows[i].EndMinute < 0 || in.Windows[i].EndMinute > 1439 ||
				in.Windows[i].StartMinute == in.Windows[i].EndMinute {
				return errors.New("巡检窗口时间范围无效")
			}
		}
	}
	return nil
}

func (h *Handler) createScheduleTemplate(c *gin.Context) {
	principal, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config")
	if !ok {
		return
	}
	var in ScheduleTemplateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if err := validateScheduleTemplateInput(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	tpl, err := h.repo.CreateScheduleTemplate(c.Request.Context(), in, principal.UserID)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "创建排班模板失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"template": tpl})
}

func (h *Handler) updateScheduleTemplate(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "模板编号无效", nil)
		return
	}
	var in ScheduleTemplateInput
	if err := c.ShouldBindJSON(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "参数错误", nil)
		return
	}
	if err := validateScheduleTemplateInput(&in); err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, err.Error(), nil)
		return
	}
	tpl, err := h.repo.UpdateScheduleTemplate(c.Request.Context(), id, in)
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "排班模板不存在", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "更新排班模板失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"template": tpl})
}

func (h *Handler) deleteScheduleTemplate(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config"); !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "模板编号无效", nil)
		return
	}
	if err := h.repo.DeleteScheduleTemplate(c.Request.Context(), id); err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "排班模板不存在", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "删除排班模板失败", nil)
		return
	}
	platformhttp.OK(c, nil)
}

func (h *Handler) bindTemplatePoints(c *gin.Context) {
	principal, ok := h.requirePermission(c, "需要巡更配置权限", "patrol:config")
	if !ok {
		return
	}
	id, err := parseID(c.Param("id"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "模板编号无效", nil)
		return
	}
	var in BindPointsInput
	if err := c.ShouldBindJSON(&in); err != nil || len(in.PointIDs) == 0 {
		platformhttp.WriteError(c, http.StatusBadRequest, platformhttp.CodeBadRequest, "请选择要绑定的巡更点", nil)
		return
	}
	required := true
	if in.Required != nil {
		required = *in.Required
	}
	if err := h.repo.BindTemplatePoints(c.Request.Context(), id, in.PointIDs, required, principal.UserID); err != nil {
		if errors.Is(err, ErrNotFound) {
			platformhttp.WriteError(c, http.StatusNotFound, platformhttp.CodeNotFound, "排班模板不存在", nil)
			return
		}
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "批量绑定点位失败", nil)
		return
	}
	platformhttp.OK(c, nil)
}

func parseDateRange(c *gin.Context) (time.Time, time.Time) {
	now := time.Now().In(patrolZone)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, patrolZone)
	fromDay := today.AddDate(0, 0, -6)
	toDay := today
	if v := strings.TrimSpace(c.Query("from")); v != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", v, patrolZone); err == nil {
			fromDay = parsed
		}
	}
	if v := strings.TrimSpace(c.Query("to")); v != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", v, patrolZone); err == nil {
			toDay = parsed
		}
	}
	if toDay.Before(fromDay) {
		toDay = fromDay
	}
	return fromDay, toDay
}

func (h *Handler) statsSummary(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更记录权限", "patrol:records", "patrol:dashboard"); !ok {
		return
	}
	fromDay, toDay := parseDateRange(c)
	summary, _, err := h.repo.StatsAndMissed(c.Request.Context(), fromDay, toDay, c.Query("siteCode"), time.Now())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "统计巡更数据失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"summary": summary})
}

func (h *Handler) statsMissed(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更记录权限", "patrol:records"); !ok {
		return
	}
	fromDay, toDay := parseDateRange(c)
	_, missed, err := h.repo.StatsAndMissed(c.Request.Context(), fromDay, toDay, c.Query("siteCode"), time.Now())
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "查询漏检明细失败", nil)
		return
	}
	page, pageSize := 1, 20
	if v, err := parseID(c.Query("page")); err == nil && v > 0 && v <= 10000 {
		page = int(v)
	}
	if v, err := parseID(c.Query("pageSize")); err == nil && v > 0 && v <= 100 {
		pageSize = int(v)
	}
	if missed == nil {
		missed = []MissedItem{}
	}
	total := int64(len(missed))
	start := (page - 1) * pageSize
	if start > len(missed) {
		start = len(missed)
	}
	end := start + pageSize
	if end > len(missed) {
		end = len(missed)
	}
	items := missed[start:end]
	if items == nil {
		items = []MissedItem{}
	}
	platformhttp.OK(c, gin.H{
		"items":    items,
		"total":    total,
		"page":     page,
		"pageSize": pageSize,
		"hasMore":  int64(end) < total,
	})
}

func (h *Handler) exportRecords(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡更记录权限", "patrol:records"); !ok {
		return
	}
	query := parseRecordQuery(c)
	records, err := h.repo.ListRecordsForExport(c.Request.Context(), query)
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "导出巡更记录失败", nil)
		return
	}
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Header("Content-Disposition", `attachment; filename="patrol-records.csv"`)
	_, _ = c.Writer.Write([]byte("\xEF\xBB\xBF"))
	writer := csv.NewWriter(c.Writer)
	_ = writer.Write([]string{"打卡时间", "厂区", "点位名称", "点位编号", "巡更员", "定位状态", "经度", "纬度", "是否异常", "异常备注"})
	for _, rec := range records {
		lng, lat := "", ""
		if rec.Longitude != nil && rec.Latitude != nil {
			lng = fmt.Sprintf("%.6f", *rec.Longitude)
			lat = fmt.Sprintf("%.6f", *rec.Latitude)
		}
		abnormalText := "正常"
		if rec.IsAbnormal {
			abnormalText = "异常"
		}
		_ = writer.Write([]string{
			rec.ServerTime.In(patrolZone).Format("2006-01-02 15:04:05"),
			sanitizeCSVCell(rec.SiteName),
			sanitizeCSVCell(rec.PointName),
			sanitizeCSVCell(rec.PointCode),
			sanitizeCSVCell(rec.UserName),
			sanitizeCSVCell(rec.LocationStatus),
			lng,
			lat,
			abnormalText,
			sanitizeCSVCell(rec.Remark),
		})
	}
	writer.Flush()
}

func sanitizeCSVCell(value string) string {
	if value == "" {
		return ""
	}
	trimmed := strings.TrimLeft(value, " \t\r\n")
	if strings.HasPrefix(value, "=") ||
		strings.HasPrefix(value, "+") ||
		strings.HasPrefix(value, "-") ||
		strings.HasPrefix(value, "@") ||
		strings.HasPrefix(value, "\t") ||
		strings.HasPrefix(value, "\r") ||
		strings.HasPrefix(trimmed, "=") ||
		strings.HasPrefix(trimmed, "+") ||
		strings.HasPrefix(trimmed, "-") ||
		strings.HasPrefix(trimmed, "@") {
		return "'" + value
	}
	return value
}

func (h *Handler) routeTimeline(c *gin.Context) {
	if _, ok := h.requirePermission(c, "需要巡检路线权限", "patrol:timeline"); !ok {
		return
	}
	now := time.Now().In(patrolZone)
	dayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, patrolZone)
	if v := strings.TrimSpace(c.Query("date")); v != "" {
		if parsed, err := time.ParseInLocation("2006-01-02", v, patrolZone); err == nil {
			dayStart = parsed
		}
	}
	var userID int64
	if v := strings.TrimSpace(c.Query("userId")); v != "" {
		if parsed, err := parseID(v); err == nil {
			userID = parsed
		}
	}
	nodes, err := h.repo.RouteTimeline(c.Request.Context(), dayStart, userID, c.Query("siteCode"))
	if err != nil {
		platformhttp.WriteError(c, http.StatusInternalServerError, platformhttp.CodeInternalError, "读取巡检路线失败", nil)
		return
	}
	platformhttp.OK(c, gin.H{"nodes": nodes, "date": dayStart.Format("2006-01-02")})
}
