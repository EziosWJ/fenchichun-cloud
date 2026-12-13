package finance

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"fenchichun.local/server/internal/workflow"
)

const (
	AuditDraft     = "DRAFT"
	AuditPending   = "PENDING"
	AuditApproved  = "APPROVED"
	AuditRejected  = "REJECTED"
	AuditWithdrawn = "WITHDRAWN"

	PayUnpaid  = "UNPAID"
	PayPartial = "PARTIAL_PAID"
	PayPaid    = "PAID"

	InvoiceUninvoiced  = "UNINVOICED"
	InvoicePartial     = "PARTIAL_INVOICED"
	InvoiceInvoiced    = "INVOICED"
	InvoiceNotRequired = "NOT_REQUIRED"

	ContractActive     = "ACTIVE"
	ContractCompleted  = "COMPLETED"
	ContractTerminated = "TERMINATED"
)

var (
	ErrNotFound            = errors.New("数据不存在")
	ErrInvalid             = errors.New("参数错误")
	ErrConflict            = errors.New("数据冲突或编号已存在")
	ErrForbidden           = errors.New("无权访问或操作该单据")
	ErrInvalidState        = errors.New("当前单据状态不允许执行此操作")
	ErrContractRequired    = errors.New("当前费用类型必须关联合同")
	ErrOverBudgetReasonReq = errors.New("超出合同或付款计划预算，请填写超额说明")
)

type Page[T any] struct {
	Records  []T   `json:"records"`
	Total    int64 `json:"total"`
	Page     int   `json:"page"`
	PageSize int   `json:"pageSize"`
}

type Company struct {
	ID        int64     `gorm:"column:id;primaryKey" json:"id"`
	Code      string    `gorm:"column:code" json:"code"`
	Name      string    `gorm:"column:name" json:"name"`
	TaxNo     string    `gorm:"column:tax_no" json:"taxNo"`
	IsDefault bool      `gorm:"column:is_default" json:"isDefault"`
	Status    int       `gorm:"column:status" json:"status"`
	Remark    string    `gorm:"column:remark" json:"remark"`
	CreatedAt time.Time `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	Deleted   int       `gorm:"column:deleted" json:"-"`
}

func (Company) TableName() string { return "fin_company" }

type ExpenseType struct {
	ID               int64  `gorm:"column:id;primaryKey" json:"id"`
	Code             string `gorm:"column:code" json:"code"`
	Name             string `gorm:"column:name" json:"name"`
	RequireContract  bool   `gorm:"column:require_contract" json:"requireContract"`
	DefaultNoInvoice bool   `gorm:"column:default_no_invoice" json:"defaultNoInvoice"`
	SortOrder        int    `gorm:"column:sort_order" json:"sortOrder"`
	Enabled          bool   `gorm:"column:enabled" json:"enabled"`
	Remark           string `gorm:"column:remark" json:"remark"`
	Deleted          int    `gorm:"column:deleted" json:"-"`
}

func (ExpenseType) TableName() string { return "fin_expense_type" }

type Party struct {
	ID         int64  `gorm:"column:id;primaryKey" json:"id"`
	Code       string `gorm:"column:code" json:"code"`
	Name       string `gorm:"column:name" json:"name"`
	ShortName  string `gorm:"column:short_name" json:"shortName"`
	Nature     string `gorm:"column:nature" json:"nature"`
	IsSupplier bool   `gorm:"column:is_supplier" json:"isSupplier"`
	IsCustomer bool   `gorm:"column:is_customer" json:"isCustomer"`
	IsCarrier  bool   `gorm:"column:is_carrier" json:"isCarrier"`
	Phone      string `gorm:"column:phone" json:"phone"`
	Address    string `gorm:"column:address" json:"address"`
	CreditCode string `gorm:"column:credit_code" json:"creditCode"`
	Remark     string `gorm:"column:remark" json:"remark"`
	Enabled    bool   `gorm:"column:enabled" json:"enabled"`
}

func (Party) TableName() string { return "wb_cloud_party" }

type PartyBankAccount struct {
	ID            int64  `gorm:"column:id;primaryKey" json:"id"`
	PartyID       int64  `gorm:"column:party_id" json:"partyId"`
	AccountName   string `gorm:"column:account_name" json:"accountName"`
	BankName      string `gorm:"column:bank_name" json:"bankName"`
	BankAccountNo string `gorm:"column:bank_account_no" json:"bankAccountNo"`
	IsDefault     bool   `gorm:"column:is_default" json:"isDefault"`
	Status        int    `gorm:"column:status" json:"status"`
	Remark        string `gorm:"column:remark" json:"remark"`
	Deleted       int    `gorm:"column:deleted" json:"-"`
}

func (PartyBankAccount) TableName() string { return "fin_party_bank_account" }

type Contract struct {
	ID                int64           `gorm:"column:id;primaryKey" json:"id"`
	CompanyID         int64           `gorm:"column:company_id" json:"companyId"`
	ContractNo        string          `gorm:"column:contract_no" json:"contractNo"`
	Title             string          `gorm:"column:title" json:"title"`
	PartyID           int64           `gorm:"column:party_id" json:"partyId"`
	PartyName         string          `gorm:"-" json:"partyName,omitempty"`
	DeptID            *int64          `gorm:"column:dept_id" json:"deptId"`
	DeptName          string          `gorm:"-" json:"deptName,omitempty"`
	OwnerID           int64           `gorm:"column:owner_id" json:"ownerId"`
	OwnerName         string          `gorm:"-" json:"ownerName,omitempty"`
	TotalAmount       Money           `gorm:"column:total_amount" json:"totalAmount" swaggertype:"string"`
	SignedDate        *string         `gorm:"column:signed_date" json:"signedDate"`
	StartDate         *string         `gorm:"column:start_date" json:"startDate"`
	EndDate           *string         `gorm:"column:end_date" json:"endDate"`
	Status            string          `gorm:"column:status" json:"status"`
	AttachmentFileIDs json.RawMessage `gorm:"column:attachment_file_ids;type:jsonb" json:"attachmentFileIds" swaggertype:"array,integer"`
	Remark            string          `gorm:"column:remark" json:"remark"`
	CreatedAt         time.Time       `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	CreateBy          *int64          `gorm:"column:create_by" json:"-"`
	UpdateBy          *int64          `gorm:"column:update_by" json:"-"`
	Deleted           int             `gorm:"column:deleted" json:"-"`

	// Aggregated execution metrics
	RequestedAmount Money         `gorm:"-" json:"requestedAmount" swaggertype:"string"`
	PaidAmount      Money         `gorm:"-" json:"paidAmount" swaggertype:"string"`
	InvoicedAmount  Money         `gorm:"-" json:"invoicedAmount" swaggertype:"string"`
	UnbilledAmount  Money         `gorm:"-" json:"unbilledAmount" swaggertype:"string"`
	Plans           []PaymentPlan `gorm:"-" json:"plans,omitempty"`
}

func (Contract) TableName() string { return "fin_contract" }

type PaymentPlan struct {
	ID         int64  `gorm:"column:id;primaryKey" json:"id"`
	ContractID int64  `gorm:"column:contract_id" json:"contractId"`
	StageName  string `gorm:"column:stage_name" json:"stageName"`
	PlanAmount Money  `gorm:"column:plan_amount" json:"planAmount" swaggertype:"string"`
	DueDate    string `gorm:"column:due_date" json:"dueDate"`
	SortOrder  int    `gorm:"column:sort_order" json:"sortOrder"`
	Remark     string `gorm:"column:remark" json:"remark"`
	Deleted    int    `gorm:"column:deleted" json:"-"`
}

func (PaymentPlan) TableName() string { return "fin_payment_plan" }

type PaymentRequest struct {
	ID                   int64           `gorm:"column:id;primaryKey" json:"id"`
	CompanyID            int64           `gorm:"column:company_id" json:"companyId"`
	RequestNo            string          `gorm:"column:request_no" json:"requestNo"`
	ExpenseTypeID        int64           `gorm:"column:expense_type_id" json:"expenseTypeId"`
	ExpenseTypeName      string          `gorm:"-" json:"expenseTypeName,omitempty"`
	ContractID           *int64          `gorm:"column:contract_id" json:"contractId"`
	ContractNo           string          `gorm:"-" json:"contractNo,omitempty"`
	PlanID               *int64          `gorm:"column:plan_id" json:"planId"`
	PartyID              int64           `gorm:"column:party_id" json:"partyId"`
	PayeeNameSnapshot    string          `gorm:"column:payee_name_snapshot" json:"payeeNameSnapshot"`
	PayeeBankSnapshot    string          `gorm:"column:payee_bank_snapshot" json:"payeeBankSnapshot"`
	PayeeAccountSnapshot string          `gorm:"column:payee_account_snapshot" json:"payeeAccountSnapshot"`
	Amount               Money           `gorm:"column:amount" json:"amount" swaggertype:"string"`
	PaidAmount           Money           `gorm:"column:paid_amount" json:"paidAmount" swaggertype:"string"`
	InvoicedAmount       Money           `gorm:"column:invoiced_amount" json:"invoicedAmount" swaggertype:"string"`
	IsOverBudget         bool            `gorm:"column:is_over_budget" json:"isOverBudget"`
	OverBudgetReason     string          `gorm:"column:over_budget_reason" json:"overBudgetReason"`
	AuditStatus          string          `gorm:"column:audit_status" json:"auditStatus"`
	PayStatus            string          `gorm:"column:pay_status" json:"payStatus"`
	InvoiceStatus        string          `gorm:"column:invoice_status" json:"invoiceStatus"`
	ApplicantID          int64           `gorm:"column:applicant_id" json:"applicantId"`
	ApplicantName        string          `gorm:"-" json:"applicantName,omitempty"`
	DeptID               *int64          `gorm:"column:dept_id" json:"deptId"`
	DeptName             string          `gorm:"-" json:"deptName,omitempty"`
	CurrentInstanceID    *int64          `gorm:"column:current_instance_id" json:"currentInstanceId"`
	Purpose              string          `gorm:"column:purpose" json:"purpose"`
	AttachmentFileIDs    json.RawMessage `gorm:"column:attachment_file_ids;type:jsonb" json:"attachmentFileIds" swaggertype:"array,integer"`
	IdempotencyKey       *string         `gorm:"column:idempotency_key" json:"-"`
	CreatedAt            time.Time       `gorm:"column:create_time;autoCreateTime" json:"createdAt"`
	CreateBy             *int64          `gorm:"column:create_by" json:"-"`
	UpdateBy             *int64          `gorm:"column:update_by" json:"-"`
	Deleted              int             `gorm:"column:deleted" json:"-"`

	// Aggregated detail fields (populated on GetPaymentRequest)
	CompanyName        string              `gorm:"-" json:"companyName,omitempty"`
	PaymentRecords     []PaymentRecord     `gorm:"-" json:"paymentRecords,omitempty"`
	InvoiceAllocations []InvoiceAllocation `gorm:"-" json:"invoiceAllocations,omitempty"`
	WorkflowInstance   *workflow.Instance  `gorm:"-" json:"workflowInstance,omitempty"`
	ContractBrief      *ContractRiskBrief  `gorm:"-" json:"contractBrief,omitempty"`
}

func (PaymentRequest) TableName() string { return "fin_payment_request" }

type RiskContext struct {
	RequestNo        string             `json:"requestNo"`
	CompanyName      string             `json:"companyName"`
	ExpenseTypeName  string             `json:"expenseTypeName"`
	PartyName        string             `json:"partyName"`
	PayeeBank        string             `json:"payeeBank"`
	PayeeAccount     string             `json:"payeeAccount"`
	ApplicantName    string             `json:"applicantName"`
	DeptName         string             `json:"deptName"`
	Purpose          string             `json:"purpose"`
	RequestAmount    Money              `json:"requestAmount" swaggertype:"string"`
	IsOverBudget     bool               `json:"isOverBudget"`
	OverBudgetReason string             `json:"overBudgetReason"`
	Contract         *ContractRiskBrief `json:"contract,omitempty"`
	PartyGlobal      PartyRiskBrief     `json:"partyGlobal"`
}

type ContractRiskBrief struct {
	ContractID     int64   `json:"contractId"`
	ContractNo     string  `json:"contractNo"`
	Title          string  `json:"title"`
	TotalAmount    Money   `json:"totalAmount" swaggertype:"string"`
	PaidAmount     Money   `json:"paidAmount" swaggertype:"string"`
	PaidRatio      float64 `json:"paidRatio"`
	InvoicedAmount Money   `json:"invoicedAmount" swaggertype:"string"`
	UnbilledAmount Money   `json:"unbilledAmount" swaggertype:"string"`
}

type PartyRiskBrief struct {
	PaidAmount     Money `json:"paidAmount" swaggertype:"string"`
	InvoicedAmount Money `json:"invoicedAmount" swaggertype:"string"`
	UnbilledAmount Money `json:"unbilledAmount" swaggertype:"string"`
}

type ActorScope struct {
	UserID     int64
	DeptID     *int64
	GlobalView bool
}

type ContractQuery struct {
	CompanyID *int64
	PartyID   *int64
	Status    string
	Keyword   string
	Page      int
	PageSize  int
}

type paymentPageResponse struct {
	Code    int                  `json:"code"`
	Message string               `json:"message"`
	Data    Page[PaymentRequest] `json:"data"`
}

type PaymentRequestQuery struct {
	Mine          bool
	CompanyID     *int64
	ContractID    *int64
	PartyID       *int64
	AuditStatus   string
	PayStatus     string
	InvoiceStatus string
	IsOverBudget  *bool
	Keyword       string
	Page          int
	PageSize      int
}

type Store interface {
	HasPermission(ctx context.Context, userID int64, permCode string) (bool, error)
	UserScope(ctx context.Context, userID int64) (ActorScope, error)

	ListCompanies(ctx context.Context) ([]Company, error)
	SaveCompany(ctx context.Context, c Company) (Company, error)

	ListExpenseTypes(ctx context.Context, enabledOnly bool) ([]ExpenseType, error)
	FindExpenseType(ctx context.Context, id int64) (*ExpenseType, error)
	SaveExpenseType(ctx context.Context, et ExpenseType) (ExpenseType, error)

	ListParties(ctx context.Context, keyword string) ([]Party, error)
	FindParty(ctx context.Context, id int64) (*Party, error)
	CreateParty(ctx context.Context, p Party) (Party, error)
	ListPartyBankAccounts(ctx context.Context, partyID int64) ([]PartyBankAccount, error)
	FindPartyBankAccount(ctx context.Context, id int64) (*PartyBankAccount, error)
	SavePartyBankAccount(ctx context.Context, acc PartyBankAccount) (PartyBankAccount, error)
	DeletePartyBankAccount(ctx context.Context, id int64) error

	ListContracts(ctx context.Context, q ContractQuery, scope ActorScope) (Page[Contract], error)
	FindContract(ctx context.Context, id int64) (*Contract, error)
	SaveContract(ctx context.Context, c Contract) (Contract, error)
	ReplacePaymentPlans(ctx context.Context, contractID int64, plans []PaymentPlan) ([]PaymentPlan, error)
	FindPaymentPlan(ctx context.Context, id int64) (*PaymentPlan, error)
	UpdateContractStatus(ctx context.Context, id int64, status string, actorID int64) error

	SumContractEffectiveRequests(ctx context.Context, contractID int64, excludeReqID int64) (Money, error)
	SumPlanEffectiveRequests(ctx context.Context, planID int64, excludeReqID int64) (Money, error)

	ListPaymentRequests(ctx context.Context, q PaymentRequestQuery, scope ActorScope) (Page[PaymentRequest], error)
	FindPaymentRequest(ctx context.Context, id int64) (*PaymentRequest, error)
	FindPaymentRequestByIdempotency(ctx context.Context, key string) (*PaymentRequest, error)
	SavePaymentRequest(ctx context.Context, req PaymentRequest) (PaymentRequest, error)
	UpdateRequestAudit(ctx context.Context, id int64, auditStatus string, instanceID *int64) error

	LoadRiskContexts(ctx context.Context, requestIDs []int64) (map[int64]any, error)
}
