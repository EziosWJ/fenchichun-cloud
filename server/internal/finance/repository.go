package finance

import (
	"context"
	"errors"
	"fenchichun.local/server/internal/notification"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
)

type Repository struct {
	messages *notification.Repository
	db       *gorm.DB
}

func (r *Repository) WithMessages(m *notification.Repository) *Repository { r.messages = m; return r }

func NewRepository(db *gorm.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) HasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).
		Table("sys_user_role ur").
		Joins("JOIN sys_role ro ON ro.id = ur.role_id AND ro.deleted = 0 AND ro.status = 1").
		Joins("JOIN sys_role_menu rm ON rm.role_id = ro.id").
		Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1").
		Where("ur.user_id = ? AND m.permission_code = ?", userID, permCode).
		Count(&count).Error
	return count > 0, err
}

func (r *Repository) UserScope(ctx context.Context, userID int64) (ActorScope, error) {
	var user struct {
		DeptID *int64 `gorm:"column:dept_id"`
	}
	if err := r.db.WithContext(ctx).Table("sys_user").Select("dept_id").Where("id = ? AND deleted = 0", userID).Take(&user).Error; err != nil {
		return ActorScope{UserID: userID}, err
	}
	var roleCodes []string
	if err := r.db.WithContext(ctx).
		Table("sys_user_role ur").
		Joins("JOIN sys_role ro ON ro.id = ur.role_id AND ro.deleted = 0 AND ro.status = 1").
		Where("ur.user_id = ?", userID).
		Pluck("ro.role_code", &roleCodes).Error; err != nil {
		return ActorScope{UserID: userID}, err
	}
	global := false
	for _, rc := range roleCodes {
		switch strings.ToUpper(rc) {
		case "ADMIN", "BOSS", "CASHIER", "FINANCE":
			global = true
		}
	}
	return ActorScope{UserID: userID, DeptID: user.DeptID, GlobalView: global}, nil
}

func (r *Repository) ListCompanies(ctx context.Context) ([]Company, error) {
	var list []Company
	err := r.db.WithContext(ctx).Where("deleted = 0").Order("is_default DESC, id ASC").Find(&list).Error
	return list, err
}

func (r *Repository) SaveCompany(ctx context.Context, c Company) (Company, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if c.IsDefault {
			if err := tx.Model(&Company{}).Where("deleted = 0").Update("is_default", false).Error; err != nil {
				return err
			}
		}
		if c.ID == 0 {
			return tx.Create(&c).Error
		}
		res := tx.Model(&Company{}).Where("id = ? AND deleted = 0", c.ID).Updates(map[string]any{
			"code":       c.Code,
			"name":       c.Name,
			"tax_no":     c.TaxNo,
			"is_default": c.IsDefault,
			"status":     c.Status,
			"remark":     c.Remark,
		})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrNotFound
		}
		return nil
	})
	return c, err
}

func (r *Repository) ListExpenseTypes(ctx context.Context, enabledOnly bool) ([]ExpenseType, error) {
	q := r.db.WithContext(ctx).Where("deleted = 0")
	if enabledOnly {
		q = q.Where("enabled = TRUE")
	}
	var list []ExpenseType
	err := q.Order("sort_order ASC, id ASC").Find(&list).Error
	return list, err
}

func (r *Repository) FindExpenseType(ctx context.Context, id int64) (*ExpenseType, error) {
	var et ExpenseType
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&et).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &et, err
}

func (r *Repository) SaveExpenseType(ctx context.Context, et ExpenseType) (ExpenseType, error) {
	if et.ID == 0 {
		return et, r.db.WithContext(ctx).Create(&et).Error
	}
	res := r.db.WithContext(ctx).Model(&ExpenseType{}).Where("id = ? AND deleted = 0", et.ID).Updates(map[string]any{
		"code":               et.Code,
		"name":               et.Name,
		"require_contract":   et.RequireContract,
		"default_no_invoice": et.DefaultNoInvoice,
		"sort_order":         et.SortOrder,
		"enabled":            et.Enabled,
		"remark":             et.Remark,
	})
	if res.Error != nil {
		return et, res.Error
	}
	if res.RowsAffected == 0 {
		return et, ErrNotFound
	}
	return et, nil
}

func (r *Repository) ListParties(ctx context.Context, keyword string) ([]Party, error) {
	q := r.db.WithContext(ctx).Model(&Party{}).Where("enabled = TRUE")
	if kw := strings.TrimSpace(keyword); kw != "" {
		like := "%" + kw + "%"
		q = q.Where("name LIKE ? OR short_name LIKE ? OR code LIKE ?", like, like, like)
	}
	var list []Party
	err := q.Order("id ASC").Limit(200).Find(&list).Error
	return list, err
}

func (r *Repository) FindParty(ctx context.Context, id int64) (*Party, error) {
	var p Party
	err := r.db.WithContext(ctx).Where("id = ?", id).Take(&p).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &p, err
}

func (r *Repository) CreateParty(ctx context.Context, p Party) (Party, error) {
	if p.Code == "" {
		p.Code = fmt.Sprintf("FIN-P-%d", time.Now().UnixNano()%100000000)
	}
	if p.Nature == "" {
		p.Nature = "COMPANY"
	}
	p.IsSupplier = true
	p.Enabled = true
	err := r.db.WithContext(ctx).Create(&p).Error
	return p, err
}

func (r *Repository) ListPartyBankAccounts(ctx context.Context, partyID int64) ([]PartyBankAccount, error) {
	var list []PartyBankAccount
	err := r.db.WithContext(ctx).Where("party_id = ? AND deleted = 0", partyID).Order("is_default DESC, id ASC").Find(&list).Error
	return list, err
}

func (r *Repository) FindPartyBankAccount(ctx context.Context, id int64) (*PartyBankAccount, error) {
	var acc PartyBankAccount
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&acc).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &acc, err
}

func (r *Repository) SavePartyBankAccount(ctx context.Context, acc PartyBankAccount) (PartyBankAccount, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if acc.IsDefault {
			if err := tx.Model(&PartyBankAccount{}).Where("party_id = ? AND deleted = 0", acc.PartyID).Update("is_default", false).Error; err != nil {
				return err
			}
		}
		if acc.ID == 0 {
			return tx.Create(&acc).Error
		}
		res := tx.Model(&PartyBankAccount{}).Where("id = ? AND party_id = ? AND deleted = 0", acc.ID, acc.PartyID).Updates(map[string]any{
			"account_name":    acc.AccountName,
			"bank_name":       acc.BankName,
			"bank_account_no": acc.BankAccountNo,
			"is_default":      acc.IsDefault,
			"status":          acc.Status,
			"remark":          acc.Remark,
		})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected == 0 {
			return ErrNotFound
		}
		return nil
	})
	return acc, err
}

func (r *Repository) DeletePartyBankAccount(ctx context.Context, id int64) error {
	res := r.db.WithContext(ctx).Model(&PartyBankAccount{}).Where("id = ? AND deleted = 0", id).Update("deleted", 1)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) ListContracts(ctx context.Context, q ContractQuery, scope ActorScope) (Page[Contract], error) {
	dbq := r.db.WithContext(ctx).Table("fin_contract c").Where("c.deleted = 0")
	if !scope.GlobalView {
		if scope.DeptID != nil {
			dbq = dbq.Where("(c.owner_id = ? OR c.dept_id = ?)", scope.UserID, *scope.DeptID)
		} else {
			dbq = dbq.Where("c.owner_id = ?", scope.UserID)
		}
	}
	if q.CompanyID != nil && *q.CompanyID > 0 {
		dbq = dbq.Where("c.company_id = ?", *q.CompanyID)
	}
	if q.PartyID != nil && *q.PartyID > 0 {
		dbq = dbq.Where("c.party_id = ?", *q.PartyID)
	}
	if q.Status != "" {
		dbq = dbq.Where("c.status = ?", q.Status)
	}
	if kw := strings.TrimSpace(q.Keyword); kw != "" {
		like := "%" + kw + "%"
		dbq = dbq.Where("(c.contract_no LIKE ? OR c.title LIKE ?)", like, like)
	}

	var res Page[Contract]
	res.Page, res.PageSize = q.Page, q.PageSize
	if err := dbq.Count(&res.Total).Error; err != nil {
		return res, err
	}
	var rows []Contract
	err := dbq.
		Select("c.*, p.name AS party_name, d.dept_name, u.nickname AS owner_name").
		Joins("LEFT JOIN wb_cloud_party p ON p.id = c.party_id").
		Joins("LEFT JOIN sys_dept d ON d.id = c.dept_id").
		Joins("LEFT JOIN sys_user u ON u.id = c.owner_id").
		Order("c.id DESC").
		Offset((q.Page - 1) * q.PageSize).
		Limit(q.PageSize).
		Scan(&rows).Error
	if err != nil {
		return res, err
	}
	if len(rows) > 0 {
		if err := r.attachContractMetrics(ctx, rows); err != nil {
			return res, err
		}
	}
	res.Records = rows
	return res, nil
}

func (r *Repository) attachContractMetrics(ctx context.Context, contracts []Contract) error {
	ids := make([]int64, len(contracts))
	for i := range contracts {
		ids[i] = contracts[i].ID
	}
	var agg []struct {
		ContractID int64 `gorm:"column:contract_id"`
		ReqSum     Money `gorm:"column:req_sum"`
		PaidSum    Money `gorm:"column:paid_sum"`
		InvSum     Money `gorm:"column:inv_sum"`
	}
	err := r.db.WithContext(ctx).
		Table("fin_payment_request").
		Select("contract_id, COALESCE(SUM(amount) FILTER (WHERE audit_status IN ('PENDING','APPROVED')), 0) AS req_sum, COALESCE(SUM(paid_amount), 0) AS paid_sum, COALESCE(SUM(invoiced_amount), 0) AS inv_sum").
		Where("deleted = 0 AND contract_id IN ?", ids).
		Group("contract_id").
		Scan(&agg).Error
	if err != nil {
		return err
	}
	byID := make(map[int64]struct{ req, paid, inv Money }, len(agg))
	for _, a := range agg {
		byID[a.ContractID] = struct{ req, paid, inv Money }{a.ReqSum, a.PaidSum, a.InvSum}
	}
	for i := range contracts {
		m := byID[contracts[i].ID]
		contracts[i].RequestedAmount = m.req
		contracts[i].PaidAmount = m.paid
		contracts[i].InvoicedAmount = m.inv
		if m.paid > m.inv {
			contracts[i].UnbilledAmount = m.paid - m.inv
		}
	}
	return nil
}

func (r *Repository) FindContract(ctx context.Context, id int64) (*Contract, error) {
	var c Contract
	err := r.db.WithContext(ctx).
		Table("fin_contract c").
		Select("c.*, p.name AS party_name, d.dept_name, u.nickname AS owner_name").
		Joins("LEFT JOIN wb_cloud_party p ON p.id = c.party_id").
		Joins("LEFT JOIN sys_dept d ON d.id = c.dept_id").
		Joins("LEFT JOIN sys_user u ON u.id = c.owner_id").
		Where("c.id = ? AND c.deleted = 0", id).
		Take(&c).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	tmp := []Contract{c}
	if err := r.attachContractMetrics(ctx, tmp); err != nil {
		return nil, err
	}
	c = tmp[0]
	var plans []PaymentPlan
	if err := r.db.WithContext(ctx).Where("contract_id = ? AND deleted = 0", c.ID).Order("sort_order ASC, id ASC").Find(&plans).Error; err != nil {
		return nil, err
	}
	c.Plans = plans
	return &c, nil
}

func (r *Repository) SaveContract(ctx context.Context, c Contract) (Contract, error) {
	if c.ID == 0 {
		if c.ContractNo == "" {
			c.ContractNo = fmt.Sprintf("HT-%s-%d", time.Now().Format("20060102"), time.Now().UnixNano()%10000)
		}
		if len(c.AttachmentFileIDs) == 0 {
			c.AttachmentFileIDs = []byte("[]")
		}
		return c, r.db.WithContext(ctx).Create(&c).Error
	}
	updates := map[string]any{
		"company_id":          c.CompanyID,
		"title":               c.Title,
		"party_id":            c.PartyID,
		"dept_id":             c.DeptID,
		"total_amount":        c.TotalAmount,
		"signed_date":         c.SignedDate,
		"start_date":          c.StartDate,
		"end_date":            c.EndDate,
		"attachment_file_ids": c.AttachmentFileIDs,
		"remark":              c.Remark,
		"update_by":           c.UpdateBy,
	}
	res := r.db.WithContext(ctx).Model(&Contract{}).Where("id = ? AND deleted = 0", c.ID).Updates(updates)
	if res.Error != nil {
		return c, res.Error
	}
	if res.RowsAffected == 0 {
		return c, ErrNotFound
	}
	return c, nil
}

func (r *Repository) ReplacePaymentPlans(ctx context.Context, contractID int64, plans []PaymentPlan) ([]PaymentPlan, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&PaymentPlan{}).Where("contract_id = ? AND deleted = 0", contractID).Update("deleted", 1).Error; err != nil {
			return err
		}
		for i := range plans {
			plans[i].ID = 0
			plans[i].ContractID = contractID
			plans[i].Deleted = 0
			if err := tx.Create(&plans[i]).Error; err != nil {
				return err
			}
		}
		return nil
	})
	return plans, err
}

func (r *Repository) FindPaymentPlan(ctx context.Context, id int64) (*PaymentPlan, error) {
	var p PaymentPlan
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&p).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &p, err
}

func (r *Repository) UpdateContractStatus(ctx context.Context, id int64, status string, actorID int64) error {
	res := r.db.WithContext(ctx).Model(&Contract{}).Where("id = ? AND deleted = 0", id).Updates(map[string]any{
		"status":    status,
		"update_by": actorID,
	})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) SumContractEffectiveRequests(ctx context.Context, contractID, excludeReqID int64) (Money, error) {
	var sum Money
	err := r.db.WithContext(ctx).Table("fin_payment_request").
		Select("COALESCE(SUM(amount), 0)").
		Where("deleted = 0 AND contract_id = ? AND id <> ? AND audit_status IN ('PENDING','APPROVED')", contractID, excludeReqID).
		Scan(&sum).Error
	return sum, err
}

func (r *Repository) SumPlanEffectiveRequests(ctx context.Context, planID, excludeReqID int64) (Money, error) {
	var sum Money
	err := r.db.WithContext(ctx).Table("fin_payment_request").
		Select("COALESCE(SUM(amount), 0)").
		Where("deleted = 0 AND plan_id = ? AND id <> ? AND audit_status IN ('PENDING','APPROVED')", planID, excludeReqID).
		Scan(&sum).Error
	return sum, err
}

func (r *Repository) ListPaymentRequests(ctx context.Context, q PaymentRequestQuery, scope ActorScope) (Page[PaymentRequest], error) {
	dbq := r.db.WithContext(ctx).Table("fin_payment_request r").Where("r.deleted = 0")
	if q.Mine {
		dbq = dbq.Where("r.applicant_id = ?", scope.UserID)
	} else if !scope.GlobalView {
		if scope.DeptID != nil {
			dbq = dbq.Where("(r.applicant_id = ? OR r.dept_id = ?)", scope.UserID, *scope.DeptID)
		} else {
			dbq = dbq.Where("r.applicant_id = ?", scope.UserID)
		}
	}
	if q.CompanyID != nil && *q.CompanyID > 0 {
		dbq = dbq.Where("r.company_id = ?", *q.CompanyID)
	}
	if q.ContractID != nil && *q.ContractID > 0 {
		dbq = dbq.Where("r.contract_id = ?", *q.ContractID)
	}
	if q.PartyID != nil && *q.PartyID > 0 {
		dbq = dbq.Where("r.party_id = ?", *q.PartyID)
	}
	if q.AuditStatus != "" {
		dbq = dbq.Where("r.audit_status = ?", q.AuditStatus)
	}
	if q.PayStatus != "" {
		dbq = dbq.Where("r.pay_status = ?", q.PayStatus)
	}
	if q.InvoiceStatus != "" {
		dbq = dbq.Where("r.invoice_status = ?", q.InvoiceStatus)
	}
	if q.IsOverBudget != nil {
		dbq = dbq.Where("r.is_over_budget = ?", *q.IsOverBudget)
	}
	if kw := strings.TrimSpace(q.Keyword); kw != "" {
		like := "%" + kw + "%"
		dbq = dbq.Where("(r.request_no LIKE ? OR r.payee_name_snapshot LIKE ? OR r.purpose LIKE ?)", like, like, like)
	}

	var res Page[PaymentRequest]
	res.Page, res.PageSize = q.Page, q.PageSize
	if err := dbq.Count(&res.Total).Error; err != nil {
		return res, err
	}
	err := dbq.
		Select("r.*, et.name AS expense_type_name, c.contract_no, u.nickname AS applicant_name, d.dept_name").
		Joins("LEFT JOIN fin_expense_type et ON et.id = r.expense_type_id").
		Joins("LEFT JOIN fin_contract c ON c.id = r.contract_id").
		Joins("LEFT JOIN sys_user u ON u.id = r.applicant_id").
		Joins("LEFT JOIN sys_dept d ON d.id = r.dept_id").
		Order("r.id DESC").
		Offset((q.Page - 1) * q.PageSize).
		Limit(q.PageSize).
		Scan(&res.Records).Error
	return res, err
}

func (r *Repository) FindPaymentRequest(ctx context.Context, id int64) (*PaymentRequest, error) {
	var row PaymentRequest
	err := r.db.WithContext(ctx).
		Table("fin_payment_request r").
		Select("r.*, comp.name AS company_name, et.name AS expense_type_name, c.contract_no, u.nickname AS applicant_name, d.dept_name").
		Joins("LEFT JOIN fin_company comp ON comp.id = r.company_id").
		Joins("LEFT JOIN fin_expense_type et ON et.id = r.expense_type_id").
		Joins("LEFT JOIN fin_contract c ON c.id = r.contract_id").
		Joins("LEFT JOIN sys_user u ON u.id = r.applicant_id").
		Joins("LEFT JOIN sys_dept d ON d.id = r.dept_id").
		Where("r.id = ? AND r.deleted = 0", id).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &row, err
}

func (r *Repository) FindPaymentRequestByIdempotency(ctx context.Context, key string) (*PaymentRequest, error) {
	var row PaymentRequest
	err := r.db.WithContext(ctx).Where("idempotency_key = ? AND deleted = 0", key).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &row, err
}

func (r *Repository) SavePaymentRequest(ctx context.Context, req PaymentRequest) (PaymentRequest, error) {
	if req.ID == 0 {
		if req.RequestNo == "" {
			req.RequestNo = fmt.Sprintf("PR-%s-%d", time.Now().Format("20060102"), time.Now().UnixNano()%10000)
		}
		if len(req.AttachmentFileIDs) == 0 {
			req.AttachmentFileIDs = []byte("[]")
		}
		return req, r.db.WithContext(ctx).Create(&req).Error
	}
	res := r.db.WithContext(ctx).Model(&PaymentRequest{}).Where("id = ? AND deleted = 0", req.ID).Updates(map[string]any{
		"company_id":             req.CompanyID,
		"expense_type_id":        req.ExpenseTypeID,
		"contract_id":            req.ContractID,
		"plan_id":                req.PlanID,
		"party_id":               req.PartyID,
		"payee_name_snapshot":    req.PayeeNameSnapshot,
		"payee_bank_snapshot":    req.PayeeBankSnapshot,
		"payee_account_snapshot": req.PayeeAccountSnapshot,
		"amount":                 req.Amount,
		"is_over_budget":         req.IsOverBudget,
		"over_budget_reason":     req.OverBudgetReason,
		"invoice_status":         req.InvoiceStatus,
		"purpose":                req.Purpose,
		"attachment_file_ids":    req.AttachmentFileIDs,
		"update_by":              req.UpdateBy,
	})
	if res.Error != nil {
		return req, res.Error
	}
	if res.RowsAffected == 0 {
		return req, ErrNotFound
	}
	return req, nil
}

func (r *Repository) UpdateRequestAudit(ctx context.Context, id int64, auditStatus string, instanceID *int64) error {
	updates := map[string]any{"audit_status": auditStatus}
	if instanceID != nil {
		updates["current_instance_id"] = *instanceID
	}
	res := r.db.WithContext(ctx).Model(&PaymentRequest{}).Where("id = ? AND deleted = 0", id).Updates(updates)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) LoadRiskContexts(ctx context.Context, requestIDs []int64) (map[int64]any, error) {
	out := make(map[int64]any, len(requestIDs))
	if len(requestIDs) == 0 {
		return out, nil
	}
	var rows []struct {
		ID                   int64  `gorm:"column:id"`
		RequestNo            string `gorm:"column:request_no"`
		CompanyID            int64  `gorm:"column:company_id"`
		CompanyName          string `gorm:"column:company_name"`
		ExpenseTypeName      string `gorm:"column:expense_type_name"`
		PartyID              int64  `gorm:"column:party_id"`
		PayeeNameSnapshot    string `gorm:"column:payee_name_snapshot"`
		PayeeBankSnapshot    string `gorm:"column:payee_bank_snapshot"`
		PayeeAccountSnapshot string `gorm:"column:payee_account_snapshot"`
		ApplicantName        string `gorm:"column:applicant_name"`
		DeptName             string `gorm:"column:dept_name"`
		Purpose              string `gorm:"column:purpose"`
		Amount               Money  `gorm:"column:amount"`
		IsOverBudget         bool   `gorm:"column:is_over_budget"`
		OverBudgetReason     string `gorm:"column:over_budget_reason"`
		ContractID           *int64 `gorm:"column:contract_id"`
		ContractNo           string `gorm:"column:contract_no"`
		ContractTitle        string `gorm:"column:contract_title"`
		ContractTotal        Money  `gorm:"column:contract_total"`
	}
	err := r.db.WithContext(ctx).
		Table("fin_payment_request r").
		Select(`r.id, r.request_no, r.company_id, co.name AS company_name, et.name AS expense_type_name,
			r.party_id, r.payee_name_snapshot, r.payee_bank_snapshot, r.payee_account_snapshot,
			u.nickname AS applicant_name, COALESCE(d.dept_name, '') AS dept_name,
			r.purpose, r.amount, r.is_over_budget, r.over_budget_reason,
			r.contract_id, COALESCE(c.contract_no, '') AS contract_no, COALESCE(c.title, '') AS contract_title, COALESCE(c.total_amount, 0) AS contract_total`).
		Joins("LEFT JOIN fin_company co ON co.id = r.company_id").
		Joins("LEFT JOIN fin_expense_type et ON et.id = r.expense_type_id").
		Joins("LEFT JOIN sys_user u ON u.id = r.applicant_id").
		Joins("LEFT JOIN sys_dept d ON d.id = r.dept_id").
		Joins("LEFT JOIN fin_contract c ON c.id = r.contract_id").
		Where("r.id IN ? AND r.deleted = 0", requestIDs).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}

	contractIDs := make([]int64, 0)
	partyIDs := make([]int64, 0)
	for _, row := range rows {
		if row.ContractID != nil {
			contractIDs = append(contractIDs, *row.ContractID)
		}
		partyIDs = append(partyIDs, row.PartyID)
	}

	contractAgg := map[int64]struct{ paid, inv Money }{}
	if len(contractIDs) > 0 {
		var cRows []struct {
			ContractID int64 `gorm:"column:contract_id"`
			PaidSum    Money `gorm:"column:paid_sum"`
			InvSum     Money `gorm:"column:inv_sum"`
		}
		if err := r.db.WithContext(ctx).Table("fin_payment_request").
			Select("contract_id, COALESCE(SUM(paid_amount), 0) AS paid_sum, COALESCE(SUM(invoiced_amount), 0) AS inv_sum").
			Where("deleted = 0 AND contract_id IN ?", contractIDs).Group("contract_id").Scan(&cRows).Error; err != nil {
			return nil, err
		}
		for _, cr := range cRows {
			contractAgg[cr.ContractID] = struct{ paid, inv Money }{cr.PaidSum, cr.InvSum}
		}
	}

	partyAgg := map[int64]struct{ paid, inv Money }{}
	if len(partyIDs) > 0 {
		var pRows []struct {
			PartyID int64 `gorm:"column:party_id"`
			PaidSum Money `gorm:"column:paid_sum"`
			InvSum  Money `gorm:"column:inv_sum"`
		}
		if err := r.db.WithContext(ctx).Table("fin_payment_request").
			Select("party_id, COALESCE(SUM(paid_amount), 0) AS paid_sum, COALESCE(SUM(invoiced_amount), 0) AS inv_sum").
			Where("deleted = 0 AND party_id IN ?", partyIDs).Group("party_id").Scan(&pRows).Error; err != nil {
			return nil, err
		}
		for _, pr := range pRows {
			partyAgg[pr.PartyID] = struct{ paid, inv Money }{pr.PaidSum, pr.InvSum}
		}
	}

	for _, row := range rows {
		pa := partyAgg[row.PartyID]
		partyUnbilled := Money(0)
		if pa.paid > pa.inv {
			partyUnbilled = pa.paid - pa.inv
		}
		rc := RiskContext{
			RequestNo:        row.RequestNo,
			CompanyName:      row.CompanyName,
			ExpenseTypeName:  row.ExpenseTypeName,
			PartyName:        row.PayeeNameSnapshot,
			PayeeBank:        row.PayeeBankSnapshot,
			PayeeAccount:     row.PayeeAccountSnapshot,
			ApplicantName:    row.ApplicantName,
			DeptName:         row.DeptName,
			Purpose:          row.Purpose,
			RequestAmount:    row.Amount,
			IsOverBudget:     row.IsOverBudget,
			OverBudgetReason: row.OverBudgetReason,
			PartyGlobal: PartyRiskBrief{
				PaidAmount:     pa.paid,
				InvoicedAmount: pa.inv,
				UnbilledAmount: partyUnbilled,
			},
		}
		if row.ContractID != nil {
			ca := contractAgg[*row.ContractID]
			unbilled := Money(0)
			if ca.paid > ca.inv {
				unbilled = ca.paid - ca.inv
			}
			ratio := 0.0
			if row.ContractTotal > 0 {
				ratio = float64(ca.paid) / float64(row.ContractTotal)
			}
			rc.Contract = &ContractRiskBrief{
				ContractID:     *row.ContractID,
				ContractNo:     row.ContractNo,
				Title:          row.ContractTitle,
				TotalAmount:    row.ContractTotal,
				PaidAmount:     ca.paid,
				PaidRatio:      ratio,
				InvoicedAmount: ca.inv,
				UnbilledAmount: unbilled,
			}
		}
		out[row.ID] = rc
	}
	return out, nil
}
