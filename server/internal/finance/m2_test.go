package finance

import (
	"context"
	"errors"
	"testing"
)

type fakeM2Store struct {
	base            *fakeFinStore
	configs         map[string]string
	approvedBy      map[int64]bool
	permUsers       map[string][]int64
	accounts        map[int64]BankAccount
	records         map[int64]PaymentRecord
	invoices        map[int64]Invoice
	allocs          map[int64]InvoiceAllocation
	nextRecID       int64
	nextAllocID     int64
	reminded        map[string]bool
	duePlans        []ReminderCandidatePlan
	chaseCandidates []ReminderCandidateInvoice
}

func newFakeM2Store(base *fakeFinStore) *fakeM2Store {
	return &fakeM2Store{
		base:       base,
		configs:    map[string]string{"finance.balance_strict_check": "false"},
		approvedBy: map[int64]bool{},
		permUsers:  map[string][]int64{"finance:invoices": {30}, "finance:bookkeeping": {30}},
		accounts: map[int64]BankAccount{
			1: {ID: 1, CompanyID: 1, AccountName: "工行基本户", AccountType: AccountTypeBankCurrent, CurrentBalance: 500000},     // 5000.00
			2: {ID: 2, CompanyID: 1, AccountName: "承兑票据专户", AccountType: AccountTypeAcceptanceBill, CurrentBalance: 0}, // 承兑户
		},
		records:     map[int64]PaymentRecord{},
		invoices:    map[int64]Invoice{1: {ID: 1, CompanyID: 1, InvoiceNo: "0001", TotalAmount: 1000000}},
		allocs:      map[int64]InvoiceAllocation{},
		nextRecID:   1,
		nextAllocID: 1,
		reminded:    map[string]bool{},
	}
}

func (f *fakeM2Store) GetConfigValue(_ context.Context, key string) (string, error) {
	return f.configs[key], nil
}
func (f *fakeM2Store) IsRequestApprovedBy(_ context.Context, _ int64, userID int64) (bool, error) {
	return f.approvedBy[userID], nil
}
func (f *fakeM2Store) ListPermissionUserIDs(_ context.Context, permCodes ...string) ([]int64, error) {
	var ids []int64
	seen := make(map[int64]bool)
	for _, code := range permCodes {
		for _, id := range f.permUsers[code] {
			if !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	return ids, nil
}
func (f *fakeM2Store) ListBankAccounts(context.Context, *int64, string) ([]BankAccount, error) {
	return nil, nil
}
func (f *fakeM2Store) FindBankAccount(_ context.Context, id int64) (*BankAccount, error) {
	ba, ok := f.accounts[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &ba, nil
}
func (f *fakeM2Store) SaveBankAccount(_ context.Context, acc BankAccount, _ int64) (BankAccount, error) {
	return acc, nil
}
func (f *fakeM2Store) RecordBankReceipt(context.Context, int64, Money, string, string, int64) (AccountTxn, error) {
	return AccountTxn{}, nil
}
func (f *fakeM2Store) TransferBankAccounts(context.Context, int64, int64, Money, string, string, int64) error {
	return nil
}
func (f *fakeM2Store) ListAccountTxns(context.Context, int64, int, int) (Page[AccountTxn], error) {
	return Page[AccountTxn]{}, nil
}
func (f *fakeM2Store) ListCashierQueue(context.Context, *int64, int, int) (Page[PaymentRequest], error) {
	return Page[PaymentRequest]{}, nil
}
func (f *fakeM2Store) CashierReturnRequest(context.Context, int64, int64, string) (*PaymentRequest, error) {
	return nil, nil
}
func (f *fakeM2Store) FindPaymentRecord(_ context.Context, id int64) (*PaymentRecord, error) {
	rec, ok := f.records[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &rec, nil
}
func (f *fakeM2Store) FindPaymentRecordByIdempotency(_ context.Context, key string) (*PaymentRecord, error) {
	for _, r := range f.records {
		if r.IdempotencyKey != nil && *r.IdempotencyKey == key {
			cp := r
			return &cp, nil
		}
	}
	return nil, nil
}
func (f *fakeM2Store) ListPaymentRecords(_ context.Context, q PaymentRecordQuery) (Page[PaymentRecord], error) {
	var out []PaymentRecord
	for _, r := range f.records {
		if q.RequestID != nil && r.RequestID != *q.RequestID {
			continue
		}
		out = append(out, r)
	}
	return Page[PaymentRecord]{Records: out, Total: int64(len(out)), Page: 1, PageSize: 100}, nil
}
func (f *fakeM2Store) CreatePaymentRecordTx(_ context.Context, rec PaymentRecord, strict bool) (PaymentRecordResult, error) {
	req := f.base.requests[rec.RequestID]
	if req.AuditStatus != AuditApproved {
		return PaymentRecordResult{}, ErrInvalidState
	}
	if req.PaidAmount+rec.Amount > req.Amount {
		return PaymentRecordResult{}, ErrOverPay
	}
	ba := f.accounts[rec.BankAccountID]
	if rec.PaymentMethod == PayMethodAcceptanceBill && ba.AccountType != AccountTypeAcceptanceBill {
		return PaymentRecordResult{}, ErrInvalid
	}
	newBal := ba.CurrentBalance - rec.Amount
	warning := false
	if ba.AccountType != AccountTypeAcceptanceBill && newBal < 0 {
		if strict {
			return PaymentRecordResult{}, ErrBalanceInsufficient
		}
		warning = true
	}
	ba.CurrentBalance = newBal
	f.accounts[ba.ID] = ba
	rec.ID = f.nextRecID
	f.nextRecID++
	rec.RecordType = RecordTypePayment
	rec.BookkeepingStatus = BookkeepingUnconfirmed
	f.records[rec.ID] = rec
	req.PaidAmount += rec.Amount
	req.PayStatus = computePayStatus(req.PaidAmount, req.Amount)
	f.base.requests[req.ID] = req
	return PaymentRecordResult{Record: rec, BalanceWarning: warning}, nil
}
func (f *fakeM2Store) ConfirmBookkeepingTx(_ context.Context, recordID, actorID int64) (*PaymentRecord, error) {
	rec, ok := f.records[recordID]
	if !ok {
		return nil, ErrNotFound
	}
	if rec.CashierID == actorID {
		return nil, ErrSepOfDuties
	}
	if rec.BookkeepingStatus == BookkeepingConfirmed {
		return nil, ErrLocked
	}
	rec.BookkeepingStatus = BookkeepingConfirmed
	rec.ConfirmedBy = &actorID
	f.records[recordID] = rec
	return &rec, nil
}
func (f *fakeM2Store) ReversePaymentRecordTx(_ context.Context, recordID, actorID int64, reason, _ string) (*PaymentRecord, error) {
	orig := f.records[recordID]
	if orig.BookkeepingStatus != BookkeepingConfirmed || orig.RecordType != RecordTypePayment {
		return nil, ErrInvalidState
	}
	for _, r := range f.records {
		if r.ReversalOfID != nil && *r.ReversalOfID == recordID {
			return nil, ErrAlreadyReversed
		}
	}
	ba := f.accounts[orig.BankAccountID]
	ba.CurrentBalance += orig.Amount
	f.accounts[ba.ID] = ba
	req := f.base.requests[orig.RequestID]
	req.PaidAmount -= orig.Amount
	req.PayStatus = computePayStatus(req.PaidAmount, req.Amount)
	f.base.requests[req.ID] = req
	rev := PaymentRecord{
		ID:                f.nextRecID,
		RequestID:         orig.RequestID,
		BankAccountID:     orig.BankAccountID,
		RecordType:        RecordTypeReversal,
		ReversalOfID:      &orig.ID,
		PaymentMethod:     orig.PaymentMethod,
		Amount:            -orig.Amount,
		BookkeepingStatus: BookkeepingConfirmed,
		CashierID:         actorID,
		Remark:            reason,
	}
	f.nextRecID++
	f.records[rev.ID] = rev
	return &rev, nil
}
func (f *fakeM2Store) ListInvoices(context.Context, InvoiceQuery) (Page[Invoice], error) {
	return Page[Invoice]{}, nil
}
func (f *fakeM2Store) FindInvoice(_ context.Context, id int64) (*Invoice, error) {
	inv, ok := f.invoices[id]
	if !ok {
		return nil, ErrNotFound
	}
	return &inv, nil
}
func (f *fakeM2Store) ListAllocationsByRequestID(_ context.Context, requestID int64) ([]InvoiceAllocation, error) {
	var out []InvoiceAllocation
	for _, a := range f.allocs {
		if a.RequestID == requestID {
			out = append(out, a)
		}
	}
	return out, nil
}
func (f *fakeM2Store) SaveInvoice(_ context.Context, inv Invoice) (Invoice, error) {
	return inv, nil
}
func (f *fakeM2Store) DeleteInvoice(context.Context, int64) error { return nil }
func (f *fakeM2Store) AllocateInvoiceTx(_ context.Context, invoiceID int64, items []AllocationItemInput, actorID int64) ([]InvoiceAllocation, error) {
	inv := f.invoices[invoiceID]
	var added Money
	for _, it := range items {
		added += it.AllocatedAmount
	}
	if inv.AllocatedAmount+added > inv.TotalAmount {
		return nil, ErrOverAllocate
	}
	var out []InvoiceAllocation
	for _, it := range items {
		req := f.base.requests[it.RequestID]
		if req.InvoicedAmount+it.AllocatedAmount > req.Amount {
			return nil, ErrOverAllocate
		}
		req.InvoicedAmount += it.AllocatedAmount
		req.InvoiceStatus = computeInvoiceStatus(req.InvoicedAmount, req.Amount)
		f.base.requests[req.ID] = req
		a := InvoiceAllocation{ID: f.nextAllocID, InvoiceID: invoiceID, RequestID: it.RequestID, AllocatedAmount: it.AllocatedAmount, OperatorID: actorID}
		f.nextAllocID++
		f.allocs[a.ID] = a
		out = append(out, a)
	}
	inv.AllocatedAmount += added
	f.invoices[invoiceID] = inv
	return out, nil
}
func (f *fakeM2Store) DeleteInvoiceAllocationTx(_ context.Context, allocID int64) error {
	a := f.allocs[allocID]
	inv := f.invoices[a.InvoiceID]
	inv.AllocatedAmount -= a.AllocatedAmount
	f.invoices[a.InvoiceID] = inv
	req := f.base.requests[a.RequestID]
	req.InvoicedAmount -= a.AllocatedAmount
	req.InvoiceStatus = computeInvoiceStatus(req.InvoicedAmount, req.Amount)
	f.base.requests[a.RequestID] = req
	delete(f.allocs, allocID)
	return nil
}
func (f *fakeM2Store) SetRequestInvoiceRequiredTx(context.Context, int64, bool) error { return nil }
func (f *fakeM2Store) GetDashboardSummary(context.Context, *int64, int) (DashboardSummary, error) {
	return DashboardSummary{}, nil
}
func (f *fakeM2Store) ListUnbilledReport(context.Context, *int64) ([]UnbilledReportItem, error) {
	return nil, nil
}
func (f *fakeM2Store) ListBookkeepingExportRows(context.Context, *int64) ([]PaymentRecord, error) {
	return nil, nil
}
func (f *fakeM2Store) FindDuePlanCandidates(context.Context, int) ([]ReminderCandidatePlan, error) {
	return f.duePlans, nil
}
func (f *fakeM2Store) FindInvoiceChaseCandidates(context.Context, int) ([]ReminderCandidateInvoice, error) {
	return f.chaseCandidates, nil
}
func (f *fakeM2Store) TryRecordReminder(_ context.Context, reminderType string, bizID, targetUserID int64, triggerDate string) (bool, error) {
	key := reminderType + ":" + triggerDate + ":" + string(rune(bizID)) + ":" + string(rune(targetUserID))
	if f.reminded[key] {
		return false, nil
	}
	f.reminded[key] = true
	return true, nil
}

type fakeNotifier struct {
	count int
}

func (n *fakeNotifier) NotifyUsers(context.Context, int64, []int64, string, string) { n.count++ }

func TestM2CashierBookkeepingReverseAndReminders(t *testing.T) {
	base := newFakeFinStore()
	instID := int64(88)
	base.requests[1] = PaymentRequest{
		ID: 1, CompanyID: 1, RequestNo: "PR-001", PartyID: 1, Amount: 800000, // 8000.00
		AuditStatus: AuditApproved, PayStatus: PayUnpaid, InvoiceStatus: InvoiceUninvoiced,
		ApplicantID: 10, CurrentInstanceID: &instID,
	}
	m2 := newFakeM2Store(base)
	m2.approvedBy[21] = true
	notifier := &fakeNotifier{}
	svc := NewService(base, fakeWF{})
	svc.SetM2Store(m2)
	svc.SetNotifier(notifier)
	ctx := context.Background()

	// 1. Separation of duties: approver 21 cannot act as cashier
	_, err := svc.CreatePaymentRecord(ctx, 21, "r1", PaymentRecordInput{
		RequestID: 1, BankAccountID: 1, PaymentMethod: PayMethodBankTransfer, Amount: 600000, PayDate: "2026-12-07",
	})
	if !errors.Is(err, ErrSepOfDuties) {
		t.Fatalf("expected ErrSepOfDuties for approver paying, got %v", err)
	}

	// 2. Balance warning (5000.00 < 6000.00) allowed when strict=false
	res1, err := svc.CreatePaymentRecord(ctx, 25, "r2", PaymentRecordInput{
		RequestID: 1, BankAccountID: 1, PaymentMethod: PayMethodBankTransfer, Amount: 600000, PayDate: "2026-12-07",
	})
	if err != nil || !res1.BalanceWarning {
		t.Fatalf("expected balance warning=true, got res=%+v err=%v", res1, err)
	}
	if base.requests[1].PayStatus != PayPartial {
		t.Fatalf("expected PARTIAL_PAID, got %s", base.requests[1].PayStatus)
	}

	// 3. Acceptance bill payment (2000.00) completes pay_status -> PAID
	mat := "2027-06-07"
	res2, err := svc.CreatePaymentRecord(ctx, 25, "r3", PaymentRecordInput{
		RequestID: 1, BankAccountID: 2, PaymentMethod: PayMethodAcceptanceBill, Amount: 200000,
		PayDate: "2026-12-07", BillNo: "CD-998877", MaturityDate: &mat,
	})
	if err != nil {
		t.Fatalf("acceptance bill pay failed: %v", err)
	}
	if base.requests[1].PayStatus != PayPaid {
		t.Fatalf("expected PAID, got %s", base.requests[1].PayStatus)
	}

	// 4. Cashier (25) cannot confirm own bookkeeping
	if _, err := svc.ConfirmBookkeeping(ctx, 25, res1.Record.ID); !errors.Is(err, ErrSepOfDuties) {
		t.Fatalf("expected ErrSepOfDuties for cashier confirming bookkeeping, got %v", err)
	}
	// Accountant (30) confirms bookkeeping -> locked
	if _, err := svc.ConfirmBookkeeping(ctx, 30, res1.Record.ID); err != nil {
		t.Fatalf("confirm bookkeeping failed: %v", err)
	}

	// 5. Reverse confirmed record -> restores balance & rolls back pay_status to PARTIAL_PAID
	rev, err := svc.ReversePaymentRecord(ctx, 30, res1.Record.ID, "打错账号", "rev1")
	if err != nil || rev.Amount != -600000 {
		t.Fatalf("reverse failed: rev=%+v err=%v", rev, err)
	}
	if m2.accounts[1].CurrentBalance != 500000 {
		t.Fatalf("expected bank balance restored to 500000, got %d", m2.accounts[1].CurrentBalance)
	}
	if base.requests[1].PayStatus != PayPartial {
		t.Fatalf("expected pay_status rolled back to PARTIAL_PAID, got %s", base.requests[1].PayStatus)
	}
	// Duplicate reverse blocked
	if _, err := svc.ReversePaymentRecord(ctx, 30, res1.Record.ID, "重复", "rev2"); !errors.Is(err, ErrAlreadyReversed) {
		t.Fatalf("expected ErrAlreadyReversed, got %v", err)
	}

	// 6. Invoice allocation + unallocate
	allocs, err := svc.AllocateInvoice(ctx, 30, 1, []AllocationItemInput{{RequestID: 1, AllocatedAmount: 800000}})
	if err != nil || base.requests[1].InvoiceStatus != InvoiceInvoiced {
		t.Fatalf("allocate failed: %v status=%s", err, base.requests[1].InvoiceStatus)
	}
	if err := svc.DeleteInvoiceAllocation(ctx, allocs[0].ID); err != nil || base.requests[1].InvoiceStatus != InvoiceUninvoiced {
		t.Fatalf("unallocate failed: %v status=%s", err, base.requests[1].InvoiceStatus)
	}
	_ = res2

	// 7. Reminder idempotency
	m2.duePlans = []ReminderCandidatePlan{{PlanID: 1, ContractNo: "HT-1", Title: "包材", StageName: "一期", DueDate: "2026-12-08", OwnerID: 10}}
	if err := svc.RunRemindersOnce(ctx); err != nil {
		t.Fatalf("reminder run 1 failed: %v", err)
	}
	before := notifier.count
	if err := svc.RunRemindersOnce(ctx); err != nil {
		t.Fatalf("reminder run 2 failed: %v", err)
	}
	if notifier.count != before {
		t.Fatalf("expected idempotent reminder (no extra notifications), got %d -> %d", before, notifier.count)
	}
}
