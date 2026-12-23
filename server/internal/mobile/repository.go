// Package mobile exposes the employee-only application preferences and queues.
package mobile

import (
	"context"
	"database/sql"
	"encoding/json"

	"fenchichun.local/server/internal/auth"
	"gorm.io/gorm"
)

type repository struct{ db *gorm.DB }

func (r repository) employee(ctx context.Context, id int64) (*auth.CurrentUser, error) {
	user, err := auth.NewRepository(r.db).FindCurrentUser(ctx, id)
	if err != nil {
		return nil, err
	}
	if user.AppIdentity != "employee" {
		return nil, errForbidden
	}
	return user, nil
}

func (r repository) preferences(ctx context.Context, id int64, input *Preferences) (Preferences, error) {
	var result Preferences
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		user, err := (repository{tx}).employee(ctx, id)
		if err != nil {
			return err
		}
		if input != nil {
			if err := input.validate(user.ModuleIDs); err != nil {
				return err
			}
			raw, err := json.Marshal(input.ModuleIDs)
			if err != nil {
				return err
			}
			if err := tx.Exec(`INSERT INTO app_preferences(user_id,module_ids,primary_action) VALUES(?,?::jsonb,?)
   ON CONFLICT(user_id) DO UPDATE SET module_ids=excluded.module_ids, primary_action=excluded.primary_action,updated_at=now()`, id, string(raw), input.PrimaryAction).Error; err != nil {
				return err
			}
			result = *input
			return nil
		}
		var row struct {
			ModuleIDs     []byte
			PrimaryAction *string
		}
		if err := tx.Raw("SELECT module_ids,primary_action FROM app_preferences WHERE user_id=?", id).Scan(&row).Error; err != nil {
			return err
		}
		if row.ModuleIDs == nil {
			return nil
		}
		if err := json.Unmarshal(row.ModuleIDs, &result.ModuleIDs); err != nil {
			return err
		}
		result.PrimaryAction = row.PrimaryAction
		result.filter(user.ModuleIDs)
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: input == nil})
	return result, err
}

func (r repository) hasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	var allowed bool
	err := r.db.WithContext(ctx).Raw(`SELECT EXISTS(
  SELECT 1 FROM sys_user_role ur
  JOIN sys_role r ON r.id=ur.role_id AND r.deleted=0 AND r.status=1
  LEFT JOIN sys_role_menu rm ON rm.role_id=r.id
  LEFT JOIN sys_menu m ON m.id=rm.menu_id AND m.deleted=0 AND m.status=1
  WHERE ur.user_id=? AND (r.role_code='ADMIN' OR m.permission_code=?)
)`, userID, permCode).Scan(&allowed).Error
	return allowed, err
}

// customerSettlement lists actionable settlement requests for the current
// employee: approvers see PENDING, cashiers see APPROVED, and finance sees REJECTED.
func (r repository) customerSettlement(ctx context.Context, id int64) (Queue, error) {
	queue := Queue{ModuleID: "customer-settlement", Items: []Item{}}
	rows := []struct {
		ID        int64
		Total     int64
		AmountFen int64
		Name      string
		RequestNo string
		Status    string
	}{}
	const hasPermission = `EXISTS (SELECT 1 FROM sys_user_role ur
		JOIN sys_role ro ON ro.id = ur.role_id AND ro.deleted = 0 AND ro.status = 1
		LEFT JOIN sys_role_menu rm ON rm.role_id = ro.id
		LEFT JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1
		WHERE ur.user_id = ? AND (ro.role_code = 'ADMIN' OR m.permission_code = ?))`
	err := r.db.WithContext(ctx).Raw(`SELECT r.id, r.party_name AS name, r.request_no, r.status,
		r.total_amount_cents AS amount_fen, COUNT(*) OVER() AS total
		FROM cs_request r
		WHERE (r.status = 'PENDING' AND `+hasPermission+`)
		   OR (r.status = 'APPROVED' AND `+hasPermission+`)
		   OR (r.status = 'REJECTED' AND `+hasPermission+`)
		ORDER BY r.updated_at DESC, r.id DESC LIMIT 2`,
		id, "customer-settlement:approve",
		id, "customer-settlement:cashier",
		id, "customer-settlement:request").Scan(&rows).Error
	if err != nil {
		return queue, err
	}
	queue.Available = true
	for _, row := range rows {
		queue.Total = row.Total
		amount := row.AmountFen
		state := "待审核"
		switch row.Status {
		case "APPROVED":
			state = "待支付"
		case "REJECTED":
			state = "已驳回待修改"
		}
		queue.Items = append(queue.Items, Item{
			ID: row.ID, Title: row.Name, Subtitle: row.RequestNo + " · " + state, AmountFen: &amount,
		})
	}
	return queue, nil
}

// Count batches, not tickets or proofs. The ledger orders them by ID.
func (r repository) receipts(ctx context.Context, id int64) (Queue, error) {
	queue := Queue{ModuleID: "grain-settlement-confirm", Items: []Item{}}
	rows := []struct {
		ID, Amount, Total int64
		Name              string
	}{}
	err := r.db.WithContext(ctx).Raw(`SELECT b.id,p.name,count(*) OVER() AS total,
 (SELECT coalesce(sum(l.amount),0) FROM dg_line l WHERE l.payment_id=b.id) AS amount
 FROM dg_payment b JOIN wb_cloud_party p ON p.code=b.party
 WHERE b.state='submitted' AND EXISTS(SELECT FROM dg_line WHERE payment_id=b.id)
 AND EXISTS(SELECT FROM sys_user_role ur JOIN sys_role r ON ur.role_id=r.id
 LEFT JOIN sys_role_menu rm ON rm.role_id=r.id
 LEFT JOIN sys_menu m ON m.id=rm.menu_id AND m.deleted=0 AND m.status=1
 WHERE ur.user_id=? AND r.deleted=0 AND r.status=1 AND (r.role_code='ADMIN' OR m.permission_code='grain-settlement:confirm'))
 ORDER BY b.id DESC LIMIT 2`, id).Scan(&rows).Error
	if err != nil {
		return queue, err
	}
	queue.Available = true
	for _, v := range rows {
		queue.Total = v.Total
		queue.Items = append(queue.Items, Item{ID: v.ID, Title: v.Name, Subtitle: "待确认收款", AmountFen: &v.Amount})
	}
	return queue, nil
}
