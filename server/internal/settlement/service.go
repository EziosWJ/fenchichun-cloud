package settlement

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strconv"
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
	Days      int        `json:"days,omitempty"`
	Cents     int64      `json:"cents,omitempty"`
	Tickets   []int64    `json:"tickets,omitempty"`
	Prices    []int64    `json:"prices,omitempty"`
	Proofs    [][]byte   `json:"proofs,omitempty"`
	Remark    string     `json:"remark,omitempty"`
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
		for _, img := range in.Proofs {
			if !validProof(img) {
				return problem("每张凭证须为 8 MB 以内的 JPG 或 PNG 图片")
			}
		}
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
		in.Proofs = nil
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
		ticketIDs, err := dedupTicketIDs(in.Tickets)
		if err != nil {
			return err
		}
		in.Tickets = ticketIDs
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
	case "update_start":
		if !a.Finance {
			return forbidden
		}
		return updateStart(db, in)
	case "set_days":
		if !a.Finance {
			return forbidden
		}
		if in.Days < 1 || in.Days > 36500 {
			return problem("付款账期须为 1 至 36500 天的整数")
		}
		return db.Exec(`INSERT INTO sys_config(config_name,config_key,config_value,config_type,value_type,status,is_builtin,remark,update_by,update_time)
 VALUES ('酒糟付款账期（天）','grain.settlement-days',?,'SYSTEM','NUMBER',1,0,'从具备价格时起算，逾期仅提醒',?,now())
 ON CONFLICT(config_key) DO UPDATE SET config_value=excluded.config_value,status=1,deleted=0,update_by=excluded.update_by,update_time=now()`,
			strconv.Itoa(in.Days), user).Error
	case "submit":
		if !a.Customer || a.Party == "" {
			return forbidden
		}
		return submit(db, a, user, in)
	case "withdraw", "review", "return", "confirm", "reverse":
		return transition(db, a, user, in)
	}
	return invalid
}

func dedupTicketIDs(ids []int64) ([]int64, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	seen := make(map[int64]struct{}, len(ids))
	out := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id <= 0 {
			return nil, invalid
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out, nil
}

func updateStart(db *gorm.DB, in *Command) error {
	if !validDate(in.Day) || in.Day > today() {
		return invalid
	}
	var currentStart string
	if err := db.Raw("SELECT day::text FROM dg_start").Scan(&currentStart).Error; err != nil {
		return err
	}
	if currentStart == "" {
		return problem("酒糟结算尚未启用，请先完成启用")
	}
	ticketIDs, err := dedupTicketIDs(in.Tickets)
	if err != nil {
		return err
	}
	in.Tickets = ticketIDs
	if in.Day > currentStart {
		var earliestActiveDay string
		if err := db.Raw(`SELECT coalesce(min(d.day)::text, '')
 FROM dg_line l
 JOIN wb_cloud_ticket t ON t.id=l.ticket_id
 CROSS JOIN LATERAL (SELECT ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date AS day) d
 WHERE l.active AND NOT EXISTS (SELECT 1 FROM dg_opening o WHERE o.ticket_id=l.ticket_id)`).Scan(&earliestActiveDay).Error; err != nil {
			return err
		}
		if earliestActiveDay != "" && in.Day > earliestActiveDay {
			return problem(earliestActiveDay + " 已有付款记录，启用日不能晚于该日期")
		}
	}
	var lockedOpeningIDs []int64
	if err := db.Raw(`SELECT o.ticket_id
 FROM dg_opening o
 JOIN wb_cloud_ticket t ON t.id=o.ticket_id
 CROSS JOIN LATERAL (SELECT ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date AS day) d
 WHERE d.day < ?::date AND EXISTS (SELECT 1 FROM dg_line l WHERE l.ticket_id=o.ticket_id AND l.active)`, in.Day).Scan(&lockedOpeningIDs).Error; err != nil {
		return err
	}
	selectedSet := make(map[int64]struct{}, len(in.Tickets))
	for _, id := range in.Tickets {
		selectedSet[id] = struct{}{}
	}
	lockedSet := make(map[int64]struct{}, len(lockedOpeningIDs))
	for _, id := range lockedOpeningIDs {
		lockedSet[id] = struct{}{}
		if _, ok := selectedSet[id]; !ok {
			return problem("已有付款记录的期初磅单不能移出期初")
		}
	}
	checkIDs := make([]int64, 0, len(in.Tickets))
	for _, id := range in.Tickets {
		if _, locked := lockedSet[id]; !locked {
			checkIDs = append(checkIDs, id)
		}
	}
	if len(checkIDs) > 0 {
		rows, err := tickets(db, filter{history: true}, 5, checkIDs)
		if err != nil {
			return err
		}
		if len(rows) != len(checkIDs) {
			return stale
		}
		for _, t := range rows {
			if t.Day >= in.Day {
				return invalid
			}
		}
	}
	if err := db.Exec("UPDATE dg_start SET day=?", in.Day).Error; err != nil {
		return err
	}
	if len(in.Tickets) == 0 {
		return db.Exec("DELETE FROM dg_opening").Error
	}
	if err := db.Exec("DELETE FROM dg_opening WHERE ticket_id NOT IN ?", in.Tickets).Error; err != nil {
		return err
	}
	return db.Exec("INSERT INTO dg_opening(ticket_id) SELECT id FROM wb_cloud_ticket WHERE id IN ? ON CONFLICT DO NOTHING", in.Tickets).Error
}

func submit(db *gorm.DB, a Access, user int64, in *Command) error {
	if len(in.Tickets) == 0 || len(in.Tickets) != len(in.Prices) {
		return invalid
	}
	in.Remark = strings.TrimSpace(in.Remark)
	if len([]rune(in.Remark)) > 200 {
		return problem("备注不能超过 200 字")
	}
	if len(in.Proofs) > 0 && len(in.Transfers) > 0 {
		return invalid
	}
	if len(in.Proofs) == 0 && len(in.Transfers) == 0 {
		return problem("请至少上传 1 张付款凭证图片")
	}
	if len(in.Proofs) > 9 || len(in.Transfers) > 9 {
		return problem("最多上传 9 张付款凭证图片")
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
	if len(in.Transfers) > 0 {
		for _, v := range in.Transfers {
			if v.Amount < 1 || v.Amount > remaining {
				return invalid
			}
			remaining -= v.Amount
		}
		if remaining != 0 {
			return problem("转账合计与应付金额不一致")
		}
	}
	if err := db.Raw("INSERT INTO dg_payment(party,account,submitted_by,state,remark) VALUES (?,?,?,'submitted',?) RETURNING id", a.Party, a.Account, user, in.Remark).Row().Scan(&in.PaymentID); err != nil {
		return err
	}
	for _, t := range rows {
		if err := db.Exec("INSERT INTO dg_line(payment_id,ticket_id,day,kg,cents,amount) VALUES (?,?,?,?,?,?)", in.PaymentID, t.ID, t.Day, t.Kg, t.Cents, t.Amount).Error; err != nil {
			return err
		}
	}
	if len(in.Proofs) > 0 {
		for idx, img := range in.Proofs {
			if err := db.Exec("INSERT INTO dg_proof(payment_id,sort_order,proof) VALUES (?,?,?)", in.PaymentID, idx, img).Error; err != nil {
				return err
			}
		}
		return nil
	}
	for idx, v := range in.Transfers {
		var proofID int64
		if err := db.Raw("INSERT INTO dg_proof(payment_id,sort_order,proof) VALUES (?,?,?) RETURNING id", in.PaymentID, idx, v.Proof).Row().Scan(&proofID); err != nil {
			return err
		}
		if err := db.Exec("INSERT INTO dg_transfer(id,payment_id,amount,proof) OVERRIDING SYSTEM VALUE VALUES (?,?,?,?)", proofID, in.PaymentID, v.Amount, v.Proof).Error; err != nil {
			return err
		}
	}
	return db.Exec("SELECT setval(pg_get_serial_sequence('dg_transfer', 'id'), COALESCE((SELECT MAX(id) FROM dg_transfer), 1), (SELECT COUNT(*) > 0 FROM dg_transfer))").Error
}

func transition(db *gorm.DB, a Access, user int64, in *Command) error {
	switch in.Action {
	case "withdraw":
		if !a.Customer {
			return forbidden
		}
	case "confirm", "return":
		if !a.Confirm {
			return forbidden
		}
	case "review":
		if !a.Confirm && !a.Finance {
			return forbidden
		}
		return problem("审核步骤已简化，请由负责人在移动端直接确认收款或退回")
	case "reverse":
		if !a.Finance {
			return forbidden
		}
		return problem("当前流程不支持撤销收款确认")
	default:
		return errors.New("unknown transition")
	}

	if in.Action != "return" {
		in.Reason = ""
	}

	var p Payment
	if err := db.Raw("SELECT id,state,party FROM dg_payment WHERE id=? FOR UPDATE", in.PaymentID).Scan(&p).Error; err != nil {
		return err
	}
	if p.ID == 0 || a.Customer && p.Party != a.Party {
		return forbidden
	}

	switch in.Action {
	case "withdraw":
		if p.State != "submitted" {
			return stale
		}
		if err := db.Exec("UPDATE dg_line SET active=false WHERE payment_id=?", p.ID).Error; err != nil {
			return err
		}
		return db.Exec("UPDATE dg_payment SET state='withdrawn',reason='' WHERE id=?", p.ID).Error
	case "return":
		in.Reason = strings.TrimSpace(in.Reason)
		if in.Reason == "" {
			return problem("请填写退回原因")
		}
		if len([]rune(in.Reason)) > 200 {
			return problem("退回原因不能超过 200 字")
		}
		if p.State != "submitted" {
			return stale
		}
		if err := db.Exec("UPDATE dg_line SET active=false WHERE payment_id=?", p.ID).Error; err != nil {
			return err
		}
		return db.Exec("UPDATE dg_payment SET state='returned',reason=? WHERE id=?", in.Reason, p.ID).Error
	case "confirm":
		if p.State != "submitted" {
			return stale
		}
		var ids []int64
		if err := db.Raw("SELECT ticket_id FROM dg_line WHERE payment_id=? AND active", p.ID).Scan(&ids).Error; err != nil {
			return err
		}
		if len(ids) == 0 {
			return stale
		}
		rows, err := tickets(db, filter{party: p.Party}, 5, ids)
		if err != nil {
			return err
		}
		if len(rows) != len(ids) {
			return stale
		}
		for _, t := range rows {
			if t.PaymentID != p.ID || t.State != "pending" {
				return stale
			}
		}
		return db.Exec("UPDATE dg_payment SET state='confirmed',reason='',confirmed_by=?,confirmed_at=now() WHERE id=?", user, p.ID).Error
	default:
		return errors.New("unknown transition")
	}
}
