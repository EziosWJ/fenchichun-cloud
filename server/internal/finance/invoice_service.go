package finance

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

type InvoiceInput struct {
	CompanyID     int64           `json:"companyId"`
	InvoiceCode   string          `json:"invoiceCode"`
	InvoiceNo     string          `json:"invoiceNo"`
	InvoiceType   string          `json:"invoiceType"`
	SellerPartyID *int64          `json:"sellerPartyId"`
	SellerName    string          `json:"sellerName"`
	SellerTaxNo   string          `json:"sellerTaxNo"`
	InvoiceDate   string          `json:"invoiceDate"`
	AmountExclTax Money           `json:"amountExclTax"`
	TaxAmount     Money           `json:"taxAmount"`
	TotalAmount   Money           `json:"totalAmount"`
	FileIDs       json.RawMessage `json:"fileIds"`
	Remark        string          `json:"remark"`
}

func (s *Service) ListInvoices(ctx context.Context, q InvoiceQuery) (Page[Invoice], error) {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 || q.PageSize > 100 {
		q.PageSize = 20
	}
	return s.m2.ListInvoices(ctx, q)
}

func (s *Service) GetInvoice(ctx context.Context, id int64) (*Invoice, error) {
	return s.m2.FindInvoice(ctx, id)
}

func (s *Service) SaveInvoice(ctx context.Context, actorID, id int64, in InvoiceInput) (Invoice, error) {
	in.InvoiceCode = strings.TrimSpace(in.InvoiceCode)
	in.InvoiceNo = strings.TrimSpace(in.InvoiceNo)
	in.InvoiceType = strings.ToUpper(strings.TrimSpace(in.InvoiceType))
	in.SellerName = strings.TrimSpace(in.SellerName)
	in.InvoiceDate = strings.TrimSpace(in.InvoiceDate)
	if in.CompanyID <= 0 || in.InvoiceNo == "" || in.SellerName == "" || in.InvoiceDate == "" || in.TotalAmount <= 0 {
		return Invoice{}, ErrInvalid
	}
	switch in.InvoiceType {
	case InvoiceTypeVATSpecial, InvoiceTypeVATNormal, InvoiceTypeVATDigitalSpecial, InvoiceTypeVATDigitalNormal, InvoiceTypeOther:
	default:
		return Invoice{}, ErrInvalid
	}
	if id > 0 {
		old, err := s.m2.FindInvoice(ctx, id)
		if err != nil {
			return Invoice{}, err
		}
		if in.TotalAmount < old.AllocatedAmount {
			return Invoice{}, ErrOverAllocate
		}
	}
	return s.m2.SaveInvoice(ctx, Invoice{
		ID:            id,
		CompanyID:     in.CompanyID,
		InvoiceCode:   in.InvoiceCode,
		InvoiceNo:     in.InvoiceNo,
		InvoiceType:   in.InvoiceType,
		SellerPartyID: in.SellerPartyID,
		SellerName:    in.SellerName,
		SellerTaxNo:   strings.TrimSpace(in.SellerTaxNo),
		InvoiceDate:   in.InvoiceDate,
		AmountExclTax: in.AmountExclTax,
		TaxAmount:     in.TaxAmount,
		TotalAmount:   in.TotalAmount,
		FileIDs:       in.FileIDs,
		Remark:        strings.TrimSpace(in.Remark),
		CreateBy:      &actorID,
		UpdateBy:      &actorID,
	})
}

func (s *Service) DeleteInvoice(ctx context.Context, id int64) error {
	return s.m2.DeleteInvoice(ctx, id)
}

func (s *Service) AllocateInvoice(ctx context.Context, actorID, invoiceID int64, items []AllocationItemInput) ([]InvoiceAllocation, error) {
	if invoiceID <= 0 || len(items) == 0 {
		return nil, ErrInvalid
	}
	for _, it := range items {
		if it.RequestID <= 0 || it.AllocatedAmount <= 0 {
			return nil, ErrInvalid
		}
	}
	return s.m2.AllocateInvoiceTx(ctx, invoiceID, items, actorID)
}

func (s *Service) DeleteInvoiceAllocation(ctx context.Context, allocID int64) error {
	return s.m2.DeleteInvoiceAllocationTx(ctx, allocID)
}

func (s *Service) SetRequestInvoiceRequired(ctx context.Context, requestID int64, required bool) error {
	return s.m2.SetRequestInvoiceRequiredTx(ctx, requestID, required)
}

func (s *Service) ChaseInvoice(ctx context.Context, actorID, requestID int64) error {
	req, err := s.store.FindPaymentRequest(ctx, requestID)
	if err != nil {
		return err
	}
	if req.InvoiceStatus == InvoiceInvoiced || req.InvoiceStatus == InvoiceNotRequired {
		return ErrInvalidState
	}
	if s.notifier != nil {
		unbilled := req.PaidAmount - req.InvoicedAmount
		if unbilled < 0 {
			unbilled = 0
		}
		s.notifier.NotifyUsers(ctx, actorID, []int64{req.ApplicantID}, "发票催收提醒",
			fmt.Sprintf("付款申请 %s（收款方：%s）尚欠发票 %s 元，请尽快跟进供应商开票并提交财务核销。", req.RequestNo, req.PayeeNameSnapshot, unbilled.String()))
	}
	return nil
}
