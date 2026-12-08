package patrol

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	// ErrConflict means the point code or tag UID is already in use.
	ErrConflict = errors.New("编号或标签已被占用")
	// ErrNotFound means the patrol point no longer exists.
	ErrNotFound = errors.New("巡更点不存在")
	// ErrHasRecords blocks deleting a point that already has punch history.
	ErrHasRecords = errors.New("该巡更点已有打卡记录，只能停用")
	// ErrInvalidSite means the selected plant area is missing or disabled.
	ErrInvalidSite = errors.New("厂区不存在或已停用")
)

const (
	adminRoleCode       = "ADMIN"
	patrolAdminRoleCode = "PATROL_ADMIN"
	patrolRoleCode      = "PATROL"
)

type Repository struct{ db *gorm.DB }

func NewRepository(db *gorm.DB) *Repository { return &Repository{db: db} }

func (r *Repository) HasRole(ctx context.Context, userID int64, roleCode string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Table("sys_user_role ur").
		Joins("JOIN sys_role r ON r.id = ur.role_id").
		Where("ur.user_id = ? AND r.role_code = ? AND r.status = 1 AND r.deleted = 0", userID, roleCode).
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

func (r *Repository) ListPoints(ctx context.Context) ([]Point, error) {
	rows := make([]Point, 0)
	err := r.db.WithContext(ctx).Table("patrol_point p").
		Select(`p.*, COALESCE(s.name, '') AS site_name,
			(SELECT COUNT(*) FROM patrol_record r WHERE r.point_id = p.id) AS record_count`).
		Joins("LEFT JOIN wb_cloud_site s ON s.code = p.site_code").
		Order("p.code ASC").Scan(&rows).Error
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
	point := Point{
		Code: in.Code, Name: in.Name, TagUID: in.TagUID,
		Latitude: in.Latitude, Longitude: in.Longitude, Accuracy: in.Accuracy,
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

func (r *Repository) ListRecords(ctx context.Context, q RecordQuery) ([]Record, int64, error) {
	page := q.Page
	if page <= 0 {
		page = 1
	}
	pageSize := q.PageSize
	if pageSize <= 0 || pageSize > 100 {
		pageSize = 20
	}
	base := r.db.WithContext(ctx).Model(&Record{})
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
	var total int64
	if err := base.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]Record, 0)
	err := base.Order("server_time DESC, id DESC").
		Offset((page - 1) * pageSize).Limit(pageSize).Find(&rows).Error
	return rows, total, err
}

func (r *Repository) ListOperators(ctx context.Context) ([]Operator, error) {
	rows := make([]Operator, 0)
	err := r.db.WithContext(ctx).Table("sys_user u").
		Select("DISTINCT u.id, COALESCE(NULLIF(u.nickname, ''), u.username) AS name").
		Joins("JOIN sys_user_role ur ON ur.user_id = u.id").
		Joins("JOIN sys_role r ON r.id = ur.role_id").
		Where("u.deleted = 0 AND u.status = 1 AND r.deleted = 0 AND r.role_code IN ?", []string{patrolRoleCode, patrolAdminRoleCode, adminRoleCode}).
		Order("name ASC").Scan(&rows).Error
	return rows, err
}

const planSelect = `SELECT p.id AS point_id, p.code, p.name,
	COALESCE(p.site_code, '') AS site_code, COALESCE(s.name, '') AS site_name,
	p.enabled AS point_enabled,
	COALESCE(pl.required, FALSE) AS required,
	COALESCE(pl.yellow_minutes, 120) AS yellow_minutes,
	COALESCE(pl.red_minutes, 240) AS red_minutes,
	COALESCE(pl.started_at, p.created_at) AS started_at,
	(SELECT MAX(r.server_time) FROM patrol_record r WHERE r.point_id = p.id) AS last_punch_at
	FROM patrol_point p LEFT JOIN patrol_plan pl ON pl.point_id = p.id
	LEFT JOIN wb_cloud_site s ON s.code = p.site_code`

func (r *Repository) ListPlans(ctx context.Context) ([]Plan, error) {
	rows := make([]Plan, 0)
	if err := r.db.WithContext(ctx).Raw(planSelect + " ORDER BY p.code ASC").Scan(&rows).Error; err != nil {
		return nil, err
	}
	now := time.Now()
	for index := range rows {
		applyPlanStatus(&rows[index], now)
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
	applyPlanStatus(&rows[0], time.Now())
	return rows[0], nil
}

// UpsertPlan saves the reminder thresholds. Re-enabling a point restarts the
// silence window so a disabled period never immediately raises an alert.
func (r *Repository) UpsertPlan(ctx context.Context, pointID int64, in PlanUpdate, actor int64) (Plan, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var pointCount int64
		if err := tx.Model(&Point{}).Where("id = ?", pointID).Count(&pointCount).Error; err != nil {
			return err
		}
		if pointCount == 0 {
			return ErrNotFound
		}
		now := time.Now()
		var existing struct {
			Required  bool
			StartedAt time.Time
		}
		findErr := tx.Table("patrol_plan").Select("required, started_at").Where("point_id = ?", pointID).Take(&existing).Error
		switch {
		case errors.Is(findErr, gorm.ErrRecordNotFound):
			if err := tx.Exec(`INSERT INTO patrol_plan
				(point_id, required, yellow_minutes, red_minutes, started_at, updated_by, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?)`,
				pointID, in.Required, in.YellowHours*60, in.RedHours*60, now, actor, now).Error; err != nil {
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
				SET required = ?, yellow_minutes = ?, red_minutes = ?, started_at = ?, updated_by = ?, updated_at = ?
				WHERE point_id = ?`,
				in.Required, in.YellowHours*60, in.RedHours*60, startedAt, actor, now, pointID).Error; err != nil {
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
	case elapsed >= int64(plan.RedHours)*60:
		plan.Status = "red"
	case elapsed >= int64(plan.YellowHours)*60:
		plan.Status = "yellow"
	default:
		plan.Status = "normal"
	}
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
