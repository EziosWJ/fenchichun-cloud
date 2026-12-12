//go:build integration

package integration

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/weighbridge"
	"github.com/gin-gonic/gin"
)

func TestPostgresWeighbridgeStatsConsistencyT01ToT12(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required for PostgreSQL integration tests")
	}
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()

	ctx := context.Background()
	repo := weighbridge.NewRepository(db.GORM)
	svc := weighbridge.NewService(repo)
	handler := weighbridge.NewHandler(svc)
	gin.SetMode(gin.TestMode)
	router := gin.New()
	api := router.Group("/api/v1")
	weighbridge.RegisterManagementRoutes(api, handler)

	event := audit.Event{Action: "save", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: 1}}
	for _, site := range []weighbridge.SiteInput{
		{Code: "SITE-A", Name: "甲厂"},
		{Code: "SITE-B", Name: "乙厂"},
	} {
		if _, err := repo.CreateSite(ctx, site, event); err != nil {
			t.Fatalf("create site %s: %v", site.Code, err)
		}
	}
	zone := time.FixedZone("Asia/Shanghai", 8*60*60)

	// T01: 木片自然日与业务日边界 (12日 01:00=10t, 08:00=20t, 15:00=30t; 13日 01:00=15t)
	t01Times := []struct {
		no  string
		ts  time.Time
		net int64
	}{
		{"WC-01", time.Date(2026, 12, 12, 1, 0, 0, 0, zone), 10000},
		{"WC-02", time.Date(2026, 12, 12, 8, 0, 0, 0, zone), 20000},
		{"WC-03", time.Date(2026, 12, 12, 15, 0, 0, 0, zone), 30000},
		{"WC-04", time.Date(2026, 12, 13, 1, 0, 0, 0, zone), 15000},
	}
	for _, item := range t01Times {
		if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", item.no, "CHG-"+item.no, "inbound", "C-P-0018", "木片厂", "C-M-0008", "木片", item.net+10000, 10000, 0, item.ts)); err != nil {
			t.Fatalf("T01 issue %s: %v", item.no, err)
		}
	}
	calStats, err := repo.MaterialStats(ctx, weighbridge.MaterialStatsQuery{
		From: time.Date(2026, 12, 12, 0, 0, 0, 0, zone), To: time.Date(2026, 12, 12, 0, 0, 0, 0, zone),
		DateMode: weighbridge.DateModeCalendar, Direction: "inbound", MaterialCodes: []string{"C-M-0008"}, IncludeRecords: true,
	})
	if err != nil || calStats.TicketCount != 3 || calStats.TotalNetMilliTonne != 60000 {
		t.Fatalf("T01 calendar = %+v, err=%v", calStats, err)
	}
	bizStats, err := repo.MaterialStats(ctx, weighbridge.MaterialStatsQuery{
		From: time.Date(2026, 12, 12, 0, 0, 0, 0, zone), To: time.Date(2026, 12, 12, 0, 0, 0, 0, zone),
		DateMode: weighbridge.DateModeBusiness, Direction: "inbound", MaterialCodes: []string{"C-M-0008"}, IncludeRecords: true,
	})
	if err != nil || bizStats.TicketCount != 3 || bizStats.TotalNetMilliTonne != 65000 {
		t.Fatalf("T01 business = %+v, err=%v", bizStats, err)
	}

	// T03: 有效 30t + 作废 25t + 重开有效 25t（含作废后重开未到时 30t 与完整重开原单重量快照）
	t03Day := time.Date(2026, 12, 15, 10, 0, 0, 0, zone)
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", "T03-1", "CHG-T03-1", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 40000, 10000, 0, t03Day)); err != nil {
		t.Fatal(err)
	}
	origVoidTicket := statementTicket("SITE-A", "T03-2", "CHG-T03-2", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 35000, 10000, 0, t03Day.Add(time.Minute))
	if _, err := repo.ApplyChange(ctx, origVoidTicket); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, weighbridge.Change{SchemaVersion: 3, ChangeID: "CHG-T03-VOID", SiteCode: "SITE-A", TicketNo: "T03-2", Type: "void", Void: &weighbridge.VoidInfo{Reason: "录错", Actor: "司磅员", At: t03Day.Add(2 * time.Minute)}}); err != nil {
		t.Fatal(err)
	}
	fromT03 := time.Date(2026, 12, 15, 0, 0, 0, 0, zone)
	untilT03 := fromT03.AddDate(0, 0, 1)
	midT03, err := repo.TicketPage(ctx, weighbridge.TicketQuery{Page: 1, PageSize: 20, From: &fromT03, Until: &untilT03, IncludeDailySummary: true})
	if err != nil || midT03.Total != 2 || midT03.Summary == nil || midT03.Summary.ValidCount != 1 || midT03.Summary.VoidCount != 1 || midT03.Summary.Inbound.NetMilliTonne != 30000 {
		t.Fatalf("T03 pre-reopen page = %+v, err=%v", midT03, err)
	}

	reopen := statementTicket("SITE-A", "T03-3", "CHG-T03-3", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 35000, 10000, 0, t03Day.Add(3*time.Minute))
	reopen.Type = "reopen"
	reopen.PreviousSiteCode = "SITE-A"
	prevNo := "T03-2"
	prevGross := origVoidTicket.Ticket.FinalGross
	prevTare := origVoidTicket.Ticket.FinalTare
	prevNet := origVoidTicket.Ticket.FinalNet
	prevAdj := origVoidTicket.Ticket.NetAdjustment
	reopen.Ticket.PreviousTicketNo = &prevNo
	reopen.Ticket.PreviousFinalGross = &prevGross
	reopen.Ticket.PreviousFinalTare = &prevTare
	reopen.Ticket.PreviousFinalNet = &prevNet
	reopen.Ticket.PreviousNetAdjustment = &prevAdj
	if _, err := repo.ApplyChange(ctx, reopen); err != nil {
		t.Fatal(err)
	}
	pageT03, err := repo.TicketPage(ctx, weighbridge.TicketQuery{Page: 1, PageSize: 20, From: &fromT03, Until: &untilT03, IncludeDailySummary: true})
	if err != nil || pageT03.Total != 3 || pageT03.Summary == nil || pageT03.Summary.ValidCount != 2 || pageT03.Summary.VoidCount != 1 || pageT03.Summary.Inbound.NetMilliTonne != 55000 || len(pageT03.Days) != 1 || pageT03.Days[0].Date != "2026-12-15" {
		t.Fatalf("T03 page = %+v, err=%v", pageT03, err)
	}

	// T04: 同日 65 张各 10 吨，第 1/2/4 页汇总均一致
	t04Day := time.Date(2026, 12, 16, 9, 0, 0, 0, zone)
	for i := 1; i <= 65; i++ {
		no := fmt.Sprintf("T04-%02d", i)
		if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", no, "CHG-"+no, "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 20000, 10000, 0, t04Day.Add(time.Duration(i)*time.Second))); err != nil {
			t.Fatal(err)
		}
	}
	fromT04 := time.Date(2026, 12, 16, 0, 0, 0, 0, zone)
	untilT04 := fromT04.AddDate(0, 0, 1)
	for _, pageNum := range []int{1, 2, 4} {
		p, err := repo.TicketPage(ctx, weighbridge.TicketQuery{Page: pageNum, PageSize: 20, From: &fromT04, Until: &untilT04, IncludeDailySummary: true})
		if err != nil || p.Total != 65 || p.Summary == nil || p.Summary.Inbound.NetMilliTonne != 650000 || len(p.Days) != 1 || p.Days[0].ValidCount != 65 {
			t.Fatalf("T04 page %d = %+v, err=%v", pageNum, p, err)
		}
	}

	// T05: 多厂区同号不同车牌
	t05Day := time.Date(2026, 12, 17, 10, 0, 0, 0, zone)
	cA := statementTicket("SITE-A", "SAME-001", "CHG-SAME-A", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 20000, 10000, 0, t05Day)
	cA.Ticket.Plate = "晋A00001"
	cB := statementTicket("SITE-B", "SAME-001", "CHG-SAME-B", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 25000, 10000, 0, t05Day)
	cB.Ticket.Plate = "晋B00002"
	if _, err := repo.ApplyChange(ctx, cA); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, cB); err != nil {
		t.Fatal(err)
	}
	resA, err := repo.TicketByNo(ctx, "SITE-A", "SAME-001")
	resB, err2 := repo.TicketByNo(ctx, "SITE-B", "SAME-001")
	if err != nil || err2 != nil || resA.Ticket.Plate != "晋A00001" || resB.Ticket.Plate != "晋B00002" {
		t.Fatalf("T05 lookup failed: A=%+v B=%+v err=%v/%v", resA, resB, err, err2)
	}

	// T06: 人工补单（20日回磅、21日出单）在默认查询（businessDate=false）与对账归期（businessDate=true）上的汇总
	t06First := time.Date(2026, 12, 20, 9, 0, 0, 0, zone)
	t06Second := time.Date(2026, 12, 20, 16, 45, 0, 0, zone)
	t06Issued := time.Date(2026, 12, 21, 8, 15, 0, 0, zone)
	manualSupp := statementTicket("SITE-A", "T06-MS-1", "CHG-T06-MS-1", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 22000, 10000, 0, t06Issued)
	manualSupp.Ticket.EntryType = "manual_supplement"
	manualSupp.Ticket.FirstWeighedAt = &t06First
	manualSupp.Ticket.SecondWeighedAt = &t06Second
	manualSupp.Ticket.GrossSource = "manual"
	manualSupp.Ticket.TareSource = "manual"
	if _, err := repo.ApplyChange(ctx, manualSupp); err != nil {
		t.Fatal(err)
	}
	normalManual := statementTicket("SITE-A", "T06-NM-1", "CHG-T06-NM-1", "inbound", "C-P-0001", "甲供货", "C-M-0010", "高粱", 28000, 10000, 0, t06Issued.Add(time.Minute))
	normalManual.Ticket.GrossSource = "manual"
	normalManual.Ticket.TareSource = "manual"
	if _, err := repo.ApplyChange(ctx, normalManual); err != nil {
		t.Fatal(err)
	}
	fromT06 := time.Date(2026, 12, 20, 0, 0, 0, 0, zone)
	untilT06 := fromT06.AddDate(0, 0, 2)
	defaultT06, err := repo.TicketPage(ctx, weighbridge.TicketQuery{Page: 1, PageSize: 20, From: &fromT06, Until: &untilT06, BusinessDate: false, IncludeDailySummary: true})
	if err != nil || len(defaultT06.Days) != 1 || defaultT06.Days[0].Date != "2026-12-21" || defaultT06.Days[0].ValidCount != 2 || defaultT06.Days[0].Inbound.NetMilliTonne != 30000 {
		t.Fatalf("T06 default date = %+v, err=%v", defaultT06, err)
	}
	bizT06, err := repo.TicketPage(ctx, weighbridge.TicketQuery{Page: 1, PageSize: 20, From: &fromT06, Until: &untilT06, BusinessDate: true, IncludeDailySummary: true})
	if err != nil || len(bizT06.Days) != 2 || bizT06.Days[0].Date != "2026-12-21" || bizT06.Days[0].Inbound.NetMilliTonne != 18000 || bizT06.Days[1].Date != "2026-12-20" || bizT06.Days[1].Inbound.NetMilliTonne != 12000 {
		t.Fatalf("T06 business date = %+v, err=%v", bizT06, err)
	}

	// T08 & T11 & P1-4: 临时主体跨厂同编码隔离 + 5 种场景验证 + 酒糟 1.005t + 1.005t = 2.010t
	t08Day := time.Date(2026, 12, 18, 10, 0, 0, 0, zone)
	// 先创建两厂同编码 T-P-UNMERGED 且均未归并
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", "UNM-A1", "CHG-UNM-A1", "outbound", "T-P-UNMERGED", "甲未归并", "C-M-0006", "酒糟", 12000, 10000, 0, t08Day)); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-B", "UNM-B1", "CHG-UNM-B1", "outbound", "T-P-UNMERGED", "乙未归并", "C-M-0006", "酒糟", 14000, 10000, 0, t08Day.Add(time.Second))); err != nil {
		t.Fatal(err)
	}
	// A 厂 T-P-001 归并到 C-P-0031，B 厂 T-P-001 未归并；另有 A/B 分别归并不同、同归并正式主体及改名停用
	if _, err := repo.RegisterTemporaryParty(ctx, weighbridge.TemporaryPartyInput{
		SchemaVersion: 1, SiteCode: "SITE-A", TemporaryCode: "T-P-001", Version: 1,
		Name: "甲临时客户", Nature: "individual", IsSupplier: ptrBool(false), IsCustomer: ptrBool(true), IsCarrier: ptrBool(false),
	}); err != nil {
		t.Fatal(err)
	}
	var tpID int64
	if err := db.GORM.Table("wb_cloud_temporary_party").Where("site_code = ? AND temporary_code = ?", "SITE-A", "T-P-001").Pluck("id", &tpID).Error; err != nil {
		t.Fatal(err)
	}
	if err := repo.DecideTemporaryParty(ctx, tpID, weighbridge.TemporaryPartyDecision{
		Version: 1, Status: "merged", FormalPartyCode: "C-P-0031",
	}, event); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", "DG-1", "CHG-DG-1", "outbound", "T-P-001", "甲临时客户", "C-M-0006", "酒糟", 11005, 10000, 0, t08Day)); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-A", "DG-2", "CHG-DG-2", "outbound", "C-P-0031", "张帅", "C-M-0006", "酒糟", 11005, 10000, 0, t08Day.Add(time.Minute))); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ApplyChange(ctx, statementTicket("SITE-B", "DG-3", "CHG-DG-3", "outbound", "T-P-001", "乙临时客户", "C-M-0006", "酒糟", 15000, 10000, 0, t08Day.Add(2*time.Minute))); err != nil {
		t.Fatal(err)
	}
	// 验证未归并同编码在下拉选项中独立隔离且互不串单
	dgAll, err := repo.DistillerGrainsStats(ctx, weighbridge.DistillerGrainsQuery{
		From: time.Date(2026, 12, 18, 0, 0, 0, 0, zone), To: time.Date(2026, 12, 18, 0, 0, 0, 0, zone),
		DateMode: weighbridge.DateModeBusiness, IncludeRecords: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	var hasSiteAUnm, hasSiteBUnm, hasSiteBTp1 bool
	for _, cust := range dgAll.Customers {
		if cust.Code == "SITE-A:T-P-UNMERGED" {
			hasSiteAUnm = true
		}
		if cust.Code == "SITE-B:T-P-UNMERGED" {
			hasSiteBUnm = true
		}
		if cust.Code == "SITE-B:T-P-001" {
			hasSiteBTp1 = true
		}
	}
	if !hasSiteAUnm || !hasSiteBUnm || !hasSiteBTp1 {
		t.Fatalf("P1-4 expected scoped unmerged temporary parties, got %+v", dgAll.Customers)
	}
	// 按 SITE-B:T-P-UNMERGED 筛选不得混入 SITE-A 的 UNM-A1
	dgUnmB, err := repo.DistillerGrainsStats(ctx, weighbridge.DistillerGrainsQuery{
		From: time.Date(2026, 12, 18, 0, 0, 0, 0, zone), To: time.Date(2026, 12, 18, 0, 0, 0, 0, zone),
		DateMode: weighbridge.DateModeBusiness, CustomerCode: "SITE-B:T-P-UNMERGED", IncludeRecords: true,
	})
	if err != nil || dgUnmB.TicketCount != 1 || dgUnmB.Records[0].TicketNo != "UNM-B1" {
		t.Fatalf("P1-4 filter SITE-B:T-P-UNMERGED = %+v, err=%v", dgUnmB, err)
	}
	// 正式主体停用后历史可查、改名后使用最新正式名称
	if err := db.GORM.Table("wb_cloud_party").Where("code = ?", "C-P-0031").Updates(map[string]any{"name": "张帅(改名)", "enabled": false}).Error; err != nil {
		t.Fatal(err)
	}
	dgResp := httptest.NewRecorder()
	req, _ := http.NewRequest(http.MethodGet, "/api/v1/distiller-grains/export?period=range&from=2026-12-18&to=2026-12-18&customerCode=C-P-0031&exportVersion=2", nil)
	router.ServeHTTP(dgResp, req)
	if dgResp.Code != http.StatusOK {
		t.Fatalf("T08/T11 export status = %d, body=%s", dgResp.Code, dgResp.Body.String())
	}
	csvBody := dgResp.Body.String()
	if !strings.Contains(csvBody, "DG-1") || !strings.Contains(csvBody, "DG-2") || strings.Contains(csvBody, "DG-3") || !strings.Contains(csvBody, "2.010") || !strings.Contains(csvBody, "张帅(改名)") {
		t.Fatalf("T08/T11 CSV mismatch:\n%s", csvBody)
	}

	// T12: 兼容与非法参数拒绝
	badReq, _ := http.NewRequest(http.MethodGet, "/api/v1/material-stats?report=woodChips&period=today&materialCodes=C-M-0008", nil)
	badResp := httptest.NewRecorder()
	router.ServeHTTP(badResp, badReq)
	if badResp.Code != http.StatusBadRequest {
		t.Fatalf("T12 conflict should 400, got %d", badResp.Code)
	}
	legacyReq, _ := http.NewRequest(http.MethodGet, "/api/v1/weighbridge/tickets?page=1&pageSize=10", nil)
	legacyResp := httptest.NewRecorder()
	router.ServeHTTP(legacyResp, legacyReq)
	if legacyResp.Code != http.StatusOK {
		t.Fatalf("T12 legacy tickets = %d", legacyResp.Code)
	}
	var legacyPayload struct {
		Data weighbridge.TicketPage `json:"data"`
	}
	if err := json.Unmarshal(legacyResp.Body.Bytes(), &legacyPayload); err != nil || legacyPayload.Data.Summary != nil {
		t.Fatalf("T12 legacy should omit summary, got %+v, err=%v", legacyPayload.Data.Summary, err)
	}
}

func ptrBool(v bool) *bool { return &v }
