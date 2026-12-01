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
)

const (
	adminRoleCode  = "ADMIN"
	patrolRoleCode = "PATROL"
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
	err := r.db.WithContext(ctx).Order("code ASC").Find(&rows).Error
	return rows, err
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
	if err := r.db.WithContext(ctx).Create(&point).Error; err != nil {
		if strings.Contains(err.Error(), "duplicate key") {
			return Point{}, ErrConflict
		}
		return Point{}, err
	}
	return point, nil
}

func (r *Repository) PointByID(ctx context.Context, id int64) (Point, error) {
	var point Point
	err := r.db.WithContext(ctx).Where("id = ?", id).Take(&point).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return Point{}, ErrNotFound
	}
	return point, err
}

func (r *Repository) PointByCode(ctx context.Context, code string) (Point, error) {
	var point Point
	err := r.db.WithContext(ctx).Where("code = ?", code).Take(&point).Error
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

func (r *Repository) ListRecords(ctx context.Context, limit int) ([]Record, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	rows := make([]Record, 0)
	err := r.db.WithContext(ctx).Order("server_time DESC, id DESC").Limit(limit).Find(&rows).Error
	return rows, err
}
