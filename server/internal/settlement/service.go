package settlement

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strings"
	"time"

	"gorm.io/gorm"
)

type Command struct {
	Action    string     `json:"action"`
	Party     string     `json:"party,omitempty"`
	Account   string     `json:"account,omitempty"`
	UserID    int64      `json:"userId,omitempty"`
	Day       string     `json:"day,omitempty"`
	Cents     int64      `json:"cents,omitempty"`
	Tickets   []int64    `json:"tickets,omitempty"`
	Prices    []int64    `json:"prices,omitempty"`
	Transfers []Transfer `json:"transfers,omitempty"`
	PaymentID int64      `json:"paymentId,omitempty"`
	Reason    string     `json:"reason,omitempty"`
}
type problem string

func (e problem) Error() string { return string(e) }

const forbidden problem = "无权执行该操作"
const stale problem = "单据已变化，请刷新后重新核对"
const invalid problem = "请检查日期、金额和所选单据"

func validDate(s string) bool { _, err := time.Parse(time.DateOnly, s); return err == nil }
func today() string           { return time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly) }
func validProof(b []byte) bool {
	if len(b) == 0 || len(b) > 8<<20 {
		return false
	}
	c, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil || c.Width <= 0 || c.Height <= 0 || int64(c.Width)*int64(c.Height) > 32000000 {
		return false
	}
	_, _, err = image.Decode(bytes.NewReader(b))
	return err == nil
}

// Serialize short ledger writes; ticket row locks additionally coordinate with weighbridge sync.
func execute(db *gorm.DB, user int64, key string, in Command) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	digest := sha256.Sum256(body)
	if in.Action == "submit" {
		for _, v := range in.Transfers {
			if !validProof(v.Proof) {
				return problem("每笔转账须上传 8 MB 以内的 JPG 或 PNG 截图")
			}
		}
	}
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(748150021)").Error; err != nil {
			return err
		}
		a, err := access(tx, user)
		if err != nil {
			return err
		}
		var event struct{ Fingerprint []byte }
		if err := tx.Raw("SELECT fingerprint FROM dg_event WHERE actor=? AND request_id=?", user, key).Scan(&event).Error; err != nil {
			return err
		}
		if len(event.Fingerprint) > 0 {
			if bytes.Equal(event.Fingerprint, digest[:]) {
				return nil
			}
			return stale
		}
		if err := apply(tx, a, user, &in); err != nil {
			return err
		}
		if err := recordPaymentMessage(tx, user, key, in); err != nil {
			return err
		}
		for i := range in.Transfers {
			in.Transfers[i].Proof = nil
		}
		details, err := json.Marshal(in)
		if err != nil {
			return err
		}
		return tx.Exec("INSERT INTO dg_event(actor,request_id,fingerprint,action,details) VALUES (?,?,?,?,?::jsonb)", user, key, digest[:], in.Action, string(details)).Error
	})
}

func apply(db *gorm.DB, a Access, user int64, in *Command) error {
	switch in.Action {
	case "bind", "price":
		if (in.Action == "bind" && !a.Admin) || (in.Action == "price" && !a.Owner) {
			return forbidden
		}
		if in.Party != "" {
			var ok bool
			if err := db.Raw("SELECT EXISTS(SELECT FROM wb_cloud_party WHERE code=? AND enabled AND is_customer)", in.Party).Scan(&ok).Error; err != nil {
				return err
			}
			if !ok {
				return problem("请选择正式客户")
			}
		}
		if in.Action == "price" {
			if !validDate(in.Day) || in.Cents <= 0 || in.Cents > 100000000 {
				return invalid
			}
			return db.Exec("INSERT INTO dg_price(party,day,cents) VALUES (?,?,?)", in.Party, in.Day, in.Cents).Error
		}
		in.Account = strings.TrimSpace(in.Account)
		if in.Party == "" || in.Account == "" || len([]rune(in.Account)) > 80 {
			return invalid
		}
		res := db.Exec(`INSERT INTO dg_customer(user_id,party,account)
 SELECT u.id,?,? FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
 WHERE u.id=? AND u.deleted=0 AND r.role_code='DG_CUSTOMER' AND r.status=1 AND r.deleted=0
 ON CONFLICT(user_id) DO UPDATE SET party=excluded.party,account=excluded.account`, in.Party, in.Account, in.UserID)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return forbidden
		}
		return nil
	case "start":
		if !a.Finance {
			return forbidden
		}
		if !validDate(in.Day) || in.Day > today() {
			return invalid
		}
		if len(in.Tickets) > 0 {
			rows, err := tickets(db, filter{history: true}, 5, in.Tickets)
			if err != nil {
				return err
			}
			if len(rows) != len(in.Tickets) {
				return stale
			}
			for _, t := range rows {
				if t.Day >= in.Day {
					return invalid
				}
			}
			if err := db.Exec("INSERT INTO dg_opening(ticket_id) SELECT id FROM wb_cloud_ticket WHERE id IN ?", in.Tickets).Error; err != nil {
				return err
			}
		}
		return db.Exec("INSERT INTO dg_start(day) VALUES (?)", in.Day).Error
	case "submit":
		if !a.Customer || a.Party == "" {
			return forbidden
		}
		return submit(db, a, user, in)
	case "withdraw", "review", "return", "confirm", "reverse":
		return transition(db, a, in)
	}
	return invalid
}

func submit(db *gorm.DB, a Access, user int64, in *Command) error {
	if len(in.Tickets) == 0 || len(in.Tickets) != len(in.Prices) || len(in.Transfers) == 0 {
		return invalid
	}
	rows, err := tickets(db, filter{party: a.Party}, 5, in.Tickets)
	if err != nil {
		return err
	}
	if len(rows) != len(in.Tickets) {
		return stale
	}
	expected := map[int64]int64{}
	for i, id := range in.Tickets {
		expected[id] = in.Prices[i]
	}
	var remaining int64
	for _, t := range rows {
		if t.State != "open" || t.Cents != expected[t.ID] || t.Amount < 1 || t.Amount > 9007199254740991-remaining {
			return stale
		}
		remaining += t.Amount
	}
	for _, v := range in.Transfers {
		if v.Amount < 1 || v.Amount > remaining {
			return invalid
		}
		remaining -= v.Amount
	}
	if remaining != 0 {
		return problem("转账合计与应付金额不一致")
	}
	if err := db.Raw("INSERT INTO dg_payment(party,account,submitted_by,state) VALUES (?,?,?,'submitted') RETURNING id", a.Party, a.Account, user).Row().Scan(&in.PaymentID); err != nil {
		return err
	}
	for _, t := range rows {
		if err := db.Exec("INSERT INTO dg_line(payment_id,ticket_id,day,kg,cents,amount) VALUES (?,?,?,?,?,?)", in.PaymentID, t.ID, t.Day, t.Kg, t.Cents, t.Amount).Error; err != nil {
			return err
		}
	}
	for _, v := range in.Transfers {
		if err := db.Exec("INSERT INTO dg_transfer(payment_id,amount,proof) VALUES (?,?,?)", in.PaymentID, v.Amount, v.Proof).Error; err != nil {
			return err
		}
	}
	return nil
}

func transition(db *gorm.DB, a Access, in *Command) error {
	if in.Action == "withdraw" {
		if !a.Customer {
			return forbidden
		}
	} else if !a.Finance {
		return forbidden
	}
	var p Payment
	if err := db.Raw("SELECT id,state,party FROM dg_payment WHERE id=? FOR UPDATE", in.PaymentID).Scan(&p).Error; err != nil {
		return err
	}
	if p.ID == 0 || a.Customer && p.Party != a.Party {
		return forbidden
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if (in.Action == "return" || in.Action == "reverse") && in.Reason == "" {
		return problem("请填写原因")
	}
	var next string
	switch in.Action {
	case "withdraw", "return":
		if in.Action == "withdraw" && p.State == "submitted" {
			next = "withdrawn"
		} else if in.Action == "return" && p.State == "review" {
			next = "returned"
		} else {
			return stale
		}
		if err := db.Exec("UPDATE dg_line SET active=false WHERE payment_id=?", p.ID).Error; err != nil {
			return err
		}
	case "review":
		if p.State != "submitted" {
			return stale
		}
		next = "review"
	case "reverse":
		if p.State != "paid" {
			return stale
		}
		next = "review"
		if err := db.Exec("UPDATE dg_transfer SET serial=NULL,received=NULL WHERE payment_id=?", p.ID).Error; err != nil {
			return err
		}
	case "confirm":
		if p.State != "review" {
			return stale
		}
		var ids []int64
		if err := db.Raw("SELECT ticket_id FROM dg_line WHERE payment_id=? AND active", p.ID).Scan(&ids).Error; err != nil {
			return err
		}
		rows, err := tickets(db, filter{party: p.Party}, 5, ids)
		if err != nil {
			return err
		}
		if len(rows) != len(ids) || len(ids) == 0 {
			return stale
		}
		for _, t := range rows {
			if t.PaymentID != p.ID || t.State != "pending" {
				return stale
			}
		}
		var count int
		if err := db.Raw("SELECT count(*) FROM dg_transfer WHERE payment_id=?", p.ID).Scan(&count).Error; err != nil {
			return err
		}
		if count != len(in.Transfers) || count == 0 {
			return invalid
		}
		for _, v := range in.Transfers {
			serial := strings.TrimSpace(v.Serial)
			if serial == "" || len([]rune(serial)) > 160 || !validDate(v.Received) || v.Received > today() {
				return problem("请逐笔填写流水号和实际到账日期")
			}
			r := db.Exec("UPDATE dg_transfer SET serial=?,received=? WHERE payment_id=? AND id=? AND serial IS NULL", serial, v.Received, p.ID, v.ID)
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != 1 {
				return stale
			}
		}
		next = "paid"
	default:
		return errors.New("unknown transition")
	}
	return db.Exec("UPDATE dg_payment SET state=?,reason=? WHERE id=?", next, in.Reason, p.ID).Error
}
