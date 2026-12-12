package weighbridge

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestMaterialStatsQueryValidationAndDefaults(t *testing.T) {
	gin.SetMode(gin.TestMode)

	makeCtx := func(url string) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, url, nil)
		return c
	}

	// Report defaults to calendar for woodChips/grain/koji, business for distillerGrains.
	q, err := materialStatsQuery(makeCtx("/api/v1/material-stats?report=woodChips&period=today"))
	if err != nil || q.DateMode != DateModeCalendar || q.Direction != "inbound" || !q.IncludeRecords {
		t.Fatalf("woodChips query = %+v, err=%v", q, err)
	}
	q, err = materialStatsQuery(makeCtx("/api/v1/material-stats?report=grain&period=week"))
	if err != nil || q.DateMode != DateModeCalendar || q.Direction != "" || !q.IncludeRecords {
		t.Fatalf("grain query = %+v, err=%v", q, err)
	}
	q, err = materialStatsQuery(makeCtx("/api/v1/material-stats?report=distillerGrains&period=today"))
	if err != nil || q.DateMode != DateModeBusiness || q.Direction != "outbound" {
		t.Fatalf("distillerGrains query = %+v, err=%v", q, err)
	}

	// Legacy caller without report keeps business default.
	q, err = materialStatsQuery(makeCtx("/api/v1/material-stats?period=month&materialCodes=C-M-0008"))
	if err != nil || q.DateMode != DateModeBusiness || q.IncludeRecords {
		t.Fatalf("legacy query = %+v, err=%v", q, err)
	}

	// Conflict checks.
	for _, bad := range []string{
		"/api/v1/material-stats?report=unknown&period=today",
		"/api/v1/material-stats?report=woodChips&period=today&materialCodes=C-M-0008",
		"/api/v1/material-stats?report=woodChips&period=today&excludeMaterialCodes=C-M-0002",
		"/api/v1/material-stats?report=woodChips&period=today&direction=outbound",
		"/api/v1/material-stats?report=woodChips&period=today&dateMode=lunar",
		"/api/v1/material-stats?report=woodChips&period=today&includeRecords=yes",
		"/api/v1/material-stats?report=woodChips&period=range&from=2026-12-12&to=2026-12-10",
	} {
		if _, err := materialStatsQuery(makeCtx(bad)); err == nil {
			t.Fatalf("expected error for %s", bad)
		}
	}
}

func TestFormatDistillerTonnesRounding(t *testing.T) {
	// T11: 1005 + 1005 = 2010 milli-tonne -> 2.01 tonnes (not 1.01 + 1.01 = 2.02).
	if got := formatDistillerTonnes(1005); got != "1.01" {
		t.Fatalf("1005 = %s", got)
	}
	if got := formatDistillerTonnes(2010); got != "2.01" {
		t.Fatalf("2010 = %s", got)
	}
	if got := formatDistillerTonnes(-1005); got != "-1.01" {
		t.Fatalf("-1005 = %s", got)
	}
}

func TestTicketQueryIncludeDailySummary(t *testing.T) {
	gin.SetMode(gin.TestMode)
	makeCtx := func(url string) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, url, nil)
		return c
	}

	q, err := ticketQuery(makeCtx("/api/v1/weighbridge/tickets?includeDailySummary=true"))
	if err != nil || !q.IncludeDailySummary {
		t.Fatalf("includeDailySummary=true: q=%+v err=%v", q, err)
	}
	q, err = ticketQuery(makeCtx("/api/v1/weighbridge/tickets"))
	if err != nil || q.IncludeDailySummary {
		t.Fatalf("default: q=%+v err=%v", q, err)
	}
	if _, err := ticketQuery(makeCtx("/api/v1/weighbridge/tickets?includeDailySummary=1")); err == nil {
		t.Fatal("expected error for invalid includeDailySummary")
	}
}
