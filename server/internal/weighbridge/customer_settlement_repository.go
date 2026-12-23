package weighbridge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
)

type csTicketRow struct {
	ID               int64     `gorm:"column:id"`
	TicketNo         string    `gorm:"column:ticket_no"`
	Plate            string    `gorm:"column:plate"`
	SiteCode         string    `gorm:"column:site_code"`
	SiteName         string    `gorm:"column:site_name"`
	PartyCode        string    `gorm:"column:party_code"`
	PartyName        string    `gorm:"column:party_name"`
	MaterialCode     string    `gorm:"column:material_code"`
	Direction        string    `gorm:"column:direction"`
	BusinessAt       time.Time `gorm:"column:business_at"`
	WeightMilliTonne int64     `gorm:"column:final_net_milli_tonne"`
	Snapshot         string    `gorm:"column:snapshot"`
	Settled          bool      `gorm:"column:settled"`
	SettledRequestID *int64    `gorm:"column:settled_request_id"`
	SettledRequestNo string    `gorm:"column:settled_request_no"`
}

func (row csTicketRow) grossTareDeduction() (int64, int64, int64) {
	var snapshot TicketSnapshot
	_ = json.Unmarshal([]byte(row.Snapshot), &snapshot)
	gross := int64(0)
	tare := int64(0)
	if value, err := ParseTonnes(snapshot.FinalGross, false); err == nil {
		gross = value
	}
	if value, err := ParseTonnes(snapshot.FinalTare, false); err == nil {
		tare = value
	}
	deduction := gross - tare - row.WeightMilliTonne
	return gross, tare, deduction
}

func (row csTicketRow) view() CSTicket {
	var snapshot TicketSnapshot
	_ = json.Unmarshal([]byte(row.Snapshot), &snapshot)
	materialName := strings.TrimSpace(snapshot.MaterialName)
	if materialName == "" {
		materialName = row.MaterialCode
	}
	gross, tare, deduction := row.grossTareDeduction()
	return CSTicket{
		ID: row.ID, TicketNo: row.TicketNo, Plate: row.Plate,
		SiteCode: row.SiteCode, SiteName: row.SiteName,
		PartyCode: row.PartyCode, PartyName: row.PartyName,
		MaterialCode: row.MaterialCode, MaterialName: materialName, MaterialSpec: snapshot.MaterialSpec,
		Direction: row.Direction, BusinessDate: row.BusinessAt.In(statementZone).Format("2006-01-02"),
		GrossMilliTonne: gross, TareMilliTonne: tare, DeductionMilliTonne: deduction,
		WeightMilliTonne: row.WeightMilliTonne, Settled: row.Settled,
		SettledRequestID: row.SettledRequestID, SettledRequestNo: row.SettledRequestNo,
	}
}

const csActiveStatuses = `('PENDING','REJECTED','APPROVED','PAID')`

func csTicketBase(db *gorm.DB) *gorm.DB {
	return db.Table("wb_cloud_ticket t").Joins(temporaryPartyJoin).Joins(reportingPartyJoin).
		Joins("LEFT JOIN wb_cloud_site s ON s.code = t.site_code").
		Where("t.status = ?", "valid")
}

func csTicketSelect() string {
	return `t.id, t.ticket_no, t.plate, t.site_code, COALESCE(s.name, '') AS site_name,
		` + reportingPartyCode + ` AS party_code, ` + reportingPartyName + ` AS party_name,
		t.material_code, t.direction, ` + statementBusinessTime + ` AS business_at,
		t.final_net_milli_tonne, t.snapshot,
		EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + `) AS settled,
		(SELECT r.id FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + ` ORDER BY r.id DESC LIMIT 1) AS settled_request_id,
		COALESCE((SELECT r.request_no FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + ` ORDER BY r.id DESC LIMIT 1), '') AS settled_request_no`
}

func (r *Repository) CSPrices(ctx context.Context, q CSPriceQuery) (CSPricePage, error) {
	page, pageSize := normalizeCSPage(q.Page, q.PageSize)
	base := r.db.WithContext(ctx).Table("cs_material_daily_price p")
	if q.From != "" {
		base = base.Where("p.price_date >= ?::date", q.From)
	}
	if q.To != "" {
		base = base.Where("p.price_date <= ?::date", q.To)
	}
	if q.MaterialCode != "" {
		base = base.Where("p.material_code = ?", q.MaterialCode)
	}
	if q.Keyword != "" {
		term := "%" + q.Keyword + "%"
		base = base.Where("(p.material_code ILIKE ? OR COALESCE(m.name, '') ILIKE ?)", term, term)
	}
	var total int64
	if err := base.Session(&gorm.Session{}).Joins("LEFT JOIN wb_cloud_material m ON m.code = p.material_code").Count(&total).Error; err != nil {
		return CSPricePage{}, err
	}
	rows := make([]struct {
		PriceDate      time.Time `gorm:"column:price_date"`
		MaterialCode   string    `gorm:"column:material_code"`
		MaterialName   string    `gorm:"column:material_name"`
		UnitPriceCents int64     `gorm:"column:unit_price_cents"`
		CreatedAt      time.Time `gorm:"column:created_at"`
	}, 0)
	if err := base.Session(&gorm.Session{}).Joins("LEFT JOIN wb_cloud_material m ON m.code = p.material_code").
		Select("p.price_date, p.material_code, COALESCE(m.name, p.material_code) AS material_name, p.unit_price_cents, p.created_at").
		Order("p.price_date DESC, p.material_code ASC").Limit(pageSize).Offset((page - 1) * pageSize).Scan(&rows).Error; err != nil {
		return CSPricePage{}, err
	}
	records := make([]CSPrice, 0, len(rows))
	for _, row := range rows {
		records = append(records, CSPrice{
			PriceDate: row.PriceDate.Format("2006-01-02"), MaterialCode: row.MaterialCode,
			MaterialName: row.MaterialName, UnitPrice: centsToMoney(row.UnitPriceCents),
			UnitPriceCents: row.UnitPriceCents, CreatedAt: row.CreatedAt,
		})
	}
	return CSPricePage{Records: records, Total: total, Page: page, PageSize: pageSize}, nil
}

func (r *Repository) CSCreatePrice(ctx context.Context, in CSPriceInput, actor int64) (CSPrice, error) {
	date, ok := csNormalizeDate(in.PriceDate)
	if !ok || strings.TrimSpace(in.MaterialCode) == "" {
		return CSPrice{}, ErrInvalid
	}
	cents, ok := csPriceCents(in.UnitPrice)
	if !ok {
		return CSPrice{}, fmt.Errorf("%w: 单价必须为非负且最多两位小数", ErrInvalid)
	}
	material := strings.TrimSpace(in.MaterialCode)
	var created CSPrice
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing int64
		if err := tx.Table("cs_material_daily_price").Where("price_date = ?::date AND material_code = ?", date, material).Count(&existing).Error; err != nil {
			return err
		}
		if existing > 0 {
			return csPriceLockedError(tx, date, material)
		}
		if err := tx.Exec(`INSERT INTO cs_material_daily_price (price_date, material_code, unit_price_cents, created_by) VALUES (?::date, ?, ?, ?)`, date, material, cents, actor).Error; err != nil {
			return err
		}
		var name string
		_ = tx.Table("wb_cloud_material").Where("code = ?", material).Pluck("name", &name).Error
		if name == "" {
			name = material
		}
		created = CSPrice{PriceDate: date, MaterialCode: material, MaterialName: name, UnitPrice: centsToMoney(cents), UnitPriceCents: cents}
		return tx.Table("cs_material_daily_price").Where("price_date = ?::date AND material_code = ?", date, material).Pluck("created_at", &created.CreatedAt).Error
	})
	return created, err
}

func csPriceLockedError(db *gorm.DB, date, material string) error {
	nos := make([]string, 0, 5)
	_ = db.Table("wb_cloud_ticket t").Select("t.ticket_no").
		Where("t.status = 'valid' AND t.material_code = ?", material).
		Where("("+statementBusinessTime+" AT TIME ZONE 'Asia/Shanghai')::date = ?::date", date).
		Order("t.ticket_no ASC").Limit(5).Pluck("t.ticket_no", &nos).Error
	if len(nos) > 0 {
		return &CSConflictError{Message: fmt.Sprintf("该日期与物料单价已维护，不允许修改；修改将与过磅单 %s 矛盾", strings.Join(nos, "、"))}
	}
	return &CSConflictError{Message: "该日期与物料单价已维护，不允许修改"}
}

func (r *Repository) CSTickets(ctx context.Context, q CSTicketQuery) (CSTicketPage, error) {
	page, pageSize := normalizeCSPage(q.Page, q.PageSize)
	if q.Direction != "inbound" && q.Direction != "outbound" {
		return CSTicketPage{}, ErrInvalid
	}
	if strings.TrimSpace(q.PartyCode) == "" {
		return CSTicketPage{}, fmt.Errorf("%w: 请选择客户", ErrInvalid)
	}
	base := csTicketBase(r.db.WithContext(ctx))
	base = base.Where(reportingPartyCode+" = ?", strings.TrimSpace(q.PartyCode)).Where("t.direction = ?", q.Direction)
	if q.MaterialCode != "" {
		base = base.Where("t.material_code = ?", q.MaterialCode)
	}
	if q.From != "" {
		base = base.Where("("+statementBusinessTime+" AT TIME ZONE 'Asia/Shanghai')::date >= ?::date", q.From)
	}
	if q.To != "" {
		base = base.Where("("+statementBusinessTime+" AT TIME ZONE 'Asia/Shanghai')::date <= ?::date", q.To)
	}
	switch strings.ToUpper(strings.TrimSpace(q.Status)) {
	case "", "ALL":
	case "SETTLED":
		base = base.Where("EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id WHERE i.ticket_id = t.id AND r.status IN " + csActiveStatuses + ")")
	case "UNSETTLED":
		base = base.Where("NOT EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id WHERE i.ticket_id = t.id AND r.status IN " + csActiveStatuses + ")")
	default:
		return CSTicketPage{}, ErrInvalid
	}
	var total int64
	if err := base.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		return CSTicketPage{}, err
	}
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(q.Sort), "asc") {
		order = "ASC"
	}
	var rows []csTicketRow
	if err := base.Session(&gorm.Session{}).Select(csTicketSelect()).Order("business_at " + order + ", t.id " + order).
		Limit(pageSize).Offset((page - 1) * pageSize).Scan(&rows).Error; err != nil {
		return CSTicketPage{}, err
	}
	records := make([]CSTicket, 0, len(rows))
	for _, row := range rows {
		records = append(records, row.view())
	}
	return CSTicketPage{Records: records, Total: total, Page: page, PageSize: pageSize}, nil
}

func normalizeCSPage(page, pageSize int) (int, int) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}
	return page, pageSize
}

func csPriceKey(date, material string) string { return date + "\x00" + material }

func csValidActorName(db *gorm.DB, id int64) string {
	var name string
	_ = db.Raw("SELECT COALESCE(NULLIF(nickname, ''), username, '') FROM sys_user WHERE id = ?", id).Scan(&name).Error
	return name
}

func (r *Repository) CSCreateRequest(ctx context.Context, in CSCreateRequestInput, actor int64, actorName string) (CSRequest, error) {
	party := strings.TrimSpace(in.PartyCode)
	if party == "" || (in.Direction != "inbound" && in.Direction != "outbound") || len(in.TicketIDs) == 0 {
		return CSRequest{}, ErrInvalid
	}
	ids := uniqueInt64(in.TicketIDs)
	if len(ids) != len(in.TicketIDs) {
		return CSRequest{}, fmt.Errorf("%w: 过磅单不可重复选择", ErrInvalid)
	}
	if actorName == "" {
		actorName = csValidActorName(r.db, actor)
	}
	var requestID int64
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var lockedIDs []int64
		if err := tx.Raw("SELECT id FROM wb_cloud_ticket WHERE id IN ? FOR UPDATE", ids).Scan(&lockedIDs).Error; err != nil {
			return err
		}
		var rows []csTicketRow
		if err := csTicketBase(tx).
			Select(csTicketSelect()).Where("t.id IN ?", ids).Order("t.id ASC").Scan(&rows).Error; err != nil {
			return err
		}
		if len(rows) != len(ids) {
			return fmt.Errorf("%w: 包含无效或已作废的过磅单", ErrInvalid)
		}
		for _, row := range rows {
			if row.PartyCode != party || row.Direction != in.Direction {
				return fmt.Errorf("%w: 所选过磅单必须属于同一客户与同一方向", ErrInvalid)
			}
			if row.Settled {
				return &CSConflictError{Message: fmt.Sprintf("过磅单 %s 已结算，不可重复选择", row.TicketNo)}
			}
		}

		tickets := make([]CSTicket, 0, len(rows))
		priceInputs := make(map[string]CSPriceInput)
		for _, inPrice := range in.Prices {
			date, ok := csNormalizeDate(inPrice.PriceDate)
			if !ok || strings.TrimSpace(inPrice.MaterialCode) == "" {
				return ErrInvalid
			}
			cents, ok := csPriceCents(inPrice.UnitPrice)
			if !ok {
				return fmt.Errorf("%w: 单价必须为非负且最多两位小数", ErrInvalid)
			}
			inPrice.PriceDate = date
			inPrice.MaterialCode = strings.TrimSpace(inPrice.MaterialCode)
			inPrice.UnitPrice = float64(cents) / 100
			priceInputs[csPriceKey(date, inPrice.MaterialCode)] = inPrice
		}

		prices := make(map[string]int64)
		for _, row := range rows {
			ticket := row.view()
			tickets = append(tickets, ticket)
			key := csPriceKey(ticket.BusinessDate, ticket.MaterialCode)
			if _, ok := prices[key]; ok {
				continue
			}
			var existing int64
			if err := tx.Table("cs_material_daily_price").Select("unit_price_cents").
				Where("price_date = ?::date AND material_code = ?", ticket.BusinessDate, ticket.MaterialCode).Scan(&existing).Error; err != nil {
				return err
			}
			if existing > 0 {
				if input, ok := priceInputs[key]; ok {
					cents, _ := csPriceCents(input.UnitPrice)
					if cents != existing {
						return csPriceLockedError(tx, ticket.BusinessDate, ticket.MaterialCode)
					}
				}
				prices[key] = existing
				continue
			}
			input, ok := priceInputs[key]
			if !ok {
				return fmt.Errorf("%w: 缺少 %s / %s 的单价", ErrInvalid, ticket.BusinessDate, ticket.MaterialCode)
			}
			cents, _ := csPriceCents(input.UnitPrice)
			if err := tx.Exec(`INSERT INTO cs_material_daily_price (price_date, material_code, unit_price_cents, created_by) VALUES (?::date, ?, ?, ?)`, ticket.BusinessDate, ticket.MaterialCode, cents, actor).Error; err != nil {
				return err
			}
			prices[key] = cents
		}

		var partyName string
		_ = tx.Table("wb_cloud_party").Select("COALESCE(name, '')").Where("code = ?", party).Scan(&partyName).Error
		if partyName == "" {
			partyName = strings.TrimSpace(in.PartyName)
		}
		if partyName == "" {
			partyName = party
		}
		requestNo := fmt.Sprintf("CS%s%04d", time.Now().In(statementZone).Format("20060102"), nextCSSeq(tx))
		if err := tx.Raw(`INSERT INTO cs_request (request_no, party_code, party_name, direction, status, total_count, total_weight_milli_tonne, total_amount_cents, created_by)
			VALUES (?, ?, ?, ?, 'PENDING', ?, 0, 0, ?) RETURNING id`, requestNo, party, partyName, in.Direction, len(tickets), actor).Scan(&requestID).Error; err != nil {
			return err
		}
		var totalWeight, totalAmount int64
		for index, row := range tickets {
			priceCents := prices[csPriceKey(row.BusinessDate, row.MaterialCode)]
			amount := csAmountCents(row.WeightMilliTonne, priceCents)
			totalWeight += row.WeightMilliTonne
			totalAmount += amount
			if err := tx.Exec(`INSERT INTO cs_request_item (request_id, ticket_id, ticket_no, plate, site_code, material_code, material_name, material_spec, direction, business_date, gross_milli_tonne, tare_milli_tonne, deduction_milli_tonne, weight_milli_tonne, unit_price_cents, amount_cents, sort_order)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::date, ?, ?, ?, ?, ?, ?, ?)`, requestID, row.ID, row.TicketNo, row.Plate, row.SiteCode, row.MaterialCode, row.MaterialName, row.MaterialSpec, row.Direction, row.BusinessDate, row.GrossMilliTonne, row.TareMilliTonne, row.DeductionMilliTonne, row.WeightMilliTonne, priceCents, amount, index+1).Error; err != nil {
				return err
			}
		}
		if err := tx.Exec(`UPDATE cs_request SET total_weight_milli_tonne = ?, total_amount_cents = ? WHERE id = ?`, totalWeight, totalAmount, requestID).Error; err != nil {
			return err
		}
		return csLogEvent(tx, requestID, "CREATE", &actor, actorName, "提交付款申请")
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, requestID)
}

func nextCSSeq(tx *gorm.DB) int64 {
	var seq int64
	if err := tx.Raw("SELECT nextval('cs_request_no_seq')").Scan(&seq).Error; err != nil {
		return time.Now().UnixNano() % 10000
	}
	return seq
}

func csLogEvent(tx *gorm.DB, requestID int64, action string, actor *int64, actorName, message string) error {
	return tx.Exec(`INSERT INTO cs_request_event (request_id, action, actor_id, actor_name, message) VALUES (?, ?, ?, ?, ?)`,
		requestID, action, actor, actorName, message).Error
}

func uniqueInt64(values []int64) []int64 {
	seen := make(map[int64]struct{}, len(values))
	out := make([]int64, 0, len(values))
	for _, v := range values {
		if v <= 0 {
			continue
		}
		if _, ok := seen[v]; ok {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
	}
	return out
}

func (r *Repository) CSRequests(ctx context.Context, q CSRequestQuery) (CSRequestPage, error) {
	page, pageSize := normalizeCSPage(q.Page, q.PageSize)
	base := r.db.WithContext(ctx).Table("cs_request r")
	if q.Status != "" {
		base = base.Where("r.status = ?", strings.ToUpper(strings.TrimSpace(q.Status)))
	}
	if q.PartyCode != "" {
		base = base.Where("r.party_code = ?", q.PartyCode)
	}
	if q.Direction != "" {
		base = base.Where("r.direction = ?", q.Direction)
	}
	if q.Keyword != "" {
		term := "%" + q.Keyword + "%"
		base = base.Where("(r.request_no ILIKE ? OR r.party_name ILIKE ? OR r.party_code ILIKE ?)", term, term, term)
	}
	var total int64
	if err := base.Session(&gorm.Session{}).Count(&total).Error; err != nil {
		return CSRequestPage{}, err
	}
	var rows []CSRequest
	if err := base.Session(&gorm.Session{}).Select(`r.*, COALESCE(NULLIF(u.nickname, ''), u.username, '') AS created_by_name,
		COALESCE(NULLIF(au.nickname, ''), au.username, '') AS approved_by_name,
		COALESCE(NULLIF(pu.nickname, ''), pu.username, '') AS paid_by_name`).
		Joins("LEFT JOIN sys_user u ON u.id = r.created_by").
		Joins("LEFT JOIN sys_user au ON au.id = r.approved_by").
		Joins("LEFT JOIN sys_user pu ON pu.id = r.paid_by").
		Order("r.created_at DESC, r.id DESC").Limit(pageSize).Offset((page - 1) * pageSize).Scan(&rows).Error; err != nil {
		return CSRequestPage{}, err
	}
	for i := range rows {
		csDecorateRequest(&rows[i])
	}
	return CSRequestPage{Records: rows, Total: total, Page: page, PageSize: pageSize}, nil
}

func csDecorateRequest(req *CSRequest) {
	if req.VoucherFileIDs == nil {
		req.VoucherFileIDs = CSInt64List{}
	}
	req.TotalAmount = centsToMoney(req.TotalAmountCents)
}

func (r *Repository) CSRequest(ctx context.Context, id int64) (CSRequest, error) {
	var req CSRequest
	err := r.db.WithContext(ctx).Table("cs_request r").
		Select(`r.*, COALESCE(NULLIF(u.nickname, ''), u.username, '') AS created_by_name,
		COALESCE(NULLIF(au.nickname, ''), au.username, '') AS approved_by_name,
		COALESCE(NULLIF(pu.nickname, ''), pu.username, '') AS paid_by_name`).
		Joins("LEFT JOIN sys_user u ON u.id = r.created_by").
		Joins("LEFT JOIN sys_user au ON au.id = r.approved_by").
		Joins("LEFT JOIN sys_user pu ON pu.id = r.paid_by").
		Where("r.id = ?", id).Take(&req).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return CSRequest{}, ErrTicketNotFound
	}
	if err != nil {
		return CSRequest{}, err
	}
	csDecorateRequest(&req)
	items := make([]CSRequestItem, 0)
	if err := r.db.WithContext(ctx).Table("cs_request_item").Where("request_id = ?", id).Order("sort_order ASC, id ASC").Scan(&items).Error; err != nil {
		return CSRequest{}, err
	}
	for i := range items {
		items[i].UnitPrice = centsToMoney(items[i].UnitPriceCents)
		items[i].Amount = centsToMoney(items[i].AmountCents)
	}
	req.Items = items
	events := make([]CSRequestEvent, 0)
	if err := r.db.WithContext(ctx).Table("cs_request_event").Where("request_id = ?", id).Order("id ASC").Scan(&events).Error; err != nil {
		return CSRequest{}, err
	}
	req.Events = events
	return req, nil
}

func (r *Repository) csMutateRequest(ctx context.Context, id int64, actor int64, actorName, action string, fn func(tx *gorm.DB, req CSRequest) error) error {
	if actorName == "" {
		actorName = csValidActorName(r.db, actor)
	}
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var raw CSRequest
		if err := tx.Table("cs_request").Where("id = ?", id).Take(&raw).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTicketNotFound
			}
			return err
		}
		if err := fn(tx, raw); err != nil {
			return err
		}
		return csLogEvent(tx, id, action, &actor, actorName, csEventMessage(action, raw))
	})
}

func csEventMessage(action string, raw CSRequest) string {
	switch action {
	case "WITHDRAW":
		return "撤销付款申请并释放过磅单"
	case "APPROVE":
		return "总经理审批通过"
	case "REJECT":
		return "总经理驳回"
	case "RESUBMIT":
		return "修改后重新提交审批"
	case "PAY":
		return "出纳完成支付"
	default:
		return action
	}
}

func (r *Repository) CSWithdrawRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	err := r.csMutateRequest(ctx, id, actor, actorName, "WITHDRAW", func(tx *gorm.DB, req CSRequest) error {
		if req.Status != CSStatusPending && req.Status != CSStatusRejected {
			return &CSConflictError{Message: "总经理已审批或已支付的申请不允许撤销"}
		}
		return tx.Exec("UPDATE cs_request SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusWithdrawn, id).Error
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSApproveRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	err := r.csMutateRequest(ctx, id, actor, actorName, "APPROVE", func(tx *gorm.DB, req CSRequest) error {
		if req.Status != CSStatusPending {
			return &CSConflictError{Message: "仅待审核申请可审批"}
		}
		return tx.Exec("UPDATE cs_request SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusApproved, actor, id).Error
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSRejectRequest(ctx context.Context, id, actor int64, actorName, reason string) (CSRequest, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" || len([]rune(reason)) > 500 {
		return CSRequest{}, fmt.Errorf("%w: 驳回必须填写原因", ErrInvalid)
	}
	err := r.csMutateRequest(ctx, id, actor, actorName, "REJECT", func(tx *gorm.DB, req CSRequest) error {
		if req.Status != CSStatusPending {
			return &CSConflictError{Message: "仅待审核申请可驳回"}
		}
		return tx.Exec("UPDATE cs_request SET status = ?, reject_reason = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusRejected, reason, actor, id).Error
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSResubmitRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	err := r.csMutateRequest(ctx, id, actor, actorName, "RESUBMIT", func(tx *gorm.DB, req CSRequest) error {
		if req.Status != CSStatusRejected {
			return &CSConflictError{Message: "仅已驳回申请可重新提交"}
		}
		return tx.Exec("UPDATE cs_request SET status = ?, reject_reason = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusPending, id).Error
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSPayRequest(ctx context.Context, id, actor int64, actorName string, voucherFileIDs []int64) (CSRequest, error) {
	files := uniqueInt64(voucherFileIDs)
	if len(files) == 0 || len(files) != len(voucherFileIDs) || len(files) > csMaxVoucherFiles {
		return CSRequest{}, fmt.Errorf("%w: 请上传 1～5 张不重复的支付凭证", ErrInvalid)
	}
	raw, err := json.Marshal(files)
	if err != nil {
		return CSRequest{}, err
	}
	err = r.csMutateRequest(ctx, id, actor, actorName, "PAY", func(tx *gorm.DB, req CSRequest) error {
		if req.Status != CSStatusApproved {
			return &CSConflictError{Message: "仅总经理已同意的待支付申请可完成支付"}
		}
		return tx.Exec("UPDATE cs_request SET status = ?, voucher_file_ids = ?::jsonb, paid_by = ?, paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusPaid, string(raw), actor, id).Error
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSRankings(ctx context.Context, from, to, direction, partyCode string) (CSRankings, error) {
	base := r.db.WithContext(ctx).Table("cs_request_item i").
		Joins("JOIN cs_request r ON r.id = i.request_id").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = i.site_code").
		Where("r.status IN ('PENDING','REJECTED','APPROVED','PAID')")
	if from != "" {
		base = base.Where("i.business_date >= ?::date", from)
	}
	if to != "" {
		base = base.Where("i.business_date <= ?::date", to)
	}
	if direction != "" {
		base = base.Where("r.direction = ?", direction)
	}
	if partyCode != "" {
		base = base.Where("r.party_code = ?", partyCode)
	}
	var out CSRankings
	queryRank := func(selectSQL, groupBy, orderBy string, target any) error {
		return base.Session(&gorm.Session{}).Select(selectSQL).Group(groupBy).Order(orderBy).Scan(target).Error
	}
	rows := make([]CSRankingRow, 0)
	if err := queryRank(`r.party_code AS key, COALESCE(MAX(NULLIF(r.party_name, '')), r.party_code) AS name,
		COUNT(*) AS count, COALESCE(SUM(i.weight_milli_tonne), 0) AS weight_milli_tonne, COALESCE(SUM(i.amount_cents), 0) AS amount_cents`,
		"r.party_code", "amount_cents DESC, count DESC, key ASC", &rows); err != nil {
		return out, err
	}
	for i := range rows {
		rows[i].Amount = centsToMoney(rows[i].AmountCents)
	}
	out.Customers = rows

	rows = make([]CSRankingRow, 0)
	if err := queryRank(`i.material_code AS key, COALESCE(MAX(NULLIF(i.material_name, '')), i.material_code) AS name,
		COUNT(*) AS count, COALESCE(SUM(i.weight_milli_tonne), 0) AS weight_milli_tonne, COALESCE(SUM(i.amount_cents), 0) AS amount_cents`,
		"i.material_code", "amount_cents DESC, count DESC, key ASC", &rows); err != nil {
		return out, err
	}
	for i := range rows {
		rows[i].Amount = centsToMoney(rows[i].AmountCents)
	}
	out.Materials = rows

	rows = make([]CSRankingRow, 0)
	if err := queryRank(`i.site_code AS key, COALESCE(NULLIF(MAX(s.name), ''), i.site_code) AS name,
		COUNT(*) AS count, COALESCE(SUM(i.weight_milli_tonne), 0) AS weight_milli_tonne, COALESCE(SUM(i.amount_cents), 0) AS amount_cents`,
		"i.site_code", "amount_cents DESC, count DESC, key ASC", &rows); err != nil {
		return out, err
	}
	for i := range rows {
		rows[i].Amount = centsToMoney(rows[i].AmountCents)
	}
	out.Sites = rows

	dateRows := make([]struct {
		Date             string `gorm:"column:date"`
		MaterialCode     string `gorm:"column:material_code"`
		MaterialName     string `gorm:"column:material_name"`
		UnitPriceCents   int64  `gorm:"column:unit_price_cents"`
		Count            int64  `gorm:"column:count"`
		WeightMilliTonne int64  `gorm:"column:weight_milli_tonne"`
		AmountCents      int64  `gorm:"column:amount_cents"`
	}, 0)
	if err := base.Session(&gorm.Session{}).Select(`to_char(i.business_date, 'YYYY-MM-DD') AS date, i.material_code,
		COALESCE(MAX(NULLIF(i.material_name, '')), i.material_code) AS material_name,
		i.unit_price_cents, COUNT(*) AS count, COALESCE(SUM(i.weight_milli_tonne), 0) AS weight_milli_tonne, COALESCE(SUM(i.amount_cents), 0) AS amount_cents`).
		Group("i.business_date, i.material_code, i.unit_price_cents").
		Order("i.business_date DESC, i.material_code ASC").Scan(&dateRows).Error; err != nil {
		return out, err
	}
	out.DatePrices = make([]CSDatePriceRankingRow, 0, len(dateRows))
	for _, row := range dateRows {
		out.DatePrices = append(out.DatePrices, CSDatePriceRankingRow{
			Date: row.Date, MaterialCode: row.MaterialCode, MaterialName: row.MaterialName,
			UnitPrice: centsToMoney(row.UnitPriceCents), Count: row.Count,
			WeightMilliTonne: row.WeightMilliTonne, AmountCents: row.AmountCents, Amount: centsToMoney(row.AmountCents),
		})
	}
	return out, nil
}
