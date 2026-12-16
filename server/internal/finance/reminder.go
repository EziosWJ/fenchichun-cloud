package finance

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"
)

func (r *Repository) FindDuePlanCandidates(ctx context.Context, aheadDays int) ([]ReminderCandidatePlan, error) {
	deadline := time.Now().AddDate(0, 0, aheadDays).Format("2006-01-02")
	var rows []ReminderCandidatePlan
	err := r.db.WithContext(ctx).Table("fin_payment_plan p").
		Select("p.id AS plan_id, c.contract_no, c.title, p.stage_name, p.due_date, c.owner_id").
		Joins("JOIN fin_contract c ON c.id = p.contract_id AND c.deleted = 0 AND c.status = ?", ContractActive).
		Where("p.deleted = 0 AND p.due_date <= ?", deadline).
		Where("COALESCE((SELECT SUM(req.paid_amount) FROM fin_payment_request req WHERE req.plan_id = p.id AND req.deleted = 0), 0) < p.plan_amount").
		Scan(&rows).Error
	return rows, err
}

func (r *Repository) FindInvoiceChaseCandidates(ctx context.Context, chaseDays int) ([]ReminderCandidateInvoice, error) {
	cutoff := time.Now().AddDate(0, 0, -chaseDays).Format("2006-01-02")
	var rows []ReminderCandidateInvoice
	err := r.db.WithContext(ctx).Table("fin_payment_request r").
		Select("r.id AS request_id, r.request_no, r.payee_name_snapshot AS payee_name, r.applicant_id, GREATEST(r.paid_amount - r.invoiced_amount, 0) AS unbilled").
		Where("r.deleted = 0 AND r.invoice_status IN ? AND r.paid_amount > r.invoiced_amount", []string{InvoiceUninvoiced, InvoicePartial}).
		Where("EXISTS (SELECT 1 FROM fin_payment_record pr WHERE pr.request_id = r.id AND pr.deleted = 0 AND pr.record_type = 'PAYMENT' AND pr.pay_date <= ?)", cutoff).
		Scan(&rows).Error
	return rows, err
}

func (r *Repository) TryRecordReminder(ctx context.Context, reminderType string, bizID, targetUserID int64, triggerDate string) (bool, error) {
	res := r.db.WithContext(ctx).Exec(`
		INSERT INTO fin_reminder_log (reminder_type, biz_id, target_user_id, trigger_date)
		VALUES (?, ?, ?, ?)
		ON CONFLICT (reminder_type, biz_id, target_user_id, trigger_date) DO NOTHING
	`, reminderType, bizID, targetUserID, triggerDate)
	if res.Error != nil {
		return false, res.Error
	}
	return res.RowsAffected > 0, nil
}

func (s *Service) RunRemindersOnce(ctx context.Context) error {
	if s.m2 == nil || s.notifier == nil {
		return nil
	}
	today := time.Now().Format("2006-01-02")

	dueDays := parsePositiveIntConfig(ctx, s.m2, "finance.plan_due_remind_days", 3)
	planCandidates, err := s.m2.FindDuePlanCandidates(ctx, dueDays)
	if err != nil {
		return err
	}
	for _, p := range planCandidates {
		ok, err := s.m2.TryRecordReminder(ctx, ReminderPlanDue, p.PlanID, p.OwnerID, today)
		if err != nil {
			return err
		}
		if ok {
			s.notifier.NotifyUsers(ctx, p.OwnerID, []int64{p.OwnerID}, "合同付款计划即将到期",
				fmt.Sprintf("合同「%s」（%s）的付款节点「%s」计划日期为 %s，请及时跟进发起付款申请。", p.Title, p.ContractNo, p.StageName, p.DueDate))
		}
	}

	chaseDays := parsePositiveIntConfig(ctx, s.m2, "finance.invoice_chase_days", 15)
	invCandidates, err := s.m2.FindInvoiceChaseCandidates(ctx, chaseDays)
	if err != nil {
		return err
	}
	financeUsers, err := s.m2.ListPermissionUserIDs(ctx, "finance:invoices", "finance:bookkeeping")
	if err != nil {
		return err
	}
	for _, c := range invCandidates {
		targets := append([]int64{c.ApplicantID}, financeUsers...)
		seen := make(map[int64]bool, len(targets))
		for _, uid := range targets {
			if uid <= 0 || seen[uid] {
				continue
			}
			seen[uid] = true
			ok, err := s.m2.TryRecordReminder(ctx, ReminderInvoiceChase, c.RequestID, uid, today)
			if err != nil {
				return err
			}
			if ok {
				s.notifier.NotifyUsers(ctx, c.ApplicantID, []int64{uid}, "超期未回票自动催收",
					fmt.Sprintf("付款申请 %s（收款方：%s）实付已满 %d 天，仍欠发票 %s 元，请及时回票核销。", c.RequestNo, c.PayeeName, chaseDays, c.Unbilled.String()))
			}
		}
	}
	return nil
}

func (s *Service) StartReminderLoop(ctx context.Context) {
	go func() {
		if err := s.RunRemindersOnce(ctx); err != nil {
			slog.Warn("initial finance reminder run failed", "error", err)
		}
		ticker := time.NewTicker(24 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := s.RunRemindersOnce(ctx); err != nil {
					slog.Warn("periodic finance reminder run failed", "error", err)
				}
			}
		}
	}()
}

func parsePositiveIntConfig(ctx context.Context, m2 M2Store, key string, fallback int) int {
	val, err := m2.GetConfigValue(ctx, key)
	if err != nil {
		return fallback
	}
	n, err := strconv.Atoi(strings.TrimSpace(val))
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}
