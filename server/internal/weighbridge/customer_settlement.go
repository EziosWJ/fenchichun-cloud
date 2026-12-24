package weighbridge

import (
	"context"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// CSInt64List stores file ids as JSONB while exposing a plain JSON array.
type CSInt64List []int64

func (l CSInt64List) Value() (driver.Value, error) {
	if l == nil {
		return "[]", nil
	}
	raw, err := json.Marshal([]int64(l))
	return string(raw), err
}

func (l *CSInt64List) Scan(value any) error {
	if value == nil {
		*l = CSInt64List{}
		return nil
	}
	var raw []byte
	switch v := value.(type) {
	case []byte:
		raw = v
	case string:
		raw = []byte(v)
	default:
		return fmt.Errorf("unsupported voucher file ids type %T", value)
	}
	if len(raw) == 0 {
		*l = CSInt64List{}
		return nil
	}
	var ids []int64
	if err := json.Unmarshal(raw, &ids); err != nil {
		return err
	}
	*l = CSInt64List(ids)
	return nil
}

const (
	CSStatusPending   = "PENDING"
	CSStatusRejected  = "REJECTED"
	CSStatusApproved  = "APPROVED"
	CSStatusPaid      = "PAID"
	CSStatusWithdrawn = "WITHDRAWN"
	csMaxVoucherFiles = 5

	csDefaultPaymentMethod = "银行转账"
	csMaxPaymentMethodLen  = 30
)

// CSConflictError carries a user-facing conflict message for customer settlement.
type CSConflictError struct{ Message string }

func (e *CSConflictError) Error() string { return e.Message }

type CSPrice struct {
	PriceDate      string    `json:"priceDate"`
	MaterialCode   string    `json:"materialCode"`
	MaterialName   string    `json:"materialName"`
	UnitPrice      string    `json:"unitPrice"`
	UnitPriceCents int64     `json:"unitPriceCents"`
	CreatedAt      time.Time `json:"createdAt"`
}

type CSPriceInput struct {
	PriceDate    string  `json:"priceDate"`
	MaterialCode string  `json:"materialCode"`
	UnitPrice    float64 `json:"unitPrice"`
}

type CSPricePage struct {
	Records  []CSPrice `json:"records"`
	Total    int64     `json:"total"`
	Page     int       `json:"page"`
	PageSize int       `json:"pageSize"`
}

type CSParty struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

type CSTicket struct {
	ID                  int64  `json:"id"`
	TicketNo            string `json:"ticketNo"`
	Plate               string `json:"plate"`
	SiteCode            string `json:"siteCode"`
	SiteName            string `json:"siteName"`
	PartyCode           string `json:"partyCode"`
	PartyName           string `json:"partyName"`
	MaterialCode        string `json:"materialCode"`
	MaterialName        string `json:"materialName"`
	MaterialSpec        string `json:"materialSpec"`
	Direction           string `json:"direction"`
	BusinessDate        string `json:"businessDate"`
	GrossMilliTonne     int64  `json:"grossMilliTonne"`
	TareMilliTonne      int64  `json:"tareMilliTonne"`
	DeductionMilliTonne int64  `json:"deductionMilliTonne"`
	WeightMilliTonne    int64  `json:"weightMilliTonne"`
	Settled             bool   `json:"settled"`
	SettledRequestID    *int64 `json:"settledRequestId,omitempty"`
	SettledRequestNo    string `json:"settledRequestNo,omitempty"`
	UnitPrice           string `json:"unitPrice,omitempty"`
	UnitPriceCents      *int64 `json:"unitPriceCents,omitempty"`
}

type CSTicketPage struct {
	Records  []CSTicket `json:"records"`
	Total    int64      `json:"total"`
	Page     int        `json:"page"`
	PageSize int        `json:"pageSize"`
}

type CSRequestItem struct {
	ID                  int64  `json:"id"`
	TicketID            int64  `json:"ticketId"`
	TicketNo            string `json:"ticketNo"`
	Plate               string `json:"plate"`
	SiteCode            string `json:"siteCode"`
	MaterialCode        string `json:"materialCode"`
	MaterialName        string `json:"materialName"`
	MaterialSpec        string `json:"materialSpec"`
	Direction           string `json:"direction"`
	BusinessDate        string `json:"businessDate"`
	GrossMilliTonne     int64  `json:"grossMilliTonne"`
	TareMilliTonne      int64  `json:"tareMilliTonne"`
	DeductionMilliTonne int64  `json:"deductionMilliTonne"`
	WeightMilliTonne    int64  `json:"weightMilliTonne"`
	UnitPrice           string `json:"unitPrice"`
	UnitPriceCents      int64  `json:"unitPriceCents"`
	AmountCents         int64  `json:"amountCents"`
	Amount              string `json:"amount"`
}

type CSRequestEvent struct {
	ID        int64     `json:"id"`
	Action    string    `json:"action"`
	ActorID   *int64    `json:"actorId"`
	ActorName string    `json:"actorName"`
	Message   string    `json:"message"`
	CreatedAt time.Time `json:"createdAt"`
}

type CSRequest struct {
	ID                    int64            `json:"id"`
	RequestNo             string           `json:"requestNo"`
	PartyCode             string           `json:"partyCode"`
	PartyName             string           `json:"partyName"`
	Direction             string           `json:"direction"`
	Status                string           `json:"status"`
	TotalCount            int              `json:"totalCount"`
	TotalWeightMilliTonne int64            `json:"totalWeightMilliTonne"`
	TotalAmountCents      int64            `json:"totalAmountCents"`
	TotalAmount           string           `json:"totalAmount"`
	RejectReason          string           `json:"rejectReason"`
	VoucherFileIDs        CSInt64List      `json:"voucherFileIds"`
	CreatedBy             int64            `json:"createdBy"`
	CreatedByName         string           `json:"createdByName"`
	CreatedAt             time.Time        `json:"createdAt"`
	UpdatedAt             time.Time        `json:"updatedAt"`
	ApprovedBy            *int64           `json:"approvedBy,omitempty"`
	ApprovedByName        string           `json:"approvedByName,omitempty"`
	ApprovedAt            *time.Time       `json:"approvedAt,omitempty"`
	PaidBy                *int64           `json:"paidBy,omitempty"`
	PaidByName            string           `json:"paidByName,omitempty"`
	PaidAt                *time.Time       `json:"paidAt,omitempty"`
	PaymentMethod         string           `json:"paymentMethod"`
	Items                 []CSRequestItem  `json:"items,omitempty" gorm:"-"`
	Events                []CSRequestEvent `json:"events,omitempty" gorm:"-"`
}

type CSRequestPage struct {
	Records  []CSRequest `json:"records"`
	Total    int64       `json:"total"`
	Page     int         `json:"page"`
	PageSize int         `json:"pageSize"`
}

type CSCreateRequestInput struct {
	PartyCode string         `json:"partyCode"`
	PartyName string         `json:"partyName"`
	Direction string         `json:"direction"`
	TicketIDs []int64        `json:"ticketIds"`
	Prices    []CSPriceInput `json:"prices"`
}

type CSResubmitInput struct {
	TicketIDs []int64        `json:"ticketIds"`
	Prices    []CSPriceInput `json:"prices"`
}

type CSPayInput struct {
	VoucherFileIDs []int64 `json:"voucherFileIds"`
	PaymentMethod  string  `json:"paymentMethod,omitempty"`
}

type CSRejectInput struct {
	Reason string `json:"reason"`
}

type CSRankingRow struct {
	Key                     string `json:"key"`
	Name                    string `json:"name"`
	Count                   int64  `json:"count"`
	WeightMilliTonne        int64  `json:"weightMilliTonne"`
	AmountCents             int64  `json:"amountCents"`
	Amount                  string `json:"amount"`
	PaidCount               int64  `json:"paidCount"`
	PaidWeightMilliTonne    int64  `json:"paidWeightMilliTonne"`
	PaidAmountCents         int64  `json:"paidAmountCents"`
	PaidAmount              string `json:"paidAmount"`
	PendingCount            int64  `json:"pendingCount"`
	PendingWeightMilliTonne int64  `json:"pendingWeightMilliTonne"`
	PendingAmountCents      int64  `json:"pendingAmountCents"`
	PendingAmount           string `json:"pendingAmount"`
}

type CSDatePriceRankingRow struct {
	Date                    string `json:"date"`
	MaterialCode            string `json:"materialCode"`
	MaterialName            string `json:"materialName"`
	UnitPrice               string `json:"unitPrice"`
	Count                   int64  `json:"count"`
	WeightMilliTonne        int64  `json:"weightMilliTonne"`
	AmountCents             int64  `json:"amountCents"`
	Amount                  string `json:"amount"`
	PaidCount               int64  `json:"paidCount"`
	PaidWeightMilliTonne    int64  `json:"paidWeightMilliTonne"`
	PaidAmountCents         int64  `json:"paidAmountCents"`
	PaidAmount              string `json:"paidAmount"`
	PendingCount            int64  `json:"pendingCount"`
	PendingWeightMilliTonne int64  `json:"pendingWeightMilliTonne"`
	PendingAmountCents      int64  `json:"pendingAmountCents"`
	PendingAmount           string `json:"pendingAmount"`
}

type CSLedgerQuery struct {
	PartyCode string
	Direction string
	From      string
	To        string
}

type CSLedgerRow struct {
	Key              string `json:"key"`
	RowType          string `json:"rowType"`
	Date             string `json:"date"`
	TicketNo         string `json:"ticketNo,omitempty"`
	Plate            string `json:"plate,omitempty"`
	RequestID        int64  `json:"requestId"`
	RequestNo        string `json:"requestNo"`
	MaterialCode     string `json:"materialCode,omitempty"`
	MaterialName     string `json:"materialName,omitempty"`
	MaterialSpec     string `json:"materialSpec,omitempty"`
	WeightMilliTonne int64  `json:"weightMilliTonne"`
	UnitPrice        string `json:"unitPrice,omitempty"`
	AmountCents      int64  `json:"amountCents"`
	Amount           string `json:"amount"`
	PaidToDateCents  int64  `json:"paidToDateCents"`
	PaidToDate       string `json:"paidToDate"`
	BalanceCents     int64  `json:"balanceCents"`
	Balance          string `json:"balance"`
	Status           string `json:"status"`
	PaymentMethod    string `json:"paymentMethod,omitempty"`
	Remark           string `json:"remark,omitempty"`
}

type CSLedgerSummary struct {
	ChargeCount            int64  `json:"chargeCount"`
	ChargeWeightMilliTonne int64  `json:"chargeWeightMilliTonne"`
	ChargeAmountCents      int64  `json:"chargeAmountCents"`
	ChargeAmount           string `json:"chargeAmount"`
	PaymentCount           int64  `json:"paymentCount"`
	PaidAmountCents        int64  `json:"paidAmountCents"`
	PaidAmount             string `json:"paidAmount"`
	OpeningBalanceCents    int64  `json:"openingBalanceCents"`
	OpeningBalance         string `json:"openingBalance"`
	ClosingBalanceCents    int64  `json:"closingBalanceCents"`
	ClosingBalance         string `json:"closingBalance"`
	UnpricedCount          int64  `json:"unpricedCount"`
	Balanced               bool   `json:"balanced"`
}

type CSLedger struct {
	PartyCode string          `json:"partyCode"`
	PartyName string          `json:"partyName"`
	Direction string          `json:"direction"`
	From      string          `json:"from"`
	To        string          `json:"to"`
	Summary   CSLedgerSummary `json:"summary"`
	Rows      []CSLedgerRow   `json:"rows"`
}

type CSRankings struct {
	Customers  []CSRankingRow          `json:"customers"`
	Materials  []CSRankingRow          `json:"materials"`
	Sites      []CSRankingRow          `json:"sites"`
	DatePrices []CSDatePriceRankingRow `json:"datePrices"`
}

func centsToMoney(cents int64) string {
	negative := cents < 0
	if negative {
		cents = -cents
	}
	out := fmt.Sprintf("%d.%02d", cents/100, cents%100)
	if negative {
		return "-" + out
	}
	return out
}

// csAmountCents computes tonnage × yuan/tonne to integer cents, rounded half up.
func csAmountCents(weightMilliTonne, unitPriceCents int64) int64 {
	if weightMilliTonne <= 0 || unitPriceCents <= 0 {
		return 0
	}
	return (weightMilliTonne*unitPriceCents + 500) / 1000
}

type CSPriceQuery struct {
	From         string
	To           string
	MaterialCode string
	Keyword      string
	Page         int
	PageSize     int
}

type CSTicketQuery struct {
	PartyCode    string
	Direction    string
	Status       string
	From         string
	To           string
	MaterialCode string
	Keyword      string
	Sort         string
	Page         int
	PageSize     int
}

type CSRequestQuery struct {
	Status    string
	PartyCode string
	Direction string
	Keyword   string
	Page      int
	PageSize  int
}

func csPriceCents(value float64) (int64, bool) {
	if value < 0 || value > 9999999999.99 {
		return 0, false
	}
	cents := int64(value*100 + 0.5)
	// Reject values with more than two decimal places instead of silently rounding.
	if diff := value*100 - float64(cents); diff < -0.000001 || diff > 0.000001 {
		return 0, false
	}
	return cents, true
}

func csNormalizeDate(value string) (string, bool) {
	parsed, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(value), statementZone)
	if err != nil {
		return "", false
	}
	return parsed.Format("2006-01-02"), true
}

// Service forwarding for customer settlement.
func (s *Service) CSParties(ctx context.Context) ([]CSParty, error) {
	return s.store.CSParties(ctx)
}

func (s *Service) CSPrices(ctx context.Context, q CSPriceQuery) (CSPricePage, error) {
	return s.store.CSPrices(ctx, q)
}

func (s *Service) CSCreatePrice(ctx context.Context, in CSPriceInput, actor int64) (CSPrice, error) {
	return s.store.CSCreatePrice(ctx, in, actor)
}

func (s *Service) CSUpdatePrice(ctx context.Context, in CSPriceInput, actor int64) (CSPrice, error) {
	return s.store.CSUpdatePrice(ctx, in, actor)
}

func (s *Service) CSTickets(ctx context.Context, q CSTicketQuery) (CSTicketPage, error) {
	return s.store.CSTickets(ctx, q)
}

func (s *Service) CSCreateRequest(ctx context.Context, in CSCreateRequestInput, actor int64, actorName string) (CSRequest, error) {
	return s.store.CSCreateRequest(ctx, in, actor, actorName)
}

func (s *Service) CSRequests(ctx context.Context, q CSRequestQuery) (CSRequestPage, error) {
	return s.store.CSRequests(ctx, q)
}

func (s *Service) CSRequest(ctx context.Context, id int64) (CSRequest, error) {
	return s.store.CSRequest(ctx, id)
}

func (s *Service) CSWithdrawRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	return s.store.CSWithdrawRequest(ctx, id, actor, actorName)
}

func (s *Service) CSApproveRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	return s.store.CSApproveRequest(ctx, id, actor, actorName)
}

func (s *Service) CSRejectRequest(ctx context.Context, id, actor int64, actorName, reason string) (CSRequest, error) {
	return s.store.CSRejectRequest(ctx, id, actor, actorName, reason)
}

func (s *Service) CSResubmitRequest(ctx context.Context, id, actor int64, actorName string, in *CSResubmitInput) (CSRequest, error) {
	return s.store.CSResubmitRequest(ctx, id, actor, actorName, in)
}

func (s *Service) CSPayRequest(ctx context.Context, id, actor int64, actorName string, voucherFileIDs []int64, paymentMethod string) (CSRequest, error) {
	return s.store.CSPayRequest(ctx, id, actor, actorName, voucherFileIDs, paymentMethod)
}

func (s *Service) CSRankings(ctx context.Context, from, to, direction, partyCode string) (CSRankings, error) {
	return s.store.CSRankings(ctx, from, to, direction, partyCode)
}

func (s *Service) CSLedger(ctx context.Context, q CSLedgerQuery) (CSLedger, error) {
	return s.store.CSLedger(ctx, q)
}
