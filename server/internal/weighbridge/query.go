package weighbridge

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
)

type TicketQuery struct {
	Page                int
	PageSize            int
	BusinessDate        bool
	IncludeDailySummary bool
	EntryType           string
	SiteCode            string
	Direction           string
	Status              string
	Keyword             string
	MaterialCode        string
	PartyCode           string
	Adjusted            *bool
	From                *time.Time
	Until               *time.Time
}
type TicketSummary struct {
	ValidCount int64            `json:"validCount"`
	VoidCount  int64            `json:"voidCount"`
	Inbound    DirectionSummary `json:"inbound"`
	Outbound   DirectionSummary `json:"outbound"`
}
type TicketDaySummary struct {
	Date       string           `json:"date"`
	ValidCount int64            `json:"validCount"`
	VoidCount  int64            `json:"voidCount"`
	Inbound    DirectionSummary `json:"inbound"`
	Outbound   DirectionSummary `json:"outbound"`
}
type TicketResult struct {
	SiteCode         string         `json:"siteCode"`
	Status           string         `json:"status"`
	Ticket           TicketSnapshot `json:"ticket"`
	VoidReason       *string        `json:"voidReason"`
	VoidedBy         *string        `json:"voidedBy"`
	VoidedAt         *time.Time     `json:"voidedAt"`
	Settled          bool           `json:"settled"`
	SettledRequestID *int64         `json:"settledRequestId,omitempty"`
	SettledRequestNo string         `json:"settledRequestNo,omitempty"`
}
type TicketPage struct {
	Records  []TicketResult     `json:"records"`
	Total    int64              `json:"total"`
	Page     int                `json:"page"`
	PageSize int                `json:"pageSize"`
	Summary  *TicketSummary     `json:"summary,omitempty"`
	Days     []TicketDaySummary `json:"days,omitempty"`
}
type DirectionTotal struct {
	Direction     string `json:"direction"`
	MaterialCode  string `json:"materialCode"`
	PartyCode     string `json:"partyCode"`
	Count         int64  `json:"count"`
	NetMilliTonne int64  `json:"netMilliTonne"`
}
type ticketRow struct {
	SiteCode                string
	Status                  string
	Snapshot                string
	VoidReason              *string
	VoidedBy                *string
	VoidedAt                *time.Time
	TicketNo                string
	Plate                   string
	Direction               string
	MaterialCode            string
	MaterialName            *string
	MaterialSpec            *string
	PartyCode               string
	PartyName               *string
	IssuedAt                time.Time
	FinalGrossMilliTonne    *int64
	FinalTareMilliTonne     *int64
	FinalNetMilliTonne      int64
	NetAdjustmentMilliTonne *int64
	FirstConfirmedAt        *time.Time
	SecondConfirmedAt       *time.Time
	Driver                  *string
	DriverPhone             *string
	IssuerName              *string
	Settled                 bool
	SettledRequestID        *int64
	SettledRequestNo        string
}

func applyTicketFilter(tx *gorm.DB, q TicketQuery) *gorm.DB {
	if q.SiteCode != "" {
		tx = tx.Where("t.site_code = ?", q.SiteCode)
	}
	if q.EntryType != "" {
		tx = tx.Where("t.snapshot::jsonb ->> 'entryType' = ?", q.EntryType)
	}
	if q.Direction != "" {
		tx = tx.Where("t.direction = ?", q.Direction)
	}
	if q.Status != "" {
		tx = tx.Where("t.status = ?", q.Status)
	}
	if q.MaterialCode != "" {
		tx = tx.Where("t.material_code = ?", q.MaterialCode)
	}
	if q.PartyCode != "" {
		tx = tx.Where(reportingPartyCode+" = ?", q.PartyCode)
	}
	if q.Adjusted != nil {
		tx = tx.Where("t.adjusted = ?", *q.Adjusted)
	}
	if q.Keyword != "" {
		term := "%" + q.Keyword + "%"
		tx = tx.Where("t.ticket_no LIKE ? OR t.plate LIKE ?", term, term)
	}
	dateField := "t.issued_at"
	if q.BusinessDate {
		dateField = statementBusinessTime
	}
	if q.From != nil {
		tx = tx.Where(dateField+" >= ?", *q.From)
	}
	if q.Until != nil {
		tx = tx.Where(dateField+" < ?", *q.Until)
	}
	return tx
}

const ticketRowSelect = `t.issued_site_code AS site_code, t.status, t.snapshot, t.void_reason, t.voided_by, t.voided_at,
	t.ticket_no, t.plate, t.direction, t.material_code, t.material_name, t.material_spec,
	t.party_code, t.party_name, t.issued_at,
	t.final_gross_milli_tonne, t.final_tare_milli_tonne, t.final_net_milli_tonne, t.net_adjustment_milli_tonne,
	t.first_confirmed_at, t.second_confirmed_at, t.driver, t.driver_phone, t.issuer_name,
	EXISTS (SELECT 1 FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
		WHERE i.ticket_id = t.id AND r.status IN ('PENDING','REJECTED','APPROVED','PAID')) AS settled,
	(SELECT r.id FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
		WHERE i.ticket_id = t.id AND r.status IN ('PENDING','REJECTED','APPROVED','PAID') ORDER BY r.id DESC LIMIT 1) AS settled_request_id,
	COALESCE((SELECT r.request_no FROM cs_request_item i JOIN cs_request r ON r.id = i.request_id
		WHERE i.ticket_id = t.id AND r.status IN ('PENDING','REJECTED','APPROVED','PAID') ORDER BY r.id DESC LIMIT 1), '') AS settled_request_no`

func (r *Repository) TicketPage(ctx context.Context, q TicketQuery) (TicketPage, error) {
	if (q.EntryType != "" && q.EntryType != "manual_supplement" && q.EntryType != "mobile_direct" && q.EntryType != "mobile_scan") || q.Page < 1 || q.PageSize < 1 || q.PageSize > 100 || (q.Direction != "" && q.Direction != "inbound" && q.Direction != "outbound") || (q.Status != "" && q.Status != "valid" && q.Status != "void") {
		return TicketPage{}, ErrInvalid
	}
	page := TicketPage{Records: []TicketResult{}, Page: q.Page, PageSize: q.PageSize}
	var rows []ticketRow
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		base := tx.Table("wb_cloud_ticket t")
		if q.PartyCode != "" {
			base = base.Joins(temporaryPartyJoin)
		}
		base = applyTicketFilter(base, q)
		if err := base.Session(&gorm.Session{}).Count(&page.Total).Error; err != nil {
			return err
		}
		if q.IncludeDailySummary {
			dateExpr := "(t.issued_at AT TIME ZONE 'Asia/Shanghai')::date"
			if q.BusinessDate {
				dateExpr = "((" + statementBusinessTime + ") AT TIME ZONE 'Asia/Shanghai')::date"
			}
			var dayRows []struct {
				Date                  time.Time
				ValidCount            int64
				VoidCount             int64
				InboundCount          int64
				InboundNetMilliTonne  int64
				OutboundCount         int64
				OutboundNetMilliTonne int64
			}
			err := base.Session(&gorm.Session{}).Select(dateExpr + ` AS date,
				COUNT(*) FILTER (WHERE t.status = 'valid') AS valid_count,
				COUNT(*) FILTER (WHERE t.status = 'void') AS void_count,
				COUNT(*) FILTER (WHERE t.status = 'valid' AND t.direction = 'inbound') AS inbound_count,
				COALESCE(SUM(t.final_net_milli_tonne) FILTER (WHERE t.status = 'valid' AND t.direction = 'inbound'), 0) AS inbound_net_milli_tonne,
				COUNT(*) FILTER (WHERE t.status = 'valid' AND t.direction = 'outbound') AS outbound_count,
				COALESCE(SUM(t.final_net_milli_tonne) FILTER (WHERE t.status = 'valid' AND t.direction = 'outbound'), 0) AS outbound_net_milli_tonne`).
				Group(dateExpr).Order(dateExpr + " DESC").Scan(&dayRows).Error
			if err != nil {
				return err
			}
			summary := &TicketSummary{}
			days := make([]TicketDaySummary, 0, len(dayRows))
			for _, row := range dayRows {
				day := TicketDaySummary{
					Date:       row.Date.Format("2006-01-02"),
					ValidCount: row.ValidCount,
					VoidCount:  row.VoidCount,
					Inbound:    DirectionSummary{Count: row.InboundCount, NetMilliTonne: row.InboundNetMilliTonne},
					Outbound:   DirectionSummary{Count: row.OutboundCount, NetMilliTonne: row.OutboundNetMilliTonne},
				}
				days = append(days, day)
				summary.ValidCount += day.ValidCount
				summary.VoidCount += day.VoidCount
				summary.Inbound.Count += day.Inbound.Count
				summary.Inbound.NetMilliTonne += day.Inbound.NetMilliTonne
				summary.Outbound.Count += day.Outbound.Count
				summary.Outbound.NetMilliTonne += day.Outbound.NetMilliTonne
			}
			page.Summary = summary
			page.Days = days
		}
		return base.Session(&gorm.Session{}).Select(ticketRowSelect).
			Order("t.issued_at DESC, t.id DESC").Limit(q.PageSize).Offset((q.Page - 1) * q.PageSize).Scan(&rows).Error
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return TicketPage{}, err
	}
	for _, row := range rows {
		var t TicketSnapshot
		if strings.TrimSpace(row.Snapshot) != "" {
			if err := json.Unmarshal([]byte(row.Snapshot), &t); err != nil {
				return TicketPage{}, err
			}
		}
		fillTicketSnapshotFallback(&t, row)
		page.Records = append(page.Records, TicketResult{
			SiteCode: row.SiteCode, Status: row.Status, Ticket: t, VoidReason: row.VoidReason, VoidedBy: row.VoidedBy, VoidedAt: row.VoidedAt,
			Settled: row.Settled, SettledRequestID: row.SettledRequestID, SettledRequestNo: row.SettledRequestNo,
		})
	}
	return page, nil
}

func (r *Repository) TicketByNo(ctx context.Context, siteCode, ticketNo string) (TicketResult, error) {
	var row ticketRow
	err := r.db.WithContext(ctx).Table("wb_cloud_ticket t").
		Select(ticketRowSelect).
		Where("t.issued_site_code = ? AND t.ticket_no = ?", siteCode, ticketNo).
		Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return TicketResult{}, ErrTicketNotFound
	}
	if err != nil {
		return TicketResult{}, err
	}
	var snapshot TicketSnapshot
	if strings.TrimSpace(row.Snapshot) != "" {
		if err := json.Unmarshal([]byte(row.Snapshot), &snapshot); err != nil {
			return TicketResult{}, err
		}
	}
	fillTicketSnapshotFallback(&snapshot, row)
	return TicketResult{
		SiteCode:   row.SiteCode,
		Status:     row.Status,
		Ticket:     snapshot,
		VoidReason: row.VoidReason,
		VoidedBy:   row.VoidedBy,
		VoidedAt:   row.VoidedAt,
		Settled:    row.Settled, SettledRequestID: row.SettledRequestID, SettledRequestNo: row.SettledRequestNo,
	}, nil
}

func formatMilliTonneStr(v int64) string {
	sign := ""
	if v < 0 {
		sign = "-"
		v = -v
	}
	return fmt.Sprintf("%s%d.%03d", sign, v/1000, v%1000)
}

func fillTicketSnapshotFallback(t *TicketSnapshot, row ticketRow) {
	if t.TicketNo == "" {
		t.TicketNo = row.TicketNo
	}
	if t.Plate == "" {
		t.Plate = row.Plate
	}
	if t.Direction == "" {
		t.Direction = row.Direction
	}
	if t.MaterialCode == "" {
		t.MaterialCode = row.MaterialCode
	}
	if t.MaterialName == "" && row.MaterialName != nil {
		t.MaterialName = *row.MaterialName
	}
	if t.MaterialSpec == "" && row.MaterialSpec != nil {
		t.MaterialSpec = *row.MaterialSpec
	}
	if t.PartyCode == "" {
		t.PartyCode = row.PartyCode
	}
	if t.PartyName == "" && row.PartyName != nil {
		t.PartyName = *row.PartyName
	}
	if t.IssuedAt.IsZero() && !row.IssuedAt.IsZero() {
		t.IssuedAt = row.IssuedAt
	}
	if t.FirstConfirmedAt.IsZero() && row.FirstConfirmedAt != nil {
		t.FirstConfirmedAt = *row.FirstConfirmedAt
	}
	if t.SecondConfirmedAt.IsZero() && row.SecondConfirmedAt != nil {
		t.SecondConfirmedAt = *row.SecondConfirmedAt
	}
	if t.FinalGross == "" && row.FinalGrossMilliTonne != nil {
		t.FinalGross = formatMilliTonneStr(*row.FinalGrossMilliTonne)
	}
	if t.FinalTare == "" && row.FinalTareMilliTonne != nil {
		t.FinalTare = formatMilliTonneStr(*row.FinalTareMilliTonne)
	}
	if t.FinalNet == "" {
		t.FinalNet = formatMilliTonneStr(row.FinalNetMilliTonne)
	}
	if t.NetAdjustment == "" && row.NetAdjustmentMilliTonne != nil {
		t.NetAdjustment = formatMilliTonneStr(*row.NetAdjustmentMilliTonne)
	}
	if t.Driver == "" && row.Driver != nil {
		t.Driver = *row.Driver
	}
	if t.DriverPhone == "" && row.DriverPhone != nil {
		t.DriverPhone = *row.DriverPhone
	}
	if t.IssuerName == "" && row.IssuerName != nil {
		t.IssuerName = *row.IssuerName
	}
}
func (r *Repository) TicketTotals(ctx context.Context, q TicketQuery) ([]DirectionTotal, error) {
	q.Status = "valid"
	totals := []DirectionTotal{}
	base := applyTicketFilter(r.db.WithContext(ctx).Table("wb_cloud_ticket t").Joins(temporaryPartyJoin), q)
	err := base.Select("t.direction, t.material_code, " + reportingPartyCode + " AS party_code, COUNT(*) AS count, COALESCE(SUM(t.final_net_milli_tonne), 0) AS net_milli_tonne").Group("t.direction, t.material_code, " + reportingPartyCode).Order("t.direction, t.material_code, party_code").Scan(&totals).Error
	return totals, err
}
