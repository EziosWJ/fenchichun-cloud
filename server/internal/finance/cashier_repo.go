package finance

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func (r *Repository) GetConfigValue(ctx context.Context, key string) (string, error) {
	var row struct {
		ConfigValue string `gorm:"column:config_value"`
	}
	err := r.db.WithContext(ctx).Table("sys_config").Select("config_value").Where("config_key = ? AND deleted = 0", key).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", nil
	}
	return row.ConfigValue, err
}

func (r *Repository) IsRequestApprovedBy(ctx context.Context, instanceID, userID int64) (bool, error) {
	var count int64
	err := r.db.WithContext(ctx).Table("wf_task").
		Where("instance_id = ? AND assignee_id = ? AND status = 'APPROVED'", instanceID, userID).
		Count(&count).Error
	return count > 0, err
}

func (r *Repository) ListPermissionUserIDs(ctx context.Context, permCodes ...string) ([]int64, error) {
	if len(permCodes) == 0 {
		return nil, nil
	}
	var ids []int64
	err := r.db.WithContext(ctx).
		Table("sys_user_role ur").
		Joins("JOIN sys_role ro ON ro.id = ur.role_id AND ro.deleted = 0 AND ro.status = 1").
		Joins("JOIN sys_user u ON u.id = ur.user_id AND u.deleted = 0 AND u.status = 1").
		Joins("JOIN sys_role_menu rm ON rm.role_id = ro.id").
		Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1").
		Where("m.permission_code IN ?", permCodes).
		Distinct("ur.user_id").
		Pluck("ur.user_id", &ids).Error
	return ids, err
}

func (r *Repository) ListBankAccounts(ctx context.Context, companyID *int64, accountType string) ([]BankAccount, error) {
	q := r.db.WithContext(ctx).Table("fin_bank_account ba").
		Select("ba.*, co.name AS company_name").
		Joins("LEFT JOIN fin_company co ON co.id = ba.company_id").
		Where("ba.deleted = 0")
	if companyID != nil && *companyID > 0 {
		q = q.Where("ba.company_id = ?", *companyID)
	}
	if accountType != "" {
		q = q.Where("ba.account_type = ?", accountType)
	}
	var list []BankAccount
	err := q.Order("ba.id ASC").Scan(&list).Error
	return list, err
}

func (r *Repository) FindBankAccount(ctx context.Context, id int64) (*BankAccount, error) {
	var ba BankAccount
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&ba).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &ba, err
}

func (r *Repository) SaveBankAccount(ctx context.Context, acc BankAccount, actorID int64) (BankAccount, error) {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if acc.ID == 0 {
			acc.CurrentBalance = acc.OpeningBalance
			acc.CreateBy = &actorID
			acc.UpdateBy = &actorID
			if err := tx.Create(&acc).Error; err != nil {
				return err
			}
			if acc.OpeningBalance != 0 {
				txn := AccountTxn{
					CompanyID:     acc.CompanyID,
					BankAccountID: acc.ID,
					TxnType:       TxnOpening,
					Amount:        acc.OpeningBalance,
					BalanceAfter:  acc.CurrentBalance,
					RefType:       "BANK_ACCOUNT",
					RefID:         &acc.ID,
					BizDate:       time.Now().Format("2006-01-02"),
					OperatorID:    actorID,
					Remark:        "账户期初余额",
				}
				return tx.Create(&txn).Error
			}
			return nil
		}
		res := tx.Model(&BankAccount{}).Where("id = ? AND deleted = 0", acc.ID).Updates(map[string]any{
			"company_id":   acc.CompanyID,
			"account_name": acc.AccountName,
			"account_no":   acc.AccountNo,
			"bank_name":    acc.BankName,
			"account_type": acc.AccountType,
			"status":       acc.Status,
			"remark":       acc.Remark,
			"update_by":    actorID,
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

func (r *Repository) RecordBankReceipt(ctx context.Context, accountID int64, amount Money, bizDate, remark string, actorID int64) (AccountTxn, error) {
	var txn AccountTxn
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var ba BankAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", accountID).Take(&ba).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		newBal := ba.CurrentBalance + amount
		if err := tx.Model(&BankAccount{}).Where("id = ?", ba.ID).Update("current_balance", newBal).Error; err != nil {
			return err
		}
		txn = AccountTxn{
			CompanyID:     ba.CompanyID,
			BankAccountID: ba.ID,
			TxnType:       TxnReceipt,
			Amount:        amount,
			BalanceAfter:  newBal,
			RefType:       "MANUAL_RECEIPT",
			BizDate:       bizDate,
			OperatorID:    actorID,
			Remark:        remark,
		}
		return tx.Create(&txn).Error
	})
	return txn, err
}

func (r *Repository) TransferBankAccounts(ctx context.Context, fromID, toID int64, amount Money, bizDate, remark string, actorID int64) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		firstID, secondID := fromID, toID
		if firstID > secondID {
			firstID, secondID = secondID, firstID
		}
		var first, second BankAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", firstID).Take(&first).Error; err != nil {
			return ErrNotFound
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", secondID).Take(&second).Error; err != nil {
			return ErrNotFound
		}
		var fromAcc, toAcc *BankAccount
		if first.ID == fromID {
			fromAcc, toAcc = &first, &second
		} else {
			fromAcc, toAcc = &second, &first
		}
		fromAfter := fromAcc.CurrentBalance - amount
		toAfter := toAcc.CurrentBalance + amount
		if err := tx.Model(&BankAccount{}).Where("id = ?", fromAcc.ID).Update("current_balance", fromAfter).Error; err != nil {
			return err
		}
		if err := tx.Model(&BankAccount{}).Where("id = ?", toAcc.ID).Update("current_balance", toAfter).Error; err != nil {
			return err
		}
		outTxn := AccountTxn{
			CompanyID:     fromAcc.CompanyID,
			BankAccountID: fromAcc.ID,
			TxnType:       TxnTransferOut,
			Amount:        -amount,
			BalanceAfter:  fromAfter,
			RefType:       "ACCOUNT_TRANSFER",
			RefID:         &toAcc.ID,
			BizDate:       bizDate,
			OperatorID:    actorID,
			Remark:        fmt.Sprintf("转出至 %s：%s", toAcc.AccountName, remark),
		}
		inTxn := AccountTxn{
			CompanyID:     toAcc.CompanyID,
			BankAccountID: toAcc.ID,
			TxnType:       TxnTransferIn,
			Amount:        amount,
			BalanceAfter:  toAfter,
			RefType:       "ACCOUNT_TRANSFER",
			RefID:         &fromAcc.ID,
			BizDate:       bizDate,
			OperatorID:    actorID,
			Remark:        fmt.Sprintf("自 %s 转入：%s", fromAcc.AccountName, remark),
		}
		if err := tx.Create(&outTxn).Error; err != nil {
			return err
		}
		return tx.Create(&inTxn).Error
	})
}

func (r *Repository) ListAccountTxns(ctx context.Context, accountID int64, page, pageSize int) (Page[AccountTxn], error) {
	q := r.db.WithContext(ctx).Table("fin_account_txn t").Where("t.bank_account_id = ?", accountID)
	var res Page[AccountTxn]
	res.Page, res.PageSize = page, pageSize
	if err := q.Count(&res.Total).Error; err != nil {
		return res, err
	}
	err := q.Select("t.*, u.nickname AS operator_name").
		Joins("LEFT JOIN sys_user u ON u.id = t.operator_id").
		Order("t.biz_date DESC, t.id DESC").
		Offset((page - 1) * pageSize).
		Limit(pageSize).
		Scan(&res.Records).Error
	return res, err
}

func (r *Repository) ListCashierQueue(ctx context.Context, companyID *int64, page, pageSize int) (Page[PaymentRequest], error) {
	q := r.db.WithContext(ctx).Table("fin_payment_request r").
		Where("r.deleted = 0 AND r.audit_status = ? AND r.pay_status <> ?", AuditApproved, PayPaid)
	if companyID != nil && *companyID > 0 {
		q = q.Where("r.company_id = ?", *companyID)
	}
	var res Page[PaymentRequest]
	res.Page, res.PageSize = page, pageSize
	if err := q.Count(&res.Total).Error; err != nil {
		return res, err
	}
	err := q.Select("r.*, et.name AS expense_type_name, c.contract_no, u.nickname AS applicant_name, d.dept_name").
		Joins("LEFT JOIN fin_expense_type et ON et.id = r.expense_type_id").
		Joins("LEFT JOIN fin_contract c ON c.id = r.contract_id").
		Joins("LEFT JOIN sys_user u ON u.id = r.applicant_id").
		Joins("LEFT JOIN sys_dept d ON d.id = r.dept_id").
		Order("r.id ASC").
		Offset((page - 1) * pageSize).
		Limit(pageSize).
		Scan(&res.Records).Error
	return res, err
}

func (r *Repository) CashierReturnRequest(ctx context.Context, requestID, _ int64, reason string) (*PaymentRequest, error) {
	var req PaymentRequest
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", requestID).Take(&req).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if req.AuditStatus != AuditApproved || req.PayStatus != PayUnpaid {
			return ErrInvalidState
		}
		if err := tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Update("audit_status", AuditRejected).Error; err != nil {
			return err
		}
		req.AuditStatus = AuditRejected
		var err error
		notify, err = r.messages.RecordPayment(ctx, tx, []int64{req.ApplicantID}, req.ID, "出纳退回付款申请", "付款申请 "+req.RequestNo+"已退回，原因："+reason, false)
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return &req, err
}

func (r *Repository) FindPaymentRecord(ctx context.Context, id int64) (*PaymentRecord, error) {
	var rec PaymentRecord
	err := r.db.WithContext(ctx).Where("id = ? AND deleted = 0", id).Take(&rec).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrNotFound
	}
	return &rec, err
}

func (r *Repository) FindPaymentRecordByIdempotency(ctx context.Context, key string) (*PaymentRecord, error) {
	var rec PaymentRecord
	err := r.db.WithContext(ctx).Where("idempotency_key = ? AND deleted = 0", key).Take(&rec).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	return &rec, err
}

func (r *Repository) ListPaymentRecords(ctx context.Context, q PaymentRecordQuery) (Page[PaymentRecord], error) {
	dbq := r.db.WithContext(ctx).Table("fin_payment_record pr").Where("pr.deleted = 0")
	if q.CompanyID != nil && *q.CompanyID > 0 {
		dbq = dbq.Where("pr.company_id = ?", *q.CompanyID)
	}
	if q.CurrentMonth {
		start, end := paymentMonth(time.Now())
		dbq = dbq.Where("pr.pay_date >= ? AND pr.pay_date < ?", start, end)
	}
	if q.RequestID != nil && *q.RequestID > 0 {
		dbq = dbq.Where("pr.request_id = ?", *q.RequestID)
	}
	if q.BankAccountID != nil && *q.BankAccountID > 0 {
		dbq = dbq.Where("pr.bank_account_id = ?", *q.BankAccountID)
	}
	if q.PaymentMethod != "" {
		dbq = dbq.Where("pr.payment_method = ?", q.PaymentMethod)
	}
	if q.BookkeepingStatus != "" {
		dbq = dbq.Where("pr.bookkeeping_status = ?", q.BookkeepingStatus)
	}

	var res Page[PaymentRecord]
	res.Page, res.PageSize = q.Page, q.PageSize
	if err := dbq.Count(&res.Total).Error; err != nil {
		return res, err
	}
	err := dbq.Select("pr.*, req.request_no, req.payee_name_snapshot AS payee_name, ba.account_name AS bank_account_name, u.nickname AS cashier_name").
		Joins("LEFT JOIN fin_payment_request req ON req.id = pr.request_id").
		Joins("LEFT JOIN fin_bank_account ba ON ba.id = pr.bank_account_id").
		Joins("LEFT JOIN sys_user u ON u.id = pr.cashier_id").
		Order("pr.id DESC").
		Offset((q.Page - 1) * q.PageSize).
		Limit(q.PageSize).
		Scan(&res.Records).Error
	return res, err
}

func (r *Repository) CreatePaymentRecordTx(ctx context.Context, rec PaymentRecord, strictBalance bool) (PaymentRecordResult, error) {
	var result PaymentRecordResult
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var req PaymentRequest
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", rec.RequestID).Take(&req).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if req.AuditStatus != AuditApproved {
			return ErrInvalidState
		}
		if req.PaidAmount+rec.Amount > req.Amount {
			return ErrOverPay
		}

		var ba BankAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", rec.BankAccountID).Take(&ba).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if rec.PaymentMethod == PayMethodAcceptanceBill && ba.AccountType != AccountTypeAcceptanceBill {
			return ErrInvalid
		}

		newBal := ba.CurrentBalance - rec.Amount
		if ba.AccountType != AccountTypeAcceptanceBill && newBal < 0 {
			if strictBalance {
				return ErrBalanceInsufficient
			}
			result.BalanceWarning = true
		}

		rec.CompanyID = req.CompanyID
		rec.RecordType = RecordTypePayment
		rec.BookkeepingStatus = BookkeepingUnconfirmed
		if len(rec.ReceiptFileIDs) == 0 {
			rec.ReceiptFileIDs = []byte("[]")
		}
		if err := tx.Create(&rec).Error; err != nil {
			return err
		}

		if err := tx.Model(&BankAccount{}).Where("id = ?", ba.ID).Update("current_balance", newBal).Error; err != nil {
			return err
		}
		txn := AccountTxn{
			CompanyID:     req.CompanyID,
			BankAccountID: ba.ID,
			TxnType:       TxnPayment,
			Amount:        -rec.Amount,
			BalanceAfter:  newBal,
			RefType:       "PAYMENT_RECORD",
			RefID:         &rec.ID,
			BizDate:       rec.PayDate,
			OperatorID:    rec.CashierID,
			Remark:        fmt.Sprintf("付款申请 %s 实付", req.RequestNo),
		}
		if err := tx.Create(&txn).Error; err != nil {
			return err
		}

		newPaid := req.PaidAmount + rec.Amount
		newPayStatus := computePayStatus(newPaid, req.Amount)
		if err := tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Updates(map[string]any{
			"paid_amount": newPaid,
			"pay_status":  newPayStatus,
		}).Error; err != nil {
			return err
		}
		result.Record = rec
		var err error
		notify, err = r.messages.RecordPayment(ctx, tx, []int64{req.ApplicantID}, req.ID, "付款进度", "付款申请 "+req.RequestNo+"已登记实付", false)
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return result, err
}

func (r *Repository) ConfirmBookkeepingTx(ctx context.Context, recordID, actorID int64) (*PaymentRecord, error) {
	var rec PaymentRecord
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", recordID).Take(&rec).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if rec.CashierID == actorID {
			return ErrSepOfDuties
		}
		if rec.BookkeepingStatus == BookkeepingConfirmed {
			return ErrLocked
		}
		now := time.Now()
		if err := tx.Model(&PaymentRecord{}).Where("id = ?", rec.ID).Updates(map[string]any{
			"bookkeeping_status": BookkeepingConfirmed,
			"confirmed_by":       actorID,
			"confirmed_at":       now,
			"locked_at":          now,
		}).Error; err != nil {
			return err
		}
		rec.BookkeepingStatus = BookkeepingConfirmed
		rec.ConfirmedBy = &actorID
		rec.ConfirmedAt = &now
		rec.LockedAt = &now
		return nil
	})
	return &rec, err
}

func (r *Repository) ReversePaymentRecordTx(ctx context.Context, recordID, actorID int64, reason, idemKey string) (*PaymentRecord, error) {
	var rev PaymentRecord
	var notify func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var orig PaymentRecord
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", recordID).Take(&orig).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrNotFound
			}
			return err
		}
		if orig.RecordType != RecordTypePayment || orig.BookkeepingStatus != BookkeepingConfirmed {
			return ErrInvalidState
		}
		var revCount int64
		if err := tx.Model(&PaymentRecord{}).Where("reversal_of_id = ? AND record_type = ? AND deleted = 0", orig.ID, RecordTypeReversal).Count(&revCount).Error; err != nil {
			return err
		}
		if revCount > 0 {
			return ErrAlreadyReversed
		}

		var req PaymentRequest
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", orig.RequestID).Take(&req).Error; err != nil {
			return err
		}
		var ba BankAccount
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND deleted = 0", orig.BankAccountID).Take(&ba).Error; err != nil {
			return err
		}

		now := time.Now()
		var idemPtr *string
		if k := strings.TrimSpace(idemKey); k != "" {
			idemPtr = &k
		}
		rev = PaymentRecord{
			RequestID:         orig.RequestID,
			CompanyID:         orig.CompanyID,
			BankAccountID:     orig.BankAccountID,
			RecordType:        RecordTypeReversal,
			ReversalOfID:      &orig.ID,
			PaymentMethod:     orig.PaymentMethod,
			Amount:            -orig.Amount,
			PayDate:           now.Format("2006-01-02"),
			BillNo:            orig.BillNo,
			MaturityDate:      orig.MaturityDate,
			ReceiptFileIDs:    []byte("[]"),
			Remark:            "红冲原流水 #" + fmt.Sprint(orig.ID) + "：" + reason,
			CashierID:         actorID,
			BookkeepingStatus: BookkeepingConfirmed,
			ConfirmedBy:       &actorID,
			ConfirmedAt:       &now,
			LockedAt:          &now,
			IdempotencyKey:    idemPtr,
		}
		if err := tx.Create(&rev).Error; err != nil {
			return err
		}

		newBal := ba.CurrentBalance + orig.Amount
		if err := tx.Model(&BankAccount{}).Where("id = ?", ba.ID).Update("current_balance", newBal).Error; err != nil {
			return err
		}
		txn := AccountTxn{
			CompanyID:     orig.CompanyID,
			BankAccountID: ba.ID,
			TxnType:       TxnReversal,
			Amount:        orig.Amount,
			BalanceAfter:  newBal,
			RefType:       "PAYMENT_REVERSAL",
			RefID:         &rev.ID,
			BizDate:       rev.PayDate,
			OperatorID:    actorID,
			Remark:        rev.Remark,
		}
		if err := tx.Create(&txn).Error; err != nil {
			return err
		}

		newPaid := req.PaidAmount - orig.Amount
		if newPaid < 0 {
			newPaid = 0
		}
		newPayStatus := computePayStatus(newPaid, req.Amount)
		if err := tx.Model(&PaymentRequest{}).Where("id = ?", req.ID).Updates(map[string]any{
			"paid_amount": newPaid,
			"pay_status":  newPayStatus,
		}).Error; err != nil {
			return err
		}
		var err error
		notify, err = r.messages.RecordPayment(ctx, tx, []int64{req.ApplicantID}, req.ID, "付款红冲", "付款申请 "+req.RequestNo+"已红冲，请核对付款进度", false)
		return err
	})
	if err == nil && notify != nil {
		notify()
	}
	return &rev, err
}

func computePayStatus(paid, total Money) string {
	if paid <= 0 {
		return PayUnpaid
	}
	if paid >= total {
		return PayPaid
	}
	return PayPartial
}
