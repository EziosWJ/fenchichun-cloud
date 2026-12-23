package weighbridge

import (
	"context"
)

// StatementParties returns one row per site and counterparty for the selected
// direction. Tickets are aggregated from their snapshots so the cloud table
// stays the single source of truth.
func (r *Repository) StatementParties(ctx context.Context, q StatementQuery) (StatementPartyPage, error) {
	if err := validateStatementQuery(q, false); err != nil {
		return StatementPartyPage{}, err
	}
	parties, summary, err := r.statementPartiesAll(ctx, q)
	if err != nil {
		return StatementPartyPage{}, err
	}
	freshness, err := r.statementFreshness(ctx, q)
	if err != nil {
		return StatementPartyPage{}, err
	}
	page := StatementPartyPage{
		Records: pageStatementParties(parties, q.Page, q.PageSize),
		Total:   int64(len(parties)), Page: q.Page, PageSize: q.PageSize, Summary: summary, Freshness: freshness,
	}
	if page.Records == nil {
		page.Records = []StatementParty{}
	}
	return page, nil
}

func (r *Repository) StatementPartiesAll(ctx context.Context, q StatementQuery) ([]StatementParty, StatementPageSummary, error) {
	if err := validateStatementQuery(q, false); err != nil {
		return nil, StatementPageSummary{}, err
	}
	return r.statementPartiesAll(ctx, q)
}

func (r *Repository) statementPartiesAll(ctx context.Context, q StatementQuery) ([]StatementParty, StatementPageSummary, error) {
	tickets, err := r.statementTickets(ctx, q)
	if err != nil {
		return nil, StatementPageSummary{}, err
	}
	parties, summary := aggregateStatementParties(tickets, q.PartyKeyword)
	sortStatementParties(parties, q.SortBy, q.SortOrder)
	return parties, summary, nil
}

func (r *Repository) StatementDetail(ctx context.Context, q StatementQuery) (StatementDetail, error) {
	if err := validateStatementQuery(q, true); err != nil {
		return StatementDetail{}, err
	}
	tickets, err := r.statementTickets(ctx, q)
	if err != nil {
		return StatementDetail{}, err
	}
	return r.statementDetail(ctx, q, tickets), nil
}

func (r *Repository) statementDetail(ctx context.Context, q StatementQuery, tickets []statementTicket) StatementDetail {
	detail := aggregateStatementDetail(q, tickets)
	if detail.SiteName == "" {
		detail.SiteName = r.statementSiteName(ctx, q.SiteCode)
	}
	if detail.PartyName == "" {
		detail.PartyName = r.statementPartyName(ctx, q.PartyCode)
	}
	return detail
}

func (r *Repository) StatementTickets(ctx context.Context, q StatementQuery) ([]StatementTicket, error) {
	if err := validateStatementQuery(q, true); err != nil {
		return nil, err
	}
	tickets, err := r.statementTickets(ctx, q)
	if err != nil {
		return nil, err
	}
	return statementTicketViews(tickets), nil
}

func (r *Repository) StatementExport(ctx context.Context, q StatementQuery) (StatementDetail, []StatementTicket, error) {
	if err := validateStatementQuery(q, true); err != nil {
		return StatementDetail{}, nil, err
	}
	tickets, err := r.statementTickets(ctx, q)
	if err != nil {
		return StatementDetail{}, nil, err
	}
	return r.statementDetail(ctx, q, tickets), statementTicketViews(tickets), nil
}

func statementTicketViews(tickets []statementTicket) []StatementTicket {
	rows := make([]StatementTicket, 0, len(tickets))
	for _, ticket := range tickets {
		rows = append(rows, StatementTicket{
			SiteCode: ticket.siteCode, SiteName: ticket.siteName,
			PartyCode: ticket.partyCode, PartyName: ticket.partyName,
			TicketNo: ticket.ticketNo, Plate: ticket.plate,
			MaterialCode: ticket.materialCode, MaterialName: ticket.materialName, MaterialSpec: ticket.materialSpec,
			Direction: ticket.direction, Status: ticket.status, IssuedAt: ticket.issuedAt, BusinessAt: ticket.accountingTime(),
			EntryType: ticket.entryType, SecondWeighedAt: ticket.secondWeighedAt,
			GrossMilliTonne: ticket.gross, TareMilliTonne: ticket.tare,
			NetAdjustmentMilliTonne: ticket.adjustment, NetMilliTonne: ticket.net,
			Settled: ticket.settled, SettledRequestID: ticket.settledRequestID,
			SettledRequestNo: ticket.settledRequestNo, SettledAmountCents: ticket.settledAmountCents,
			UnsettledAmountCents: ticket.unsettledAmountCents,
		})
	}
	return rows
}

func (r *Repository) statementTickets(ctx context.Context, q StatementQuery) ([]statementTicket, error) {
	rows, err := r.statementRows(ctx, q)
	if err != nil {
		return nil, err
	}
	tickets := make([]statementTicket, 0, len(rows))
	for _, row := range rows {
		ticket, err := parseStatementTicket(row)
		if err != nil {
			return nil, err
		}
		tickets = append(tickets, ticket)
	}
	return tickets, nil
}

// The accounting date of a manual supplement is its actual second weighing.
const statementBusinessTime = "CASE WHEN t.snapshot::jsonb ->> 'entryType' = 'manual_supplement' THEN (t.snapshot::jsonb ->> 'secondWeighedAt')::timestamptz ELSE t.issued_at END"

func (r *Repository) statementRows(ctx context.Context, q StatementQuery) ([]statementRow, error) {
	settledSelect := `, EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + `) AS settled,
		(SELECT r.id FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + ` ORDER BY r.id DESC LIMIT 1) AS settled_request_id,
		COALESCE((SELECT r.request_no FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + ` ORDER BY r.id DESC LIMIT 1), '') AS settled_request_no,
		COALESCE((SELECT i.amount_cents FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
			WHERE i.ticket_id = t.id AND r.status IN ` + csActiveStatuses + ` ORDER BY r.id DESC LIMIT 1), 0) AS settled_amount_cents,
		COALESCE((SELECT p.unit_price_cents FROM cs_material_daily_price p
			WHERE p.price_date = ((` + statementBusinessTime + `) AT TIME ZONE 'Asia/Shanghai')::date
			  AND p.material_code = t.material_code LIMIT 1), -1) AS daily_price_cents`
	query := r.db.WithContext(ctx).
		Table("wb_cloud_ticket t").Joins(temporaryPartyJoin).Joins(reportingPartyJoin).
		Joins("LEFT JOIN wb_cloud_site s ON s.code = t.site_code").
		Select("t.site_code, COALESCE(s.name, '') AS site_name, t.party_code, "+reportingPartyCode+" AS reporting_party_code, COALESCE(p.name, '') AS reporting_party_name, t.material_code, t.direction, t.issued_at, "+statementBusinessTime+" AS business_at, t.final_net_milli_tonne, t.snapshot"+settledSelect).
		Where("t.status = ?", "valid")
	if q.SiteCode != "" {
		query = query.Where("t.site_code = ?", q.SiteCode)
	}
	if q.Direction != "" {
		query = query.Where("t.direction = ?", q.Direction)
	}
	if q.PartyCode != "" {
		query = query.Where(reportingPartyCode+" = ?", q.PartyCode)
	}
	if q.MaterialCode != "" {
		query = query.Where("t.material_code = ?", q.MaterialCode)
	}
	if q.TicketKeyword != "" {
		term := "%" + q.TicketKeyword + "%"
		query = query.Where("(t.ticket_no LIKE ? OR t.plate LIKE ?)", term, term)
	}
	if q.Adjusted != nil {
		query = query.Where("t.adjusted = ?", *q.Adjusted)
	}
	if q.From != nil {
		query = query.Where(statementBusinessTime+" >= ?", *q.From)
	}
	if q.Until != nil {
		query = query.Where(statementBusinessTime+" < ?", *q.Until)
	}
	var rows []statementRow
	if err := query.Order(statementBusinessTime + " ASC, t.id ASC").Scan(&rows).Error; err != nil {
		return nil, err
	}
	return rows, nil
}

func (r *Repository) statementFreshness(ctx context.Context, q StatementQuery) (StatementFreshness, error) {
	query := r.db.WithContext(ctx).
		Table("wb_cloud_ticket t").Joins(temporaryPartyJoin).Joins(reportingPartyJoin).
		Select("MIN("+statementBusinessTime+") AS history_start, MAX("+statementBusinessTime+") AS data_through, MAX(t.latest_received_at) AS last_received_at").
		Where("t.status = ?", "valid")
	if q.SiteCode != "" {
		query = query.Where("t.site_code = ?", q.SiteCode)
	}
	if q.Direction != "" {
		query = query.Where("t.direction = ?", q.Direction)
	}
	if q.MaterialCode != "" {
		query = query.Where("t.material_code = ?", q.MaterialCode)
	}
	if q.TicketKeyword != "" {
		term := "%" + q.TicketKeyword + "%"
		query = query.Where("(t.ticket_no LIKE ? OR t.plate LIKE ?)", term, term)
	}
	if q.Adjusted != nil {
		query = query.Where("t.adjusted = ?", *q.Adjusted)
	}
	if q.PartyCode != "" {
		query = query.Where(reportingPartyCode+" = ?", q.PartyCode)
	}
	if q.PartyKeyword != "" {
		term := "%" + q.PartyKeyword + "%"
		query = query.Where("("+reportingPartyName+" ILIKE ? OR "+reportingPartyCode+" ILIKE ?)", term, term)
	}
	if q.From != nil {
		query = query.Where(statementBusinessTime+" >= ?", *q.From)
	}
	if q.Until != nil {
		query = query.Where(statementBusinessTime+" < ?", *q.Until)
	}
	var freshness StatementFreshness
	if err := query.Scan(&freshness).Error; err != nil {
		return StatementFreshness{}, err
	}
	return freshness, nil
}

func (r *Repository) statementSiteName(ctx context.Context, siteCode string) string {
	var name string
	_ = r.db.WithContext(ctx).Table("wb_cloud_site").Where("code = ?", siteCode).Pluck("name", &name).Error
	return name
}

func (r *Repository) statementPartyName(ctx context.Context, partyCode string) string {
	var name string
	_ = r.db.WithContext(ctx).Table("wb_cloud_party").Where("code = ?", partyCode).Pluck("name", &name).Error
	return name
}

func validateStatementQuery(q StatementQuery, detail bool) error {
	if q.Direction != "inbound" && q.Direction != "outbound" {
		return ErrInvalid
	}
	if detail && (q.SiteCode == "" || q.PartyCode == "") {
		return ErrInvalid
	}
	if q.From != nil && q.Until != nil && !q.From.Before(*q.Until) {
		return ErrInvalid
	}
	return nil
}
