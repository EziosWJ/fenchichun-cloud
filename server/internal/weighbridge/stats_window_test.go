package weighbridge

import (
	"testing"
	"time"
)

func TestStatsDateOfAndWindowBoundaries(t *testing.T) {
	// T02: 00:00, 02:59:59, 03:00 in Asia/Shanghai, and UTC Z equivalent.
	atMidnight := time.Date(2026, 12, 12, 0, 0, 0, 0, statementZone)
	beforeCutover := time.Date(2026, 12, 12, 2, 59, 59, 0, statementZone)
	atCutover := time.Date(2026, 12, 12, 3, 0, 0, 0, statementZone)
	utcEquivalent := time.Date(2026, 12, 11, 19, 0, 0, 0, time.UTC) // 2026-12-12 03:00:00+08:00

	if got := StatsDateOf(atMidnight, DateModeCalendar).Format("2006-01-02"); got != "2026-12-12" {
		t.Fatalf("calendar 00:00 = %s", got)
	}
	if got := StatsDateOf(atMidnight, DateModeBusiness).Format("2006-01-02"); got != "2026-12-11" {
		t.Fatalf("business 00:00 = %s", got)
	}
	if got := StatsDateOf(beforeCutover, DateModeBusiness).Format("2006-01-02"); got != "2026-12-11" {
		t.Fatalf("business 02:59:59 = %s", got)
	}
	if got := StatsDateOf(atCutover, DateModeBusiness).Format("2006-01-02"); got != "2026-12-12" {
		t.Fatalf("business 03:00 = %s", got)
	}
	if got := StatsDateOf(utcEquivalent, DateModeBusiness).Format("2006-01-02"); got != "2026-12-12" {
		t.Fatalf("utc 19:00Z = %s", got)
	}

	from := time.Date(2026, 12, 31, 0, 0, 0, 0, statementZone)
	to := time.Date(2026, 12, 31, 0, 0, 0, 0, statementZone)
	calStart, calEnd := StatsWindow(from, to, DateModeCalendar)
	if calStart.Format("2006-01-02 15:04:05") != "2026-12-31 00:00:00" ||
		calEnd.Format("2006-01-02 15:04:05") != "2027-01-01 00:00:00" {
		t.Fatalf("calendar cross-year window = [%s, %s)", calStart, calEnd)
	}
	bizStart, bizEnd := StatsWindow(from, to, DateModeBusiness)
	if bizStart.Format("2006-01-02 15:04:05") != "2026-12-31 03:00:00" ||
		bizEnd.Format("2006-01-02 15:04:05") != "2027-01-01 03:00:00" {
		t.Fatalf("business cross-year window = [%s, %s)", bizStart, bizEnd)
	}
}

func TestStatsRangeCalendarVsBusiness(t *testing.T) {
	// 2026-12-01 01:30+08:00: calendar is 2026-12-01, business is 2026-11-30 (cross-month!).
	earlyDec1 := time.Date(2026, 12, 1, 1, 30, 0, 0, statementZone)

	calFrom, calTo, ok := StatsRange(earlyDec1, "month", DateModeCalendar)
	if !ok || calFrom.Format("2006-01-02") != "2026-12-01" || calTo.Format("2006-01-02") != "2026-12-01" {
		t.Fatalf("calendar month = [%s, %s], ok=%v", calFrom, calTo, ok)
	}

	bizFrom, bizTo, ok := StatsRange(earlyDec1, "month", DateModeBusiness)
	if !ok || bizFrom.Format("2006-01-02") != "2026-11-01" || bizTo.Format("2006-01-02") != "2026-11-30" {
		t.Fatalf("business month = [%s, %s], ok=%v", bizFrom, bizTo, ok)
	}
}

func TestParseDateMode(t *testing.T) {
	if got, err := ParseDateMode("", DateModeCalendar); err != nil || got != DateModeCalendar {
		t.Fatalf("empty = %q, %v", got, err)
	}
	if got, err := ParseDateMode("business", DateModeCalendar); err != nil || got != DateModeBusiness {
		t.Fatalf("business = %q, %v", got, err)
	}
	if _, err := ParseDateMode("invalid", DateModeCalendar); err == nil {
		t.Fatal("expected error for invalid dateMode")
	}
}
