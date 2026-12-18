// Package settlement manages receipts for outbound distiller grains.
package settlement

import (
	"strings"
	"time"

	"gorm.io/gorm"
)

type Access struct {
	Customer    bool   `json:"customer"`
	View        bool   `json:"-"`
	Owner       bool   `json:"owner"`
	Confirm     bool   `json:"confirm"`
	Finance     bool   `json:"finance"`
	Admin       bool   `json:"admin"`
	CanSummary  bool   `json:"-"`
	CanTickets  bool   `json:"-"`
	CanPayments bool   `json:"-"`
	CanReceipts bool   `json:"-"`
	CanPrices   bool   `json:"-"`
	CanAccounts bool   `json:"-"`
	CanOpening  bool   `json:"-"`
	LegacyRoot  bool   `json:"-"`
	Party       string `json:"party"`
	Account     string `json:"-"`
}
type Party struct {
	Code string `json:"code"`
	Name string `json:"name"`
}
type Binding struct {
	UserID        int64      `json:"userId"`
	Username      string     `json:"username"`
	Nickname      string     `json:"nickname"`
	Phone         string     `json:"phone"`
	Status        int        `json:"status"`
	LastLoginTime *time.Time `json:"lastLoginTime,omitempty"`
	Party         string     `json:"party"`
	Account       string     `json:"account"`
}
type UnboundParty struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	TicketCount int    `json:"ticketCount"`
	LastDay     string `json:"lastDay"`
}
type StartInfo struct {
	Day          string     `json:"day"`
	StartedAt    *time.Time `json:"startedAt,omitempty"`
	StartedBy    string     `json:"startedBy,omitempty"`
	UpdatedAt    *time.Time `json:"updatedAt,omitempty"`
	UpdatedBy    string     `json:"updatedBy,omitempty"`
	MaxDay       string     `json:"maxDay,omitempty"`
	OpeningCount int        `json:"openingCount"`
	OpeningKg    int64      `json:"openingKg"`
}
type Price struct {
	Party string `json:"party"`
	Day   string `json:"day"`
	Cents int64  `json:"cents"`
}
type PriceRecord struct {
	ID        int64     `json:"id"`
	Party     string    `json:"party"`
	Day       string    `json:"day"`
	Cents     int64     `json:"cents"`
	CreatedAt time.Time `json:"createdAt"`
	CreatedBy string    `json:"createdBy"`
}
type Ticket struct {
	ID           int64  `json:"id"`
	Site         string `json:"site"`
	Number       string `json:"number"`
	Plate        string `json:"plate"`
	Party        string `json:"party"`
	Name         string `json:"name"`
	Day          string `json:"day"`
	Kg           int64  `json:"kg"`
	Cents        int64  `json:"cents"`
	Amount       int64  `json:"amount"`
	State        string `json:"state"`
	PaymentState string `json:"paymentState,omitempty"`
	Booked       bool   `json:"booked,omitempty"`
	Overdue      bool   `json:"overdue"`
	PaymentID    int64  `json:"paymentId"`
}
type ProofMeta struct {
	ID        int64 `json:"id"`
	SortOrder int   `json:"sortOrder"`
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
	ID              int64       `json:"id"`
	Party           string      `json:"party"`
	Name            string      `json:"name"`
	State           string      `json:"state"`
	Reason          string      `json:"reason"`
	Remark          string      `json:"remark"`
	SubmittedByName string      `json:"submittedByName,omitempty"`
	ConfirmedByName string      `json:"confirmedByName,omitempty"`
	ConfirmedAt     *time.Time  `json:"confirmedAt,omitempty"`
	CreatedAt       time.Time   `json:"createdAt"`
	Account         string      `json:"account,omitempty"`
	Changed         bool        `json:"changed"`
	Lines           []Ticket    `json:"lines" gorm:"-"`
	Proofs          []ProofMeta `json:"proofs" gorm:"-"`
	Transfers       []Transfer  `json:"transfers" gorm:"-"`
}
type PaymentEvent struct {
	Action    string    `json:"action"`
	ActorName string    `json:"actorName"`
	Reason    string    `json:"reason,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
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
	Access               Access         `json:"access"`
	Start                string         `json:"start"`
	StartInfo            *StartInfo     `json:"startInfo,omitempty"`
	Days                 int            `json:"days"`
	UnmergedTickets      int            `json:"unmergedTickets,omitempty"`
	UnpricedCount        int            `json:"unpricedCount,omitempty"`
	TodoPaymentsCount    int            `json:"todoPaymentsCount,omitempty"`
	Parties              []Party        `json:"parties"`
	Bindings             []Binding      `json:"bindings"`
	UnboundActiveParties []UnboundParty `json:"unboundActiveParties,omitempty"`
	Accounts             []string       `json:"accounts,omitempty"`
	Prices               []Price        `json:"prices"`
	PriceHistory         []PriceRecord  `json:"priceHistory,omitempty"`
	Tickets              []Ticket       `json:"tickets"`
	Payments             []Payment      `json:"payments"`
	Summary              []Summary      `json:"summary"`
	Total                Summary        `json:"total"`
}

type ReceiptItem struct {
	TransferID  int64      `json:"transferId"`
	PaymentID   int64      `json:"paymentId"`
	Party       string     `json:"party"`
	Name        string     `json:"name"`
	Account     string     `json:"account"`
	Serial      string     `json:"serial"`
	Received    string     `json:"received"`
	Amount      int64      `json:"amount"`
	TicketCount int        `json:"ticketCount"`
	TotalKg     int64      `json:"totalKg"`
	ConfirmedBy string     `json:"confirmedBy,omitempty"`
	ConfirmedAt *time.Time `json:"confirmedAt,omitempty"`
}
type AccountReceiptSummary struct {
	Account     string `json:"account"`
	Count       int    `json:"count"`
	TotalAmount int64  `json:"totalAmount"`
}
type ReceiptsResponse struct {
	Items       []ReceiptItem           `json:"items"`
	ByAccount   []AccountReceiptSummary `json:"byAccount"`
	Accounts    []string                `json:"accounts"`
	TotalCount  int                     `json:"totalCount"`
	TotalAmount int64                   `json:"totalAmount"`
}

type PriceHistoryPage struct {
	Records  []PriceRecord `json:"records"`
	Total    int           `json:"total"`
	Page     int           `json:"page"`
	PageSize int           `json:"pageSize"`
}

type filter struct {
	party, from, to string
	history         bool
	opening         bool
}

type receiptFilter struct {
	from, to, party, account, serial string
}

type priceHistoryFilter struct {
	party, scope, from, to string
	page, pageSize         int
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
	scopeCond := `AND (EXISTS(SELECT FROM dg_start WHERE day<=d.day) OR EXISTS(SELECT FROM dg_opening WHERE ticket_id=t.id))`
	args := []any{days, f.party, f.party, f.from, f.to}
	if f.opening {
		scopeCond = `AND EXISTS(SELECT FROM dg_opening WHERE ticket_id=t.id)`
	} else if f.history {
		scopeCond = ``
	}
	sql := `SELECT t.id,t.issued_site_code AS site,t.ticket_no AS number,t.plate,p.code AS party,p.name,d.day::text AS day,
 t.final_net_milli_tonne AS kg, coalesce(l.cents,pr.cents,0) AS cents,
 coalesce(l.amount,round(t.final_net_milli_tonne::numeric*pr.cents/1000)::bigint,0) AS amount,
 coalesce(l.payment_id,0) AS payment_id,
 CASE WHEN pay.state IN ('confirmed','paid') THEN 'paid' WHEN l.active THEN 'pending' WHEN pr.id IS NULL THEN 'unpriced' ELSE 'open' END AS state,
 coalesce(pay.state,'') AS payment_state,
 coalesce(l.booked,false) AS booked,
 (l.ticket_id IS NULL AND pr.id IS NOT NULL AND now() >= greatest(t.issued_at,pr.first_price)+? * interval '24 hours') AS overdue` + source + `
 LEFT JOIN dg_line l ON l.ticket_id=t.id AND l.active
 LEFT JOIN dg_payment pay ON pay.id=l.payment_id
 LEFT JOIN LATERAL (SELECT id,cents,min(created_at) OVER() AS first_price FROM dg_price
 WHERE party IN ('',p.code) AND day<=d.day ORDER BY (party<>'') DESC,day DESC,id DESC LIMIT 1) pr ON true
 WHERE ` + eligible + ` AND (pay.party IS NULL OR (pay.party=p.code AND l.kg=t.final_net_milli_tonne AND l.day=d.day)) AND (p.code=? OR ?='')
 AND d.day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
 ` + scopeCond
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

func openingTickets(db *gorm.DB, f filter, days int) ([]Ticket, error) {
	rows := []Ticket{}
	sql := `SELECT t.id,t.issued_site_code AS site,t.ticket_no AS number,t.plate,
 coalesce(p.code, coalesce(tp.formal_party_code, t.party_code), '') AS party,
 coalesce(p.name, coalesce(tp.formal_party_code, t.party_code), '') AS name,
 d.day::text AS day,
 t.final_net_milli_tonne AS kg, coalesce(l.cents,pr.cents,0) AS cents,
 coalesce(l.amount,round(t.final_net_milli_tonne::numeric*pr.cents/1000)::bigint,0) AS amount,
 coalesce(l.payment_id,0) AS payment_id,
 CASE
   WHEN t.status<>'valid' OR t.direction<>'outbound' OR t.material_code<>'C-M-0006' THEN 'void'
   WHEN l.active AND (pay.party<>coalesce(p.code,'') OR l.kg<>t.final_net_milli_tonne OR l.day<>d.day) THEN 'changed'
   WHEN pay.state IN ('confirmed','paid') THEN 'paid'
   WHEN l.active THEN 'pending'
   WHEN pr.id IS NULL THEN 'unpriced'
   ELSE 'open'
 END AS state,
 coalesce(pay.state,'') AS payment_state,
 coalesce(l.booked,false) AS booked,
 (t.status='valid' AND l.ticket_id IS NULL AND pr.id IS NOT NULL AND now() >= greatest(t.issued_at,pr.first_price)+? * interval '24 hours') AS overdue
 FROM dg_opening o
 JOIN wb_cloud_ticket t ON t.id=o.ticket_id
 LEFT JOIN wb_cloud_temporary_party tp ON tp.site_code=t.site_code AND tp.temporary_code=t.party_code AND tp.status='merged'
 LEFT JOIN wb_cloud_party p ON p.code=coalesce(tp.formal_party_code,t.party_code)
 CROSS JOIN LATERAL (SELECT ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date AS day) d
 LEFT JOIN dg_line l ON l.ticket_id=t.id AND l.active
 LEFT JOIN dg_payment pay ON pay.id=l.payment_id
 LEFT JOIN LATERAL (SELECT id,cents,min(created_at) OVER() AS first_price FROM dg_price
 WHERE party IN ('',coalesce(p.code,'')) AND day<=d.day ORDER BY (party<>'') DESC,day DESC,id DESC LIMIT 1) pr ON true
 WHERE (coalesce(p.code,'')=? OR ?='')
 AND d.day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
 ORDER BY d.day DESC,t.id DESC`
	err := db.Raw(sql, days, f.party, f.party, f.from, f.to).Scan(&rows).Error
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
	out := Ledger{Access: a, Days: 5, Parties: []Party{}, Bindings: []Binding{}, Prices: []Price{}, Tickets: []Ticket{}, Payments: []Payment{}, Summary: []Summary{}, Total: Summary{Name: "合计"}}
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
		if err := db.Raw(`SELECT count(*)::int FROM wb_cloud_ticket t
			LEFT JOIN wb_cloud_temporary_party tp ON tp.site_code=t.site_code AND tp.temporary_code=t.party_code AND tp.status='merged'
			WHERE t.status='valid' AND t.direction='outbound' AND t.material_code='C-M-0006'
			AND t.party_code LIKE 'T-P-%' AND tp.formal_party_code IS NULL
			AND ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date >= coalesce(nullif(?,'')::date,'-infinity')`, out.Start).Scan(&out.UnmergedTickets).Error; err != nil {
			return out, err
		}
		if out.Start != "" {
			var info StartInfo
			if err := db.Raw(`SELECT count(*)::int AS opening_count, coalesce(sum(t.final_net_milli_tonne),0)::bigint AS opening_kg
				FROM dg_opening o JOIN wb_cloud_ticket t ON t.id=o.ticket_id`).Scan(&info).Error; err != nil {
				return out, err
			}
			info.Day = out.Start
			var started struct {
				CreatedAt *time.Time
				ActorName string
			}
			if err := db.Raw(`SELECT e.created_at, coalesce(nullif(u.nickname,''), u.username, '') AS actor_name
				FROM dg_event e LEFT JOIN sys_user u ON u.id=e.actor
				WHERE e.action='start' ORDER BY e.created_at DESC LIMIT 1`).Scan(&started).Error; err != nil {
				return out, err
			}
			info.StartedAt = started.CreatedAt
			info.StartedBy = started.ActorName
			var updated struct {
				CreatedAt *time.Time
				ActorName string
			}
			if err := db.Raw(`SELECT e.created_at, coalesce(nullif(u.nickname,''), u.username, '') AS actor_name
				FROM dg_event e LEFT JOIN sys_user u ON u.id=e.actor
				WHERE e.action='update_start' ORDER BY e.created_at DESC LIMIT 1`).Scan(&updated).Error; err != nil {
				return out, err
			}
			info.UpdatedAt = updated.CreatedAt
			info.UpdatedBy = updated.ActorName
			if err := db.Raw(`SELECT coalesce(min(d.day)::text, '')
				FROM dg_line l
				JOIN wb_cloud_ticket t ON t.id=l.ticket_id
				CROSS JOIN LATERAL (SELECT ((t.issued_at AT TIME ZONE 'Asia/Shanghai')-interval '3 hours')::date AS day) d
				WHERE l.active AND NOT EXISTS (SELECT 1 FROM dg_opening o WHERE o.ticket_id=l.ticket_id)`).Scan(&info.MaxDay).Error; err != nil {
				return out, err
			}
			out.StartInfo = &info
		}
	}
	if a.Admin {
		if err := db.Raw(`SELECT u.id AS user_id, u.username, u.nickname, coalesce(u.phone,'') AS phone,
			u.status, u.last_login_time, coalesce(c.party,'') AS party, coalesce(c.account,'') AS account
			FROM sys_user u JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
			LEFT JOIN dg_customer c ON c.user_id=u.id
			WHERE r.role_code='DG_CUSTOMER' AND u.deleted=0 AND r.deleted=0 ORDER BY u.id DESC`).Scan(&out.Bindings).Error; err != nil {
			return out, err
		}
		if err := db.Raw(`SELECT p.code, p.name, count(*)::int AS ticket_count, max(d.day)::text AS last_day
			` + source + `
			WHERE ` + eligible + ` AND p.is_customer AND p.enabled
			AND NOT EXISTS (SELECT 1 FROM dg_customer c WHERE c.party=p.code)
			GROUP BY p.code, p.name ORDER BY max(d.day) DESC, p.name, p.code`).Scan(&out.UnboundActiveParties).Error; err != nil {
			return out, err
		}
	}
	if !a.Customer && (a.Admin || a.Finance) {
		var err error
		out.Accounts, err = readAccounts(db)
		if err != nil {
			return out, err
		}
	}
	if !a.Customer && (a.CanPrices || a.Owner || a.CanOpening) {
		if err := db.Raw("SELECT DISTINCT ON (party,day) party,day::text AS day,cents FROM dg_price ORDER BY party,day DESC,id DESC").Scan(&out.Prices).Error; err != nil {
			return out, err
		}
		if !f.history && !f.opening && (a.CanPrices || a.Owner) {
			page, err := readPriceHistory(db, priceHistoryFilter{scope: "all"})
			if err != nil {
				return out, err
			}
			out.PriceHistory = page.Records
		}
	}
	if f.opening {
		var err error
		out.Tickets, err = openingTickets(db, f, out.Days)
		return out, err
	}
	if f.history {
		var err error
		out.Tickets, err = tickets(db, f, out.Days, nil)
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

	if a.Customer || a.CanSummary || a.CanTickets {
		ticketRows, err := tickets(db, f, out.Days, nil)
		if err != nil {
			return out, err
		}
		if a.Customer || a.CanTickets {
			out.Tickets = ticketRows
		} else if a.CanSummary {
			openOnly := make([]Ticket, 0)
			for _, t := range ticketRows {
				if t.State == "open" {
					openOnly = append(openOnly, t)
				}
			}
			out.Tickets = openOnly
		}
		if a.Customer || a.CanSummary {
			for _, t := range ticketRows {
				group(t.Party, t.Name).add(t)
				out.Total.add(t)
				if !a.Customer && t.State == "unpriced" {
					out.UnpricedCount++
				}
			}
		}
	} else if !a.Customer && (a.CanPrices || a.Owner) {
		var unpricedStats struct {
			Count int
			Kg    int64
		}
		if err := db.Raw(`SELECT count(*)::int AS count, coalesce(sum(t.final_net_milli_tonne),0)::bigint AS kg
			`+source+`
			LEFT JOIN dg_line l ON l.ticket_id=t.id AND l.active
			WHERE `+eligible+` AND (p.code=? OR ?='')
			AND d.day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
			AND (EXISTS(SELECT FROM dg_start WHERE day<=d.day) OR EXISTS(SELECT FROM dg_opening WHERE ticket_id=t.id))
			AND l.ticket_id IS NULL
			AND NOT EXISTS(SELECT 1 FROM dg_price WHERE party IN ('',p.code) AND day<=d.day)`,
			f.party, f.party, f.from, f.to).Scan(&unpricedStats).Error; err != nil {
			return out, err
		}
		out.UnpricedCount = unpricedStats.Count
		out.Total.Unpriced = unpricedStats.Kg
	}

	if a.Customer || a.CanPayments || a.Confirm || a.Finance {
		// A payment is kept whole even if only one of its lines, transfers, or confirmation date is in range.
		err := db.Raw(`SELECT b.id,b.party,p.name,b.state,b.reason,b.remark,b.created_at,b.account,
 coalesce(nullif(su.nickname,''), su.username, '') AS submitted_by_name,
 coalesce(nullif(cu.nickname,''), cu.username, '') AS confirmed_by_name,
 b.confirmed_at
 FROM dg_payment b JOIN wb_cloud_party p ON p.code=b.party
 LEFT JOIN sys_user su ON su.id=b.submitted_by
 LEFT JOIN sys_user cu ON cu.id=b.confirmed_by
 WHERE (b.party=? OR ?='') AND (EXISTS(SELECT FROM dg_line WHERE payment_id=b.id AND day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity'))
 OR EXISTS(SELECT FROM dg_transfer WHERE payment_id=b.id AND received BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity'))
 OR (b.confirmed_at IS NOT NULL AND (b.confirmed_at AT TIME ZONE 'Asia/Shanghai')::date BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')))
 ORDER BY b.id DESC`, f.party, f.party, f.from, f.to, f.from, f.to, f.from, f.to).Scan(&out.Payments).Error
		if err != nil || len(out.Payments) == 0 {
			return out, err
		}
		ids := []int64{}
		pm := map[int64]*Payment{}
		for i := range out.Payments {
			p := &out.Payments[i]
			p.Lines = []Ticket{}
			p.Proofs = []ProofMeta{}
			p.Transfers = []Transfer{}
			if !a.Customer && (p.State == "submitted" || p.State == "review") {
				out.TodoPaymentsCount++
			}
			if !a.Finance {
				p.Account = ""
			}
			if !a.Finance && p.State != "returned" {
				p.Reason = ""
			}
			if a.Customer {
				p.SubmittedByName = ""
			}
			ids = append(ids, p.ID)
			pm[p.ID] = p
		}
		var lines []Ticket
		err = db.Raw(`SELECT l.payment_id,l.ticket_id id,l.day::text AS day,l.kg,l.cents,l.amount,l.booked,t.issued_site_code site,t.ticket_no AS number,t.plate,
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
		var proofRows []struct {
			ID        int64 `gorm:"column:id"`
			PaymentID int64 `gorm:"column:payment_id"`
			SortOrder int   `gorm:"column:sort_order"`
		}
		if err = db.Raw("SELECT id,payment_id,sort_order FROM dg_proof WHERE payment_id IN ? ORDER BY payment_id,sort_order,id", ids).Scan(&proofRows).Error; err != nil {
			return out, err
		}
		for _, pr := range proofRows {
			if p := pm[pr.PaymentID]; p != nil {
				p.Proofs = append(p.Proofs, ProofMeta{ID: pr.ID, SortOrder: pr.SortOrder})
			}
		}
		var transfers []Transfer
		err = db.Raw("SELECT id,payment_id,amount,serial,received::text AS received FROM dg_transfer WHERE payment_id IN ? ORDER BY id", ids).Scan(&transfers).Error
		if err != nil {
			return out, err
		}
		hasTransfer := map[int64]bool{}
		for _, v := range transfers {
			hasTransfer[v.PaymentID] = true
			p := pm[v.PaymentID]
			if (a.Customer || a.CanSummary) && v.Received != "" && (f.from == "" || v.Received >= f.from) && (f.to == "" || v.Received <= f.to) {
				group(p.Party, p.Name).Received += v.Amount
				out.Total.Received += v.Amount
			}
			if !a.Finance {
				v.Serial = ""
			}
			if !a.Finance && !a.Customer {
				v.Received = ""
			}
			p.Transfers = append(p.Transfers, v)
		}
		shanghaiLoc := time.FixedZone("CST", 8*3600)
		for i := range out.Payments {
			p := &out.Payments[i]
			if hasTransfer[p.ID] {
				continue
			}
			var lineTotal int64
			for _, l := range p.Lines {
				lineTotal += l.Amount
			}
			confirmedDay := ""
			if (p.State == "confirmed" || p.State == "paid") && p.ConfirmedAt != nil {
				confirmedDay = p.ConfirmedAt.In(shanghaiLoc).Format(time.DateOnly)
				if (a.Customer || a.CanSummary) && (f.from == "" || confirmedDay >= f.from) && (f.to == "" || confirmedDay <= f.to) {
					group(p.Party, p.Name).Received += lineTotal
					out.Total.Received += lineTotal
				}
			}
			transferReceived := ""
			if a.Finance || a.Customer {
				transferReceived = confirmedDay
			}
			for idx, pr := range p.Proofs {
				amt := int64(0)
				if idx == 0 {
					amt = lineTotal
				}
				p.Transfers = append(p.Transfers, Transfer{
					ID:        pr.ID,
					PaymentID: p.ID,
					Amount:    amt,
					Received:  transferReceived,
				})
			}
		}
	} else if !a.Customer && a.CanSummary {
		if err := db.Raw(`SELECT count(*)::int FROM dg_payment b
			WHERE b.state IN ('submitted','review') AND (b.party=? OR ?='')
			AND (EXISTS(SELECT FROM dg_line WHERE payment_id=b.id AND day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity'))
			  OR EXISTS(SELECT FROM dg_transfer WHERE payment_id=b.id AND received BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity'))
			  OR (b.confirmed_at IS NOT NULL AND (b.confirmed_at AT TIME ZONE 'Asia/Shanghai')::date BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')))`,
			f.party, f.party, f.from, f.to, f.from, f.to, f.from, f.to).Scan(&out.TodoPaymentsCount).Error; err != nil {
			return out, err
		}
		var recRows []struct {
			Party    string
			Name     string
			Received int64
		}
		if err := db.Raw(`SELECT b.party, p.name, coalesce(sum(tr.amount),0)::bigint AS received
			FROM dg_transfer tr JOIN dg_payment b ON b.id=tr.payment_id JOIN wb_cloud_party p ON p.code=b.party
			WHERE tr.received IS NOT NULL AND (b.party=? OR ?='')
			  AND tr.received BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
			GROUP BY b.party, p.name`,
			f.party, f.party, f.from, f.to).Scan(&recRows).Error; err != nil {
			return out, err
		}
		for _, r := range recRows {
			group(r.Party, r.Name).Received += r.Received
			out.Total.Received += r.Received
		}
		var confRows []struct {
			Party    string
			Name     string
			Received int64
		}
		if err := db.Raw(`SELECT b.party, p.name, coalesce(sum(l.amount),0)::bigint AS received
			FROM dg_payment b
			JOIN dg_line l ON l.payment_id=b.id
			JOIN wb_cloud_party p ON p.code=b.party
			WHERE b.state IN ('confirmed','paid')
			  AND b.confirmed_at IS NOT NULL
			  AND NOT EXISTS(SELECT 1 FROM dg_transfer tr WHERE tr.payment_id=b.id)
			  AND (b.party=? OR ?='')
			  AND (b.confirmed_at AT TIME ZONE 'Asia/Shanghai')::date BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
			GROUP BY b.party, p.name`,
			f.party, f.party, f.from, f.to).Scan(&confRows).Error; err != nil {
			return out, err
		}
		for _, r := range confRows {
			group(r.Party, r.Name).Received += r.Received
			out.Total.Received += r.Received
		}
	}
	return out, nil
}

func readAccounts(db *gorm.DB) ([]string, error) {
	var raw []string
	if err := db.Raw(`SELECT DISTINCT account FROM (
		SELECT account FROM dg_customer
		UNION ALL
		SELECT account FROM dg_payment
	) s WHERE trim(account) <> '' ORDER BY account`).Scan(&raw).Error; err != nil {
		return nil, err
	}
	seen := map[string]bool{"默认": true}
	accounts := []string{"默认"}
	for _, v := range raw {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			continue
		}
		seen[v] = true
		accounts = append(accounts, v)
	}
	return accounts, nil
}

func readPaymentEvents(db *gorm.DB, a Access, paymentID int64) ([]PaymentEvent, error) {
	var exists bool
	if err := db.Raw("SELECT EXISTS(SELECT 1 FROM dg_payment WHERE id=?)", paymentID).Scan(&exists).Error; err != nil {
		return nil, err
	}
	if !exists {
		return nil, notFound("付款凭证不存在")
	}
	type rawEvent struct {
		Action    string
		ActorName string
		Reason    string
		CreatedAt time.Time
	}
	var rows []rawEvent
	if err := db.Raw(`SELECT e.action,
		coalesce(nullif(u.nickname,''), u.username, '') AS actor_name,
		coalesce(e.details->>'reason', '') AS reason,
		e.created_at
		FROM dg_event e
		LEFT JOIN sys_user u ON u.id=e.actor
		WHERE e.action IN ('submit','withdraw','review','return','confirm','reverse')
		  AND (e.details->>'paymentId') ~ '^[0-9]+$'
		  AND (e.details->>'paymentId')::bigint = ?
		ORDER BY e.created_at ASC, e.request_id ASC`, paymentID).Scan(&rows).Error; err != nil {
		return nil, err
	}
	events := make([]PaymentEvent, 0, len(rows))
	for _, r := range rows {
		reason := ""
		if a.Finance || r.Action == "return" {
			reason = r.Reason
		}
		events = append(events, PaymentEvent{
			Action:    r.Action,
			ActorName: r.ActorName,
			Reason:    reason,
			CreatedAt: r.CreatedAt,
		})
	}
	return events, nil
}

func readPriceHistory(db *gorm.DB, f priceHistoryFilter) (PriceHistoryPage, error) {
	out := PriceHistoryPage{Records: []PriceRecord{}, Page: f.page, PageSize: f.pageSize}
	scope := f.scope
	if scope == "" {
		scope = "all"
	}
	where := `WHERE (?='' OR gp.party=?) AND (?<>'uniform' OR gp.party='') AND (?<>'exclusive' OR gp.party<>'')
		AND gp.day BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')`
	args := []any{f.party, f.party, scope, scope, f.from, f.to}
	if err := db.Raw(`SELECT count(*)::int FROM dg_price gp `+where, args...).Scan(&out.Total).Error; err != nil {
		return out, err
	}
	query := `SELECT gp.id, gp.party, gp.day::text AS day, gp.cents, gp.created_at,
		coalesce(ev.actor_name, '') AS created_by
		FROM dg_price gp
		LEFT JOIN LATERAL (
			SELECT coalesce(nullif(u.nickname,''), u.username, '') AS actor_name
			FROM dg_event e LEFT JOIN sys_user u ON u.id=e.actor
			WHERE e.action='price'
			  AND coalesce(e.details->>'party','') = gp.party
			  AND e.details->>'day' = gp.day::text
			  AND (e.details->>'cents') ~ '^[0-9]+$'
			  AND (e.details->>'cents')::bigint = gp.cents
			ORDER BY abs(extract(epoch FROM (e.created_at - gp.created_at))) ASC, e.created_at DESC
			LIMIT 1
		) ev ON true
		` + where + ` ORDER BY gp.day DESC, gp.id DESC`
	qargs := append([]any{}, args...)
	if f.pageSize > 0 {
		page := f.page
		if page < 1 {
			page = 1
		}
		query += ` LIMIT ? OFFSET ?`
		qargs = append(qargs, f.pageSize, (page-1)*f.pageSize)
	}
	if err := db.Raw(query, qargs...).Scan(&out.Records).Error; err != nil {
		return out, err
	}
	return out, nil
}

func readReceipts(db *gorm.DB, f receiptFilter) (ReceiptsResponse, error) {
	accounts, err := readAccounts(db)
	if err != nil {
		return ReceiptsResponse{}, err
	}
	out := ReceiptsResponse{
		Items:     []ReceiptItem{},
		ByAccount: []AccountReceiptSummary{},
		Accounts:  accounts,
	}
	serialFilter := strings.TrimSpace(f.serial)
	accountFilter := strings.TrimSpace(f.account)
	err = db.Raw(`SELECT tr.id AS transfer_id, b.id AS payment_id, b.party, p.name, b.account,
		coalesce(tr.serial,'') AS serial, coalesce(tr.received::text,'') AS received, tr.amount,
		coalesce(lines.ticket_count, 0)::int AS ticket_count,
		coalesce(lines.total_kg, 0)::bigint AS total_kg,
		coalesce(ev.actor_name, '') AS confirmed_by,
		ev.created_at AS confirmed_at
		FROM dg_transfer tr
		JOIN dg_payment b ON b.id=tr.payment_id
		JOIN wb_cloud_party p ON p.code=b.party
		LEFT JOIN LATERAL (
			SELECT count(*)::int AS ticket_count, coalesce(sum(l.kg),0)::bigint AS total_kg
			FROM dg_line l WHERE l.payment_id=b.id AND l.active
		) lines ON true
		LEFT JOIN LATERAL (
			SELECT coalesce(nullif(u.nickname,''), u.username, '') AS actor_name, e.created_at
			FROM dg_event e LEFT JOIN sys_user u ON u.id=e.actor
			WHERE e.action='confirm'
			  AND (e.details->>'paymentId') ~ '^[0-9]+$'
			  AND (e.details->>'paymentId')::bigint = b.id
			ORDER BY e.created_at DESC LIMIT 1
		) ev ON true
		WHERE b.state='paid' AND tr.received IS NOT NULL
		  AND tr.received BETWEEN coalesce(nullif(?,'')::date,'-infinity') AND coalesce(nullif(?,'')::date,'infinity')
		  AND (?='' OR b.party = ?)
		  AND (?='' OR b.account = ?)
		  AND (?='' OR strpos(lower(coalesce(tr.serial,'')), lower(?)) > 0)
		ORDER BY tr.received DESC, tr.id DESC`,
		f.from, f.to, f.party, f.party, accountFilter, accountFilter, serialFilter, serialFilter,
	).Scan(&out.Items).Error
	if err != nil {
		return ReceiptsResponse{}, err
	}
	byAccIdx := map[string]int{}
	for _, item := range out.Items {
		out.TotalCount++
		out.TotalAmount += item.Amount
		idx, ok := byAccIdx[item.Account]
		if !ok {
			idx = len(out.ByAccount)
			byAccIdx[item.Account] = idx
			out.ByAccount = append(out.ByAccount, AccountReceiptSummary{Account: item.Account})
		}
		out.ByAccount[idx].Count++
		out.ByAccount[idx].TotalAmount += item.Amount
	}
	return out, nil
}
