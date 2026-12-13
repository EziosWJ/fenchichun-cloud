package notification

import (
	"context"
	"fmt"
	"gorm.io/gorm"
)

// RecordPayment keeps the notification in the business transaction. Disabled
// recipients must not prevent payment processing. Publish hints after commit.
func (r *Repository) RecordPayment(ctx context.Context, tx *gorm.DB, ids []int64, requestID int64, title, body string, approval bool) (func(), error) {
	if r == nil || len(ids) == 0 {
		return nil, nil
	}
	var active []int64
	if err := tx.Table("sys_user").Where("id IN ? AND deleted=0 AND status=1", ids).Pluck("id", &active).Error; err != nil || len(active) == 0 {
		return nil, err
	}
	path := "/finance/requests"
	if approval {
		path = "/finance/approvals"
	}
	return r.RecordBusiness(ctx, tx, PublishInput{UserIDs: active, Title: title, Content: body, JumpPath: fmt.Sprintf("%s?requestId=%d", path, requestID)})
}
