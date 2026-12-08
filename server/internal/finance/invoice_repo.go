package finance

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *Repository) ListInvoices(ctx context.Context, q InvoiceQuery) (Page[Invoice], error) {
	dbq := r.db.WithContext(ctx).Table("fin_invoice i").Where("i.deleted = 0")
	if q.CompanyID != nil && *q.CompanyID > 0 {
		dbq = dbq.Where("i.company_id = ?", *q.CompanyID)
	}
	if q.SellerPartyID != nil && *q.SellerPartyID > 0 {
		dbq = dbq.Where("i.seller_party_id = ?", *q.SellerPartyID)
	}
	if q.Unallocated {
		dbq = dbq.Where("i.allocated_amount < i.total_amount")
	}
	if kw := strings.TrimSpace(q.Keyword); kw != "" {
		like := "%" + kw + "%"
		dbq = dbq.Where("(i.invoice_no LIKE ? OR i.invoice_code LIKE ? OR i.seller_name LIKE ?)", like, like, like)
	}

	var res Page[Invoice]
	res.Page, res.PageSize = q.Page, q.PageSize
	if err := dbq.Count(&res.Total).Error; err != nil {
		return res, err
	}
	err := dbq.Order("i.invoice_date DESC, i.id DESC").
		Offset((q.Page - 1) * q.PageSize).
		Limit(q.PageSize).
		Find(&res.Records).Error
	return res, err
}

func (r *Repository) FindInvoice(ctx context.Context, id int64) (*Invoice, error) {
	var inv Invoice
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&inv).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var allocs []InvoiceAllocation
	if err := r.db.WithContext(ctx).
		Table("fin_invoice_allocation a").
		Select("a.*, req.request_no").
		Joins("LEFT JOIN fin_payment_request req ON req.id = a.request_id").
		Where("a.invoice_id = ? AND a.deleted = 0", inv.ID).
		Order("a.id ASC").
		Scan(&allocs).Error; err != nil {
		return nil, err
	}
	inv.Allocations = allocs
	return &inv, nil
}

func (r *Repository) ListAllocationsByRequestID(ctx context.Context, requestID int64) ([]InvoiceAllocation, error) {
	var list []InvoiceAllocation
	err := r.db.WithContext(ctx).
		Table("fin_invoice_allocation a").
		Select("a.*, inv.invoice_code, inv.invoice_no, inv.seller_name, inv.invoice_date, inv.total_amount AS invoice_total").
		Joins("JOIN fin_invoice inv ON inv.id = a.invoice_id AND inv.deleted = 0").
		Where("a.request_id = ? AND a.deleted = 0", requestID).
		Order("a.create_time DESC, a.id DESC").
		Scan(&list).Error
	return list, err
}

func (r *Repository) SaveInvoice(ctx context.Context, inv Invoice) (Invoice, error) {
	var dup int64
	if err := r.db.WithContext(ctx).Model(&Invoice{}).
		Where("invoice_code = ? AND invoice_no = ? AND deleted = 0 AND id <> ?", inv.InvoiceCode, inv.InvoiceNo, inv.ID).
		Count(&dup).Error; err != nil {
		return inv, err
	}
	if dup > 0 {
		return inv, ErrDuplicateInvoice
	}

	if inv.ID == 0 {
		if len(inv.FileIDs) == 0 {
			inv.FileIDs = []byte("[]")
		}
		return inv, r.db.WithContext(ctx).Create(&inv).Error
	}
	res := r.db.WithContext(ctx).Model(&Invoice{}).Where("id = ? AND deleted = 0", inv.ID).Updates(map[string]any{
		"company_id":      inv.CompanyID,
		"invoice_code":    inv.InvoiceCode,
		"invoice_no":      inv.InvoiceNo,
		"invoice_type":    inv.InvoiceType,
		"seller_party_id": inv.SellerPartyID,
		"seller_name":     inv.SellerName,
		"seller_tax_no":   inv.SellerTaxNo,
		"invoice_date":    inv.InvoiceDate,
		"amount_excl_tax": inv.AmountExclTax,
		"tax_amount":      inv.TaxAmount,
		"total_amount":    inv.TotalAmount,
		"file_ids":        inv.FileIDs,
		"remark":          inv.Remark,
		"update_by":       inv.UpdateBy,
	})
	if res.Error != nil {
		return inv, res.Error
	}
	if res.RowsAffected == 0 {
		return inv, ErrNotFound
	}
	return inv, nil
}

func (r *Repository) DeleteInvoice(ctx context.Context, id int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var inv Invoice
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", id).Take(&inv).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if inv.AllocatedAmount > 0 {
			return ErrInvalidState
		}
		return tx.Model(&Invoice{}).Where("id = ?", id).Update("deleted", 1).Error
	})
}

func (r *Repository) AllocateInvoiceTx(ctx context.Context, invoiceID int64, items []AllocationItemInput, actorID int64) ([]InvoiceAllocation, error) {
	created := make([]InvoiceAllocation, 0, len(items))
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var inv Invoice
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", invoiceID).Take(&inv).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		totalAdded := Money(0)
		for _, it := range items {
			totalAdded += it.AllocatedAmount
		}
		if inv.AllocatedAmount+totalAdded > inv.TotalAmount {
			return ErrOverAllocate
		}

		for _, it := range items {
			var req PaymentRequest
			if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", it.RequestID).Take(&req).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrNotFound
				}
				return err
			}
			if req.InvoiceStatus == InvoiceNotRequired {
				return ErrInvalidState
			}
			if req.InvoicedAmount+it.AllocatedAmount > req.Amount {
				return ErrOverAllocate
			}
			alloc := InvoiceAllocation{
				InvoiceID:       inv.ID,
				RequestID:       req.ID,
				AllocatedAmount: it.AllocatedAmount,
				OperatorID:      actorID,
				Remark:          strings.TrimSpace(it.Remark),
			}
			if err := tx.Create(&alloc).Error; err != nil {
				return err
			}
			created = append(created, alloc)

			newReqInvoiced := req.InvoicedAmount + it.AllocatedAmount
			if err := tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Updates(map[string]any{
				"invoiced_amount": newReqInvoiced,
				"invoice_status":  computeInvoiceStatus(newReqInvoiced, req.Amount),
			}).Error; err != nil {
				return err
			}
		}

		return tx.Model(&Invoice{}).Where("id = ?", inv.ID).Update("allocated_amount", inv.AllocatedAmount+totalAdded).Error
	})
	return created, err
}

func (r *Repository) DeleteInvoiceAllocationTx(ctx context.Context, allocID int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var alloc InvoiceAllocation
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", allocID).Take(&alloc).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		var inv Invoice
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", alloc.InvoiceID).Take(&inv).Error; err != nil {
			return err
		}
		var req PaymentRequest
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", alloc.RequestID).Take(&req).Error; err != nil {
			return err
		}

		if err := tx.Model(&InvoiceAllocation{}).Where("id = ?", alloc.ID).Update("deleted", 1).Error; err != nil {
			return err
		}
		newInvAlloc := inv.AllocatedAmount - alloc.AllocatedAmount
		if newInvAlloc < 0 {
			newInvAlloc = 0
		}
		if err := tx.Model(&Invoice{}).Where("id = ?", inv.ID).Update("allocated_amount", newInvAlloc).Error; err != nil {
			return err
		}
		newReqInvoiced := req.InvoicedAmount - alloc.AllocatedAmount
		if newReqInvoiced < 0 {
			newReqInvoiced = 0
		}
		return tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Updates(map[string]any{
			"invoiced_amount": newReqInvoiced,
			"invoice_status":  computeInvoiceStatus(newReqInvoiced, req.Amount),
		}).Error
	})
}

func (r *Repository) SetRequestInvoiceRequiredTx(ctx context.Context, requestID int64, required bool) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var req PaymentRequest
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", requestID).Take(&req).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if req.InvoicedAmount > 0 {
			return ErrInvalidState
		}
		nextStatus := InvoiceNotRequired
		if required {
			nextStatus = InvoiceUninvoiced
		}
		return tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Update("invoice_status", nextStatus).Error
	})
}

func computeInvoiceStatus(invoiced, total Money) string {
	if invoiced <= 0 {
		return InvoiceUninvoiced
	}
	if invoiced >= total {
		return InvoiceInvoiced
	}
	return InvoicePartial
}
