package weighbridge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"fenchichun.local/server/internal/notification"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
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
		Where("t.status = ?", "valid").
		Where(reportingPartyCode + " <> ''")
}

func csTicketSelect() string { return csTicketSelectExcluding(0) }

func csTicketSelectExcluding(excludeRequestID int64) string {
	exclude := ""
	if excludeRequestID > 0 {
		exclude = fmt.Sprintf(" AND r.id <> %d", excludeRequestID)
	}
	return `t.id, t.ticket_no, t.plate, t.site_code, COALESCE(s.name, '') AS site_name,
		` + reportingPartyCode + ` AS party_code, ` + reportingPartyName + ` AS party_name,
		t.material_code, t.direction, ` + statementBusinessTime + ` AS business_at,
		t.final_net_milli_tonne, t.snapshot,
		EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + exclude + `) AS settled,
		(SELECT r.id FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + exclude + ` ORDER BY r.id DESC LIMIT 1) AS settled_request_id,
		COALESCE((SELECT r.request_no FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + exclude + ` ORDER BY r.id DESC LIMIT 1), '') AS settled_request_no`
}

func (r *Repository) CSParties(ctx context.Context) ([]CSParty, error) {
	rows := make([]CSParty, 0)
	err := r.db.WithContext(ctx).Raw(`SELECT code, name FROM (
		SELECT DISTINCT ON (code) code, name, priority FROM (
			SELECT 1 AS priority, p.code AS code, COALESCE(NULLIF(p.name, ''), p.code) AS name
			FROM wb_cloud_party p
			UNION ALL
			SELECT 2 AS priority,
				` + reportingPartyCode + ` AS code,
				COALESCE(NULLIF(` + reportingPartyName + `, ''), ` + reportingPartyCode + `) AS name
			FROM wb_cloud_ticket t
			` + temporaryPartyJoin + `
			` + reportingPartyJoin + `
			WHERE t.status = 'valid' AND ` + reportingPartyCode + ` <> ''
		) all_parties
		ORDER BY code, priority, name
	) dedup
	ORDER BY name, code`).Scan(&rows).Error
	return rows, err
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

func (r *Repository) CSUpdatePrice(ctx context.Context, in CSPriceInput, actor int64) (CSPrice, error) {
	date, ok := csNormalizeDate(in.PriceDate)
	material := strings.TrimSpace(in.MaterialCode)
	if !ok || material == "" || len(material) > 64 {
		return CSPrice{}, ErrInvalid
	}
	cents, ok := csPriceCents(in.UnitPrice)
	if !ok {
		return CSPrice{}, fmt.Errorf("%w: 单价必须为非负且最多两位小数", ErrInvalid)
	}
	var out CSPrice
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing []int64
		if err := tx.Raw(`SELECT unit_price_cents FROM cs_material_daily_price WHERE price_date = ?::date AND material_code = ? FOR UPDATE`, date, material).Scan(&existing).Error; err != nil {
			return err
		}
		if len(existing) == 0 {
			if err := tx.Exec(`INSERT INTO cs_material_daily_price (price_date, material_code, unit_price_cents, created_by) VALUES (?::date, ?, ?, ?)`, date, material, cents, actor).Error; err != nil {
				return err
			}
		} else if existing[0] != cents {
			var ticketNos []string
			if err := tx.Table("wb_cloud_ticket t").Select("t.ticket_no").
				Where("t.status = 'valid' AND t.material_code = ?", material).
				Where("("+statementBusinessTime+" AT TIME ZONE 'Asia/Shanghai')::date = ?::date", date).
				Order("t.ticket_no ASC").Limit(5).Pluck("t.ticket_no", &ticketNos).Error; err != nil {
				return err
			}
			if len(ticketNos) > 0 {
				return &CSConflictError{Message: fmt.Sprintf("修改单价将与过磅单 %s 矛盾，不允许修改", strings.Join(ticketNos, "、"))}
			}
			if err := tx.Exec(`UPDATE cs_material_daily_price SET unit_price_cents = ?, created_by = ? WHERE price_date = ?::date AND material_code = ?`, cents, actor, date, material).Error; err != nil {
				return err
			}
		}
		var materialName string
		_ = tx.Table("wb_cloud_material").Select("name").Where("code = ?", material).Scan(&materialName).Error
		if materialName == "" {
			materialName = material
		}
		out = CSPrice{PriceDate: date, MaterialCode: material, MaterialName: materialName, UnitPrice: centsToMoney(cents), UnitPriceCents: cents}
		return tx.Table("cs_material_daily_price").Where("price_date = ?::date AND material_code = ?", date, material).Pluck("created_at", &out.CreatedAt).Error
	})
	return out, err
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
	direction := strings.ToLower(strings.TrimSpace(q.Direction))
	if direction == "all" {
		direction = ""
	}
	if direction != "" && direction != "inbound" && direction != "outbound" {
		return CSTicketPage{}, ErrInvalid
	}
	party := strings.TrimSpace(q.PartyCode)
	if strings.EqualFold(party, "ALL") {
		party = ""
	}
	base := csTicketBase(r.db.WithContext(ctx))
	if party != "" {
		base = base.Where(reportingPartyCode+" = ?", party)
	}
	if direction != "" {
		base = base.Where("t.direction = ?", direction)
	}
	if q.MaterialCode != "" {
		base = base.Where("t.material_code = ?", q.MaterialCode)
	}
	if keyword := strings.TrimSpace(q.Keyword); keyword != "" {
		term := "%" + keyword + "%"
		base = base.Where(
			"(t.ticket_no ILIKE ? OR t.plate ILIKE ? OR "+reportingPartyCode+" ILIKE ? OR "+reportingPartyName+
				" ILIKE ? OR COALESCE(s.name, '') ILIKE ? OR t.material_code ILIKE ? OR COALESCE(t.snapshot::jsonb ->> 'materialName', '') ILIKE ? OR COALESCE(t.snapshot::jsonb ->> 'materialSpec', '') ILIKE ?)",
			term, term, term, term, term, term, term, term,
		)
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

func csLookupPrice(tx *gorm.DB, date, material string) (int64, bool, error) {
	var rows []int64
	if err := tx.Table("cs_material_daily_price").Where("price_date = ?::date AND material_code = ?", date, material).
		Limit(1).Pluck("unit_price_cents", &rows).Error; err != nil {
		return 0, false, err
	}
	if len(rows) == 0 {
		return 0, false, nil
	}
	return rows[0], true, nil
}

type csPreparedRequest struct {
	tickets     []CSTicket
	prices      map[string]int64
	totalWeight int64
	totalAmount int64
}

func csPrepareRequestItems(tx *gorm.DB, party, direction string, ticketIDs []int64, priceList []CSPriceInput, actor, excludeRequestID int64) (csPreparedRequest, error) {
	party = strings.TrimSpace(party)
	if party == "" || (direction != "inbound" && direction != "outbound") || len(ticketIDs) == 0 {
		return csPreparedRequest{}, ErrInvalid
	}
	ids := uniqueInt64(ticketIDs)
	if len(ids) != len(ticketIDs) {
		return csPreparedRequest{}, fmt.Errorf("%w: 过磅单不可重复选择", ErrInvalid)
	}
	var lockedIDs []int64
	if err := tx.Raw("SELECT id FROM wb_cloud_ticket WHERE id IN ? FOR UPDATE", ids).Scan(&lockedIDs).Error; err != nil {
		return csPreparedRequest{}, err
	}
	var rows []csTicketRow
	if err := csTicketBase(tx).
		Select(csTicketSelectExcluding(excludeRequestID)).Where("t.id IN ?", ids).Order("t.id ASC").Scan(&rows).Error; err != nil {
		return csPreparedRequest{}, err
	}
	if len(rows) != len(ids) {
		return csPreparedRequest{}, fmt.Errorf("%w: 包含无效或已作废的过磅单", ErrInvalid)
	}
	for _, row := range rows {
		if row.PartyCode != party || row.Direction != direction {
			return csPreparedRequest{}, fmt.Errorf("%w: 所选过磅单必须属于同一客户与同一方向", ErrInvalid)
		}
		if row.Settled {
			return csPreparedRequest{}, &CSConflictError{Message: fmt.Sprintf("过磅单 %s 已结算，不可重复选择", row.TicketNo)}
		}
	}

	priceInputs := make(map[string]CSPriceInput)
	for _, inPrice := range priceList {
		date, ok := csNormalizeDate(inPrice.PriceDate)
		if !ok || strings.TrimSpace(inPrice.MaterialCode) == "" {
			return csPreparedRequest{}, ErrInvalid
		}
		cents, ok := csPriceCents(inPrice.UnitPrice)
		if !ok {
			return csPreparedRequest{}, fmt.Errorf("%w: 单价必须为非负且最多两位小数", ErrInvalid)
		}
		inPrice.PriceDate = date
		inPrice.MaterialCode = strings.TrimSpace(inPrice.MaterialCode)
		inPrice.UnitPrice = float64(cents) / 100
		priceInputs[csPriceKey(date, inPrice.MaterialCode)] = inPrice
	}

	prepared := csPreparedRequest{prices: make(map[string]int64), tickets: make([]CSTicket, 0, len(rows))}
	for _, row := range rows {
		ticket := row.view()
		prepared.tickets = append(prepared.tickets, ticket)
		key := csPriceKey(ticket.BusinessDate, ticket.MaterialCode)
		if _, ok := prepared.prices[key]; ok {
			continue
		}
		existing, found, err := csLookupPrice(tx, ticket.BusinessDate, ticket.MaterialCode)
		if err != nil {
			return csPreparedRequest{}, err
		}
		if found {
			if input, ok := priceInputs[key]; ok {
				cents, _ := csPriceCents(input.UnitPrice)
				if cents != existing {
					return csPreparedRequest{}, csPriceLockedError(tx, ticket.BusinessDate, ticket.MaterialCode)
				}
			}
			prepared.prices[key] = existing
			continue
		}
		input, ok := priceInputs[key]
		if !ok {
			return csPreparedRequest{}, fmt.Errorf("%w: 缺少 %s / %s 的单价", ErrInvalid, ticket.BusinessDate, ticket.MaterialCode)
		}
		cents, _ := csPriceCents(input.UnitPrice)
		if err := tx.Exec(`INSERT INTO cs_material_daily_price (price_date, material_code, unit_price_cents, created_by) VALUES (?::date, ?, ?, ?)`, ticket.BusinessDate, ticket.MaterialCode, cents, actor).Error; err != nil {
			return csPreparedRequest{}, err
		}
		prepared.prices[key] = cents
	}
	for _, ticket := range prepared.tickets {
		priceCents := prepared.prices[csPriceKey(ticket.BusinessDate, ticket.MaterialCode)]
		prepared.totalWeight += ticket.WeightMilliTonne
		prepared.totalAmount += csAmountCents(ticket.WeightMilliTonne, priceCents)
	}
	return prepared, nil
}

func csInsertRequestItems(tx *gorm.DB, requestID int64, prepared csPreparedRequest) error {
	for index, ticket := range prepared.tickets {
		priceCents := prepared.prices[csPriceKey(ticket.BusinessDate, ticket.MaterialCode)]
		amount := csAmountCents(ticket.WeightMilliTonne, priceCents)
		if err := tx.Exec(`INSERT INTO cs_request_item (request_id, ticket_id, ticket_no, plate, site_code, material_code, material_name, material_spec, direction, business_date, gross_milli_tonne, tare_milli_tonne, deduction_milli_tonne, weight_milli_tonne, unit_price_cents, amount_cents, sort_order)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::date, ?, ?, ?, ?, ?, ?, ?)`, requestID, ticket.ID, ticket.TicketNo, ticket.Plate, ticket.SiteCode, ticket.MaterialCode, ticket.MaterialName, ticket.MaterialSpec, ticket.Direction, ticket.BusinessDate, ticket.GrossMilliTonne, ticket.TareMilliTonne, ticket.DeductionMilliTonne, ticket.WeightMilliTonne, priceCents, amount, index+1).Error; err != nil {
			return err
		}
	}
	return tx.Exec(`UPDATE cs_request SET total_count = ?, total_weight_milli_tonne = ?, total_amount_cents = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
		len(prepared.tickets), prepared.totalWeight, prepared.totalAmount, requestID).Error
}

func csPermissionUserIDs(tx *gorm.DB, permission string, excludeActor int64) ([]int64, error) {
	var ids []int64
	err := tx.Raw(`SELECT DISTINCT u.id
		FROM sys_user u
		JOIN sys_user_role ur ON ur.user_id = u.id
		JOIN sys_role ro ON ro.id = ur.role_id AND ro.status = 1 AND ro.deleted = 0
		LEFT JOIN sys_role_menu rm ON rm.role_id = ro.id
		LEFT JOIN sys_menu m ON m.id = rm.menu_id AND m.status = 1 AND m.deleted = 0
		WHERE u.status = 1 AND u.deleted = 0 AND u.id <> ?
		  AND NOT EXISTS (SELECT 1 FROM sys_user_role cr JOIN sys_role crr ON crr.id = cr.role_id WHERE cr.user_id = u.id AND crr.role_code = 'DG_CUSTOMER')
		  AND (ro.role_code = 'ADMIN' OR m.permission_code = ?)
		ORDER BY u.id`, excludeActor, permission).Scan(&ids).Error
	return ids, err
}

func (r *Repository) csRecordNotice(ctx context.Context, tx *gorm.DB, userIDs []int64, title, content string, requestID int64) (func(), error) {
	if r.messages == nil || len(userIDs) == 0 {
		return nil, nil
	}
	return r.messages.RecordBusiness(ctx, tx, notification.PublishInput{
		UserIDs: userIDs, Title: title, Content: content,
		JumpPath: fmt.Sprintf("/customer-settlement?requestId=%d", requestID),
	})
}

func (r *Repository) CSCreateRequest(ctx context.Context, in CSCreateRequestInput, actor int64, actorName string) (CSRequest, error) {
	party := strings.TrimSpace(in.PartyCode)
	if party == "" || (in.Direction != "inbound" && in.Direction != "outbound") || len(in.TicketIDs) == 0 {
		return CSRequest{}, ErrInvalid
	}
	if actorName == "" {
		actorName = csValidActorName(r.db, actor)
	}
	var requestID int64
	var after []func()
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		prepared, err := csPrepareRequestItems(tx, party, in.Direction, in.TicketIDs, in.Prices, actor, 0)
		if err != nil {
			return err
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
			VALUES (?, ?, ?, ?, 'PENDING', ?, 0, 0, ?) RETURNING id`, requestNo, party, partyName, in.Direction, len(prepared.tickets), actor).Scan(&requestID).Error; err != nil {
			return err
		}
		if err := csInsertRequestItems(tx, requestID, prepared); err != nil {
			return err
		}
		if err := csLogEvent(tx, requestID, "CREATE", &actor, actorName, "提交付款申请"); err != nil {
			return err
		}
		recipients, err := csPermissionUserIDs(tx, "customer-settlement:approve", actor)
		if err != nil {
			return err
		}
		content := fmt.Sprintf("付款申请 %s · %s · %s 元待审批", requestNo, partyName, centsToMoney(prepared.totalAmount))
		notice, err := r.csRecordNotice(ctx, tx, recipients, "客户结算付款申请待审批", content, requestID)
		if err != nil {
			return err
		}
		if notice != nil {
			after = append(after, notice)
			if err := csLogEvent(tx, requestID, "NOTIFY", nil, "系统", "已推送通知：客户结算付款申请待审批"); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return CSRequest{}, err
	}
	for _, fn := range after {
		fn()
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
	if req.Status == CSStatusPaid && strings.TrimSpace(req.PaymentMethod) == "" {
		req.PaymentMethod = csDefaultPaymentMethod
	}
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
		if len(items[i].BusinessDate) >= 10 {
			items[i].BusinessDate = items[i].BusinessDate[:10]
		}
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

func (r *Repository) csMutateRequest(ctx context.Context, id int64, actor int64, actorName, action string, fn func(tx *gorm.DB, req CSRequest, after *[]func(), notice *string) (string, error)) error {
	if actorName == "" {
		actorName = csValidActorName(r.db, actor)
	}
	var after []func()
	var noticeLabel string
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var raw CSRequest
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Table("cs_request").Where("id = ?", id).Take(&raw).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTicketNotFound
			}
			return err
		}
		custom, err := fn(tx, raw, &after, &noticeLabel)
		if err != nil {
			return err
		}
		message := csEventMessage(action, raw)
		if custom != "" {
			message = custom
		}
		if err := csLogEvent(tx, id, action, &actor, actorName, message); err != nil {
			return err
		}
		if noticeLabel != "" {
			return csLogEvent(tx, id, "NOTIFY", nil, "系统", noticeLabel)
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, fn := range after {
		if fn != nil {
			fn()
		}
	}
	return nil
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
	err := r.csMutateRequest(ctx, id, actor, actorName, "WITHDRAW", func(tx *gorm.DB, req CSRequest, after *[]func(), notice *string) (string, error) {
		if req.Status != CSStatusPending && req.Status != CSStatusRejected {
			return "", &CSConflictError{Message: "总经理已审批或已支付的申请不允许撤销"}
		}
		if err := tx.Exec("UPDATE cs_request SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusWithdrawn, id).Error; err != nil {
			return "", err
		}
		if req.Status == CSStatusRejected {
			return "作废已驳回申请并释放过磅单", nil
		}
		return "", nil
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func (r *Repository) CSApproveRequest(ctx context.Context, id, actor int64, actorName string) (CSRequest, error) {
	err := r.csMutateRequest(ctx, id, actor, actorName, "APPROVE", func(tx *gorm.DB, req CSRequest, after *[]func(), noticeLabel *string) (string, error) {
		if req.Status != CSStatusPending {
			return "", &CSConflictError{Message: "仅待审核申请可审批"}
		}
		if req.CreatedBy == actor {
			return "", &CSConflictError{Message: "制单人不能审批本人提交的付款申请"}
		}
		if err := tx.Exec("UPDATE cs_request SET status = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusApproved, actor, id).Error; err != nil {
			return "", err
		}
		recipients, err := csPermissionUserIDs(tx, "customer-settlement:cashier", actor)
		if err != nil {
			return "", err
		}
		content := fmt.Sprintf("付款申请 %s · %s · %s 元待支付", req.RequestNo, req.PartyName, centsToMoney(req.TotalAmountCents))
		notice, err := r.csRecordNotice(ctx, tx, recipients, "客户结算付款申请待支付", content, id)
		if err != nil {
			return "", err
		}
		if notice != nil {
			*after = append(*after, notice)
			*noticeLabel = "已推送通知：客户结算付款申请待支付"
		}
		return "", nil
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
	err := r.csMutateRequest(ctx, id, actor, actorName, "REJECT", func(tx *gorm.DB, req CSRequest, after *[]func(), noticeLabel *string) (string, error) {
		if req.Status != CSStatusPending {
			return "", &CSConflictError{Message: "仅待审核申请可驳回"}
		}
		if req.CreatedBy == actor {
			return "", &CSConflictError{Message: "制单人不能审批本人提交的付款申请"}
		}
		if err := tx.Exec("UPDATE cs_request SET status = ?, reject_reason = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusRejected, reason, actor, id).Error; err != nil {
			return "", err
		}
		content := fmt.Sprintf("付款申请 %s · %s 被驳回，原因：%s", req.RequestNo, req.PartyName, reason)
		notice, err := r.csRecordNotice(ctx, tx, []int64{req.CreatedBy}, "客户结算付款申请已驳回", content, id)
		if err != nil {
			return "", err
		}
		if notice != nil {
			*after = append(*after, notice)
			*noticeLabel = "已推送通知：客户结算付款申请已驳回"
		}
		return "总经理驳回：" + reason, nil
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

type csOldRequestItem struct {
	TicketID       int64     `gorm:"column:ticket_id"`
	TicketNo       string    `gorm:"column:ticket_no"`
	MaterialCode   string    `gorm:"column:material_code"`
	BusinessDate   time.Time `gorm:"column:business_date"`
	UnitPriceCents int64     `gorm:"column:unit_price_cents"`
}

func csResubmitDiffMessage(oldItems []csOldRequestItem, prepared csPreparedRequest, oldCount int, oldAmount int64) string {
	oldIDs := make(map[int64]string, len(oldItems))
	for _, item := range oldItems {
		oldIDs[item.TicketID] = item.TicketNo
	}
	newIDs := make(map[int64]string, len(prepared.tickets))
	for _, ticket := range prepared.tickets {
		newIDs[ticket.ID] = ticket.TicketNo
	}
	var added, removed, prices []string
	for id, no := range newIDs {
		if _, ok := oldIDs[id]; !ok {
			added = append(added, no)
		}
	}
	for id, no := range oldIDs {
		if _, ok := newIDs[id]; !ok {
			removed = append(removed, no)
		}
	}
	sort.Strings(added)
	sort.Strings(removed)
	oldPrices := make(map[string]int64, len(oldItems))
	for _, item := range oldItems {
		oldPrices[csPriceKey(item.BusinessDate.In(statementZone).Format("2006-01-02"), item.MaterialCode)] = item.UnitPriceCents
	}
	for _, ticket := range prepared.tickets {
		key := csPriceKey(ticket.BusinessDate, ticket.MaterialCode)
		oldCents, ok := oldPrices[key]
		if !ok {
			continue
		}
		newCents, ok := prepared.prices[key]
		if ok && oldCents != newCents {
			prices = append(prices, fmt.Sprintf("%s %s %s→%s", ticket.BusinessDate, ticket.MaterialCode, centsToMoney(oldCents), centsToMoney(newCents)))
		}
	}
	sort.Strings(prices)
	if len(added) == 0 && len(removed) == 0 && len(prices) == 0 && oldCount == len(prepared.tickets) && oldAmount == prepared.totalAmount {
		return "重新提交审批（明细未变化）"
	}
	short := func(values []string) string {
		if len(values) <= 5 {
			return strings.Join(values, "、")
		}
		return strings.Join(values[:5], "、") + fmt.Sprintf(" 等 %d 项", len(values))
	}
	parts := []string{"修改后重新提交审批"}
	if len(added) > 0 {
		parts = append(parts, "新增过磅单 "+short(added))
	}
	if len(removed) > 0 {
		parts = append(parts, "移除过磅单 "+short(removed))
	}
	if len(prices) > 0 {
		parts = append(parts, "单价调整 "+short(prices))
	}
	parts = append(parts,
		fmt.Sprintf("笔数 %d→%d", oldCount, len(prepared.tickets)),
		fmt.Sprintf("金额 %s→%s 元", centsToMoney(oldAmount), centsToMoney(prepared.totalAmount)),
	)
	message := strings.Join(parts, "；")
	runes := []rune(message)
	if len(runes) > 480 {
		return string(runes[:480]) + "…"
	}
	return message
}

func (r *Repository) CSResubmitRequest(ctx context.Context, id, actor int64, actorName string, in *CSResubmitInput) (CSRequest, error) {
	err := r.csMutateRequest(ctx, id, actor, actorName, "RESUBMIT", func(tx *gorm.DB, req CSRequest, after *[]func(), noticeLabel *string) (string, error) {
		if req.Status != CSStatusRejected {
			return "", &CSConflictError{Message: "仅已驳回申请可重新提交"}
		}
		modified := in != nil && (len(in.TicketIDs) > 0 || len(in.Prices) > 0)
		oldCount, oldAmount := req.TotalCount, req.TotalAmountCents
		newAmount := oldAmount
		message := "重新提交审批"
		if modified {
			prepared, err := csPrepareRequestItems(tx, req.PartyCode, req.Direction, in.TicketIDs, in.Prices, actor, req.ID)
			if err != nil {
				return "", err
			}
			var oldItems []csOldRequestItem
			if err := tx.Table("cs_request_item").
				Select("ticket_id, ticket_no, material_code, business_date, unit_price_cents").
				Where("request_id = ?", id).Scan(&oldItems).Error; err != nil {
				return "", err
			}
			if err := tx.Exec("DELETE FROM cs_request_item WHERE request_id = ?", id).Error; err != nil {
				return "", err
			}
			if err := csInsertRequestItems(tx, id, prepared); err != nil {
				return "", err
			}
			newAmount = prepared.totalAmount
			message = csResubmitDiffMessage(oldItems, prepared, oldCount, oldAmount)
		}
		if err := tx.Exec("UPDATE cs_request SET status = ?, reject_reason = '', approved_by = NULL, approved_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusPending, id).Error; err != nil {
			return "", err
		}
		recipients, err := csPermissionUserIDs(tx, "customer-settlement:approve", actor)
		if err != nil {
			return "", err
		}
		content := fmt.Sprintf("付款申请 %s · %s · %s 元已重新提交审批", req.RequestNo, req.PartyName, centsToMoney(newAmount))
		notice, err := r.csRecordNotice(ctx, tx, recipients, "客户结算付款申请重新提交", content, id)
		if err != nil {
			return "", err
		}
		if notice != nil {
			*after = append(*after, notice)
			*noticeLabel = "已推送通知：客户结算付款申请重新提交"
		}
		return message, nil
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

func csValidateVoucherFiles(tx *gorm.DB, files []int64) error {
	var rows []struct {
		ID             int64
		MimeType       string `gorm:"column:mime_type"`
		Extension      string `gorm:"column:extension"`
		BusinessModule string `gorm:"column:business_module"`
		Status         int    `gorm:"column:status"`
		Deleted        int    `gorm:"column:deleted"`
	}
	if err := tx.Table("sys_file").Select("id, mime_type, extension, business_module, status, deleted").
		Where("id IN ?", files).Scan(&rows).Error; err != nil {
		return err
	}
	if len(rows) != len(files) {
		return fmt.Errorf("%w: 支付凭证文件不存在或已删除", ErrInvalid)
	}
	for _, file := range rows {
		if file.Deleted != 0 || file.Status != 1 || strings.TrimSpace(file.BusinessModule) != "customer-settlement" {
			return fmt.Errorf("%w: 支付凭证文件无效或不属于客户结算", ErrInvalid)
		}
		extension := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(file.Extension), "."))
		mimeType := strings.ToLower(strings.TrimSpace(file.MimeType))
		valid := (extension == "png" && mimeType == "image/png") ||
			((extension == "jpg" || extension == "jpeg") && mimeType == "image/jpeg")
		if !valid {
			return fmt.Errorf("%w: 支付凭证仅支持 PNG/JPG", ErrInvalid)
		}
	}
	return nil
}

func (r *Repository) CSPayRequest(ctx context.Context, id, actor int64, actorName string, voucherFileIDs []int64, paymentMethod string) (CSRequest, error) {
	files := uniqueInt64(voucherFileIDs)
	if len(files) == 0 || len(files) != len(voucherFileIDs) || len(files) > csMaxVoucherFiles {
		return CSRequest{}, fmt.Errorf("%w: 请上传 1～5 张不重复的支付凭证", ErrInvalid)
	}
	paymentMethod = strings.TrimSpace(paymentMethod)
	if paymentMethod == "" {
		paymentMethod = csDefaultPaymentMethod
	}
	if len([]rune(paymentMethod)) > csMaxPaymentMethodLen {
		return CSRequest{}, fmt.Errorf("%w: 付款方式不能超过 %d 个字", ErrInvalid, csMaxPaymentMethodLen)
	}
	raw, err := json.Marshal(files)
	if err != nil {
		return CSRequest{}, err
	}
	err = r.csMutateRequest(ctx, id, actor, actorName, "PAY", func(tx *gorm.DB, req CSRequest, after *[]func(), noticeLabel *string) (string, error) {
		if req.Status != CSStatusApproved {
			return "", &CSConflictError{Message: "仅总经理已同意的待支付申请可完成支付"}
		}
		if req.CreatedBy == actor {
			return "", &CSConflictError{Message: "制单人不能兼任支付操作"}
		}
		if req.ApprovedBy != nil && *req.ApprovedBy == actor {
			return "", &CSConflictError{Message: "审批人不能兼任支付操作"}
		}
		if err := csValidateVoucherFiles(tx, files); err != nil {
			return "", err
		}
		if err := tx.Exec("UPDATE cs_request SET status = ?, voucher_file_ids = ?::jsonb, payment_method = ?, paid_by = ?, paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", CSStatusPaid, string(raw), paymentMethod, actor, id).Error; err != nil {
			return "", err
		}
		recipients, err := csPermissionUserIDs(tx, "customer-settlement:approve", 0)
		if err != nil {
			return "", err
		}
		recipients = append(recipients, req.CreatedBy)
		// Deduplicate before recording so one user does not receive duplicate messages.
		seen := make(map[int64]struct{}, len(recipients))
		unique := make([]int64, 0, len(recipients))
		for _, userID := range recipients {
			if userID <= 0 || userID == actor {
				continue
			}
			if _, ok := seen[userID]; ok {
				continue
			}
			seen[userID] = struct{}{}
			unique = append(unique, userID)
		}
		content := fmt.Sprintf("付款申请 %s · %s · %s 元已支付（%s）", req.RequestNo, req.PartyName, centsToMoney(req.TotalAmountCents), paymentMethod)
		notice, err := r.csRecordNotice(ctx, tx, unique, "客户结算付款已完成", content, id)
		if err != nil {
			return "", err
		}
		if notice != nil {
			*after = append(*after, notice)
			*noticeLabel = "已推送通知：客户结算付款已完成"
		}
		return "", nil
	})
	if err != nil {
		return CSRequest{}, err
	}
	return r.CSRequest(ctx, id)
}

type csRankAgg struct {
	Key                     string `gorm:"column:key"`
	Name                    string `gorm:"column:name"`
	Count                   int64  `gorm:"column:count"`
	WeightMilliTonne        int64  `gorm:"column:weight_milli_tonne"`
	AmountCents             int64  `gorm:"column:amount_cents"`
	PaidCount               int64  `gorm:"column:paid_count"`
	PaidWeightMilliTonne    int64  `gorm:"column:paid_weight_milli_tonne"`
	PaidAmountCents         int64  `gorm:"column:paid_amount_cents"`
	PendingCount            int64  `gorm:"column:pending_count"`
	PendingWeightMilliTonne int64  `gorm:"column:pending_weight_milli_tonne"`
	PendingAmountCents      int64  `gorm:"column:pending_amount_cents"`
}

func (a csRankAgg) row() CSRankingRow {
	return CSRankingRow{
		Key: a.Key, Name: a.Name,
		Count: a.Count, WeightMilliTonne: a.WeightMilliTonne,
		AmountCents: a.AmountCents, Amount: centsToMoney(a.AmountCents),
		PaidCount: a.PaidCount, PaidWeightMilliTonne: a.PaidWeightMilliTonne,
		PaidAmountCents: a.PaidAmountCents, PaidAmount: centsToMoney(a.PaidAmountCents),
		PendingCount: a.PendingCount, PendingWeightMilliTonne: a.PendingWeightMilliTonne,
		PendingAmountCents: a.PendingAmountCents, PendingAmount: centsToMoney(a.PendingAmountCents),
	}
}

func csRankAggSelect(keyExpr, nameExpr string) string {
	return keyExpr + " AS key, " + nameExpr + ` AS name,
		COUNT(*) FILTER (WHERE r.status IN ('APPROVED','PAID')) AS count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status IN ('APPROVED','PAID')), 0) AS weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status IN ('APPROVED','PAID')), 0) AS amount_cents,
		COUNT(*) FILTER (WHERE r.status = 'PAID') AS paid_count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status = 'PAID'), 0) AS paid_weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status = 'PAID'), 0) AS paid_amount_cents,
		COUNT(*) FILTER (WHERE r.status = 'PENDING') AS pending_count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status = 'PENDING'), 0) AS pending_weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status = 'PENDING'), 0) AS pending_amount_cents`
}

// CSRankings counts confirmed (APPROVED + PAID) and pending (PENDING) items.
// Rejected and withdrawn requests are excluded so voided applications never rank.
func (r *Repository) CSRankings(ctx context.Context, from, to, direction, partyCode string) (CSRankings, error) {
	base := r.db.WithContext(ctx).Table("cs_request_item i").
		Joins("JOIN cs_request r ON r.id = i.request_id").
		Joins("LEFT JOIN wb_cloud_site s ON s.code = i.site_code").
		Where("r.status IN ('PENDING','APPROVED','PAID')")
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
	queryRank := func(selectSQL, groupBy string, target any) error {
		return base.Session(&gorm.Session{}).Select(selectSQL).Group(groupBy).
			Order("amount_cents DESC, paid_amount_cents DESC, pending_amount_cents DESC, count DESC, key ASC").Scan(target).Error
	}
	loadRank := func(keyExpr, nameExpr, groupBy string) ([]CSRankingRow, error) {
		aggs := make([]csRankAgg, 0)
		if err := queryRank(csRankAggSelect(keyExpr, nameExpr), groupBy, &aggs); err != nil {
			return nil, err
		}
		rows := make([]CSRankingRow, 0, len(aggs))
		for _, agg := range aggs {
			rows = append(rows, agg.row())
		}
		return rows, nil
	}
	var err error
	if out.Customers, err = loadRank("r.party_code", "COALESCE(MAX(NULLIF(r.party_name, '')), r.party_code)", "r.party_code"); err != nil {
		return out, err
	}
	if out.Materials, err = loadRank("i.material_code", "COALESCE(MAX(NULLIF(i.material_name, '')), i.material_code)", "i.material_code"); err != nil {
		return out, err
	}
	if out.Sites, err = loadRank("i.site_code", "COALESCE(NULLIF(MAX(s.name), ''), i.site_code)", "i.site_code"); err != nil {
		return out, err
	}

	dateRows := make([]struct {
		Date                    string `gorm:"column:date"`
		MaterialCode            string `gorm:"column:material_code"`
		MaterialName            string `gorm:"column:material_name"`
		UnitPriceCents          int64  `gorm:"column:unit_price_cents"`
		Count                   int64  `gorm:"column:count"`
		WeightMilliTonne        int64  `gorm:"column:weight_milli_tonne"`
		AmountCents             int64  `gorm:"column:amount_cents"`
		PaidCount               int64  `gorm:"column:paid_count"`
		PaidWeightMilliTonne    int64  `gorm:"column:paid_weight_milli_tonne"`
		PaidAmountCents         int64  `gorm:"column:paid_amount_cents"`
		PendingCount            int64  `gorm:"column:pending_count"`
		PendingWeightMilliTonne int64  `gorm:"column:pending_weight_milli_tonne"`
		PendingAmountCents      int64  `gorm:"column:pending_amount_cents"`
	}, 0)
	if err := base.Session(&gorm.Session{}).Select(`to_char(i.business_date, 'YYYY-MM-DD') AS date, i.material_code,
		COALESCE(MAX(NULLIF(i.material_name, '')), i.material_code) AS material_name,
		i.unit_price_cents,
		COUNT(*) FILTER (WHERE r.status IN ('APPROVED','PAID')) AS count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status IN ('APPROVED','PAID')), 0) AS weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status IN ('APPROVED','PAID')), 0) AS amount_cents,
		COUNT(*) FILTER (WHERE r.status = 'PAID') AS paid_count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status = 'PAID'), 0) AS paid_weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status = 'PAID'), 0) AS paid_amount_cents,
		COUNT(*) FILTER (WHERE r.status = 'PENDING') AS pending_count,
		COALESCE(SUM(i.weight_milli_tonne) FILTER (WHERE r.status = 'PENDING'), 0) AS pending_weight_milli_tonne,
		COALESCE(SUM(i.amount_cents) FILTER (WHERE r.status = 'PENDING'), 0) AS pending_amount_cents`).
		Group("i.business_date, i.material_code, i.unit_price_cents").
		Order("i.business_date DESC, i.material_code ASC").Scan(&dateRows).Error; err != nil {
		return out, err
	}
	out.DatePrices = make([]CSDatePriceRankingRow, 0, len(dateRows))
	for _, row := range dateRows {
		out.DatePrices = append(out.DatePrices, CSDatePriceRankingRow{
			Date: row.Date, MaterialCode: row.MaterialCode, MaterialName: row.MaterialName,
			UnitPrice: centsToMoney(row.UnitPriceCents),
			Count:     row.Count, WeightMilliTonne: row.WeightMilliTonne,
			AmountCents: row.AmountCents, Amount: centsToMoney(row.AmountCents),
			PaidCount: row.PaidCount, PaidWeightMilliTonne: row.PaidWeightMilliTonne,
			PaidAmountCents: row.PaidAmountCents, PaidAmount: centsToMoney(row.PaidAmountCents),
			PendingCount: row.PendingCount, PendingWeightMilliTonne: row.PendingWeightMilliTonne,
			PendingAmountCents: row.PendingAmountCents, PendingAmount: centsToMoney(row.PendingAmountCents),
		})
	}
	return out, nil
}

type csLedgerChargeDB struct {
	TicketID               int64  `gorm:"column:ticket_id"`
	RequestID              int64  `gorm:"column:request_id"`
	RequestNo              string `gorm:"column:request_no"`
	RequestStatus          string `gorm:"column:request_status"`
	PartyCode              string `gorm:"column:party_code"`
	PartyName              string `gorm:"column:party_name"`
	TicketNo               string `gorm:"column:ticket_no"`
	Plate                  string `gorm:"column:plate"`
	SiteCode               string `gorm:"column:site_code"`
	SiteName               string `gorm:"column:site_name"`
	MaterialCode           string `gorm:"column:material_code"`
	MaterialName           string `gorm:"column:material_name"`
	MaterialSpec           string `gorm:"column:material_spec"`
	BusinessDate           string `gorm:"column:business_date"`
	WeightMilliTonne       int64  `gorm:"column:weight_milli_tonne"`
	GrossMilliTonne        int64  `gorm:"column:gross_milli_tonne"`
	TareMilliTonne         int64  `gorm:"column:tare_milli_tonne"`
	DeductionMilliTonne    int64  `gorm:"column:deduction_milli_tonne"`
	ItemUnitPriceCents     int64  `gorm:"column:item_unit_price_cents"`
	ItemAmountCents        int64  `gorm:"column:item_amount_cents"`
	FallbackUnitPriceCents int64  `gorm:"column:fallback_unit_price_cents"`
	Snapshot               string `gorm:"column:snapshot"`
}

type csLedgerPaymentDB struct {
	ID                    int64       `gorm:"column:id"`
	RequestNo             string      `gorm:"column:request_no"`
	TotalCount            int         `gorm:"column:total_count"`
	TotalWeightMilliTonne int64       `gorm:"column:total_weight_milli_tonne"`
	TotalAmountCents      int64       `gorm:"column:total_amount_cents"`
	PaidAt                *time.Time  `gorm:"column:paid_at"`
	PaymentMethod         string      `gorm:"column:payment_method"`
	VoucherFileIDs        CSInt64List `gorm:"column:voucher_file_ids"`
}

type csLedgerEntry struct {
	date    string
	kind    int
	seq     int
	row     CSLedgerRow
	remarks string
}

// CSLedger builds a chronological customer account ledger. Charge rows come
// from active (non-withdrawn) requests; payment rows are the negative totals of
// paid requests, and every row carries running paid and outstanding balances.
func (r *Repository) CSLedger(ctx context.Context, q CSLedgerQuery) (CSLedger, error) {
	party := strings.TrimSpace(q.PartyCode)
	direction := strings.TrimSpace(q.Direction)
	if party == "" || (direction != "inbound" && direction != "outbound") {
		return CSLedger{}, ErrInvalid
	}
	from, to := "", ""
	if strings.TrimSpace(q.From) != "" {
		value, ok := csNormalizeDate(q.From)
		if !ok {
			return CSLedger{}, ErrInvalid
		}
		from = value
	}
	if strings.TrimSpace(q.To) != "" {
		value, ok := csNormalizeDate(q.To)
		if !ok {
			return CSLedger{}, ErrInvalid
		}
		to = value
	}
	if from != "" && to != "" && from > to {
		return CSLedger{}, fmt.Errorf("%w: 开始日期不能晚于结束日期", ErrInvalid)
	}

	var charges []csLedgerChargeDB
	if err := r.db.WithContext(ctx).Table("wb_cloud_ticket t").
		Joins(temporaryPartyJoin).Joins(reportingPartyJoin).
		Joins("LEFT JOIN wb_cloud_site s ON s.code = t.site_code").
		Joins(`LEFT JOIN LATERAL (
			SELECT i.request_id, i.unit_price_cents, i.amount_cents, r.request_no, r.status AS request_status
			FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN `+csActiveStatuses+`
			ORDER BY r.id DESC LIMIT 1
		) cs ON TRUE`).
		Joins(`LEFT JOIN LATERAL (
			SELECT p.unit_price_cents
			FROM cs_material_daily_price p
			WHERE p.price_date = ((`+statementBusinessTime+`) AT TIME ZONE 'Asia/Shanghai')::date
			  AND p.material_code = t.material_code
			LIMIT 1
		) pr ON TRUE`).
		Select(`t.id AS ticket_id, COALESCE(cs.request_id, 0) AS request_id, COALESCE(cs.request_no, '') AS request_no,
			COALESCE(cs.request_status, '') AS request_status,
			`+reportingPartyCode+` AS party_code, `+reportingPartyName+` AS party_name,
			t.ticket_no, t.plate, t.site_code, COALESCE(s.name, '') AS site_name, t.material_code, t.snapshot,
			to_char(((`+statementBusinessTime+`) AT TIME ZONE 'Asia/Shanghai')::date, 'YYYY-MM-DD') AS business_date,
			t.final_net_milli_tonne AS weight_milli_tonne,
			COALESCE(cs.unit_price_cents, -1) AS item_unit_price_cents,
			COALESCE(cs.amount_cents, 0) AS item_amount_cents,
			COALESCE(pr.unit_price_cents, -1) AS fallback_unit_price_cents`).
		Where("t.status = 'valid' AND t.direction = ? AND "+reportingPartyCode+" = ?", direction, party).
		Order("business_date ASC, t.id ASC").Scan(&charges).Error; err != nil {
		return CSLedger{}, err
	}
	var payments []csLedgerPaymentDB
	if err := r.db.WithContext(ctx).Table("cs_request").
		Select("id, request_no, total_count, total_weight_milli_tonne, total_amount_cents, paid_at, payment_method, voucher_file_ids").
		Where("party_code = ? AND direction = ? AND status = ?", party, direction, CSStatusPaid).
		Order("paid_at ASC, id ASC").Scan(&payments).Error; err != nil {
		return CSLedger{}, err
	}

	entries := make([]csLedgerEntry, 0, len(charges)+len(payments))
	seq := 0
	partyName := ""
	for _, charge := range charges {
		seq++
		if partyName == "" {
			partyName = charge.PartyName
		}
		var snapshot TicketSnapshot
		_ = json.Unmarshal([]byte(charge.Snapshot), &snapshot)
		materialName := strings.TrimSpace(snapshot.MaterialName)
		if materialName == "" {
			materialName = charge.MaterialCode
		}
		unitPriceCents := charge.ItemUnitPriceCents
		amountCents := charge.ItemAmountCents
		if unitPriceCents < 0 {
			unitPriceCents = charge.FallbackUnitPriceCents
			amountCents = 0
			if unitPriceCents >= 0 {
				amountCents = csAmountCents(charge.WeightMilliTonne, unitPriceCents)
			}
		}
		status := charge.RequestStatus
		if status == "" {
			status = "UNSETTLED"
		}
		remark := ""
		parts := make([]string, 0, 3)
		if strings.TrimSpace(charge.Plate) != "" {
			parts = append(parts, "车牌 "+charge.Plate)
		}
		if strings.TrimSpace(charge.SiteName) != "" {
			parts = append(parts, "厂区 "+charge.SiteName)
		} else if charge.SiteCode != "" {
			parts = append(parts, "厂区 "+charge.SiteCode)
		}
		if unitPriceCents < 0 {
			parts = append(parts, "单价待维护")
		}
		if len(parts) > 0 {
			remark = strings.Join(parts, " · ")
		}
		unitPrice := ""
		if unitPriceCents >= 0 {
			unitPrice = centsToMoney(unitPriceCents)
		}
		entries = append(entries, csLedgerEntry{
			date: charge.BusinessDate, kind: 0, seq: seq,
			row: CSLedgerRow{
				Key: fmt.Sprintf("charge-%d-%d", charge.TicketID, seq), RowType: "charge", Date: charge.BusinessDate,
				TicketNo: charge.TicketNo, Plate: charge.Plate,
				RequestID: charge.RequestID, RequestNo: charge.RequestNo,
				MaterialCode: charge.MaterialCode, MaterialName: materialName, MaterialSpec: snapshot.MaterialSpec,
				WeightMilliTonne: charge.WeightMilliTonne,
				UnitPrice:        unitPrice,
				AmountCents:      amountCents, Amount: centsToMoney(amountCents),
				Status: status, Remark: remark,
			},
		})
	}
	for _, payment := range payments {
		if payment.PaidAt == nil {
			continue
		}
		seq++
		paidDate := payment.PaidAt.In(statementZone).Format("2006-01-02")
		method := strings.TrimSpace(payment.PaymentMethod)
		if method == "" {
			method = csDefaultPaymentMethod
		}
		remark := fmt.Sprintf("支付凭证 %d 张", len(payment.VoucherFileIDs))
		if len(payment.VoucherFileIDs) == 0 {
			remark = "货款支付"
		}
		amount := -payment.TotalAmountCents
		entries = append(entries, csLedgerEntry{
			date: paidDate, kind: 1, seq: seq,
			row: CSLedgerRow{
				Key: fmt.Sprintf("payment-%d", payment.ID), RowType: "payment", Date: paidDate,
				RequestID: payment.ID, RequestNo: payment.RequestNo,
				AmountCents: amount, Amount: centsToMoney(amount),
				Status: CSStatusPaid, PaymentMethod: method, Remark: remark,
			},
		})
	}
	sort.SliceStable(entries, func(i, j int) bool {
		if entries[i].date != entries[j].date {
			return entries[i].date < entries[j].date
		}
		if entries[i].kind != entries[j].kind {
			return entries[i].kind < entries[j].kind
		}
		return entries[i].seq < entries[j].seq
	})

	out := CSLedger{
		PartyCode: party, PartyName: partyName, Direction: direction, From: from, To: to,
		Rows: make([]CSLedgerRow, 0, len(entries)),
	}
	if out.PartyName == "" {
		_ = r.db.WithContext(ctx).Table("wb_cloud_party").Select("COALESCE(name, '')").Where("code = ?", party).Scan(&out.PartyName).Error
	}
	if out.PartyName == "" {
		out.PartyName = party
	}
	var balance, paidToDate, priorBalance int64
	openingSet := false
	for _, entry := range entries {
		balanceBefore := balance
		row := entry.row
		if row.RowType == "payment" {
			paidToDate += -row.AmountCents
		}
		balance += row.AmountCents
		row.PaidToDateCents = paidToDate
		row.PaidToDate = centsToMoney(paidToDate)
		row.BalanceCents = balance
		row.Balance = centsToMoney(balance)
		if from != "" && entry.date < from {
			priorBalance = balance
			continue
		}
		if to != "" && entry.date > to {
			continue
		}
		if !openingSet {
			out.Summary.OpeningBalanceCents = balanceBefore
			openingSet = true
		}
		out.Rows = append(out.Rows, row)
		if row.RowType == "payment" {
			out.Summary.PaymentCount++
			out.Summary.PaidAmountCents += -row.AmountCents
		} else {
			out.Summary.ChargeCount++
			out.Summary.ChargeWeightMilliTonne += row.WeightMilliTonne
			out.Summary.ChargeAmountCents += row.AmountCents
			if row.UnitPrice == "" {
				out.Summary.UnpricedCount++
			}
		}
		out.Summary.ClosingBalanceCents = balance
	}
	if !openingSet {
		out.Summary.OpeningBalanceCents = priorBalance
		out.Summary.ClosingBalanceCents = priorBalance
	}
	out.Summary.ChargeAmount = centsToMoney(out.Summary.ChargeAmountCents)
	out.Summary.PaidAmount = centsToMoney(out.Summary.PaidAmountCents)
	out.Summary.OpeningBalance = centsToMoney(out.Summary.OpeningBalanceCents)
	out.Summary.ClosingBalance = centsToMoney(out.Summary.ClosingBalanceCents)
	out.Summary.Balanced = out.Summary.ClosingBalanceCents == 0
	return out, nil
}
