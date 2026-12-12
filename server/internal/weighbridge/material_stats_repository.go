package weighbridge

import (
	"context"
	"database/sql"
	"sort"
	"strings"
	"time"

	"gorm.io/gorm"
)

// MaterialStats returns the valid ticket totals grouped by the requested
// dateMode (calendar or business), the ticket records of the window (when
// requested) and every reporting counterparty that ever shipped the filtered materials.
func (r *Repository) MaterialStats(ctx context.Context, q MaterialStatsQuery) (MaterialStats, error) {
	dateMode := normalizeDateMode(q.DateMode, DateModeBusiness)
	result := MaterialStats{
		From:        q.From.Format("2006-01-02"),
		To:          q.To.Format("2006-01-02"),
		DateMode:    dateMode,
		TimeZone:    statsTimeZone,
		GeneratedAt: time.Now().In(statementZone),
		Days:        []DistillerGrainsDay{},
		Records:     []DistillerGrainsRecord{},
		Parties:     []MaterialStatsParty{},
	}

	baseFilters := []string{"t.status = 'valid'"}
	baseArgs := []any{}
	if q.Direction != "" {
		baseFilters = append(baseFilters, "t.direction = ?")
		baseArgs = append(baseArgs, q.Direction)
	}
	if len(q.MaterialCodes) > 0 {
		baseFilters = append(baseFilters, "t.material_code IN ?")
		baseArgs = append(baseArgs, q.MaterialCodes)
	}
	if len(q.ExcludeMaterialCodes) > 0 {
		baseFilters = append(baseFilters, "t.material_code NOT IN ?")
		baseArgs = append(baseArgs, q.ExcludeMaterialCodes)
	}

	filters := append([]string{}, baseFilters...)
	args := append([]any{}, baseArgs...)
	if q.PartyCode != "" {
		filters = append(filters, "("+scopedReportingPartyCode+") = ?")
		args = append(args, q.PartyCode)
	}
	start, end := StatsWindow(q.From, q.To, dateMode)
	filters = append(filters, "t.issued_at >= ?", "t.issued_at < ?")
	args = append(args, start, end)
	filter := strings.Join(filters, " AND ")

	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var days []struct {
			Date                time.Time
			TicketCount         int64
			NetMilliTonne       int64
			InboundCount        int64
			InboundNetMilliTonne int64
			OutboundCount       int64
			OutboundNetMilliTonne int64
		}
		dayQuery := `SELECT ` + statsDateSQLExpr(dateMode) + ` AS date,
				COUNT(*) AS ticket_count,
				COALESCE(SUM(t.final_net_milli_tonne), 0) AS net_milli_tonne,
				COUNT(*) FILTER (WHERE t.direction = 'inbound') AS inbound_count,
				COALESCE(SUM(t.final_net_milli_tonne) FILTER (WHERE t.direction = 'inbound'), 0) AS inbound_net_milli_tonne,
				COUNT(*) FILTER (WHERE t.direction = 'outbound') AS outbound_count,
				COALESCE(SUM(t.final_net_milli_tonne) FILTER (WHERE t.direction = 'outbound'), 0) AS outbound_net_milli_tonne
			FROM wb_cloud_ticket t ` + temporaryPartyJoin + ` WHERE ` + filter + `
			GROUP BY 1 ORDER BY 1`
		if err := tx.Raw(dayQuery, args...).Scan(&days).Error; err != nil {
			return err
		}
		for _, day := range days {
			byDir := &ByDirectionSummary{
				Inbound:  DirectionSummary{Count: day.InboundCount, NetMilliTonne: day.InboundNetMilliTonne},
				Outbound: DirectionSummary{Count: day.OutboundCount, NetMilliTonne: day.OutboundNetMilliTonne},
			}
			result.Days = append(result.Days, DistillerGrainsDay{
				Date:          day.Date.Format("2006-01-02"),
				TicketCount:   day.TicketCount,
				NetMilliTonne: day.NetMilliTonne,
				ByDirection:   byDir,
			})
			result.TicketCount += day.TicketCount
			result.TotalNetMilliTonne += day.NetMilliTonne
			result.ByDirection.Inbound.Count += day.InboundCount
			result.ByDirection.Inbound.NetMilliTonne += day.InboundNetMilliTonne
			result.ByDirection.Outbound.Count += day.OutboundCount
			result.ByDirection.Outbound.NetMilliTonne += day.OutboundNetMilliTonne
		}

		if q.IncludeRecords {
			var records []struct {
				TicketNo           string
				SiteCode           string
				IssuedAt           time.Time
				Plate              string
				MaterialCode       string
				MaterialName       string
				Direction          string
				PartyCode          string
				PartyName          string
				ReportingPartyCode string
				ReportingPartyName string
				NetMilliTonne      int64
			}
			recordQuery := `SELECT t.ticket_no,
					t.issued_site_code AS site_code,
					t.issued_at,
					t.plate,
					t.material_code,
					COALESCE(NULLIF(t.material_name, ''), t.material_code) AS material_name,
					t.direction,
					t.party_code,
					COALESCE(t.party_name, '') AS party_name,
					` + scopedReportingPartyCode + ` AS reporting_party_code,
					COALESCE(` + reportingPartyName + `, '') AS reporting_party_name,
					t.final_net_milli_tonne AS net_milli_tonne
				FROM wb_cloud_ticket t ` + temporaryPartyJoin + ` ` + reportingPartyJoin + ` WHERE ` + filter + `
				ORDER BY t.issued_at ASC, t.issued_site_code ASC, t.ticket_no ASC`
			if err := tx.Raw(recordQuery, args...).Scan(&records).Error; err != nil {
				return err
			}
			for _, record := range records {
				result.Records = append(result.Records, DistillerGrainsRecord{
					TicketNo:           record.TicketNo,
					SiteCode:           record.SiteCode,
					IssuedAt:           record.IssuedAt.In(statementZone),
					ReportDate:         StatsDateOf(record.IssuedAt, dateMode).Format("2006-01-02"),
					Plate:              record.Plate,
					MaterialCode:       record.MaterialCode,
					MaterialName:       record.MaterialName,
					Direction:          record.Direction,
					PartyCode:          record.PartyCode,
					PartyName:          record.PartyName,
					ReportingPartyCode: record.ReportingPartyCode,
					ReportingPartyName: record.ReportingPartyName,
					NetMilliTonne:      record.NetMilliTonne,
				})
			}
		}

		var parties []struct {
			Code string
			Name string
		}
		partyQuery := `SELECT DISTINCT ON (` + scopedReportingPartyCode + `)
				` + scopedReportingPartyCode + ` AS code,
				` + scopedReportingPartyOptionName + ` AS name
			FROM wb_cloud_ticket t ` + temporaryPartyJoin + ` ` + reportingPartyJoin + `
			LEFT JOIN wb_cloud_site s ON s.code = t.site_code
			WHERE ` + strings.Join(baseFilters, " AND ") + `
			ORDER BY ` + scopedReportingPartyCode + `, t.issued_at DESC, t.id DESC`
		if err := tx.Raw(partyQuery, baseArgs...).Scan(&parties).Error; err != nil {
			return err
		}
		for _, party := range parties {
			result.Parties = append(result.Parties, MaterialStatsParty{Code: party.Code, Name: party.Name})
		}
		sort.Slice(result.Parties, func(i, j int) bool {
			if result.Parties[i].Name != result.Parties[j].Name {
				return result.Parties[i].Name < result.Parties[j].Name
			}
			return result.Parties[i].Code < result.Parties[j].Code
		})
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return MaterialStats{}, err
	}
	return result, nil
}
