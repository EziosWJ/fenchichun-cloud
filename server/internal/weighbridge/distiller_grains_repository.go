package weighbridge

import (
	"context"
	"database/sql"
	"sort"
	"time"

	"gorm.io/gorm"
)

const distillerGrainsFilter = `t.status = 'valid' AND t.direction = 'outbound' AND t.material_code = '` + distillerGrainsMaterialCode + `'`

// DistillerGrainsStats returns the outbound totals grouped by day, the ticket
// records of the window (when requested) and every reporting customer that ever
// shipped distiller grains. Voided tickets are excluded by the shared filter.
func (r *Repository) DistillerGrainsStats(ctx context.Context, q DistillerGrainsQuery) (DistillerGrainsStats, error) {
	dateMode := normalizeDateMode(q.DateMode, DateModeBusiness)
	result := DistillerGrainsStats{
		From:        q.From.Format("2006-01-02"),
		To:          q.To.Format("2006-01-02"),
		DateMode:    dateMode,
		TimeZone:    statsTimeZone,
		GeneratedAt: time.Now().In(statementZone),
		Days:        []DistillerGrainsDay{},
		Records:     []DistillerGrainsRecord{},
		Customers:   []DistillerGrainsCustomer{},
	}
	filter := distillerGrainsFilter + ` AND t.issued_at >= ? AND t.issued_at < ?`
	start, end := StatsWindow(q.From, q.To, dateMode)
	args := []any{start, end}
	if q.CustomerCode != "" {
		filter += ` AND (` + scopedReportingPartyCode + `) = ?`
		args = append(args, q.CustomerCode)
	}

	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var days []struct {
			Date          time.Time
			TicketCount   int64
			NetMilliTonne int64
		}
		dayQuery := `SELECT ` + statsDateSQLExpr(dateMode) + ` AS date,
				COUNT(*) AS ticket_count,
				COALESCE(SUM(t.final_net_milli_tonne), 0) AS net_milli_tonne
			FROM wb_cloud_ticket t ` + temporaryPartyJoin + ` WHERE ` + filter + `
			GROUP BY 1 ORDER BY 1`
		if err := tx.Raw(dayQuery, args...).Scan(&days).Error; err != nil {
			return err
		}
		for _, day := range days {
			result.Days = append(result.Days, DistillerGrainsDay{
				Date:          day.Date.Format("2006-01-02"),
				TicketCount:   day.TicketCount,
				NetMilliTonne: day.NetMilliTonne,
				ByDirection: &ByDirectionSummary{
					Outbound: DirectionSummary{Count: day.TicketCount, NetMilliTonne: day.NetMilliTonne},
				},
			})
			result.TicketCount += day.TicketCount
			result.TotalNetMilliTonne += day.NetMilliTonne
			result.ByDirection.Outbound.Count += day.TicketCount
			result.ByDirection.Outbound.NetMilliTonne += day.NetMilliTonne
		}

		if q.IncludeRecords {
			var records []struct {
				TicketNo           string
				SiteCode           string
				IssuedAt           time.Time
				Plate              string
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
					Direction:          "outbound",
					PartyCode:          record.PartyCode,
					PartyName:          record.PartyName,
					ReportingPartyCode: record.ReportingPartyCode,
					ReportingPartyName: record.ReportingPartyName,
					NetMilliTonne:      record.NetMilliTonne,
				})
			}
		}

		var customers []struct {
			Code string
			Name string
		}
		customerQuery := `SELECT DISTINCT ON (` + scopedReportingPartyCode + `)
				` + scopedReportingPartyCode + ` AS code,
				` + scopedReportingPartyOptionName + ` AS name
			FROM wb_cloud_ticket t ` + temporaryPartyJoin + ` ` + reportingPartyJoin + `
			LEFT JOIN wb_cloud_site s ON s.code = t.site_code
			WHERE ` + distillerGrainsFilter + `
			ORDER BY ` + scopedReportingPartyCode + `, t.issued_at DESC, t.id DESC`
		if err := tx.Raw(customerQuery).Scan(&customers).Error; err != nil {
			return err
		}
		for _, customer := range customers {
			result.Customers = append(result.Customers, DistillerGrainsCustomer{Code: customer.Code, Name: customer.Name})
		}
		sort.Slice(result.Customers, func(i, j int) bool {
			if result.Customers[i].Name != result.Customers[j].Name {
				return result.Customers[i].Name < result.Customers[j].Name
			}
			return result.Customers[i].Code < result.Customers[j].Code
		})
		return nil
	}, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return DistillerGrainsStats{}, err
	}
	return result, nil
}
