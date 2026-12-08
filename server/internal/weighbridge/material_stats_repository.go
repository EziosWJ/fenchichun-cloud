package weighbridge

import (
	"context"
	"strings"
	"time"
)

// MaterialStats returns the valid ticket totals grouped by business day, the
// ticket records of the window (when requested) and every counterparty that
// ever shipped the filtered materials.
func (r *Repository) MaterialStats(ctx context.Context, q MaterialStatsQuery) (MaterialStats, error) {
	result := MaterialStats{
		From:    q.From.Format("2006-01-02"),
		To:      q.To.Format("2006-01-02"),
		Days:    []DistillerGrainsDay{},
		Records: []DistillerGrainsRecord{},
		Parties: []MaterialStatsParty{},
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
		filters = append(filters, "t.party_code = ?")
		args = append(args, q.PartyCode)
	}
	start, end := DistillerGrainsWindow(q.From, q.To)
	filters = append(filters, "t.issued_at >= ?", "t.issued_at < ?")
	args = append(args, start, end)
	filter := strings.Join(filters, " AND ")

	var days []struct {
		Date          time.Time
		TicketCount   int64
		NetMilliTonne int64
	}
	dayQuery := `SELECT (t.issued_at AT TIME ZONE 'Asia/Shanghai' - interval '3 hours')::date AS date,
			COUNT(*) AS ticket_count,
			COALESCE(SUM(t.final_net_milli_tonne), 0) AS net_milli_tonne
		FROM wb_cloud_ticket t WHERE ` + filter + `
		GROUP BY 1 ORDER BY 1`
	if err := r.db.WithContext(ctx).Raw(dayQuery, args...).Scan(&days).Error; err != nil {
		return result, err
	}
	for _, day := range days {
		result.Days = append(result.Days, DistillerGrainsDay{
			Date:          day.Date.Format("2006-01-02"),
			TicketCount:   day.TicketCount,
			NetMilliTonne: day.NetMilliTonne,
		})
		result.TicketCount += day.TicketCount
		result.TotalNetMilliTonne += day.NetMilliTonne
	}

	if q.IncludeRecords {
		var records []struct {
			TicketNo      string
			SiteCode      string
			IssuedAt      time.Time
			Plate         string
			MaterialCode  string
			MaterialName  string
			Direction     string
			PartyCode     string
			PartyName     string
			NetMilliTonne int64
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
				t.final_net_milli_tonne AS net_milli_tonne
			FROM wb_cloud_ticket t WHERE ` + filter + `
			ORDER BY t.issued_at, t.ticket_no`
		if err := r.db.WithContext(ctx).Raw(recordQuery, args...).Scan(&records).Error; err != nil {
			return result, err
		}
		for _, record := range records {
			result.Records = append(result.Records, DistillerGrainsRecord{
				TicketNo:      record.TicketNo,
				SiteCode:      record.SiteCode,
				IssuedAt:      record.IssuedAt,
				Plate:         record.Plate,
				MaterialCode:  record.MaterialCode,
				MaterialName:  record.MaterialName,
				Direction:     record.Direction,
				PartyCode:     record.PartyCode,
				PartyName:     record.PartyName,
				NetMilliTonne: record.NetMilliTonne,
			})
		}
	}

	var parties []struct {
		Code string
		Name string
	}
	partyQuery := `SELECT DISTINCT t.party_code AS code,
			COALESCE(t.party_name, '') AS name
		FROM wb_cloud_ticket t WHERE ` + strings.Join(baseFilters, " AND ") + `
		ORDER BY name, code`
	if err := r.db.WithContext(ctx).Raw(partyQuery, baseArgs...).Scan(&parties).Error; err != nil {
		return result, err
	}
	for _, party := range parties {
		result.Parties = append(result.Parties, MaterialStatsParty{Code: party.Code, Name: party.Name})
	}
	return result, nil
}
