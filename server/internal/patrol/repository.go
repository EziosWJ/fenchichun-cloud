package patrol

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"fenchichun.local/server/internal/auth"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	// ErrConflict means the point code or tag UID is already in use.
	ErrConflict = errors.New("编号或标签已被占用")
	// ErrNotFound means the patrol point or template no longer exists.
	ErrNotFound = errors.New("巡更点不存在")
	// ErrHasRecords blocks deleting a point that already has punch history.
	ErrHasRecords = errors.New("该巡更点已有打卡记录，只能停用")
	// ErrInvalidSite means the selected plant area is missing or disabled.
	ErrInvalidSite = errors.New("厂区不存在或已停用")
)

const (
	adminRoleCode = "ADMIN"
)

type Repository struct{ db *gorm.DB }

func NewRepository(db *gorm.DB) *Repository { return &Repository{db: db} }

func (r *Repository) HasAnyPermission(ctx context.Context, userID int64, permCodes ...string) (bool, error) {
	if len(permCodes) == 0 || userID <= 0 {
		return false, nil
	}
	identity, err := auth.ResolveAppIdentity(r.db.WithContext(ctx), userID)
	if err != nil {
		return false, err
	}
	if identity.Kind != "employee" {
		return false, nil
	}
	var count int64
	err = r.db.WithContext(ctx).Table("sys_user u").
		Joins("JOIN sys_user_role ur ON ur.user_id = u.id").
		Joins("JOIN sys_role r ON r.id = ur.role_id AND r.status = 1 AND r.deleted = 0").
		Joins("LEFT JOIN sys_role_menu rm ON rm.role_id = r.id").
		Joins("LEFT JOIN sys_menu m ON m.id = rm.menu_id AND m.status = 1 AND m.deleted = 0").
		Where(`u.id = ? AND u.status = 1 AND u.deleted = 0
			AND NOT EXISTS (SELECT 1 FROM sys_user_role cr JOIN sys_role crr ON crr.id = cr.role_id WHERE cr.user_id = u.id AND crr.role_code = 'DG_CUSTOMER')
			AND NOT EXISTS (SELECT 1 FROM dg_customer dc WHERE dc.user_id = u.id)
			AND (r.role_code = ? OR m.permission_code IN ?)`, userID, adminRoleCode, permCodes).
		Count(&count).Error
	return count > 0, err
}

func (r *Repository) UserName(ctx context.Context, userID int64) (string, error) {
	var name string
	err := r.db.WithContext(ctx).Table("sys_user").
		Select("COALESCE(NULLIF(nickname, ''), username)").
		Where("id = ?", userID).Scan(&name).Error
	return name, err
}

func (r *Repository) ListPoints(ctx context.Context, siteCode string) ([]Point, error) {
	rows := make([]Point, 0)
	query := r.db.WithContext(ctx).Table("patrol_point p").
		Select(`p.*, COALESCE(s.name, '') AS site_name,
			(SELECT COUNT(*) FROM patrol_record r WHERE r.point_id = p.id) AS record_count`).
		Joins("LEFT JOIN wb_cloud_site s ON s.code = p.site_code")
	if trimmed := strings.TrimSpace(siteCode); trimmed != "" {
		query = query.Where("p.site_code = ?", trimmed)
	}
	err := query.Order("p.code ASC").Scan(&rows).Error
	return rows, err
}

// Sites lists enabled plant areas from the shared weighbridge dictionary.
func (r *Repository) Sites(ctx context.Context) ([]Site, error) {
	rows := make([]Site, 0)
	err := r.db.WithContext(ctx).Table("wb_cloud_site").
		Select("code, name").
		Where("enabled = TRUE").
		Order("code ASC").Scan(&rows).Error
	return rows, err
}

// SiteExists checks that a plant area is enabled and returns its display name.
func (r *Repository) SiteExists(ctx context.Context, code string) (string, error) {
	var name string
	if err := r.db.WithContext(ctx).Table("wb_cloud_site").
		Select("name").
		Where("code = ? AND enabled = TRUE", code).
		Scan(&name).Error; err != nil {
		return "", err
	}
	if name == "" {
		return "", ErrInvalidSite
	}
	return name, nil
}

// NextPointCode continues the NFC### sequence shared by every local admin.
func (r *Repository) NextPointCode(ctx context.Context) (string, error) {
	var current int64
	err := r.db.WithContext(ctx).Raw(`SELECT COALESCE(MAX(regexp_replace(code, '[^0-9]', '', 'g')::bigint), 0)
		FROM patrol_point WHERE code ~ '^NFC[0-9]+$'`).Scan(&current).Error
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("NFC%03d", current+1), nil
}

func (r *Repository) CreatePoint(ctx context.Context, in PointInput, actor int64) (Point, error) {
	policy := normalizePhotoPolicy(in.PhotoPolicy)
	if policy == "" {
		policy = "none"
	}
	point := Point{
		Code: in.Code, Name: in.Name, TagUID: in.TagUID,
		PhotoPolicy: policy,
		Latitude:    in.Latitude, Longitude: in.Longitude, Accuracy: in.Accuracy,
		Enabled: true, CreatedBy: actor,
	}
	if siteCode := strings.TrimSpace(in.SiteCode); siteCode != "" {
		point.SiteCode = &siteCode
	}
	if err := r.db.WithContext(ctx).Create(&point).Error; err != nil {
		if strings.Contains(err.Error(), "duplicate key") {
			return Point{}, ErrConflict
		}
		return Point{}, err
	}
	return r.PointByID(ctx, point.ID)
}

func (r *Repository) PointByID(ctx context.Context, id int64) (Point, error) {
	var point Point
	err := r.db.WithContext(ctx).Table("patrol_point p").
		Select("p.*, COALESCE(s.name, '') AS site_name").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = p.site_code").
		Where("p.id = ?", id).Take(&point).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return Point{}, ErrNotFound
	}
	return point, err
}

func (r *Repository) PointByCode(ctx context.Context, code string) (Point, error) {
	var point Point
	err := r.db.WithContext(ctx).Table("patrol_point p").
		Select("p.*, COALESCE(s.name, '') AS site_name").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = p.site_code").
		Where("p.code = ?", code).Take(&point).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return Point{}, ErrNotFound
	}
	return point, err
}

func (r *Repository) UpdatePoint(ctx context.Context, id int64, in PointUpdate) (Point, error) {
	updates := map[string]any{"updated_at": time.Now()}
	if in.Name != nil {
		updates["name"] = *in.Name
	}
	if in.Enabled != nil {
		updates["enabled"] = *in.Enabled
	}
	if in.SiteCode != nil {
		siteCode := strings.TrimSpace(*in.SiteCode)
		if siteCode == "" {
			updates["site_code"] = nil
		} else {
			updates["site_code"] = siteCode
		}
	}
	if in.PhotoPolicy != nil {
		if policy := normalizePhotoPolicy(*in.PhotoPolicy); policy != "" {
			updates["photo_policy"] = policy
		}
	}
	if in.Latitude != nil {
		updates["latitude"] = *in.Latitude
	}
	if in.Longitude != nil {
		updates["longitude"] = *in.Longitude
	}
	if in.Accuracy != nil {
		updates["accuracy"] = *in.Accuracy
	}
	result := r.db.WithContext(ctx).Model(&Point{}).Where("id = ?", id).Updates(updates)
	if result.Error != nil {
		return Point{}, result.Error
	}
	if result.RowsAffected == 0 {
		return Point{}, ErrNotFound
	}
	return r.PointByID(ctx, id)
}

// CreateRecord writes a punch-in once per (user, clientRequestID). Repeated
// submissions after a network retry return the first record.
func (r *Repository) CreateRecord(ctx context.Context, record Record) (Record, bool, error) {
	if record.PhotoFileIDs == nil {
		record.PhotoFileIDs = Int64List{}
	}
	result := r.db.WithContext(ctx).Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}, {Name: "client_request_id"}},
		DoNothing: true,
	}).Create(&record)
	if result.Error != nil {
		return Record{}, false, result.Error
	}
	if result.RowsAffected > 0 {
		return record, true, nil
	}
	err := r.db.WithContext(ctx).
		Where("user_id = ? AND client_request_id = ?", record.UserID, record.ClientRequestID).
		Take(&record).Error
	return record, false, err
}

func (r *Repository) applyRecordFilters(base *gorm.DB, q RecordQuery) *gorm.DB {
	if q.From != nil {
		base = base.Where("server_time >= ?", *q.From)
	}
	if q.To != nil {
		base = base.Where("server_time < ?", *q.To)
	}
	if q.PointID > 0 {
		base = base.Where("point_id = ?", q.PointID)
	}
	if q.UserID > 0 {
		base = base.Where("user_id = ?", q.UserID)
	}
	if trimmed := strings.TrimSpace(q.SiteCode); trimmed != "" {
		base = base.Where("site_code = ?", trimmed)
	}
	if q.IsAbnormal != nil {
		base = base.Where("is_abnormal = ?", *q.IsAbnormal)
	}
	return base
}

func (r *Repository) ListRecords(ctx context.Context, q RecordQuery) ([]Record, int64, error) {
	page := q.Page
	if page <= 0 {
		page = 1
	}
	pageSize := q.PageSize
	if pageSize <= 0 || pageSize > 100 {
		pageSize = 20
	}
	base := r.applyRecordFilters(r.db.WithContext(ctx).Model(&Record{}), q)
	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]Record, 0)
	err := base.Order("server_time DESC, id DESC").
		Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error
	return rows, total, err
}

func (r *Repository) ListRecordsForExport(ctx context.Context, q RecordQuery) ([]Record, error) {
	base := r.applyRecordFilters(r.db.WithContext(ctx).Model(&Record{}), q)
	rows := make([]Record, 0)
	err := base.Order("server_time DESC, id DESC").Limit(5000).Find(&rows).Error
	return rows, err
}

func (r *Repository) ListOperators(ctx context.Context) ([]Operator, error) {
	rows := make([]Operator, 0)
	err := r.db.WithContext(ctx).Table("sys_user u").
		Select("DISTINCT u.id, COALESCE(NULLIF(u.nickname, ''), u.username) AS name").
		Joins("JOIN sys_user_role ur ON ur.user_id = u.id").
		Joins("JOIN sys_role r ON r.id = ur.role_id AND r.deleted = 0 AND r.status = 1").
		Joins("LEFT JOIN sys_role_menu rm ON rm.role_id = r.id").
		Joins("LEFT JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1").
		Where(`u.deleted = 0 AND u.status = 1
			AND NOT EXISTS (SELECT 1 FROM sys_user_role cr JOIN sys_role crr ON crr.id = cr.role_id WHERE cr.user_id = u.id AND crr.role_code = 'DG_CUSTOMER')
			AND NOT EXISTS (SELECT 1 FROM dg_customer dc WHERE dc.user_id = u.id)
			AND (r.role_code = ? OR m.permission_code IN ?)`, adminRoleCode, []string{"patrol:punch", "patrol:records"}).
		Order("name ASC").Scan(&rows).Error
	return rows, err
}

const planSelect = `SELECT p.id AS point_id, p.code, p.name,
	COALESCE(p.site_code, '') AS site_code, COALESCE(s.name, '') AS site_name,
	p.enabled AS point_enabled,
	COALESCE(pl.required, FALSE) AS required,
	COALESCE(pl.yellow_minutes, 120) AS yellow_minutes,
	COALESCE(pl.red_minutes, 240) AS red_minutes,
	pl.template_id,
	COALESCE(tpl.name, '') AS template_name,
	COALESCE(tpl.mode, 'interval') AS mode,
	COALESCE(pl.started_at, p.created_at) AS started_at,
	(SELECT MAX(r.server_time) FROM patrol_record r WHERE r.point_id = p.id) AS last_punch_at
	FROM patrol_point p LEFT JOIN patrol_plan pl ON pl.point_id = p.id
	LEFT JOIN patrol_schedule_template tpl ON tpl.id = pl.template_id
	LEFT JOIN wb_cloud_site s ON s.code = p.site_code`

func (r *Repository) loadTemplateMap(ctx context.Context) (map[int64]ScheduleTemplate, error) {
	templates, err := r.ListScheduleTemplates(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[int64]ScheduleTemplate, len(templates))
	for _, tpl := range templates {
		out[tpl.ID] = tpl
	}
	return out, nil
}

func (r *Repository) loadRecentRecordsByPoint(ctx context.Context, since time.Time) (map[int64][]time.Time, error) {
	var rows []struct {
		PointID    int64
		ServerTime time.Time
	}
	if err := r.db.WithContext(ctx).Table("patrol_record").
		Select("point_id, server_time").
		Where("server_time >= ?", since).
		Order("server_time ASC").
		Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[int64][]time.Time)
	for _, row := range rows {
		out[row.PointID] = append(out[row.PointID], row.ServerTime.In(patrolZone))
	}
	return out, nil
}

func (r *Repository) ListPlans(ctx context.Context, siteCode string) ([]Plan, error) {
	rows := make([]Plan, 0)
	query := planSelect
	args := make([]any, 0, 1)
	if trimmed := strings.TrimSpace(siteCode); trimmed != "" {
		query += " WHERE p.site_code = ?"
		args = append(args, trimmed)
	}
	query += " ORDER BY p.code ASC"
	if err := r.db.WithContext(ctx).Raw(query, args...).Scan(&rows).Error; err != nil {
		return nil, err
	}
	tplMap, err := r.loadTemplateMap(ctx)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	recentRecs, err := r.loadRecentRecordsByPoint(ctx, now.In(patrolZone).AddDate(0, 0, -8))
	if err != nil {
		return nil, err
	}
	for index := range rows {
		applyPlanWithTemplate(&rows[index], now, tplMap, recentRecs[rows[index].PointID])
	}
	return rows, nil
}

func (r *Repository) PlanByPointID(ctx context.Context, pointID int64) (Plan, error) {
	rows := make([]Plan, 0)
	if err := r.db.WithContext(ctx).Raw(planSelect+" WHERE p.id = ?", pointID).Scan(&rows).Error; err != nil {
		return Plan{}, err
	}
	if len(rows) == 0 {
		return Plan{}, ErrNotFound
	}
	tplMap, err := r.loadTemplateMap(ctx)
	if err != nil {
		return Plan{}, err
	}
	now := time.Now()
	recentRecs, err := r.loadRecentRecordsByPoint(ctx, now.In(patrolZone).AddDate(0, 0, -8))
	if err != nil {
		return Plan{}, err
	}
	applyPlanWithTemplate(&rows[0], now, tplMap, recentRecs[rows[0].PointID])
	return rows[0], nil
}

// ListDashboard returns enabled patrol points with reminder status and today's punch count.
func (r *Repository) ListDashboard(ctx context.Context, siteCode string, now time.Time) ([]DashboardPoint, error) {
	localNow := now.In(patrolZone)
	todayStart := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, patrolZone)
	tomorrowStart := todayStart.AddDate(0, 0, 1)

	query := `SELECT p.id AS point_id, p.code, p.name,
		COALESCE(p.site_code, '') AS site_code, COALESCE(s.name, '') AS site_name,
		COALESCE(p.photo_policy, 'none') AS photo_policy,
		COALESCE(pl.required, FALSE) AS required,
		COALESCE(pl.yellow_minutes, 120) AS yellow_minutes,
		COALESCE(pl.red_minutes, 240) AS red_minutes,
		pl.template_id,
		COALESCE(tpl.name, '') AS template_name,
		COALESCE(tpl.mode, 'interval') AS mode,
		COALESCE(pl.started_at, p.created_at) AS started_at,
		(SELECT MAX(r.server_time) FROM patrol_record r WHERE r.point_id = p.id) AS last_punch_at,
		(SELECT COUNT(*) FROM patrol_record r WHERE r.point_id = p.id AND r.server_time >= ? AND r.server_time < ?) AS today_count
		FROM patrol_point p LEFT JOIN patrol_plan pl ON pl.point_id = p.id
		LEFT JOIN patrol_schedule_template tpl ON tpl.id = pl.template_id
		LEFT JOIN wb_cloud_site s ON s.code = p.site_code
		WHERE p.enabled = TRUE`
	args := []any{todayStart, tomorrowStart}
	if trimmed := strings.TrimSpace(siteCode); trimmed != "" {
		query += " AND p.site_code = ?"
		args = append(args, trimmed)
	}
	query += " ORDER BY p.code ASC"

	rows := make([]DashboardPoint, 0)
	if err := r.db.WithContext(ctx).Raw(query, args...).Scan(&rows).Error; err != nil {
		return nil, err
	}
	tplMap, err := r.loadTemplateMap(ctx)
	if err != nil {
		return nil, err
	}
	recentRecs, err := r.loadRecentRecordsByPoint(ctx, todayStart.AddDate(0, 0, -8))
	if err != nil {
		return nil, err
	}
	for index := range rows {
		item := &rows[index]
		item.PunchedToday = item.TodayCount > 0
		plan := Plan{
			PointID:       item.PointID,
			PointEnabled:  true,
			Required:      item.Required,
			YellowMinutes: item.YellowMinutes,
			RedMinutes:    item.RedMinutes,
			TemplateID:    item.TemplateID,
			TemplateName:  item.TemplateName,
			Mode:          item.Mode,
			StartedAt:     item.StartedAt,
			LastPunchAt:   item.LastPunchAt,
		}
		applyPlanWithTemplate(&plan, now, tplMap, recentRecs[item.PointID])
		item.Status = plan.Status
		item.ElapsedMinutes = plan.ElapsedMinutes
		item.YellowHours = plan.YellowHours
		item.RedHours = plan.RedHours
		item.YellowMinutes = plan.YellowMinutes
		item.RedMinutes = plan.RedMinutes
		item.YellowLeadMinutes = plan.YellowLeadMinutes
		item.Mode = plan.Mode
		item.WindowStatuses = plan.WindowStatuses
	}
	return rows, nil
}

// UpsertPlan saves the reminder thresholds and optional schedule template.
func (r *Repository) UpsertPlan(ctx context.Context, pointID int64, in PlanUpdate, actor int64) (Plan, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var pointCount int64
		if err := tx.Model(&Point{}).Where("id = ?", pointID).Count(&pointCount).Error; err != nil {
			return err
		}
		if pointCount == 0 {
			return ErrNotFound
		}
		if in.TemplateID.Set && in.TemplateID.Value != nil && *in.TemplateID.Value > 0 {
			var tplCount int64
			if err := tx.Model(&ScheduleTemplate{}).Where("id = ?", *in.TemplateID.Value).Count(&tplCount).Error; err != nil {
				return err
			}
			if tplCount == 0 {
				return ErrNotFound
			}
		}
		now := time.Now()
		var existing struct {
			Required   bool
			StartedAt  time.Time
			TemplateID *int64
		}
		findErr := tx.Table("patrol_plan").Select("required, started_at, template_id").Where("point_id = ?", pointID).Take(&existing).Error
		var tplVal any
		if in.TemplateID.Set {
			if in.TemplateID.Value != nil && *in.TemplateID.Value > 0 {
				tplVal = *in.TemplateID.Value
			}
		} else if findErr == nil && existing.TemplateID != nil {
			tplVal = *existing.TemplateID
		}
		switch {
		case errors.Is(findErr, gorm.ErrRecordNotFound):
			if err := tx.Exec(`INSERT INTO patrol_plan
				(point_id, required, yellow_minutes, red_minutes, template_id, started_at, updated_by, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				pointID, in.Required, in.YellowHours*60, in.RedHours*60, tplVal, now, actor, now).Error; err != nil {
				return err
			}
		case findErr != nil:
			return findErr
		default:
			startedAt := existing.StartedAt
			if in.Required && !existing.Required {
				startedAt = now
			}
			if err := tx.Exec(`UPDATE patrol_plan
				SET required = ?, yellow_minutes = ?, red_minutes = ?, template_id = ?, started_at = ?, updated_by = ?, updated_at = ?
				WHERE point_id = ?`,
				in.Required, in.YellowHours*60, in.RedHours*60, tplVal, startedAt, actor, now, pointID).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return Plan{}, err
	}
	return r.PlanByPointID(ctx, pointID)
}

func applyPlanWithTemplate(plan *Plan, now time.Time, tplMap map[int64]ScheduleTemplate, recs []time.Time) {
	plan.YellowLeadMinutes = 15
	if plan.TemplateID != nil && *plan.TemplateID > 0 {
		if tpl, ok := tplMap[*plan.TemplateID]; ok {
			plan.TemplateName = tpl.Name
			plan.Mode = tpl.Mode
			plan.YellowLeadMinutes = tpl.YellowLeadMinutes
			if tpl.Mode == "interval" {
				plan.YellowMinutes = tpl.YellowMinutes
				plan.RedMinutes = tpl.RedMinutes
				applyPlanStatus(plan, now)
				return
			}
			applyPlanStatus(plan, now)
			if plan.PointEnabled && plan.Required {
				eval := EvaluateWindowSchedule(now, plan.StartedAt, tpl, tpl.Windows, recs)
				plan.Status = eval.Status
				plan.WindowStatuses = eval.WindowStatuses
			}
			return
		}
	}
	plan.Mode = "interval"
	applyPlanStatus(plan, now)
}

func applyPlanStatus(plan *Plan, now time.Time) {
	baseline := plan.StartedAt
	if plan.LastPunchAt != nil {
		baseline = *plan.LastPunchAt
	}
	elapsed := int64(now.Sub(baseline).Minutes())
	if elapsed < 0 {
		elapsed = 0
	}
	plan.ElapsedMinutes = elapsed
	if plan.YellowMinutes <= 0 {
		plan.YellowMinutes = 120
	}
	if plan.RedMinutes <= plan.YellowMinutes {
		plan.RedMinutes = plan.YellowMinutes + 60
	}
	plan.YellowHours = plan.YellowMinutes / 60
	if plan.YellowHours < 1 {
		plan.YellowHours = 1
	}
	plan.RedHours = plan.RedMinutes / 60
	if plan.RedHours <= plan.YellowHours {
		plan.RedHours = plan.YellowHours + 1
	}
	if !plan.PointEnabled || !plan.Required {
		plan.Status = "off"
		return
	}
	switch {
	case elapsed >= int64(plan.RedMinutes):
		plan.Status = "red"
	case elapsed >= int64(plan.YellowMinutes):
		plan.Status = "yellow"
	default:
		plan.Status = "normal"
	}
}

func (r *Repository) ListScheduleTemplates(ctx context.Context) ([]ScheduleTemplate, error) {
	templates := make([]ScheduleTemplate, 0)
	if err := r.db.WithContext(ctx).Order("id ASC").Find(&templates).Error; err != nil {
		return nil, err
	}
	windows := make([]ScheduleWindow, 0)
	if err := r.db.WithContext(ctx).Order("template_id ASC, sort_order ASC, id ASC").Find(&windows).Error; err != nil {
		return nil, err
	}
	winMap := make(map[int64][]ScheduleWindow)
	for _, w := range windows {
		winMap[w.TemplateID] = append(winMap[w.TemplateID], w)
	}
	for i := range templates {
		if list, ok := winMap[templates[i].ID]; ok {
			templates[i].Windows = list
		} else {
			templates[i].Windows = []ScheduleWindow{}
		}
	}
	return templates, nil
}

func (r *Repository) CreateScheduleTemplate(ctx context.Context, in ScheduleTemplateInput, actor int64) (ScheduleTemplate, error) {
	var createdID int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		enabled := true
		if in.Enabled != nil {
			enabled = *in.Enabled
		}
		tpl := ScheduleTemplate{
			Name:              in.Name,
			Mode:              in.Mode,
			Weekdays:          in.Weekdays,
			YellowLeadMinutes: in.YellowLeadMinutes,
			YellowMinutes:     in.YellowMinutes,
			RedMinutes:        in.RedMinutes,
			Enabled:           enabled,
			CreatedBy:         actor,
		}
		if err := tx.Create(&tpl).Error; err != nil {
			return err
		}
		for idx, w := range in.Windows {
			win := ScheduleWindow{
				TemplateID:  tpl.ID,
				Name:        w.Name,
				StartMinute: w.StartMinute,
				EndMinute:   w.EndMinute,
				SortOrder:   idx + 1,
			}
			if err := tx.Create(&win).Error; err != nil {
				return err
			}
		}
		createdID = tpl.ID
		return nil
	})
	if err != nil {
		return ScheduleTemplate{}, err
	}
	return r.scheduleTemplateByID(ctx, createdID)
}

func (r *Repository) UpdateScheduleTemplate(ctx context.Context, id int64, in ScheduleTemplateInput) (ScheduleTemplate, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&ScheduleTemplate{}).Where("id = ?", id).Count(&count).Error; err != nil {
			return err
		}
		if count == 0 {
			return ErrNotFound
		}
		enabled := true
		if in.Enabled != nil {
			enabled = *in.Enabled
		}
		if err := tx.Model(&ScheduleTemplate{}).Where("id = ?", id).Updates(map[string]any{
			"name":                in.Name,
			"mode":                in.Mode,
			"weekdays":            in.Weekdays,
			"yellow_lead_minutes": in.YellowLeadMinutes,
			"yellow_minutes":      in.YellowMinutes,
			"red_minutes":         in.RedMinutes,
			"enabled":             enabled,
			"updated_at":          time.Now(),
		}).Error; err != nil {
			return err
		}
		if err := tx.Where("template_id = ?", id).Delete(&ScheduleWindow{}).Error; err != nil {
			return err
		}
		for idx, w := range in.Windows {
			win := ScheduleWindow{
				TemplateID:  id,
				Name:        w.Name,
				StartMinute: w.StartMinute,
				EndMinute:   w.EndMinute,
				SortOrder:   idx + 1,
			}
			if err := tx.Create(&win).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return ScheduleTemplate{}, err
	}
	return r.scheduleTemplateByID(ctx, id)
}

func (r *Repository) scheduleTemplateByID(ctx context.Context, id int64) (ScheduleTemplate, error) {
	var tpl ScheduleTemplate
	if err := r.db.WithContext(ctx).Where("id = ?", id).Take(&tpl).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ScheduleTemplate{}, ErrNotFound
		}
		return ScheduleTemplate{}, err
	}
	windows := make([]ScheduleWindow, 0)
	if err := r.db.WithContext(ctx).Where("template_id = ?", id).Order("sort_order ASC, id ASC").Find(&windows).Error; err != nil {
		return ScheduleTemplate{}, err
	}
	tpl.Windows = windows
	return tpl, nil
}

func (r *Repository) DeleteScheduleTemplate(ctx context.Context, id int64) error {
	res := r.db.WithContext(ctx).Where("id = ?", id).Delete(&ScheduleTemplate{})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) BindTemplatePoints(ctx context.Context, templateID int64, pointIDs []int64, required bool, actor int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var tplCount int64
		if err := tx.Model(&ScheduleTemplate{}).Where("id = ?", templateID).Count(&tplCount).Error; err != nil {
			return err
		}
		if tplCount == 0 {
			return ErrNotFound
		}
		now := time.Now()
		for _, pid := range pointIDs {
			var pCount int64
			if err := tx.Model(&Point{}).Where("id = ?", pid).Count(&pCount).Error; err != nil {
				return err
			}
			if pCount == 0 {
				continue
			}
			if err := tx.Exec(`INSERT INTO patrol_plan (point_id, required, yellow_minutes, red_minutes, template_id, started_at, updated_by, updated_at)
				VALUES (?, ?, 120, 240, ?, ?, ?, ?)
				ON CONFLICT (point_id) DO UPDATE SET
				  required = EXCLUDED.required,
				  template_id = EXCLUDED.template_id,
				  updated_by = EXCLUDED.updated_by,
				  updated_at = EXCLUDED.updated_at`,
				pid, required, templateID, now, actor, now).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func (r *Repository) StatsAndMissed(ctx context.Context, fromDay, toDay time.Time, siteCode string, now time.Time) (StatsSummary, []MissedItem, error) {
	plans, err := r.ListPlans(ctx, siteCode)
	if err != nil {
		return StatsSummary{}, nil, err
	}
	tplMap, err := r.loadTemplateMap(ctx)
	if err != nil {
		return StatsSummary{}, nil, err
	}
	toEnd := toDay.AddDate(0, 0, 1)
	queryEnd := toEnd.AddDate(0, 0, 1) // Extend to cover overnight windows on the final day.
	recQuery := r.db.WithContext(ctx).Model(&Record{}).
		Where("server_time >= ? AND server_time < ?", fromDay, queryEnd)
	if trimmed := strings.TrimSpace(siteCode); trimmed != "" {
		recQuery = recQuery.Where("site_code = ?", trimmed)
	}
	var records []Record
	if err := recQuery.Order("server_time ASC").Find(&records).Error; err != nil {
		return StatsSummary{}, nil, err
	}

	recordsByPoint := make(map[int64][]time.Time)
	dailyMap := make(map[string]*DailyStat)
	var actualCount int64
	var abnormalCount int64
	for _, rec := range records {
		localTime := rec.ServerTime.In(patrolZone)
		recordsByPoint[rec.PointID] = append(recordsByPoint[rec.PointID], localTime)
		if !rec.ServerTime.Before(toEnd) {
			continue
		}
		actualCount++
		dayKey := localTime.Format("2006-01-02")
		ds, ok := dailyMap[dayKey]
		if !ok {
			ds = &DailyStat{Date: dayKey}
			dailyMap[dayKey] = ds
		}
		ds.ActualCount++
		if rec.IsAbnormal {
			ds.AbnormalCount++
			abnormalCount++
		}
	}

	contexts := make([]PointScheduleContext, 0, len(plans))
	for _, p := range plans {
		if !p.PointEnabled {
			continue
		}
		var tplPtr *ScheduleTemplate
		var wins []ScheduleWindow
		if p.TemplateID != nil {
			if tpl, ok := tplMap[*p.TemplateID]; ok {
				copyTpl := tpl
				tplPtr = &copyTpl
				wins = tpl.Windows
			}
		}
		contexts = append(contexts, PointScheduleContext{
			PointID:   p.PointID,
			PointCode: p.Code,
			PointName: p.Name,
			SiteCode:  p.SiteCode,
			SiteName:  p.SiteName,
			StartedAt: p.StartedAt,
			Required:  p.Required,
			Template:  tplPtr,
			Windows:   wins,
		})
	}

	expected, missed := ComputeWindowStats(fromDay, toDay, now, contexts, recordsByPoint)
	actual := actualCount
	missedCount := int64(len(missed))
	rate := 100.0
	if expected > 0 {
		done := expected - missedCount
		if done < 0 {
			done = 0
		}
		rate = float64(done*1000/expected) / 10.0
	}

	trend := make([]DailyStat, 0)
	for d := fromDay; !d.After(toDay); d = d.AddDate(0, 0, 1) {
		key := d.Format("2006-01-02")
		if ds, ok := dailyMap[key]; ok {
			trend = append(trend, *ds)
		} else {
			trend = append(trend, DailyStat{Date: key})
		}
	}

	return StatsSummary{
		ExpectedCount:  expected,
		ActualCount:    actual,
		MissedCount:    missedCount,
		ComplianceRate: rate,
		AbnormalCount:  abnormalCount,
		DailyTrend:     trend,
	}, missed, nil
}

func (r *Repository) RouteTimeline(ctx context.Context, dayStart time.Time, userID int64, siteCode string) ([]TimelineNode, error) {
	dayEnd := dayStart.AddDate(0, 0, 1)
	query := r.db.WithContext(ctx).Model(&Record{}).
		Where("server_time >= ? AND server_time < ?", dayStart, dayEnd)
	if userID > 0 {
		query = query.Where("user_id = ?", userID)
	}
	if trimmed := strings.TrimSpace(siteCode); trimmed != "" {
		query = query.Where("site_code = ?", trimmed)
	}
	var rows []Record
	if err := query.Order("server_time ASC, id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	nodes := make([]TimelineNode, 0, len(rows))
	lastByUser := make(map[int64]time.Time)
	for _, rec := range rows {
		var dur *int64
		if prevTime, ok := lastByUser[rec.UserID]; ok {
			mins := int64(rec.ServerTime.Sub(prevTime).Minutes())
			if mins < 0 {
				mins = 0
			}
			dur = &mins
		}
		lastByUser[rec.UserID] = rec.ServerTime
		photoIDs := []int64(rec.PhotoFileIDs)
		if photoIDs == nil {
			photoIDs = []int64{}
		}
		nodes = append(nodes, TimelineNode{
			RecordID:                rec.ID,
			PointID:                 rec.PointID,
			PointCode:               rec.PointCode,
			PointName:               rec.PointName,
			SiteCode:                rec.SiteCode,
			SiteName:                rec.SiteName,
			UserName:                rec.UserName,
			ServerTime:              rec.ServerTime,
			LocationStatus:          rec.LocationStatus,
			Latitude:                rec.Latitude,
			Longitude:               rec.Longitude,
			IsAbnormal:              rec.IsAbnormal,
			Remark:                  rec.Remark,
			PhotoFileIDs:            photoIDs,
			DurationFromPrevMinutes: dur,
		})
	}
	return nodes, nil
}

// ReplaceTag binds a replacement physical tag to an existing point and keeps
// the old UID in patrol_tag_change for audit.
func (r *Repository) ReplaceTag(ctx context.Context, id int64, tagUID string, actor int64) (Point, error) {
	var updated Point
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var point Point
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&point).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if point.TagUID == tagUID {
			updated = point
			return nil
		}
		var used int64
		if err := tx.Model(&Point{}).Where("tag_uid = ? AND id <> ?", tagUID, id).Count(&used).Error; err != nil {
			return err
		}
		if used > 0 {
			return ErrConflict
		}
		now := time.Now()
		if err := tx.Exec(`INSERT INTO patrol_tag_change
			(point_id, old_tag_uid, new_tag_uid, changed_by, changed_at)
			VALUES (?, ?, ?, ?, ?)`, id, point.TagUID, tagUID, actor, now).Error; err != nil {
			return err
		}
		if err := tx.Model(&Point{}).Where("id = ?", id).Updates(map[string]any{
			"tag_uid": tagUID, "updated_at": now,
		}).Error; err != nil {
			if strings.Contains(err.Error(), "duplicate key") {
				return ErrConflict
			}
			return err
		}
		point.TagUID = tagUID
		point.UpdatedAt = now
		updated = point
		return nil
	})
	return updated, err
}

// DeletePoint removes a point only when it has never been punched.
func (r *Repository) DeletePoint(ctx context.Context, id int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var points int64
		if err := tx.Model(&Point{}).Where("id = ?", id).Count(&points).Error; err != nil {
			return err
		}
		if points == 0 {
			return ErrNotFound
		}
		var records int64
		if err := tx.Model(&Record{}).Where("point_id = ?", id).Count(&records).Error; err != nil {
			return err
		}
		if records > 0 {
			return ErrHasRecords
		}
		return tx.Where("id = ?", id).Delete(&Point{}).Error
	})
}

func normalizePhotoPolicy(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "none", "optional", "required":
		return strings.ToLower(strings.TrimSpace(raw))
	default:
		return ""
	}
}

func (r *Repository) ValidatePatrolPhotoIDs(ctx context.Context, ids []int64) (bool, error) {
	if len(ids) == 0 {
		return true, nil
	}
	unique := make(map[int64]struct{}, len(ids))
	deduped := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id <= 0 {
			return false, nil
		}
		if _, ok := unique[id]; !ok {
			unique[id] = struct{}{}
			deduped = append(deduped, id)
		}
	}
	var count int64
	err := r.db.WithContext(ctx).Table("sys_file").
		Where("id IN ? AND business_module = 'patrol' AND status = 1 AND deleted = 0", deduped).
		Count(&count).Error
	if err != nil {
		return false, err
	}
	return count == int64(len(deduped)), nil
}

func (r *Repository) CanAccessPatrolPhoto(ctx context.Context, userID int64, fileID int64) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Raw(`SELECT COUNT(*) FROM patrol_record
		WHERE user_id = ? AND photo_file_ids @> ?::jsonb`,
		userID, fmt.Sprintf("[%d]", fileID)).Scan(&count).Error
	if err != nil {
		return false, err
	}
	if count > 0 {
		return true, nil
	}
	// Also allow the uploader who created the file before or during punch retry.
	var auditCount int64
	err = r.db.WithContext(ctx).Table("sys_file").
		Where("id = ? AND business_module = 'patrol' AND status = 1 AND deleted = 0", fileID).
		Count(&auditCount).Error
	if err != nil || auditCount == 0 {
		return false, err
	}
	return false, nil
}
