package settlement

import (
	"context"
	"log/slog"
	"time"

	"fenchichun.local/server/internal/notification"
	"gorm.io/gorm"
)

// Payment transitions and their notifications commit with the same command.
// Only expose the return reason, never the internal reversal note or account.
func recordPaymentMessage(tx *gorm.DB, actor int64, key string, in Command) error {
	var title string
	switch in.Action {
	case "confirm":
		title = "付款已确认"
	case "return":
		title = "付款凭证已退回"
	case "reverse":
		title = "财务撤销确认"
	default:
		return nil
	}
	return tx.Exec(`INSERT INTO dg_message(user_id,party,kind,object_id,version,title,content)
        SELECT c.user_id,c.party,?,b.id,concat(?::bigint,':',?::text),?,
        concat('付款记录 #',b.id,' · ¥',(SELECT sum(amount)/100::numeric(20,2) FROM dg_transfer WHERE payment_id=b.id)::numeric(20,2),
               CASE WHEN b.state='returned' THEN ' · ' || b.reason WHEN b.state='review' THEN ' · 审核中' ELSE '' END)
        FROM dg_payment b JOIN dg_customer c ON c.party=b.party WHERE b.id=?
        ON CONFLICT DO NOTHING`, in.Action, actor, key, title, in.PaymentID).Error
}

// Recompute only reminders. A previously read reminder stays read if a
// submission is withdrawn and the same due date becomes payable again.
func reconcileReminders(db *gorm.DB, user int64, party string) ([]int64, error) {
	// Both callers use a transaction. The recursive eligibility check inflates
	// estimated costs even when no tickets have predecessors.
	if err := db.Exec("SET LOCAL jit = off").Error; err != nil {
		return nil, err
	}
	var ids []int64
	err := db.Raw(`WITH scope AS (
        SELECT c.user_id,c.party FROM dg_customer c
        JOIN wb_cloud_party p ON p.code=c.party AND p.enabled AND p.is_customer
        JOIN sys_user u ON u.id=c.user_id AND u.status=1 AND u.deleted=0
        WHERE (?::bigint=0 OR (c.user_id=? AND c.party=?))
        AND EXISTS(SELECT FROM sys_user_role ur JOIN sys_role r ON r.id=ur.role_id
                   WHERE ur.user_id=c.user_id AND r.role_code='DG_CUSTOMER' AND r.status=1 AND r.deleted=0)
    ), payable AS (
        SELECT c.user_id,c.party,t.id,t.plate,t.ticket_no,
            greatest(t.issued_at,price.first_price) AS available,
            greatest(t.issued_at,price.first_price) + interval '24 hours' *
               coalesce((SELECT config_value::int FROM sys_config WHERE config_key='grain.settlement-days'
                 AND deleted=0 AND status=1 AND config_value ~ '^[1-9][0-9]{0,4}$'),5) AS deadline
        `+source+`
        JOIN scope c ON c.party=p.code
        JOIN LATERAL (SELECT min(created_at) AS first_price FROM dg_price
            WHERE party IN ('',p.code) AND day<=d.day) price ON price.first_price IS NOT NULL
        WHERE `+eligible+`
        AND (EXISTS(SELECT FROM dg_start WHERE day<=d.day) OR EXISTS(SELECT FROM dg_opening WHERE ticket_id=t.id))
        AND NOT EXISTS(SELECT FROM dg_line WHERE ticket_id=t.id AND active)
    ), candidates AS (
        SELECT p.user_id,p.party,p.id,ev.kind,ev.title,ev.at,
            CASE WHEN ev.kind='open' THEN '1' ELSE extract(epoch FROM deadline)::text END AS version,
            concat(p.plate,' · ',p.ticket_no,' · ',to_char(deadline AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD HH24:MI'),' 到期') AS content
        FROM payable p CROSS JOIN LATERAL (VALUES
            ('open','新增可结算磅单',available,true),
            ('due','磅单即将到期',deadline - interval '24 hours',now()>=deadline - interval '24 hours' AND now()<deadline),
            ('overdue','磅单已逾期',deadline,now()>=deadline)
        ) ev(kind,title,at,active) WHERE ev.active
    ), published AS (
        INSERT INTO dg_message(user_id,party,kind,object_id,version,title,content,published_at)
        SELECT a.user_id,a.party,a.kind,a.id,a.version,a.title,a.content,a.at FROM candidates a
        LEFT JOIN dg_message m ON (m.user_id,m.party,m.kind,m.object_id,m.version)
                                = (a.user_id,a.party,a.kind,a.id,a.version)
        -- Skip unchanged rows before ON CONFLICT takes a row lock.
        WHERE m.id IS NULL OR NOT m.visible OR m.content<>a.content
        ON CONFLICT(user_id,party,kind,object_id,version) DO UPDATE SET visible=true,content=excluded.content
            WHERE NOT dg_message.visible OR dg_message.content<>excluded.content
    RETURNING user_id
    ), hidden AS (
    UPDATE dg_message m SET visible=false FROM scope s
    WHERE m.user_id=s.user_id AND m.party=s.party AND m.visible AND m.kind IN ('open','due','overdue')
      AND NOT EXISTS(SELECT FROM candidates a WHERE a.user_id=m.user_id AND a.party=m.party AND a.kind=m.kind
                      AND a.id=m.object_id AND a.version=m.version) RETURNING m.user_id)
 SELECT user_id FROM published UNION SELECT user_id FROM hidden`, user, user, party).Scan(&ids).Error
	return ids, err
}

// Foreground reads also reconcile immediately, so an offline worker or a
// freshly priced ticket cannot leave stale reminders on the next refresh.
func StartReminderLoop(ctx context.Context, db *gorm.DB, events *notification.Service) {
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for {
			run, cancel := context.WithTimeout(ctx, time.Minute)
			var ids []int64
			err := db.WithContext(run).Transaction(func(tx *gorm.DB) error {
				var err error
				ids, err = reconcileReminders(tx, 0, "")
				return err
			})
			if err == nil {
				events.InboxChanged(ids, true)
			}
			cancel()
			if err != nil && ctx.Err() == nil {
				slog.Warn("settlement reminders failed", "error", err)
			}
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}
