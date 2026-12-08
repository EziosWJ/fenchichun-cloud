package weighbridge

import "time"

const (
	distillerGrainsMaterialCode = "C-M-0006"
	distillerGrainsMaxRangeDays = 366
	distillerGrainsCutover      = 3 * time.Hour
)

// DistillerGrainsQuery is the read-only filter for the dedicated distiller
// grains (酒糟) outbound report. From and To are inclusive business dates:
// business day B runs from 03:00 on B to 03:00 on B+1.
type DistillerGrainsQuery struct {
	From           time.Time
	To             time.Time
	CustomerCode   string
	IncludeRecords bool
}

type DistillerGrainsDay struct {
	Date          string `json:"date"`
	TicketCount   int64  `json:"ticketCount"`
	NetMilliTonne int64  `json:"netMilliTonne"`
}

type DistillerGrainsRecord struct {
	TicketNo      string    `json:"ticketNo"`
	SiteCode      string    `json:"siteCode,omitempty"`
	IssuedAt      time.Time `json:"issuedAt"`
	Plate         string    `json:"plate"`
	MaterialCode  string    `json:"materialCode,omitempty"`
	MaterialName  string    `json:"materialName,omitempty"`
	Direction     string    `json:"direction,omitempty"`
	PartyCode     string    `json:"partyCode"`
	PartyName     string    `json:"partyName"`
	NetMilliTonne int64     `json:"netMilliTonne"`
}

type DistillerGrainsCustomer struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

type DistillerGrainsStats struct {
	From               string                    `json:"from"`
	To                 string                    `json:"to"`
	TotalNetMilliTonne int64                     `json:"totalNetMilliTonne"`
	TicketCount        int64                     `json:"ticketCount"`
	Days               []DistillerGrainsDay      `json:"days"`
	Records            []DistillerGrainsRecord   `json:"records"`
	Customers          []DistillerGrainsCustomer `json:"customers"`
}

// DistillerGrainsBusinessDate returns the business date of t. Business days
// start at 03:00 local time, so 00:00-02:59 belongs to the previous date.
func DistillerGrainsBusinessDate(t time.Time) time.Time {
	local := t.In(statementZone).Add(-distillerGrainsCutover)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statementZone)
}

// DistillerGrainsWindow converts an inclusive business-date window into the
// actual [start, end) timestamps it covers.
func DistillerGrainsWindow(from, to time.Time) (time.Time, time.Time) {
	start := time.Date(from.Year(), from.Month(), from.Day(), 3, 0, 0, 0, statementZone)
	next := to.AddDate(0, 0, 1)
	end := time.Date(next.Year(), next.Month(), next.Day(), 3, 0, 0, 0, statementZone)
	return start, end
}

// DistillerGrainsRange returns the inclusive business-date window for today,
// yesterday, this week, last week, this month and last month. Weeks start on
// Monday; "today" is the business date, so before 03:00 it is yesterday's
// date and every window ends on the current business day.
func DistillerGrainsRange(now time.Time, period string) (time.Time, time.Time, bool) {
	today := DistillerGrainsBusinessDate(now)
	switch period {
	case "today":
		return today, today, true
	case "yesterday":
		yesterday := today.AddDate(0, 0, -1)
		return yesterday, yesterday, true
	case "week":
		weekday := int(today.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		return today.AddDate(0, 0, 1-weekday), today, true
	case "last-week":
		weekday := int(today.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		thisMonday := today.AddDate(0, 0, 1-weekday)
		return thisMonday.AddDate(0, 0, -7), thisMonday.AddDate(0, 0, -1), true
	case "month":
		return time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, statementZone), today, true
	case "last-month":
		thisMonth := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, statementZone)
		lastMonthEnd := thisMonth.AddDate(0, 0, -1)
		return time.Date(lastMonthEnd.Year(), lastMonthEnd.Month(), 1, 0, 0, 0, 0, statementZone), lastMonthEnd, true
	default:
		return time.Time{}, time.Time{}, false
	}
}
