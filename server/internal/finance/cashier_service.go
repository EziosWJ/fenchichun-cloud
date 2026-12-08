package finance

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

func (s *Service) SetM2Store(m2 M2Store)      { s.m2 = m2 }
func (s *Service) SetNotifier(n Notifier)   { s.notifier = n }

type BankAccountInput struct {
	CompanyID      int64  `json:"companyId"`
	AccountName    string `json:"accountName"`
	AccountNo      string `json:"accountNo"`
	BankName       string `json:"bankName"`
	AccountType    string `json:"accountType"`
	OpeningBalance Money  `json:"openingBalance"`
	Status         int    `json:"status"`
	Remark         string `json:"remark"`
}

func (s *Service) ListBankAccounts(ctx context.Context, companyID *int64, accountType string) ([]BankAccount, error) {
	return s.m2.ListBankAccounts(ctx, companyID, strings.TrimSpace(accountType))
}

func (s *Service) SaveBankAccount(ctx context.Context, actorID, id int64, in BankAccountInput) (BankAccount, error) {
	in.AccountName = strings.TrimSpace(in.AccountName)
	in.AccountType = strings.ToUpper(strings.TrimSpace(in.AccountType))
	if in.CompanyID <= 0 || in.AccountName == "" ||
		(in.AccountType != AccountTypeBankCurrent && in.AccountType != AccountTypeCash && in.AccountType != AccountTypeAcceptanceBill) {
		return BankAccount{}, ErrInvalid
	}
	if id == 0 && in.Status == 0 {
		in.Status = 1
	}
	return s.m2.SaveBankAccount(ctx, BankAccount{
		ID:             id,
		CompanyID:      in.CompanyID,
		AccountName:    in.AccountName,
		AccountNo:      strings.TrimSpace(in.AccountNo),
		BankName:       strings.TrimSpace(in.BankName),
		AccountType:    in.AccountType,
		OpeningBalance: in.OpeningBalance,
		Status:         in.Status,
		Remark:         strings.TrimSpace(in.Remark),
	}, actorID)
}

type BankReceiptInput struct {
	Amount  Money  `json:"amount"`
	BizDate string `json:"bizDate"`
	Remark  string `json:"remark"`
}

func (s *Service) RecordBankReceipt(ctx context.Context, actorID, accountID int64, in BankReceiptInput) (AccountTxn, error) {
	if accountID <= 0 || in.Amount <= 0 {
		return AccountTxn{}, ErrInvalid
	}
	bizDate := strings.TrimSpace(in.BizDate)
	if bizDate == "" {
		bizDate = time.Now().Format("2006-01-02")
	}
	return s.m2.RecordBankReceipt(ctx, accountID, in.Amount, bizDate, strings.TrimSpace(in.Remark), actorID)
}

type BankTransferInput struct {
	FromAccountID int64  `json:"fromAccountId"`
	ToAccountID   int64  `json:"toAccountId"`
	Amount        Money  `json:"amount"`
	BizDate       string `json:"bizDate"`
	Remark        string `json:"remark"`
}

func (s *Service) TransferBankAccounts(ctx context.Context, actorID int64, in BankTransferInput) error {
	if in.FromAccountID <= 0 || in.ToAccountID <= 0 || in.FromAccountID == in.ToAccountID || in.Amount <= 0 {
		return ErrInvalid
	}
	bizDate := strings.TrimSpace(in.BizDate)
	if bizDate == "" {
		bizDate = time.Now().Format("2006-01-02")
	}
	return s.m2.TransferBankAccounts(ctx, in.FromAccountID, in.ToAccountID, in.Amount, bizDate, strings.TrimSpace(in.Remark), actorID)
}

func (s *Service) ListAccountTxns(ctx context.Context, accountID int64, page, pageSize int) (Page[AccountTxn], error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	return s.m2.ListAccountTxns(ctx, accountID, page, pageSize)
}

func (s *Service) ListCashierQueue(ctx context.Context, companyID *int64, page, pageSize int) (Page[PaymentRequest], error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 || pageSize > 100 {
		pageSize = 20
	}
	return s.m2.ListCashierQueue(ctx, companyID, page, pageSize)
}

func (s *Service) CashierReturnRequest(ctx context.Context, cashierID, requestID int64, reason string) error {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return ErrInvalid
	}
	req, err := s.m2.CashierReturnRequest(ctx, requestID, cashierID, reason)
	if err != nil {
		return err
	}
	if s.notifier != nil {
		s.notifier.NotifyUsers(ctx, cashierID, []int64{req.ApplicantID}, "出纳退回付款申请", fmt.Sprintf("付款申请 %s 已被出纳退回，原因：%s", req.RequestNo, reason))
	}
	return nil
}

type PaymentRecordInput struct {
	RequestID      int64           `json:"requestId"`
	BankAccountID  int64           `json:"bankAccountId"`
	PaymentMethod  string          `json:"paymentMethod"`
	Amount         Money           `json:"amount"`
	PayDate        string          `json:"payDate"`
	BillNo         string          `json:"billNo"`
	MaturityDate   *string         `json:"maturityDate"`
	ReceiptFileIDs json.RawMessage `json:"receiptFileIds"`
	Remark         string          `json:"remark"`
}

func (s *Service) CreatePaymentRecord(ctx context.Context, cashierID int64, idemKey string, in PaymentRecordInput) (PaymentRecordResult, error) {
	if k := strings.TrimSpace(idemKey); k != "" {
		if existing, err := s.m2.FindPaymentRecordByIdempotency(ctx, k); err != nil {
			return PaymentRecordResult{}, err
		} else if existing != nil {
			return PaymentRecordResult{Record: *existing}, nil
		}
	}

	in.PaymentMethod = strings.ToUpper(strings.TrimSpace(in.PaymentMethod))
	in.BillNo = strings.TrimSpace(in.BillNo)
	in.PayDate = strings.TrimSpace(in.PayDate)
	if in.PayDate == "" {
		in.PayDate = time.Now().Format("2006-01-02")
	}
	if in.RequestID <= 0 || in.BankAccountID <= 0 || in.Amount <= 0 ||
		(in.PaymentMethod != PayMethodBankTransfer && in.PaymentMethod != PayMethodCash && in.PaymentMethod != PayMethodAcceptanceBill) {
		return PaymentRecordResult{}, ErrInvalid
	}
	if in.PaymentMethod == PayMethodAcceptanceBill {
		if in.BillNo == "" || in.MaturityDate == nil || strings.TrimSpace(*in.MaturityDate) == "" {
			return PaymentRecordResult{}, ErrInvalid
		}
	}

	req, err := s.store.FindPaymentRequest(ctx, in.RequestID)
	if err != nil {
		return PaymentRecordResult{}, err
	}
	if req.ApplicantID == cashierID {
		return PaymentRecordResult{}, ErrSepOfDuties
	}
	if req.CurrentInstanceID != nil {
		approvedByMe, err := s.m2.IsRequestApprovedBy(ctx, *req.CurrentInstanceID, cashierID)
		if err != nil {
			return PaymentRecordResult{}, err
		}
		if approvedByMe {
			return PaymentRecordResult{}, ErrSepOfDuties
		}
	}

	strictVal, err := s.m2.GetConfigValue(ctx, "finance.balance_strict_check")
	if err != nil {
		return PaymentRecordResult{}, err
	}
	strict := strings.EqualFold(strings.TrimSpace(strictVal), "true")

	var idemPtr *string
	if k := strings.TrimSpace(idemKey); k != "" {
		idemPtr = &k
	}
	return s.m2.CreatePaymentRecordTx(ctx, PaymentRecord{
		RequestID:      in.RequestID,
		BankAccountID:  in.BankAccountID,
		PaymentMethod:  in.PaymentMethod,
		Amount:         in.Amount,
		PayDate:        in.PayDate,
		BillNo:         in.BillNo,
		MaturityDate:   in.MaturityDate,
		ReceiptFileIDs: in.ReceiptFileIDs,
		Remark:         strings.TrimSpace(in.Remark),
		CashierID:      cashierID,
		IdempotencyKey: idemPtr,
	}, strict)
}

func (s *Service) ListPaymentRecords(ctx context.Context, q PaymentRecordQuery) (Page[PaymentRecord], error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 || q.PageSize > 100 {
		q.PageSize = 20
	}
	return s.m2.ListPaymentRecords(ctx, q)
}

func (s *Service) ConfirmBookkeeping(ctx context.Context, actorID, recordID int64) (*PaymentRecord, error) {
	return s.m2.ConfirmBookkeepingTx(ctx, recordID, actorID)
}

func (s *Service) ReversePaymentRecord(ctx context.Context, actorID, recordID int64, reason, idemKey string) (*PaymentRecord, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, ErrInvalid
	}
	if k := strings.TrimSpace(idemKey); k != "" {
		if existing, err := s.m2.FindPaymentRecordByIdempotency(ctx, k); err != nil {
			return nil, err
		} else if existing != nil {
			return existing, nil
		}
	}
	return s.m2.ReversePaymentRecordTx(ctx, recordID, actorID, reason, idemKey)
}
