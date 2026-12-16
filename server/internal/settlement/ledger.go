// Package settlement manages receipts for outbound distiller grains.
package settlement

import (
	"time"

	"gorm.io/gorm"
)

type Access struct {
	Customer bool   `json:"customer"`
	View     bool   `json:"view"`
	Owner    bool   `json:"owner"`
	Finance  bool   `json:"finance"`
	Admin    bool   `json:"admin"`
	Party    string `json:"party"`
	Account  string `json:"-"`
}
type Party struct {
	Code string `json:"code"`
	Name string `json:"name"`
}
type Binding struct {
	UserID   int64  `json:"userId"`
	Username string `json:"username"`
	Party    string `json:"party"`
	Account  string `json:"account"`
}
type Price struct {
	Party string `json:"party"`
	Day   string `json:"day"`
	Cents int64  `json:"cents"`
}
type Ticket struct {
	ID        int64  `json:"id"`
	Site      string `json:"site"`
	Number    string `json:"number"`
	Plate     string `json:"plate"`
	Party     string `json:"party"`
	Name      string `json:"name"`
	Day       string `json:"day"`
	Kg        int64  `json:"kg"`
	Cents     int64  `json:"cents"`
	Amount    int64  `json:"amount"`
	State     string `json:"state"`
	Overdue   bool   `json:"overdue"`
	PaymentID int64  `json:"paymentId"`
}
type Transfer struct {
	ID        int64  `json:"id"`
	PaymentID int64  `json:"paymentId"`
	Amount    int64  `json:"amount"`
	Serial    string `json:"serial"`
	Received  string `json:"received"`
	Proof     []byte `json:"proof,omitempty"`
}
type Payment struct {
	ID        int64      `json:"id"`
	Party     string     `json:"party"`
	Name      string     `json:"name"`
	State     string     `json:"state"`
	Reason    string     `json:"reason"`
	CreatedAt time.Time  `json:"createdAt"`
	Account   string     `json:"account,omitempty"`
	Changed   bool       `json:"changed"`
	Lines     []Ticket   `json:"lines"`
	Transfers []Transfer `json:"transfers"`
}
type Summary struct {
	Party     string `json:"party"`
	Name      string `json:"name"`
	Count     int    `json:"count"`
	Kg        int64  `json:"kg"`
	Unpriced  int64  `json:"unpriced"`
	OpenKg    int64  `json:"openKg"`
	Open      int64  `json:"open"`
	PendingKg int64  `json:"pendingKg"`
	Pending   int64  `json:"pending"`
	PaidKg    int64  `json:"paidKg"`
	Paid      int64  `json:"paid"`
	OverdueKg int64  `json:"overdueKg"`
	Overdue   int64  `json:"overdue"`
	Received  int64  `json:"received"`
}
type Ledger struct {
	Access   Access    `json:"access"`
	Start    string    `json:"start"`
	Days     int       `json:"days"`
	Parties  []Party   `json:"parties"`
	Bindings []Binding `json:"bindings"`
	Prices   []Price   `json:"prices"`
	Tickets  []Ticket  `json:"tickets"`
	Payments []Payment `json:"payments"`
	Summary  []Summary `json:"summary"`
	Total    Summary   `json:"total"`
}

type filter struct {
	party, from, to string
	history         bool
}

const source = ` FROM wb_cloud_ticket t
 LEFT JOIN wb_cloud_temporary_party tp ON tp.site_code=t.site_code AND tp.temporary_code=t.party_code AND tp.status='merged'
 JOIN wb_cloud_party p ON p.code=coalesce(tp.formal_party_code,t.party_code)
 CROSS JOIN LATERAL (SELECT ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date AS day) d `

const eligible = ` t.status='valid' AND t.direction='outbound' AND t.material_code='C-M-0006'
 AND (t.previous_ticket_no IS NULL OR NOT EXISTS (
 WITH RECURSIVE ancestors AS (
 SELECT old.id,old.issued_site_code,old.previous_site_code,old.previous_ticket_no
 FROM wb_cloud_ticket old
 WHERE old.ticket_no=t.previous_ticket_no AND old.issued_site_code=coalesce(t.previous_site_code,t.issued_site_code)
 UNION
 SELECT old.id,old.issued_site_code,old.previous_site_code,old.previous_ticket_no
 FROM ancestors child JOIN wb_cloud_ticket old ON old.ticket_no=child.previous_ticket_no
 AND old.issued_site_code=coalesce(child.previous_site_code,child.issued_site_code))
 SELECT FROM ancestors JOIN dg_line l ON l.ticket_id=ancestors.id WHERE l.active)) `

func tickets(db *gorm.DB, f filter, days int, ids []int64) ([]Ticket, error) {
	rows := []Ticket{}
	// Keep committed lines at their original price. Repricing never resets an existing due date.
	sql := `SELECT t.id,t.issued_site_code AS site,t.ticket_no AS number,t.plate,p.code AS party,p.name,d.day::text AS day,
 t.final_net_milli_tonne AS kg, coalesce(l.cents,pr.cents,0) AS cents,
 coalesce(l.amount,round(t.final_net_milli_tonne::numeric*pr.cents/1000)::bigint,0) AS amount,
 coalesce(l.payment_id,0) AS payment_id,
 CASE WHEN pay.state='paid' THEN 'paid' WHEN l.active THEN 'pending' WHEN pr.id IS NULL THEN 'unpriced' ELSE 'open' END AS state,
 (l.ticket_id IS NULL AND pr.id IS NOT NULL AND now() >= greatest(t.issued_at,pr.first_price)+? * interval '24 hours') AS overdue` + source + `
 LEFT JOIN dg_line l ON l.ticket_id=t.id AND l.active
 LEFT JOIN dg_payment pay ON pay.id=l.payment_id
 LEFT JOIN LATERAL (SELECT id,cents,min(created_at) OVER() AS first_price FROM dg_price
 WHERE party IN ('',p.code) AND day<=d.day ORDER BY (party<>'') DESC,day DESC,id DESC LIMIT 1) pr ON true
 WHERE ` + eligible + ` AND (pay.party IS NULL OR (pay.party=p.code AND l.kg=t.final_net_milli_tonne AND l.day=d.day)) AND (p.code=? OR ?='')
 AND d.day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
 AND (EXISTS(SELECT FROM dg_start WHERE day<=d.day) OR EXISTS(SELECT FROM dg_opening WHERE ticket_id=t.id)) <> ?`
	args := []any{days, f.party, f.party, f.from, f.to, f.history}
	if ids != nil {
		sql += " AND t.id IN ?"
		args = append(args, ids)
	}
	sql += " ORDER BY d.day DESC,t.id DESC"
	if ids != nil {
		sql += " FOR UPDATE OF t"
	}
	err := db.Raw(sql, args...).Scan(&rows).Error
	return rows, err
}

func (s *Summary) add(t Ticket) {
	s.Count++
	s.Kg += t.Kg
	switch t.State {
	case "unpriced":
		s.Unpriced += t.Kg
	case "open":
		s.Open += t.Amount
		s.OpenKg += t.Kg
	case "pending":
		s.Pending += t.Amount
		s.PendingKg += t.Kg
	case "paid":
		s.Paid += t.Amount
		s.PaidKg += t.Kg
	}
	if t.Overdue {
		s.Overdue += t.Amount
		s.OverdueKg += t.Kg
	}
}

func readLedger(db *gorm.DB, a Access, f filter) (Ledger, error) {
	out := Ledger{Access: a, Days: 5, Parties: []Party{}, Bindings: []Binding{}, Prices: []Price{}, Payments: []Payment{}, Summary: []Summary{}, Total: Summary{Name: "合计"}}
	if err := db.Raw("SELECT day::text FROM dg_start").Scan(&out.Start).Error; err != nil {
		return out, err
	}
	if err := db.Raw(`SELECT config_value::int FROM sys_config WHERE config_key='grain.settlement-days' AND deleted=0 AND status=1 AND config_value ~ '^[1-9][0-9]{0,4}$'`).Scan(&out.Days).Error; err != nil {
		return out, err
	}
	if !a.Customer {
		if err := db.Raw("SELECT code,name FROM wb_cloud_party WHERE is_customer AND enabled ORDER BY name,code").Scan(&out.Parties).Error; err != nil {
			return out, err
		}
	}
	if a.Admin {
		if err := db.Raw(`SELECT u.id user_id,u.username,c.party,c.account FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
 LEFT JOIN dg_customer c ON c.user_id=u.id WHERE r.role_code='DG_CUSTOMER' AND u.deleted=0 AND r.deleted=0 ORDER BY u.id`).Scan(&out.Bindings).Error; err != nil {
			return out, err
		}
	}
	if a.Owner {
		if err := db.Raw("SELECT DISTINCT ON (party,day) party,day::text AS day,cents FROM dg_price ORDER BY party,day DESC,id DESC").Scan(&out.Prices).Error; err != nil {
			return out, err
		}
	}
	var err error
	out.Tickets, err = tickets(db, f, out.Days, nil)
	if err != nil || f.history {
		return out, err
	}
	index := map[string]int{}
	group := func(code, name string) *Summary {
		i, ok := index[code]
		if !ok {
			i = len(out.Summary)
			index[code] = i
			out.Summary = append(out.Summary, Summary{Party: code, Name: name})
		}
		return &out.Summary[i]
	}
	for _, t := range out.Tickets {
		group(t.Party, t.Name).add(t)
		out.Total.add(t)
	}
	// A payment is kept whole even if only one of its lines or transfers is in range.
	err = db.Raw(`SELECT b.id,b.party,p.name,b.state,b.reason,b.created_at,b.account FROM dg_payment b JOIN wb_cloud_party p ON p.code=b.party
 WHERE (b.party=? OR ?='') AND (EXISTS(SELECT FROM dg_line WHERE payment_id=b.id AND day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity'))
 OR EXISTS(SELECT FROM dg_transfer WHERE payment_id=b.id AND received BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')))
 ORDER BY b.id DESC`, f.party, f.party, f.from, f.to, f.from, f.to).Scan(&out.Payments).Error
	if err != nil || len(out.Payments) == 0 {
		return out, err
	}
	ids := []int64{}
	pm := map[int64]*Payment{}
	for i := range out.Payments {
		p := &out.Payments[i]
		if !a.Finance {
			p.Account = ""
		}
		ids = append(ids, p.ID)
		pm[p.ID] = p
	}
	var lines []Ticket
	err = db.Raw(`SELECT l.payment_id,l.ticket_id id,l.day::text AS day,l.kg,l.cents,l.amount,t.issued_site_code site,t.ticket_no AS number,t.plate,
 CASE WHEN t.status='valid' AND coalesce(tp.formal_party_code,t.party_code)=b.party AND l.kg=t.final_net_milli_tonne AND l.day=((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date THEN '' ELSE 'changed' END state
 FROM dg_line l JOIN dg_payment b ON b.id=l.payment_id JOIN wb_cloud_ticket t ON t.id=l.ticket_id
 LEFT JOIN wb_cloud_temporary_party tp ON tp.site_code=t.site_code AND tp.temporary_code=t.party_code AND tp.status='merged'
 WHERE l.payment_id IN ? ORDER BY l.ticket_id`, ids).Scan(&lines).Error
	if err != nil {
		return out, err
	}
	for _, l := range lines {
		p := pm[l.PaymentID]
		p.Lines = append(p.Lines, l)
		p.Changed = p.Changed || l.State == "changed"
	}
	var transfers []Transfer
	err = db.Raw("SELECT id,payment_id,amount,serial,received::text AS received FROM dg_transfer WHERE payment_id IN ? ORDER BY id", ids).Scan(&transfers).Error
	for _, v := range transfers {
		p := pm[v.PaymentID]
		if v.Received != "" && v.Received >= f.from && (f.to == "" || v.Received <= f.to) {
			group(p.Party, p.Name).Received += v.Amount
			out.Total.Received += v.Amount
		}
		if !a.Finance {
			v.Serial = ""
		}
		p.Transfers = append(p.Transfers, v)
	}
	return out, err
}
