package finance

import (
	"context"
	"encoding/json"
	"errors"
	"time"
)

const (
	AccountTypeBankCurrent    = "BANK_CURRENT"
	AccountTypeCash           = "CASH"
	AccountTypeAcceptanceBill = "ACCEPTANCE_BILL"

	TxnOpening     = "OPENING"
	TxnPayment     = "PAYMENT"
	TxnReversal    = "REVERSAL"
	TxnReceipt     = "RECEIPT"
	TxnTransferIn  = "TRANSFER_IN"
	TxnTransferOut = "TRANSFER_OUT"

	RecordTypePayment  = "PAYMENT"
	RecordTypeReversal = "REVERSAL"

	PayMethodBankTransfer   = "BANK_TRANSFER"
	PayMethodCash           = "CASH"
	PayMethodAcceptanceBill = "ACCEPTANCE_BILL"

	BookkeepingUnconfirmed = "UNCONFIRMED"
	BookkeepingConfirmed   = "CONFIRMED"

	InvoiceTypeVATSpecial        = "VAT_SPECIAL"
	InvoiceTypeVATNormal         = "VAT_NORMAL"
	InvoiceTypeVATDigitalSpecial = "VAT_DIGITAL_SPECIAL"
	InvoiceTypeVATDigitalNormal  = "VAT_DIGITAL_NORMAL"
	InvoiceTypeOther             = "OTHER"

	ReminderPlanDue      = "PLAN_DUE"
	ReminderInvoiceChase = "INVOICE_CHASE"
)

var (
	ErrOverPay             = errors.New("实付金额超过付款申请剩余未付金额")
	ErrBalanceInsufficient = errors.New("资金账户余额不足，已开启强校验禁止提交")
	ErrLocked              = errors.New("该实付流水已确认记账并锁定，禁止修改或删除，请走红冲流程")
	ErrAlreadyReversed     = errors.New("该实付流水已红冲，禁止重复红冲")
	ErrDuplicateInvoice    = errors.New("同代码与号码的发票已存在")
	ErrOverAllocate        = errors.New("核销金额超过发票或付款申请剩余可核销金额")
	ErrSepOfDuties         = errors.New("违反审执分离原则，同一操作人不可兼任制单/审批/出纳/记账确认")
)

type Notifier interface {
	NotifyUsers(ctx context.Context, actorID int64, userIDs []int64, title, content string)
}

type BankAccount struct {
	ID             int64     `gorm:"column:id;primaryKey" json:"id"`
	CompanyID      int64     `gorm:"column:company_id" json:"companyId"`
	CompanyName    string    `gorm:"-" json:"companyName,omitempty"`
	AccountName    string    `gorm:"column:account_name" json:"accountName"`
	AccountNo      string    `gorm:"column:account_no" json:"accountNo"`
	BankName       string    `gorm:"column:bank_name" json:"bankName"`
	AccountType    string    `gorm:"column:account_type" json:"accountType"`
	OpeningBalance Money     `gorm:"column:opening_balance" json:"openingBalance" swaggertype:"string"`
	CurrentBalance Money     `gorm:"column:current_balance" json:"currentBalance" swaggertype:"string"`
	Status         int       `gorm:"column:status" json:"status"`
	Remark         string    `gorm:"column:remark" json:"remark"`
	CreatedAt      time.Time `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	CreateBy       *int64    `gorm:"column:create_by" json:"-"`
	UpdateBy       *int64    `gorm:"column:update_by" json:"-"`
	Deleted        int       `gorm:"column:deleted" json:"-"`
}

func (BankAccount) TableName() string { return "fin_bank_account" }

type AccountTxn struct {
	ID            int64     `gorm:"column:id;primaryKey" json:"id"`
	CompanyID     int64     `gorm:"column:company_id" json:"companyId"`
	BankAccountID int64     `gorm:"column:bank_account_id" json:"bankAccountId"`
	TxnType       string    `gorm:"column:txn_type" json:"txnType"`
	Amount        Money     `gorm:"column:amount" json:"amount" swaggertype:"string"`
	BalanceAfter  Money     `gorm:"column:balance_after" json:"balanceAfter" swaggertype:"string"`
	RefType       string    `gorm:"column:ref_type" json:"refType"`
	RefID         *int64    `gorm:"column:ref_id" json:"refId"`
	BizDate       string    `gorm:"column:biz_date" json:"bizDate"`
	OperatorID    int64     `gorm:"column:operator_id" json:"operatorId"`
	OperatorName  string    `gorm:"-" json:"operatorName,omitempty"`
	Remark        string    `gorm:"column:remark" json:"remark"`
	CreatedAt     time.Time `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
}

func (AccountTxn) TableName() string { return "fin_account_txn" }

type PaymentRecord struct {
	ID                int64           `gorm:"column:id;primaryKey" json:"id"`
	RequestID         int64           `gorm:"column:request_id" json:"requestId"`
	RequestNo         string          `gorm:"-" json:"requestNo,omitempty"`
	PayeeName         string          `gorm:"-" json:"payeeName,omitempty"`
	CompanyID         int64           `gorm:"column:company_id" json:"companyId"`
	BankAccountID     int64           `gorm:"column:bank_account_id" json:"bankAccountId"`
	BankAccountName   string          `gorm:"-" json:"bankAccountName,omitempty"`
	RecordType        string          `gorm:"column:record_type" json:"recordType"`
	ReversalOfID      *int64          `gorm:"column:reversal_of_id" json:"reversalOfId"`
	PaymentMethod     string          `gorm:"column:payment_method" json:"paymentMethod"`
	Amount            Money           `gorm:"column:amount" json:"amount" swaggertype:"string"`
	PayDate           string          `gorm:"column:pay_date" json:"payDate"`
	BillNo            string          `gorm:"column:bill_no" json:"billNo"`
	MaturityDate      *string         `gorm:"column:maturity_date" json:"maturityDate"`
	ReceiptFileIDs    json.RawMessage `gorm:"column:receipt_file_ids;type:jsonb" json:"receiptFileIds" swaggertype:"array,integer"`
	Remark            string          `gorm:"column:remark" json:"remark"`
	CashierID         int64           `gorm:"column:cashier_id" json:"cashierId"`
	CashierName       string          `gorm:"-" json:"cashierName,omitempty"`
	BookkeepingStatus string          `gorm:"column:bookkeeping_status" json:"bookkeepingStatus"`
	ConfirmedBy       *int64          `gorm:"column:confirmed_by" json:"confirmedBy"`
	ConfirmedAt       *time.Time      `gorm:"column:confirmed_at" json:"confirmedAt"`
	LockedAt          *time.Time      `gorm:"column:locked_at" json:"lockedAt"`
	IdempotencyKey    *string         `gorm:"column:idempotency_key" json:"-"`
	CreatedAt         time.Time       `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	Deleted           int             `gorm:"column:deleted" json:"-"`
}

func (PaymentRecord) TableName() string { return "fin_payment_record" }

type PaymentRecordResult struct {
	Record         PaymentRecord `json:"record"`
	BalanceWarning bool          `json:"balanceWarning"`
}

type Invoice struct {
	ID              int64               `gorm:"column:id;primaryKey" json:"id"`
	CompanyID       int64               `gorm:"column:company_id" json:"companyId"`
	InvoiceCode     string              `gorm:"column:invoice_code" json:"invoiceCode"`
	InvoiceNo       string              `gorm:"column:invoice_no" json:"invoiceNo"`
	InvoiceType     string              `gorm:"column:invoice_type" json:"invoiceType"`
	SellerPartyID   *int64              `gorm:"column:seller_party_id" json:"sellerPartyId"`
	SellerName      string              `gorm:"column:seller_name" json:"sellerName"`
	SellerTaxNo     string              `gorm:"column:seller_tax_no" json:"sellerTaxNo"`
	InvoiceDate     string              `gorm:"column:invoice_date" json:"invoiceDate"`
	AmountExclTax   Money               `gorm:"column:amount_excl_tax" json:"amountExclTax" swaggertype:"string"`
	TaxAmount       Money               `gorm:"column:tax_amount" json:"taxAmount" swaggertype:"string"`
	TotalAmount     Money               `gorm:"column:total_amount" json:"totalAmount" swaggertype:"string"`
	AllocatedAmount Money               `gorm:"column:allocated_amount" json:"allocatedAmount" swaggertype:"string"`
	FileIDs         json.RawMessage     `gorm:"column:file_ids;type:jsonb" json:"fileIds"`
	Remark          string              `gorm:"column:remark" json:"remark"`
	CreatedAt       time.Time           `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	CreateBy        *int64              `gorm:"column:create_by" json:"-"`
	UpdateBy        *int64              `gorm:"column:update_by" json:"-"`
	Deleted         int                 `gorm:"column:deleted" json:"-"`
	Allocations     []InvoiceAllocation `gorm:"-" json:"allocations,omitempty"`
}

func (Invoice) TableName() string { return "fin_invoice" }

type InvoiceAllocation struct {
	ID              int64     `gorm:"column:id;primaryKey" json:"id"`
	InvoiceID       int64     `gorm:"column:invoice_id" json:"invoiceId"`
	InvoiceCode     string    `gorm:"-" json:"invoiceCode,omitempty"`
	InvoiceNo       string    `gorm:"-" json:"invoiceNo,omitempty"`
	SellerName      string    `gorm:"-" json:"sellerName,omitempty"`
	InvoiceDate     string    `gorm:"-" json:"invoiceDate,omitempty"`
	InvoiceTotal    Money     `gorm:"-" json:"invoiceTotal,omitempty" swaggertype:"string"`
	RequestID       int64     `gorm:"column:request_id" json:"requestId"`
	RequestNo       string    `gorm:"-" json:"requestNo,omitempty"`
	AllocatedAmount Money     `gorm:"column:allocated_amount" json:"allocatedAmount" swaggertype:"string"`
	OperatorID      int64     `gorm:"column:operator_id" json:"operatorId"`
	Remark          string    `gorm:"column:remark" json:"remark"`
	CreatedAt       time.Time `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	Deleted         int       `gorm:"column:deleted" json:"-"`
}

func (InvoiceAllocation) TableName() string { return "fin_invoice_allocation" }

type AccountTypeBalance struct {
	AccountType string `json:"accountType"`
	Total       Money  `json:"total" swaggertype:"string"`
	Count       int64  `json:"count"`
}

type DashboardSummary struct {
	Balances          []AccountTypeBalance `json:"balances"`
	MonthPaidAmount   Money                `json:"monthPaidAmount" swaggertype:"string"`
	TotalUnbilled     Money                `json:"totalUnbilled" swaggertype:"string"`
	PendingCashierCnt int64                `json:"pendingCashierCount"`
	DuePlanCount      int64                `json:"duePlanCount"`
}

type UnbilledReportItem struct {
	PartyID        int64  `json:"partyId"`
	PartyName      string `json:"partyName"`
	PaidAmount     Money  `json:"paidAmount" swaggertype:"string"`
	InvoicedAmount Money  `json:"invoicedAmount" swaggertype:"string"`
	UnbilledAmount Money  `json:"unbilledAmount" swaggertype:"string"`
	RequestCount   int64  `json:"requestCount"`
}

type paymentRecordsResponse struct {
	Code    int                 `json:"code"`
	Message string              `json:"message"`
	Data    Page[PaymentRecord] `json:"data"`
}
type PaymentRecordQuery struct {
	CurrentMonth      bool
	CompanyID         *int64
	RequestID         *int64
	BankAccountID     *int64
	PaymentMethod     string
	BookkeepingStatus string
	Page              int
	PageSize          int
}

type InvoiceQuery struct {
	CompanyID     *int64
	SellerPartyID *int64
	Unallocated   bool
	Keyword       string
	Page          int
	PageSize      int
}

type ReminderCandidatePlan struct {
	PlanID     int64
	ContractNo string
	Title      string
	StageName  string
	DueDate    string
	OwnerID    int64
}

type ReminderCandidateInvoice struct {
	RequestID   int64
	RequestNo   string
	PayeeName   string
	ApplicantID int64
	Unbilled    Money
}

type M2Store interface {
	GetConfigValue(ctx context.Context, key string) (string, error)
	IsRequestApprovedBy(ctx context.Context, instanceID, userID int64) (bool, error)
	ListPermissionUserIDs(ctx context.Context, permCodes ...string) ([]int64, error)

	ListBankAccounts(ctx context.Context, companyID *int64, accountType string) ([]BankAccount, error)
	FindBankAccount(ctx context.Context, id int64) (*BankAccount, error)
	SaveBankAccount(ctx context.Context, acc BankAccount, actorID int64) (BankAccount, error)
	RecordBankReceipt(ctx context.Context, accountID int64, amount Money, bizDate, remark string, actorID int64) (AccountTxn, error)
	TransferBankAccounts(ctx context.Context, fromID, toID int64, amount Money, bizDate, remark string, actorID int64) error
	ListAccountTxns(ctx context.Context, accountID int64, page, pageSize int) (Page[AccountTxn], error)

	ListCashierQueue(ctx context.Context, companyID *int64, page, pageSize int) (Page[PaymentRequest], error)
	CashierReturnRequest(ctx context.Context, requestID, cashierID int64, reason string) (*PaymentRequest, error)

	FindPaymentRecord(ctx context.Context, id int64) (*PaymentRecord, error)
	FindPaymentRecordByIdempotency(ctx context.Context, key string) (*PaymentRecord, error)
	ListPaymentRecords(ctx context.Context, q PaymentRecordQuery) (Page[PaymentRecord], error)
	CreatePaymentRecordTx(ctx context.Context, rec PaymentRecord, strictBalance bool) (PaymentRecordResult, error)
	ConfirmBookkeepingTx(ctx context.Context, recordID, actorID int64) (*PaymentRecord, error)
	ReversePaymentRecordTx(ctx context.Context, recordID, actorID int64, reason, idemKey string) (*PaymentRecord, error)

	ListInvoices(ctx context.Context, q InvoiceQuery) (Page[Invoice], error)
	FindInvoice(ctx context.Context, id int64) (*Invoice, error)
	ListAllocationsByRequestID(ctx context.Context, requestID int64) ([]InvoiceAllocation, error)
	SaveInvoice(ctx context.Context, inv Invoice) (Invoice, error)
	DeleteInvoice(ctx context.Context, id int64) error
	AllocateInvoiceTx(ctx context.Context, invoiceID int64, items []AllocationItemInput, actorID int64) ([]InvoiceAllocation, error)
	DeleteInvoiceAllocationTx(ctx context.Context, allocID int64) error
	SetRequestInvoiceRequiredTx(ctx context.Context, requestID int64, required bool) error

	GetDashboardSummary(ctx context.Context, companyID *int64, dueDays int) (DashboardSummary, error)
	ListUnbilledReport(ctx context.Context, companyID *int64) ([]UnbilledReportItem, error)
	ListBookkeepingExportRows(ctx context.Context, companyID *int64) ([]PaymentRecord, error)

	FindDuePlanCandidates(ctx context.Context, aheadDays int) ([]ReminderCandidatePlan, error)
	FindInvoiceChaseCandidates(ctx context.Context, chaseDays int) ([]ReminderCandidateInvoice, error)
	TryRecordReminder(ctx context.Context, reminderType string, bizID, targetUserID int64, triggerDate string) (bool, error)
}

type AllocationItemInput struct {
	RequestID       int64  `json:"requestId"`
	AllocatedAmount Money  `json:"allocatedAmount" swaggertype:"string"`
	Remark          string `json:"remark"`
}
