package finance

import (
	"context"
	"errors"
	"testing"

	"fenchichun.local/server/internal/workflow"
)

type fakeFinStore struct {
	scopes       map[int64]ActorScope
	expenseTypes map[int64]ExpenseType
	parties      map[int64]Party
	contracts    map[int64]Contract
	requests     map[int64]PaymentRequest
	nextReqID    int64
}

func newFakeFinStore() *fakeFinStore {
	dept1 := int64(1)
	dept2 := int64(2)
	return &fakeFinStore{
		scopes: map[int64]ActorScope{
			10: {UserID: 10, DeptID: &dept1, GlobalView: false},
			11: {UserID: 11, DeptID: &dept2, GlobalView: false},
			20: {UserID: 20, DeptID: &dept2, GlobalView: true},
		},
		expenseTypes: map[int64]ExpenseType{
			1: {ID: 1, Code: "PACKAGING", Name: "包材采购", RequireContract: true, DefaultNoInvoice: false, Enabled: true},
			2: {ID: 2, Code: "TAX_SOCIAL", Name: "税费社保", RequireContract: false, DefaultNoInvoice: true, Enabled: true},
		},
		parties: map[int64]Party{
			1: {ID: 1, Name: "晋中包装印刷有限公司", IsSupplier: true},
		},
		contracts: map[int64]Contract{
			100: {ID: 100, CompanyID: 1, ContractNo: "HT-001", PartyID: 1, DeptID: &dept1, OwnerID: 10, TotalAmount: 1000000}, // 10000.00
		},
		requests:  map[int64]PaymentRequest{},
		nextReqID: 1,
	}
}

func (f *fakeFinStore) HasPermission(context.Context, int64, string) (bool, error) { return true, nil }
func (f *fakeFinStore) UserScope(_ context.Context, userID int64) (ActorScope, error) {
	return f.scopes[userID], nil
}
func (f *fakeFinStore) ListCompanies(context.Context) ([]Company, error)     { return nil, nil }
func (f *fakeFinStore) SaveCompany(context.Context, Company) (Company, error) { return Company{}, nil }
func (f *fakeFinStore) ListExpenseTypes(context.Context, bool) ([]ExpenseType, error) {
	return nil, nil
}
func (f *fakeFinStore) FindExpenseType(_ context.Context, id int64) (*ExpenseType, error) {
	et, ok := f.expenseTypes[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &et, nil
}
func (f *fakeFinStore) SaveExpenseType(context.Context, ExpenseType) (ExpenseType, error) {
	return ExpenseType{}, nil
}
func (f *fakeFinStore) ListParties(context.Context, string) ([]Party, error) { return nil, nil }
func (f *fakeFinStore) FindParty(_ context.Context, id int64) (*Party, error) {
	p, ok := f.parties[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &p, nil
}
func (f *fakeFinStore) CreateParty(context.Context, Party) (Party, error) { return Party{}, nil }
func (f *fakeFinStore) ListPartyBankAccounts(context.Context, int64) ([]PartyBankAccount, error) {
	return nil, nil
}
func (f *fakeFinStore) FindPartyBankAccount(context.Context, int64) (*PartyBankAccount, error) {
	return nil, ErrNotFound
}
func (f *fakeFinStore) SavePartyBankAccount(context.Context, PartyBankAccount) (PartyBankAccount, error) {
	return PartyBankAccount{}, nil
}
func (f *fakeFinStore) DeletePartyBankAccount(context.Context, int64) error { return nil }
func (f *fakeFinStore) ListContracts(context.Context, ContractQuery, ActorScope) (Page[Contract], error) {
	return Page[Contract]{}, nil
}
func (f *fakeFinStore) FindContract(_ context.Context, id int64) (*Contract, error) {
	c, ok := f.contracts[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &c, nil
}
func (f *fakeFinStore) SaveContract(context.Context, Contract) (Contract, error) {
	return Contract{}, nil
}
func (f *fakeFinStore) ReplacePaymentPlans(context.Context, int64, []PaymentPlan) ([]PaymentPlan, error) {
	return nil, nil
}
func (f *fakeFinStore) FindPaymentPlan(context.Context, int64) (*PaymentPlan, error) {
	return nil, ErrNotFound
}
func (f *fakeFinStore) UpdateContractStatus(context.Context, int64, string, int64) error { return nil }
func (f *fakeFinStore) SumContractEffectiveRequests(_ context.Context, contractID, excludeReqID int64) (Money, error) {
	var sum Money
	for _, r := range f.requests {
		if r.ContractID != nil && *r.ContractID == contractID && r.ID != excludeReqID &&
			(r.AuditStatus == AuditPending || r.AuditStatus == AuditApproved) {
			sum += r.Amount
		}
	}
	return sum, nil
}
func (f *fakeFinStore) SumPlanEffectiveRequests(context.Context, int64, int64) (Money, error) {
	return 0, nil
}
func (f *fakeFinStore) ListPaymentRequests(context.Context, PaymentRequestQuery, ActorScope) (Page[PaymentRequest], error) {
	return Page[PaymentRequest]{}, nil
}
func (f *fakeFinStore) FindPaymentRequest(_ context.Context, id int64) (*PaymentRequest, error) {
	r, ok := f.requests[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &r, nil
}
func (f *fakeFinStore) FindPaymentRequestByIdempotency(_ context.Context, key string) (*PaymentRequest, error) {
	for _, r := range f.requests {
		if r.IdempotencyKey != nil && *r.IdempotencyKey == key {
			cp := r
			return &cp, nil
		}
	}
	return nil, nil
}
func (f *fakeFinStore) SavePaymentRequest(_ context.Context, req PaymentRequest) (PaymentRequest, error) {
	if req.ID == 0 {
		req.ID = f.nextReqID
		f.nextReqID++
	}
	f.requests[req.ID] = req
	return req, nil
}
func (f *fakeFinStore) UpdateRequestAudit(_ context.Context, id int64, auditStatus string, instanceID *int64) error {
	r := f.requests[id]
	r.AuditStatus = auditStatus
	if instanceID != nil {
		r.CurrentInstanceID = instanceID
	}
	f.requests[id] = r
	return nil
}
func (f *fakeFinStore) LoadRiskContexts(context.Context, []int64) (map[int64]any, error) {
	return map[int64]any{}, nil
}

type fakeWF struct {
	instances map[int64]workflow.Instance
}

func (fakeWF) StartInstance(context.Context, string, int64, int64, *int64, workflow.MatchFacts) (workflow.Instance, error) {
	return workflow.Instance{ID: 555, Status: workflow.InstanceStatusRunning}, nil
}
func (fakeWF) WithdrawInstance(context.Context, int64, int64) error { return nil }
func (f fakeWF) FindInstance(_ context.Context, id int64) (*workflow.Instance, error) {
	if f.instances != nil {
		if inst, ok := f.instances[id]; ok {
			cp := inst
			return &cp, nil
		}
	}
	return nil, nil
}

func TestPaymentRequestRulesAndDataScope(t *testing.T) {
	store := newFakeFinStore()
	svc := NewService(store, fakeWF{})
	ctx := context.Background()

	// 1. Contract required for PACKAGING
	_, err := svc.SavePaymentRequest(ctx, 10, 0, "k1", PaymentRequestInput{
		CompanyID: 1, ExpenseTypeID: 1, PartyID: 1, Amount: 500000, Purpose: "无合同测试",
	})
	if !errors.Is(err, ErrContractRequired) {
		t.Fatalf("expected ErrContractRequired, got %v", err)
	}

	// 2. Over budget requires reason (contract total = 10000.00, request = 12000.00)
	cid := int64(100)
	_, err = svc.SavePaymentRequest(ctx, 10, 0, "k2", PaymentRequestInput{
		CompanyID: 1, ExpenseTypeID: 1, ContractID: &cid, PartyID: 1, Amount: 1200000, Purpose: "超额无说明",
	})
	if !errors.Is(err, ErrOverBudgetReasonReq) {
		t.Fatalf("expected ErrOverBudgetReasonReq, got %v", err)
	}

	// 3. Valid over-budget with reason + submitImmediately
	req, err := svc.SavePaymentRequest(ctx, 10, 0, "k3", PaymentRequestInput{
		CompanyID: 1, ExpenseTypeID: 1, ContractID: &cid, PartyID: 1, Amount: 1200000,
		Purpose: "追加包材", OverBudgetReason: "追加 5000 套", SubmitImmediately: true,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !req.IsOverBudget || req.AuditStatus != AuditPending || req.InvoiceStatus != InvoiceUninvoiced {
		t.Fatalf("unexpected request state: %+v", req)
	}

	// 4. DefaultNoInvoice for TAX_SOCIAL
	taxReq, err := svc.SavePaymentRequest(ctx, 10, 0, "k4", PaymentRequestInput{
		CompanyID: 1, ExpenseTypeID: 2, PartyID: 1, Amount: 300000, Purpose: "月度社保",
	})
	if err != nil {
		t.Fatalf("tax request failed: %v", err)
	}
	if taxReq.InvoiceStatus != InvoiceNotRequired {
		t.Fatalf("expected NOT_REQUIRED, got %s", taxReq.InvoiceStatus)
	}

	// 5. Data scope: user 11 (dept 2) cannot view dept 1 contract; user 20 (global) can
	if _, err := svc.GetContract(ctx, 11, 100); !errors.Is(err, ErrForbidden) {
		t.Fatalf("expected ErrForbidden for other dept user, got %v", err)
	}
	if _, err := svc.GetContract(ctx, 20, 100); err != nil {
		t.Fatalf("expected global user to access contract, got %v", err)
	}
}

func TestGetPaymentRequestAggregatesDetails(t *testing.T) {
	store := newFakeFinStore()
	m2 := newFakeM2Store(store)
	instID := int64(777)
	wf := fakeWF{
		instances: map[int64]workflow.Instance{
			instID: {
				ID:     instID,
				Status: workflow.InstanceStatusApproved,
				Tasks: []workflow.Task{
					{ID: 1, InstanceID: instID, StepOrder: 1, NodeName: "付款审批人终审", AssigneeID: 11, Status: workflow.TaskStatusApproved, Comment: "同意"},
				},
			},
		},
	}
	svc := NewService(store, wf)
	svc.SetM2Store(m2)
	ctx := context.Background()

	cid := int64(100)
	req, err := svc.SavePaymentRequest(ctx, 10, 0, "agg-1", PaymentRequestInput{
		CompanyID: 1, ExpenseTypeID: 1, ContractID: &cid, PartyID: 1, Amount: 500000, Purpose: "详情聚合测试", SubmitImmediately: true,
	})
	if err != nil {
		t.Fatalf("save payment request failed: %v", err)
	}
	_ = store.UpdateRequestAudit(ctx, req.ID, AuditApproved, &instID)

	m2.records[1] = PaymentRecord{ID: 1, RequestID: req.ID, Amount: 200000, RecordType: RecordTypePayment, BookkeepingStatus: BookkeepingUnconfirmed}
	m2.allocs[1] = InvoiceAllocation{ID: 1, InvoiceID: 9, RequestID: req.ID, AllocatedAmount: 200000}

	// Approver (user 11 from dept 2) should be able to view the request detail
	detail, err := svc.GetPaymentRequest(ctx, 11, req.ID)
	if err != nil {
		t.Fatalf("expected approver to access detail, got %v", err)
	}
	if detail.ContractBrief == nil || detail.ContractBrief.ContractNo != "HT-001" {
		t.Fatalf("expected contract brief, got %+v", detail.ContractBrief)
	}
	if detail.WorkflowInstance == nil || len(detail.WorkflowInstance.Tasks) != 1 {
		t.Fatalf("expected workflow instance with 1 task, got %+v", detail.WorkflowInstance)
	}
	if len(detail.PaymentRecords) != 1 {
		t.Fatalf("expected 1 payment record, got %d", len(detail.PaymentRecords))
	}
	if len(detail.InvoiceAllocations) != 1 {
		t.Fatalf("expected 1 invoice allocation, got %d", len(detail.InvoiceAllocations))
	}
}
