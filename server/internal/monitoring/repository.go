package monitoring

import (
	"context"
	"gorm.io/gorm"
)

type Repository struct{ db *gorm.DB }

func NewRepository(db *gorm.DB) *Repository { return &Repository{db: db} }
func (r *Repository) HasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).
		Table("sys_user u").
		Joins("JOIN sys_user_role ur ON ur.user_id=u.id").
		Joins("JOIN sys_role r ON r.id=ur.role_id AND r.status=1 AND r.deleted=0").
		Joins("LEFT JOIN sys_role_menu rm ON rm.role_id=r.id").
		Joins("LEFT JOIN sys_menu m ON m.id=rm.menu_id AND m.status=1 AND m.deleted=0").
		Where("u.id=? AND u.status=1 AND u.deleted=0 AND NOT EXISTS (SELECT 1 FROM sys_user_role cr JOIN sys_role crr ON crr.id=cr.role_id WHERE cr.user_id=u.id AND crr.role_code='DG_CUSTOMER') AND NOT EXISTS (SELECT 1 FROM dg_customer dc WHERE dc.user_id=u.id) AND (r.role_code='ADMIN' OR m.permission_code=?)", userID, permCode).
		Count(&count).Error
	return count > 0, err
}
