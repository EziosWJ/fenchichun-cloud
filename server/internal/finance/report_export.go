package finance

import (
	"context"
	"fmt"
	"time"
)

func paymentMonth(now time.Time) (string, string) {
	local := now.In(time.FixedZone("Asia/Shanghai", 8*3600))
	first := time.Date(local.Year(), local.Month(), 1, 0, 0, 0, 0, local.Location())
	return first.Format(time.DateOnly), first.AddDate(0, 1, 0).Format(time.DateOnly)
}
func (r *Repository) GetDashboardSummary(ctx context.Context, companyID *int64, dueDays int) (DashboardSummary, error) {
	var summary DashboardSummary

	qBal := r.db.WithContext(ctx).Table("fin_bank_account").
		Select("account_type, COALESCE(SUM(current_balance), 0) AS total, COUNT(*) AS count").
		Where("deleted = 0 AND status = 1")
	if companyID != nil && *companyID > 0 {
		qBal = qBal.Where("company_id = ?", *companyID)
	}
	if err := qBal.Group("account_type").Scan(&summary.Balances).Error; err != nil {
		return summary, err
	}

	now := time.Now().In(time.FixedZone("Asia/Shanghai", 8*3600))
	monthStart, nextMonth := paymentMonth(now)
	qMonth := r.db.WithContext(ctx).Table("fin_payment_record").
		Select("COALESCE(SUM(amount), 0)").
		Where("deleted = 0 AND pay_date >= ? AND pay_date < ?", monthStart, nextMonth)
	if companyID != nil && *companyID > 0 {
		qMonth = qMonth.Where("company_id = ?", *companyID)
	}
	if err := qMonth.Scan(&summary.MonthPaidAmount).Error; err != nil {
		return summary, err
	}

	qUnbilled := r.db.WithContext(ctx).Table("fin_payment_request").
		Select("COALESCE(SUM(GREATEST(paid_amount - invoiced_amount, 0)), 0)").
		Where("deleted = 0 AND invoice_status <> ?", InvoiceNotRequired)
	if companyID != nil && *companyID > 0 {
		qUnbilled = qUnbilled.Where("company_id = ?", *companyID)
	}
	if err := qUnbilled.Scan(&summary.TotalUnbilled).Error; err != nil {
		return summary, err
	}

	qCashier := r.db.WithContext(ctx).Table("fin_payment_request").
		Where("deleted = 0 AND audit_status = ? AND pay_status <> ?", AuditApproved, PayPaid)
	if companyID != nil && *companyID > 0 {
		qCashier = qCashier.Where("company_id = ?", *companyID)
	}
	if err := qCashier.Count(&summary.PendingCashierCnt).Error; err != nil {
		return summary, err
	}

	deadline := now.AddDate(0, 0, dueDays).Format("2006-01-02")
	qDue := r.db.WithContext(ctx).Table("fin_payment_plan p").
		Joins("JOIN fin_contract c ON c.id = p.contract_id AND c.deleted = 0 AND c.status = ?", ContractActive).
		Where("p.deleted = 0 AND p.due_date <= ?", deadline)
	if companyID != nil && *companyID > 0 {
		qDue = qDue.Where("c.company_id = ?", *companyID)
	}
	if err := qDue.Count(&summary.DuePlanCount).Error; err != nil {
		return summary, err
	}
	return summary, nil
}

func (r *Repository) ListUnbilledReport(ctx context.Context, companyID *int64) ([]UnbilledReportItem, error) {
	q := r.db.WithContext(ctx).Table("fin_payment_request r").
		Select(`r.party_id, MAX(r.payee_name_snapshot) AS party_name,
			COALESCE(SUM(r.paid_amount), 0) AS paid_amount,
			COALESCE(SUM(r.invoiced_amount), 0) AS invoiced_amount,
			COALESCE(SUM(GREATEST(r.paid_amount - r.invoiced_amount, 0)), 0) AS unbilled_amount,
			COUNT(*) AS request_count`).
		Where("r.deleted = 0 AND r.invoice_status <> ? AND r.paid_amount > 0", InvoiceNotRequired)
	if companyID != nil && *companyID > 0 {
		q = q.Where("r.company_id = ?", *companyID)
	}
	var rows []UnbilledReportItem
	err := q.Group("r.party_id").Order("unbilled_amount DESC").Scan(&rows).Error
	return rows, err
}

func (r *Repository) ListBookkeepingExportRows(ctx context.Context, companyID *int64) ([]PaymentRecord, error) {
	q := r.db.WithContext(ctx).Table("fin_payment_record pr").
		Select("pr.*, req.request_no, req.payee_name_snapshot AS payee_name, ba.account_name AS bank_account_name, u.nickname AS cashier_name").
		Joins("LEFT JOIN fin_payment_request req ON req.id = pr.request_id").
		Joins("LEFT JOIN fin_bank_account ba ON ba.id = pr.bank_account_id").
		Joins("LEFT JOIN sys_user u ON u.id = pr.cashier_id").
		Where("pr.deleted = 0 AND pr.bookkeeping_status = ?", BookkeepingConfirmed)
	if companyID != nil && *companyID > 0 {
		q = q.Where("pr.company_id = ?", *companyID)
	}
	var rows []PaymentRecord
	err := q.Order("pr.pay_date DESC, pr.id DESC").Scan(&rows).Error
	return rows, err
}

func (s *Service) GetDashboardSummary(ctx context.Context, companyID *int64) (DashboardSummary, error) {
	return s.m2.GetDashboardSummary(ctx, companyID, 7)
}

func (s *Service) ListUnbilledReport(ctx context.Context, companyID *int64) ([]UnbilledReportItem, error) {
	return s.m2.ListUnbilledReport(ctx, companyID)
}

func (s *Service) ExportBookkeepingXLSX(ctx context.Context, companyID *int64) ([]byte, error) {
	rows, err := s.m2.ListBookkeepingExportRows(ctx, companyID)
	if err != nil {
		return nil, err
	}
	headers := []string{"流水ID", "记录类型", "付款申请单号", "收款方", "资金账户", "付款方式", "实付金额(元)", "付款日期", "票据号", "出纳", "确认记账时间", "备注"}
	data := make([][]string, 0, len(rows))
	for _, r := range rows {
		confTime := ""
		if r.ConfirmedAt != nil {
			confTime = r.ConfirmedAt.Format("2006-01-02 15:04:05")
		}
		data = append(data, []string{
			fmt.Sprint(r.ID),
			r.RecordType,
			r.RequestNo,
			r.PayeeName,
			r.BankAccountName,
			r.PaymentMethod,
			r.Amount.String(),
			r.PayDate,
			r.BillNo,
			r.CashierName,
			confTime,
			r.Remark,
		})
	}
	return BuildSimpleXLSX("记账确认明细", headers, data)
}

func (s *Service) ExportUnbilledXLSX(ctx context.Context, companyID *int64) ([]byte, error) {
	rows, err := s.m2.ListUnbilledReport(ctx, companyID)
	if err != nil {
		return nil, err
	}
	headers := []string{"收款方ID", "收款方名称", "累计实付(元)", "累计已回票(元)", "当前欠票(元)", "关联申请数"}
	data := make([][]string, 0, len(rows))
	for _, r := range rows {
		data = append(data, []string{
			fmt.Sprint(r.PartyID),
			r.PartyName,
			r.PaidAmount.String(),
			r.InvoicedAmount.String(),
			r.UnbilledAmount.String(),
			fmt.Sprint(r.RequestCount),
		})
	}
	return BuildSimpleXLSX("欠票风控台账", headers, data)
}
