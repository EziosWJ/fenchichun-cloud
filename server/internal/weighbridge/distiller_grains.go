package weighbridge

import "time"

const (
	distillerGrainsMaterialCode = "C-M-0006"
	distillerGrainsMaxRangeDays = 366
	distillerGrainsCutover      = 3 * time.Hour
)

// DistillerGrainsQuery is the read-only filter for the dedicated distiller
// grains (酒糟) outbound report.
type DistillerGrainsQuery struct {
	From           time.Time
	To             time.Time
	DateMode       string
	CustomerCode   string
	IncludeRecords bool
}

type DistillerGrainsDay struct {
	Date          string              `json:"date"`
	TicketCount   int64               `json:"ticketCount"`
	NetMilliTonne int64               `json:"netMilliTonne"`
	ByDirection   *ByDirectionSummary `json:"byDirection,omitempty"`
}

type DistillerGrainsRecord struct {
	TicketNo           string    `json:"ticketNo"`
	SiteCode           string    `json:"siteCode,omitempty"`
	IssuedAt           time.Time `json:"issuedAt"`
	ReportDate         string    `json:"reportDate,omitempty"`
	Plate              string    `json:"plate"`
	MaterialCode       string    `json:"materialCode,omitempty"`
	MaterialName       string    `json:"materialName,omitempty"`
	Direction          string    `json:"direction,omitempty"`
	PartyCode          string    `json:"partyCode"`
	PartyName          string    `json:"partyName"`
	ReportingPartyCode string    `json:"reportingPartyCode,omitempty"`
	ReportingPartyName string    `json:"reportingPartyName,omitempty"`
	NetMilliTonne      int64     `json:"netMilliTonne"`
}

type DistillerGrainsCustomer struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

type DistillerGrainsStats struct {
	From               string                    `json:"from"`
	To                 string                    `json:"to"`
	DateMode           string                    `json:"dateMode"`
	TimeZone           string                    `json:"timeZone"`
	GeneratedAt        time.Time                 `json:"generatedAt"`
	TotalNetMilliTonne int64                     `json:"totalNetMilliTonne"`
	TicketCount        int64                     `json:"ticketCount"`
	ByDirection        ByDirectionSummary        `json:"byDirection"`
	Days               []DistillerGrainsDay      `json:"days"`
	Records            []DistillerGrainsRecord   `json:"records"`
	Customers          []DistillerGrainsCustomer `json:"customers"`
}

// DistillerGrainsBusinessDate returns the business date of t. Business days
// start at 03:00 local time, so 00:00-02:59 belongs to the previous date.
func DistillerGrainsBusinessDate(t time.Time) time.Time {
	return StatsDateOf(t, DateModeBusiness)
}

// DistillerGrainsWindow converts an inclusive business-date window into the
// actual [start, end) timestamps it covers.
func DistillerGrainsWindow(from, to time.Time) (time.Time, time.Time) {
	return StatsWindow(from, to, DateModeBusiness)
}

// DistillerGrainsRange returns the inclusive business-date window for today,
// yesterday, this week, last week, this month and last month. Weeks start on
// Monday; "today" is the business date, so before 03:00 it is yesterday's
// date and every window ends on the current business day.
func DistillerGrainsRange(now time.Time, period string) (time.Time, time.Time, bool) {
	return StatsRange(now, period, DateModeBusiness)
}
