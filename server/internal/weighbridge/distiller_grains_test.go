package weighbridge

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestDistillerGrainsRange(t *testing.T) {
	now := time.Date(2026, 11, 24, 15, 30, 0, 0, statementZone) // Tuesday
	for _, tc := range []struct {
		period   string
		from     string
		to       string
		expected bool
	}{
		{"today", "2026-11-24", "2026-11-24", true},
		{"yesterday", "2026-11-23", "2026-11-23", true},
		{"week", "2026-11-23", "2026-11-24", true},
		{"last-week", "2026-11-16", "2026-11-22", true},
		{"month", "2026-11-01", "2026-11-24", true},
		{"last-month", "2026-10-01", "2026-10-31", true},
		{"range", "", "", false},
	} {
		from, to, ok := DistillerGrainsRange(now, tc.period)
		if ok != tc.expected {
			t.Fatalf("%s: ok = %v", tc.period, ok)
		}
		if !ok {
			continue
		}
		if got := from.Format("2006-01-02"); got != tc.from {
			t.Fatalf("%s: from = %s", tc.period, got)
		}
		if got := to.Format("2006-01-02"); got != tc.to {
			t.Fatalf("%s: to = %s", tc.period, got)
		}
	}
}

func TestDistillerGrainsWeekStartsOnMonday(t *testing.T) {
	sunday := time.Date(2026, 11, 29, 9, 0, 0, 0, statementZone)
	from, to, ok := DistillerGrainsRange(sunday, "week")
	if !ok {
		t.Fatal("week range rejected")
	}
	if got := from.Format("2006-01-02"); got != "2026-11-23" {
		t.Fatalf("sunday week start = %s", got)
	}
	if got := to.Format("2006-01-02"); got != "2026-11-29" {
		t.Fatalf("sunday week end = %s", got)
	}
}

func TestDistillerGrainsBusinessDateCutover(t *testing.T) {
	before := time.Date(2026, 11, 24, 2, 59, 59, 0, statementZone)
	if got := DistillerGrainsBusinessDate(before).Format("2006-01-02"); got != "2026-11-23" {
		t.Fatalf("02:59:59 business date = %s", got)
	}
	atBoundary := time.Date(2026, 11, 24, 3, 0, 0, 0, statementZone)
	if got := DistillerGrainsBusinessDate(atBoundary).Format("2006-01-02"); got != "2026-11-24" {
		t.Fatalf("03:00 business date = %s", got)
	}
}

func TestDistillerGrainsRangeUsesBusinessDate(t *testing.T) {
	early := time.Date(2026, 11, 24, 1, 30, 0, 0, statementZone) // still business day 11-23
	for _, tc := range []struct {
		period string
		from   string
		to     string
	}{
		{"today", "2026-11-23", "2026-11-23"},
		{"yesterday", "2026-11-22", "2026-11-22"},
		{"week", "2026-11-23", "2026-11-23"},
		{"last-week", "2026-11-16", "2026-11-22"},
		{"month", "2026-11-01", "2026-11-23"},
		{"last-month", "2026-10-01", "2026-10-31"},
	} {
		from, to, ok := DistillerGrainsRange(early, tc.period)
		if !ok {
			t.Fatalf("%s: range rejected", tc.period)
		}
		if got := from.Format("2006-01-02"); got != tc.from {
			t.Fatalf("%s: from = %s", tc.period, got)
		}
		if got := to.Format("2006-01-02"); got != tc.to {
			t.Fatalf("%s: to = %s", tc.period, got)
		}
	}
}

func TestDistillerGrainsQueryIncludesRecordsForEveryPeriod(t *testing.T) {
	gin.SetMode(gin.TestMode)
	for _, period := range []string{"today", "yesterday", "week", "last-week", "month", "last-month"} {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/api/v1/distiller-grains/stats?period="+period, nil)
		query, err := distillerGrainsQuery(c)
		if err != nil {
			t.Fatalf("%s: query rejected: %v", period, err)
		}
		if !query.IncludeRecords {
			t.Fatalf("%s: expected per-ticket records for inline daily groups", period)
		}
	}
}

func TestDistillerGrainsWindowCoversCutover(t *testing.T) {
	from := time.Date(2026, 11, 23, 0, 0, 0, 0, statementZone)
	to := time.Date(2026, 11, 24, 0, 0, 0, 0, statementZone)
	start, end := DistillerGrainsWindow(from, to)
	if got := start.Format("2006-01-02 15:04:05"); got != "2026-11-23 03:00:00" {
		t.Fatalf("window start = %s", got)
	}
	if got := end.Format("2006-01-02 15:04:05"); got != "2026-11-25 03:00:00" {
		t.Fatalf("window end = %s", got)
	}
}
