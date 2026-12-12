package weighbridge

import (
	"strings"
	"time"
)

const (
	DateModeBusiness = "business"
	DateModeCalendar = "calendar"
	statsTimeZone    = "Asia/Shanghai"
)

type DirectionSummary struct {
	Count         int64 `json:"count"`
	NetMilliTonne int64 `json:"netMilliTonne"`
}

type ByDirectionSummary struct {
	Inbound  DirectionSummary `json:"inbound"`
	Outbound DirectionSummary `json:"outbound"`
}

func ParseDateMode(raw, defaultMode string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return defaultMode, nil
	}
	switch trimmed {
	case DateModeBusiness, DateModeCalendar:
		return trimmed, nil
	default:
		return "", ErrInvalid
	}
}

func normalizeDateMode(dateMode, fallback string) string {
	switch dateMode {
	case DateModeBusiness, DateModeCalendar:
		return dateMode
	default:
		return fallback
	}
}

// StatsDateOf converts t into Asia/Shanghai and returns the inclusive date
// under the given dateMode ("business" uses 03:00 cutover; "calendar" uses 00:00).
func StatsDateOf(t time.Time, dateMode string) time.Time {
	local := t.In(statementZone)
	if dateMode == DateModeBusiness {
		local = local.Add(-distillerGrainsCutover)
	}
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, statementZone)
}

// StatsWindow converts an inclusive [from, to] date range into [start, end)
// timestamps in Asia/Shanghai under the given dateMode.
func StatsWindow(from, to time.Time, dateMode string) (time.Time, time.Time) {
	cutoverHour := 0
	if dateMode == DateModeBusiness {
		cutoverHour = 3
	}
	start := time.Date(from.Year(), from.Month(), from.Day(), cutoverHour, 0, 0, 0, statementZone)
	next := to.AddDate(0, 0, 1)
	end := time.Date(next.Year(), next.Month(), next.Day(), cutoverHour, 0, 0, 0, statementZone)
	return start, end
}

// StatsRange resolves relative period names (today/yesterday/week/last-week/month/last-month)
// in Asia/Shanghai under the given dateMode. Weeks start on Monday.
func StatsRange(now time.Time, period, dateMode string) (time.Time, time.Time, bool) {
	today := StatsDateOf(now, dateMode)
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

func statsDateSQLExpr(dateMode string) string {
	if dateMode == DateModeBusiness {
		return "(t.issued_at AT TIME ZONE 'Asia/Shanghai' - interval '3 hours')::date"
	}
	return "(t.issued_at AT TIME ZONE 'Asia/Shanghai')::date"
}
