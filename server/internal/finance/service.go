package finance

import (
	"context"
	"encoding/json"
	"strings"

	"fenchichun.local/server/internal/workflow"
)

type WorkflowStarter interface {
	StartInstance(ctx context.Context, bizType string, bizID, applicantID int64, deptID *int64, facts workflow.MatchFacts) (workflow.Instance, error)
	WithdrawInstance(ctx context.Context, instanceID, actorID int64) error
	FindInstance(ctx context.Context, id int64) (*workflow.Instance, error)
}

type Service struct {
	store    Store
	wf       WorkflowStarter
	m2       M2Store
	notifier Notifier
}

func NewService(store Store, wf WorkflowStarter) *Service {
	return &Service{store: store, wf: wf}
}

func (s *Service) HasPermission(ctx context.Context, userID int64, permCode string) (bool, error) {
	return s.store.HasPermission(ctx, userID, permCode)
}

func (s *Service) ListCompanies(ctx context.Context) ([]Company, error) {
	return s.store.ListCompanies(ctx)
}

func (s *Service) SaveCompany(ctx context.Context, in Company) (Company, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	if in.Code == "" || in.Name == "" {
		return Company{}, ErrInvalid
	}
	if in.Status == 0 && in.ID == 0 {
		in.Status = 1
	}
	return s.store.SaveCompany(ctx, in)
}

func (s *Service) ListExpenseTypes(ctx context.Context, enabledOnly bool) ([]ExpenseType, error) {
	return s.store.ListExpenseTypes(ctx, enabledOnly)
}

func (s *Service) SaveExpenseType(ctx context.Context, in ExpenseType) (ExpenseType, error) {
	in.Code = strings.TrimSpace(in.Code)
	in.Name = strings.TrimSpace(in.Name)
	if in.Code == "" || in.Name == "" {
		return ExpenseType{}, ErrInvalid
	}
	return s.store.SaveExpenseType(ctx, in)
}

func (s *Service) ListParties(ctx context.Context, keyword string) ([]Party, error) {
	return s.store.ListParties(ctx, keyword)
}

func (s *Service) CreateParty(ctx context.Context, in Party) (Party, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return Party{}, ErrInvalid
	}
	return s.store.CreateParty(ctx, in)
}

func (s *Service) ListPartyBankAccounts(ctx context.Context, partyID int64) ([]PartyBankAccount, error) {
	return s.store.ListPartyBankAccounts(ctx, partyID)
}

func (s *Service) SavePartyBankAccount(ctx context.Context, in PartyBankAccount) (PartyBankAccount, error) {
	if in.PartyID <= 0 || strings.TrimSpace(in.AccountName) == "" || strings.TrimSpace(in.BankName) == "" || strings.TrimSpace(in.BankAccountNo) == "" {
		return PartyBankAccount{}, ErrInvalid
	}
	if _, err := s.store.FindParty(ctx, in.PartyID); err != nil {
		return PartyBankAccount{}, err
	}
	if in.ID == 0 && in.Status == 0 {
		in.Status = 1
	}
	return s.store.SavePartyBankAccount(ctx, in)
}

func (s *Service) DeletePartyBankAccount(ctx context.Context, id int64) error {
	return s.store.DeletePartyBankAccount(ctx, id)
}

type ContractInput struct {
	CompanyID         int64           `json:"companyId"`
	ContractNo        string          `json:"contractNo"`
	Title             string          `json:"title"`
	PartyID           int64           `json:"partyId"`
	DeptID            *int64          `json:"deptId"`
	TotalAmount       Money           `json:"totalAmount"`
	SignedDate        *string         `json:"signedDate"`
	StartDate         *string         `json:"startDate"`
	EndDate           *string         `json:"endDate"`
	AttachmentFileIDs json.RawMessage `json:"attachmentFileIds"`
	Remark            string          `json:"remark"`
}

func (s *Service) ListContracts(ctx context.Context, actorID int64, q ContractQuery) (Page[Contract], error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 || q.PageSize > 100 {
		q.PageSize = 20
	}
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return Page[Contract]{}, err
	}
	return s.store.ListContracts(ctx, q, scope)
}

func (s *Service) GetContract(ctx context.Context, actorID, id int64) (*Contract, error) {
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return nil, err
	}
	c, err := s.store.FindContract(ctx, id)
	if err != nil {
		return nil, err
	}
	if !canAccess(scope, c.OwnerID, c.DeptID) {
		return nil, ErrForbidden
	}
	return c, nil
}

func (s *Service) SaveContract(ctx context.Context, actorID, id int64, in ContractInput) (Contract, error) {
	in.Title = strings.TrimSpace(in.Title)
	if in.CompanyID <= 0 || in.PartyID <= 0 || in.Title == "" || in.TotalAmount <= 0 {
		return Contract{}, ErrInvalid
	}
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return Contract{}, err
	}
	deptID := in.DeptID
	if deptID == nil {
		deptID = scope.DeptID
	}
	if id > 0 {
		old, err := s.store.FindContract(ctx, id)
		if err != nil {
			return Contract{}, err
		}
		if !canAccess(scope, old.OwnerID, old.DeptID) {
			return Contract{}, ErrForbidden
		}
	}
	c := Contract{
		ID:                id,
		CompanyID:         in.CompanyID,
		ContractNo:        strings.TrimSpace(in.ContractNo),
		Title:             in.Title,
		PartyID:           in.PartyID,
		DeptID:            deptID,
		OwnerID:           actorID,
		TotalAmount:       in.TotalAmount,
		SignedDate:        in.SignedDate,
		StartDate:         in.StartDate,
		EndDate:           in.EndDate,
		Status:            ContractActive,
		AttachmentFileIDs: in.AttachmentFileIDs,
		Remark:            strings.TrimSpace(in.Remark),
		CreateBy:          &actorID,
		UpdateBy:          &actorID,
	}
	return s.store.SaveContract(ctx, c)
}

type PlanItemInput struct {
	StageName string `json:"stageName"`
	PlanAmount Money `json:"planAmount"`
	DueDate   string `json:"dueDate"`
	SortOrder int    `json:"sortOrder"`
	Remark    string `json:"remark"`
}

func (s *Service) ReplacePaymentPlans(ctx context.Context, actorID, contractID int64, items []PlanItemInput) ([]PaymentPlan, error) {
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return nil, err
	}
	c, err := s.store.FindContract(ctx, contractID)
	if err != nil {
		return nil, err
	}
	if !canAccess(scope, c.OwnerID, c.DeptID) {
		return nil, ErrForbidden
	}
	plans := make([]PaymentPlan, 0, len(items))
	for i, it := range items {
		it.StageName = strings.TrimSpace(it.StageName)
		it.DueDate = strings.TrimSpace(it.DueDate)
		if it.StageName == "" || it.PlanAmount <= 0 || it.DueDate == "" {
			return nil, ErrInvalid
		}
		order := it.SortOrder
		if order == 0 {
			order = i + 1
		}
		plans = append(plans, PaymentPlan{
			ContractID: contractID,
			StageName:  it.StageName,
			PlanAmount: it.PlanAmount,
			DueDate:    it.DueDate,
			SortOrder:  order,
			Remark:     strings.TrimSpace(it.Remark),
		})
	}
	return s.store.ReplacePaymentPlans(ctx, contractID, plans)
}

func (s *Service) UpdateContractStatus(ctx context.Context, actorID, id int64, status string) error {
	if status != ContractActive && status != ContractCompleted && status != ContractTerminated {
		return ErrInvalid
	}
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return err
	}
	c, err := s.store.FindContract(ctx, id)
	if err != nil {
		return err
	}
	if !canAccess(scope, c.OwnerID, c.DeptID) {
		return ErrForbidden
	}
	return s.store.UpdateContractStatus(ctx, id, status, actorID)
}

type PaymentRequestInput struct {
	CompanyID          int64           `json:"companyId"`
	ExpenseTypeID      int64           `json:"expenseTypeId"`
	ContractID         *int64          `json:"contractId"`
	PlanID             *int64          `json:"planId"`
	PartyID            int64           `json:"partyId"`
	PartyBankAccountID *int64          `json:"partyBankAccountId"`
	Amount             Money           `json:"amount"`
	Purpose            string          `json:"purpose"`
	OverBudgetReason   string          `json:"overBudgetReason"`
	AttachmentFileIDs  json.RawMessage `json:"attachmentFileIds"`
	SubmitImmediately  bool            `json:"submitImmediately"`
}

func (s *Service) ListPaymentRequests(ctx context.Context, actorID int64, q PaymentRequestQuery) (Page[PaymentRequest], error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 || q.PageSize > 100 {
		q.PageSize = 20
	}
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return Page[PaymentRequest]{}, err
	}
	return s.store.ListPaymentRequests(ctx, q, scope)
}

func (s *Service) GetPaymentRequest(ctx context.Context, actorID, id int64) (*PaymentRequest, error) {
	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return nil, err
	}
	req, err := s.store.FindPaymentRequest(ctx, id)
	if err != nil {
		return nil, err
	}

	var wfInst *workflow.Instance
	if s.wf != nil && req.CurrentInstanceID != nil && *req.CurrentInstanceID > 0 {
		if inst, err := s.wf.FindInstance(ctx, *req.CurrentInstanceID); err == nil {
			wfInst = inst
		}
	}

	allowed := canAccess(scope, req.ApplicantID, req.DeptID)
	if !allowed && wfInst != nil {
		for _, t := range wfInst.Tasks {
			if t.AssigneeID == actorID {
				allowed = true
				break
			}
		}
	}
	if !allowed {
		return nil, ErrForbidden
	}

	req.WorkflowInstance = wfInst
	if req.ContractID != nil && *req.ContractID > 0 {
		if c, err := s.store.FindContract(ctx, *req.ContractID); err == nil && c != nil {
			var ratio float64
			if c.TotalAmount > 0 {
				ratio = float64(c.PaidAmount) / float64(c.TotalAmount)
			}
			req.ContractBrief = &ContractRiskBrief{
				ContractID:     c.ID,
				ContractNo:     c.ContractNo,
				Title:          c.Title,
				TotalAmount:    c.TotalAmount,
				PaidAmount:     c.PaidAmount,
				PaidRatio:      ratio,
				InvoicedAmount: c.InvoicedAmount,
				UnbilledAmount: c.UnbilledAmount,
			}
		}
	}

	if s.m2 != nil {
		if recs, err := s.m2.ListPaymentRecords(ctx, PaymentRecordQuery{RequestID: &req.ID, Page: 1, PageSize: 100}); err == nil {
			req.PaymentRecords = recs.Records
		}
		if allocs, err := s.m2.ListAllocationsByRequestID(ctx, req.ID); err == nil {
			req.InvoiceAllocations = allocs
		}
	}
	return req, nil
}

func (s *Service) SavePaymentRequest(ctx context.Context, actorID, id int64, idemKey string, in PaymentRequestInput) (PaymentRequest, error) {
	if id == 0 && strings.TrimSpace(idemKey) != "" {
		if existing, err := s.store.FindPaymentRequestByIdempotency(ctx, strings.TrimSpace(idemKey)); err != nil {
			return PaymentRequest{}, err
		} else if existing != nil {
			return *existing, nil
		}
	}

	in.Purpose = strings.TrimSpace(in.Purpose)
	in.OverBudgetReason = strings.TrimSpace(in.OverBudgetReason)
	if in.CompanyID <= 0 || in.ExpenseTypeID <= 0 || in.PartyID <= 0 || in.Amount <= 0 || in.Purpose == "" {
		return PaymentRequest{}, ErrInvalid
	}

	et, err := s.store.FindExpenseType(ctx, in.ExpenseTypeID)
	if err != nil {
		return PaymentRequest{}, err
	}
	if et.RequireContract && (in.ContractID == nil || *in.ContractID <= 0) {
		return PaymentRequest{}, ErrContractRequired
	}

	party, err := s.store.FindParty(ctx, in.PartyID)
	if err != nil {
		return PaymentRequest{}, err
	}

	var bankName, bankAcct string
	if in.PartyBankAccountID != nil && *in.PartyBankAccountID > 0 {
		acc, err := s.store.FindPartyBankAccount(ctx, *in.PartyBankAccountID)
		if err != nil {
			return PaymentRequest{}, err
		}
		if acc.PartyID != in.PartyID {
			return PaymentRequest{}, ErrInvalid
		}
		bankName = acc.BankName
		bankAcct = acc.BankAccountNo
	}

	isOverBudget := false
	if in.ContractID != nil && *in.ContractID > 0 {
		c, err := s.store.FindContract(ctx, *in.ContractID)
		if err != nil {
			return PaymentRequest{}, err
		}
		contractUsed, err := s.store.SumContractEffectiveRequests(ctx, *in.ContractID, id)
		if err != nil {
			return PaymentRequest{}, err
		}
		if contractUsed+in.Amount > c.TotalAmount {
			isOverBudget = true
		}
	}
	if in.PlanID != nil && *in.PlanID > 0 {
		plan, err := s.store.FindPaymentPlan(ctx, *in.PlanID)
		if err != nil {
			return PaymentRequest{}, err
		}
		if in.ContractID == nil || plan.ContractID != *in.ContractID {
			return PaymentRequest{}, ErrInvalid
		}
		planUsed, err := s.store.SumPlanEffectiveRequests(ctx, *in.PlanID, id)
		if err != nil {
			return PaymentRequest{}, err
		}
		if planUsed+in.Amount > plan.PlanAmount {
			isOverBudget = true
		}
	}
	if isOverBudget && in.OverBudgetReason == "" {
		return PaymentRequest{}, ErrOverBudgetReasonReq
	}

	scope, err := s.store.UserScope(ctx, actorID)
	if err != nil {
		return PaymentRequest{}, err
	}
	invStatus := InvoiceUninvoiced
	if et.DefaultNoInvoice {
		invStatus = InvoiceNotRequired
	}

	if id > 0 {
		old, err := s.store.FindPaymentRequest(ctx, id)
		if err != nil {
			return PaymentRequest{}, err
		}
		if old.ApplicantID != actorID {
			return PaymentRequest{}, ErrForbidden
		}
		if old.AuditStatus != AuditDraft && old.AuditStatus != AuditRejected && old.AuditStatus != AuditWithdrawn {
			return PaymentRequest{}, ErrInvalidState
		}
		// Preserve manual finance override only if already invoiced or confirmed, otherwise reset by expense type
		if old.InvoicedAmount > 0 {
			invStatus = old.InvoiceStatus
		}
	}

	var idemPtr *string
	if k := strings.TrimSpace(idemKey); k != "" {
		idemPtr = &k
	}
	saved, err := s.store.SavePaymentRequest(ctx, PaymentRequest{
		ID:                   id,
		CompanyID:            in.CompanyID,
		ExpenseTypeID:        in.ExpenseTypeID,
		ContractID:           in.ContractID,
		PlanID:               in.PlanID,
		PartyID:              in.PartyID,
		PayeeNameSnapshot:    party.Name,
		PayeeBankSnapshot:    bankName,
		PayeeAccountSnapshot: bankAcct,
		Amount:               in.Amount,
		IsOverBudget:         isOverBudget,
		OverBudgetReason:     in.OverBudgetReason,
		AuditStatus:          AuditDraft,
		PayStatus:            PayUnpaid,
		InvoiceStatus:        invStatus,
		ApplicantID:          actorID,
		DeptID:               scope.DeptID,
		Purpose:              in.Purpose,
		AttachmentFileIDs:    in.AttachmentFileIDs,
		IdempotencyKey:       idemPtr,
		CreateBy:             &actorID,
		UpdateBy:             &actorID,
	})
	if err != nil {
		return PaymentRequest{}, err
	}

	if in.SubmitImmediately {
		if err := s.SubmitPaymentRequest(ctx, actorID, saved.ID); err != nil {
			return PaymentRequest{}, err
		}
		saved.AuditStatus = AuditPending
	}
	return saved, nil
}

func (s *Service) SubmitPaymentRequest(ctx context.Context, actorID, id int64) error {
	req, err := s.store.FindPaymentRequest(ctx, id)
	if err != nil {
		return err
	}
	if req.ApplicantID != actorID {
		return ErrForbidden
	}
	if req.AuditStatus != AuditDraft && req.AuditStatus != AuditRejected && req.AuditStatus != AuditWithdrawn {
		return ErrInvalidState
	}
	et, err := s.store.FindExpenseType(ctx, req.ExpenseTypeID)
	if err != nil {
		return err
	}
	inst, err := s.wf.StartInstance(ctx, workflow.BizTypePaymentRequest, req.ID, actorID, req.DeptID, workflow.MatchFacts{
		AmountCents:     int64(req.Amount),
		ExpenseTypeCode: et.Code,
		CompanyID:       req.CompanyID,
	})
	if err != nil {
		return err
	}
	return s.store.UpdateRequestAudit(ctx, req.ID, AuditPending, &inst.ID)
}

func (s *Service) WithdrawPaymentRequest(ctx context.Context, actorID, id int64) error {
	req, err := s.store.FindPaymentRequest(ctx, id)
	if err != nil {
		return err
	}
	if req.ApplicantID != actorID {
		return ErrForbidden
	}
	if req.AuditStatus != AuditPending || req.CurrentInstanceID == nil {
		return ErrInvalidState
	}
	return s.wf.WithdrawInstance(ctx, *req.CurrentInstanceID, actorID)
}

// OnWorkflowFinished implements workflow.Callback.
func (s *Service) OnWorkflowFinished(ctx context.Context, bizType string, bizID, _ int64, status, _ string) error {
	if bizType != workflow.BizTypePaymentRequest {
		return nil
	}
	switch status {
	case workflow.InstanceStatusApproved:
		return s.store.UpdateRequestAudit(ctx, bizID, AuditApproved, nil)
	case workflow.InstanceStatusRejected:
		return s.store.UpdateRequestAudit(ctx, bizID, AuditRejected, nil)
	case workflow.InstanceStatusWithdrawn:
		return s.store.UpdateRequestAudit(ctx, bizID, AuditWithdrawn, nil)
	default:
		return nil
	}
}

// LoadRiskContexts implements workflow.RiskContextLoader.
func (s *Service) LoadRiskContexts(ctx context.Context, bizType string, bizIDs []int64) (map[int64]any, error) {
	if bizType != workflow.BizTypePaymentRequest {
		return map[int64]any{}, nil
	}
	return s.store.LoadRiskContexts(ctx, bizIDs)
}

func canAccess(scope ActorScope, ownerID int64, deptID *int64) bool {
	if scope.GlobalView || ownerID == scope.UserID {
		return true
	}
	if scope.DeptID != nil && deptID != nil && *scope.DeptID == *deptID {
		return true
	}
	return false
}
