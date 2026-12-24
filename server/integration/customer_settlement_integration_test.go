//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/mobile"
	"fenchichun.local/server/internal/notification"
	"fenchichun.local/server/internal/weighbridge"
	"github.com/gin-gonic/gin"
)

func TestPostgresCustomerSettlementFlow(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required")
	}
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()
	exec := func(q string, args ...any) {
		t.Helper()
		if err := db.GORM.Exec(q, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	// Finance, GM and cashier are distinct staff accounts so segregation-of-duties rules apply.
	for i, role := range []string{"FINANCE", "GM", "CASHIER"} {
		id := 501 + i
		exec("INSERT INTO sys_user(id,username,nickname,password) VALUES (?,?,?,?)", id, "cs-"+role, role, "unused")
		exec("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,id FROM sys_role WHERE role_code=?", id, role)
	}
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('CS1','客户甲','company',true)")
	ctx := context.Background()
	messageRepo := notification.NewRepository(db.GORM)
	repo := weighbridge.NewRepository(db.GORM).WithMessages(messageRepo)
	svc := weighbridge.NewService(repo)
	if _, err := repo.CreateSite(ctx, weighbridge.SiteInput{Code: "CS", Name: "测试厂"}, audit.Event{Action: "save", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: 1}}); err != nil {
		t.Fatal(err)
	}
	var ticketIDs []int64
	for i := 0; i < 5; i++ {
		n := string(rune('1' + i))
		if _, err := repo.ApplyChange(ctx, statementTicket("CS", "CS-T"+n, "CS-C"+n, "outbound", "CS1", "客户甲", "C-M-0006", "酒糟",
			10000, 2000, 0, time.Date(2025, 2, i+1, 6, 0, 0, 0, time.UTC))); err != nil {
			t.Fatalf("issue ticket %d: %v", i+1, err)
		}
		var id int64
		if err := db.GORM.Raw("SELECT id FROM wb_cloud_ticket WHERE ticket_no = ?", "CS-T"+n).Scan(&id).Error; err != nil || id == 0 {
			t.Fatalf("ticket %s id: %v %d", n, err, id)
		}
		ticketIDs = append(ticketIDs, id)
	}
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('CS2','客户乙','company',true)")
	if _, err := repo.ApplyChange(ctx, statementTicket("CS", "CS-T6", "CS-C6", "inbound", "CS2", "客户乙", "C-M-0006", "酒糟",
		10000, 2000, 0, time.Date(2025, 2, 6, 6, 0, 0, 0, time.UTC))); err != nil {
		t.Fatalf("issue inbound ticket: %v", err)
	}
	allTickets, err := svc.CSTickets(ctx, weighbridge.CSTicketQuery{
		PartyCode: "ALL", Direction: "ALL", Status: "UNSETTLED", From: "2025-02-01", To: "2025-02-28", Page: 1, PageSize: 20,
	})
	if err != nil || allTickets.Total != 6 || len(allTickets.Records) != 6 {
		t.Fatalf("all companies/directions tickets: %+v %v", allTickets, err)
	}
	inboundTickets, err := svc.CSTickets(ctx, weighbridge.CSTicketQuery{
		PartyCode: "", Direction: "inbound", Status: "UNSETTLED", From: "2025-02-01", To: "2025-02-28", Page: 1, PageSize: 20,
	})
	if err != nil || inboundTickets.Total != 1 || inboundTickets.Records[0].PartyCode != "CS2" || inboundTickets.Records[0].Direction != "inbound" {
		t.Fatalf("all companies inbound tickets: %+v %v", inboundTickets, err)
	}
	csParties, err := svc.CSParties(ctx)
	if err != nil || len(csParties) < 2 {
		t.Fatalf("customer settlement parties: %+v %v", csParties, err)
	}
	partySeen := map[string]bool{}
	for _, item := range csParties {
		partySeen[item.Code] = true
	}
	if !partySeen["CS1"] || !partySeen["CS2"] {
		t.Fatalf("customer settlement parties missing test parties: %+v", csParties)
	}
	noticeCount := func(userID int64, titlePart string) int64 {
		t.Helper()
		var count int64
		if err := db.GORM.Raw(`SELECT count(*) FROM sys_notification_recipient r
			JOIN sys_notification n ON n.id = r.notification_id
			WHERE r.user_id = ? AND n.title LIKE ?`, userID, "%"+titlePart+"%").Scan(&count).Error; err != nil {
			t.Fatal(err)
		}
		return count
	}
	asConflict := func(err error) bool {
		var conflict *weighbridge.CSConflictError
		return errors.As(err, &conflict)
	}
	lineAmount := func(weightMilliTonne, priceCents int64) int64 {
		return (weightMilliTonne*priceCents + 500) / 1000
	}

	// Date + material prices are immutable once maintained.
	if _, err := svc.CSCreatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-01", MaterialCode: "C-M-0006", UnitPrice: 2.35}, 501); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CSCreatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-05", MaterialCode: "C-M-0006", UnitPrice: 2.30}, 501); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CSCreatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-01", MaterialCode: "C-M-0006", UnitPrice: 2.60}, 501); !asConflict(err) {
		t.Fatalf("duplicate price should conflict: %v", err)
	}
	createdByUpdate, err := svc.CSUpdatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-10", MaterialCode: "C-M-0006", UnitPrice: 2.00}, 501)
	if err != nil || createdByUpdate.UnitPriceCents != 200 {
		t.Fatalf("update price insert: %+v %v", createdByUpdate, err)
	}
	updatedPrice, err := svc.CSUpdatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-10", MaterialCode: "C-M-0006", UnitPrice: 2.10}, 501)
	if err != nil || updatedPrice.UnitPriceCents != 210 {
		t.Fatalf("update price modify: %+v %v", updatedPrice, err)
	}
	if _, err := svc.CSUpdatePrice(ctx, weighbridge.CSPriceInput{PriceDate: "2025-02-01", MaterialCode: "C-M-0006", UnitPrice: 2.60}, 501); !asConflict(err) {
		t.Fatalf("modifying price with related ticket should conflict: %v", err)
	}
	first, err := svc.CSCreateRequest(ctx, weighbridge.CSCreateRequestInput{
		PartyCode: "CS1", PartyName: "客户甲", Direction: "outbound",
		TicketIDs: []int64{ticketIDs[0], ticketIDs[1]},
		Prices: []weighbridge.CSPriceInput{
			{PriceDate: "2025-02-02", MaterialCode: "C-M-0006", UnitPrice: 2.50},
		},
	}, 501, "FINANCE")
	if err != nil {
		t.Fatal(err)
	}
	if first.TotalCount != 2 || first.TotalWeightMilliTonne != 16000 || first.TotalAmountCents != lineAmount(8000, 235)+lineAmount(8000, 250) {
		t.Fatalf("created request totals: %+v", first)
	}
	if noticeCount(502, "待审批") == 0 {
		t.Fatal("GM should receive pending approval notification")
	}
	settledTickets, err := svc.CSTickets(ctx, weighbridge.CSTicketQuery{PartyCode: "CS1", Direction: "outbound", Status: "SETTLED", Page: 1, PageSize: 20})
	if err != nil || settledTickets.Total != 2 || len(settledTickets.Records) != 2 {
		t.Fatalf("settled tickets: %+v %v", settledTickets, err)
	}
	if _, err := svc.CSCreateRequest(ctx, weighbridge.CSCreateRequestInput{
		PartyCode: "CS1", Direction: "outbound", TicketIDs: []int64{ticketIDs[0]},
		Prices: []weighbridge.CSPriceInput{{PriceDate: "2025-02-01", MaterialCode: "C-M-0006", UnitPrice: 2.35}},
	}, 501, "FINANCE"); !asConflict(err) {
		t.Fatalf("reusing settled ticket should conflict: %v", err)
	}

	// GM rejects, finance edits items and resubmits, GM approves, cashier pays.
	if _, err := svc.CSApproveRequest(ctx, first.ID, 501, "FINANCE"); !asConflict(err) {
		t.Fatalf("creator should not approve own request: %v", err)
	}
	rejected, err := svc.CSRejectRequest(ctx, first.ID, 502, "GM", "单价需核对")
	if err != nil || rejected.Status != weighbridge.CSStatusRejected || rejected.RejectReason != "单价需核对" {
		t.Fatalf("reject: %+v %v", rejected, err)
	}
	if noticeCount(501, "已驳回") == 0 {
		t.Fatal("finance should receive rejection notification")
	}
	if _, err := svc.CSResubmitRequest(ctx, first.ID, 501, "FINANCE", &weighbridge.CSResubmitInput{
		TicketIDs: []int64{ticketIDs[1], ticketIDs[2]},
		Prices: []weighbridge.CSPriceInput{
			{PriceDate: "2025-02-02", MaterialCode: "C-M-0006", UnitPrice: 9.99},
			{PriceDate: "2025-02-03", MaterialCode: "C-M-0006", UnitPrice: 2.60},
		},
	}); !asConflict(err) {
		t.Fatalf("changing maintained price should conflict: %v", err)
	}
	unchanged, err := svc.CSRequest(ctx, first.ID)
	if err != nil || unchanged.Status != weighbridge.CSStatusRejected || unchanged.TotalCount != 2 {
		t.Fatalf("failed resubmit must roll back: %+v %v", unchanged, err)
	}
	resubmitted, err := svc.CSResubmitRequest(ctx, first.ID, 501, "FINANCE", &weighbridge.CSResubmitInput{
		TicketIDs: []int64{ticketIDs[1], ticketIDs[2]},
		Prices: []weighbridge.CSPriceInput{
			{PriceDate: "2025-02-03", MaterialCode: "C-M-0006", UnitPrice: 2.60},
		},
	})
	if err != nil || resubmitted.Status != weighbridge.CSStatusPending || resubmitted.TotalCount != 2 || resubmitted.TotalAmountCents != lineAmount(8000, 250)+lineAmount(8000, 260) {
		t.Fatalf("resubmit: %+v %v", resubmitted, err)
	}
	diffLogged, notifyLogged := false, false
	for _, event := range resubmitted.Events {
		if event.Action == "RESUBMIT" && strings.Contains(event.Message, "新增过磅单") && strings.Contains(event.Message, "移除过磅单") {
			diffLogged = true
		}
		if event.Action == "NOTIFY" {
			notifyLogged = true
		}
	}
	if resubmitted.RejectReason != "" || !diffLogged || !notifyLogged {
		t.Fatalf("resubmit event: %+v", resubmitted.Events)
	}
	if noticeCount(502, "重新提交") == 0 {
		t.Fatal("GM should receive resubmission notification")
	}
	released, err := svc.CSTickets(ctx, weighbridge.CSTicketQuery{PartyCode: "CS1", Direction: "outbound", Status: "UNSETTLED", Page: 1, PageSize: 20})
	if err != nil || released.Total != 2 || released.Records[0].ID != ticketIDs[0] && released.Records[1].ID != ticketIDs[0] {
		t.Fatalf("removed ticket should be released: %+v %v", released, err)
	}
	approved, err := svc.CSApproveRequest(ctx, first.ID, 502, "GM")
	if err != nil || approved.Status != weighbridge.CSStatusApproved {
		t.Fatalf("approve: %+v %v", approved, err)
	}
	if noticeCount(503, "待支付") == 0 {
		t.Fatal("cashier should receive pending payment notification")
	}
	if _, err := svc.CSWithdrawRequest(ctx, first.ID, 501, "FINANCE"); !asConflict(err) {
		t.Fatalf("withdraw after approval should conflict: %v", err)
	}

	var validPNG, validJPG, wrongModule, gifID int64
	insertFile := func(name, extension, mime, module string) int64 {
		t.Helper()
		var id int64
		if err := db.GORM.Raw(`INSERT INTO sys_file (original_name, storage_name, extension, mime_type, file_size, file_md5, storage_path, business_module, status)
			VALUES (?, ?, ?, ?, 10, '0123456789abcdef0123456789abcdef', ?, ?, 1) RETURNING id`,
			name, name, extension, mime, "/tmp/"+name, module).Scan(&id).Error; err != nil {
			t.Fatal(err)
		}
		return id
	}
	validPNG = insertFile("voucher.png", "png", "image/png", "customer-settlement")
	validJPG = insertFile("voucher.jpg", "jpg", "image/jpeg", "customer-settlement")
	wrongModule = insertFile("other.png", "png", "image/png", "finance")
	gifID = insertFile("voucher.gif", "gif", "image/gif", "customer-settlement")
	for _, tc := range []struct {
		name  string
		files []int64
	}{
		{"empty", nil},
		{"missing", []int64{999999}},
		{"wrong module", []int64{wrongModule}},
		{"gif", []int64{gifID}},
		{"too many", []int64{validPNG, validJPG, validPNG, validJPG, validPNG, validJPG}},
	} {
		if _, err := svc.CSPayRequest(ctx, first.ID, 503, "CASHIER", tc.files, "银行转账"); err == nil {
			t.Fatalf("invalid vouchers should fail: %s", tc.name)
		}
	}
	if _, err := svc.CSPayRequest(ctx, first.ID, 501, "FINANCE", []int64{validPNG}, "银行转账"); !asConflict(err) {
		t.Fatalf("creator should not pay: %v", err)
	}
	if _, err := svc.CSPayRequest(ctx, first.ID, 502, "GM", []int64{validPNG}, "银行转账"); !asConflict(err) {
		t.Fatalf("approver should not pay: %v", err)
	}
	paid, err := svc.CSPayRequest(ctx, first.ID, 503, "CASHIER", []int64{validPNG, validJPG}, "银行转账")
	if err != nil || paid.Status != weighbridge.CSStatusPaid || len(paid.VoucherFileIDs) != 2 || paid.PaymentMethod != "银行转账" {
		t.Fatalf("pay: %+v %v", paid, err)
	}
	if noticeCount(501, "已完成") == 0 || noticeCount(502, "已完成") == 0 {
		t.Fatal("finance and GM should receive payment completion notifications")
	}
	if _, err := svc.CSWithdrawRequest(ctx, first.ID, 501, "FINANCE"); !asConflict(err) {
		t.Fatalf("withdraw after payment should conflict: %v", err)
	}
	if _, err := svc.CSPayRequest(ctx, first.ID, 503, "CASHIER", []int64{validPNG}, "银行转账"); !asConflict(err) {
		t.Fatalf("double payment should conflict: %v", err)
	}

	// A second pending request exercises pending ranking and mobile workspace todo.
	secondRequest, err := svc.CSCreateRequest(ctx, weighbridge.CSCreateRequestInput{
		PartyCode: "CS1", Direction: "outbound", TicketIDs: []int64{ticketIDs[0], ticketIDs[3]},
		Prices: []weighbridge.CSPriceInput{
			{PriceDate: "2025-02-04", MaterialCode: "C-M-0006", UnitPrice: 2.40},
		},
	}, 501, "FINANCE")
	if err != nil {
		t.Fatal(err)
	}

	rankings, err := svc.CSRankings(ctx, "2025-02-01", "2025-02-28", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if len(rankings.Customers) != 1 {
		t.Fatalf("rankings customers: %+v", rankings.Customers)
	}
	customerRank := rankings.Customers[0]
	wantConfirmed := lineAmount(8000, 250) + lineAmount(8000, 260)
	wantPending := lineAmount(8000, 235) + lineAmount(8000, 240)
	if customerRank.Count != 2 || customerRank.AmountCents != wantConfirmed || customerRank.PaidCount != 2 ||
		customerRank.PaidAmountCents != wantConfirmed || customerRank.PendingCount != 2 || customerRank.PendingAmountCents != wantPending {
		t.Fatalf("ranking breakdown: %+v", customerRank)
	}
	if len(rankings.Materials) != 1 || len(rankings.Sites) != 1 || len(rankings.DatePrices) != 4 {
		t.Fatalf("rankings dimensions: %+v", rankings)
	}

	ledger, err := svc.CSLedger(ctx, weighbridge.CSLedgerQuery{PartyCode: "CS1", Direction: "outbound"})
	if err != nil {
		t.Fatal(err)
	}
	wantUnsettled := lineAmount(8000, 230) // ticket 5 has a maintained price but no request yet
	if ledger.Summary.ChargeCount != 5 || ledger.Summary.PaymentCount != 1 || ledger.Summary.PaidAmountCents != wantConfirmed ||
		ledger.Summary.ChargeAmountCents != wantConfirmed+wantPending+wantUnsettled ||
		ledger.Summary.ClosingBalanceCents != wantPending+wantUnsettled || ledger.Summary.Balanced || len(ledger.Rows) != 6 {
		t.Fatalf("ledger summary: %+v rows=%d", ledger.Summary, len(ledger.Rows))
	}
	paymentRows := 0
	for i, row := range ledger.Rows {
		if row.RowType == "payment" {
			paymentRows++
			previousBalance := int64(0)
			if i > 0 {
				previousBalance = ledger.Rows[i-1].BalanceCents
			}
			if row.AmountCents != -wantConfirmed || row.PaymentMethod != "银行转账" || previousBalance+row.AmountCents != row.BalanceCents {
				t.Fatalf("payment row: %+v", row)
			}
		} else if row.UnitPrice == "" {
			t.Fatalf("ledger ticket missing price: %+v", row)
		}
	}
	if paymentRows != 1 {
		t.Fatalf("payment rows = %d", paymentRows)
	}
	periodLedger, err := svc.CSLedger(ctx, weighbridge.CSLedgerQuery{PartyCode: "CS1", Direction: "outbound", From: "2025-02-01", To: "2025-02-28"})
	if err != nil || periodLedger.Summary.ChargeCount != 5 || periodLedger.Summary.PaymentCount != 0 || len(periodLedger.Rows) != 5 {
		t.Fatalf("period ledger: %+v %v", periodLedger.Summary, err)
	}

	from := time.Date(2025, 2, 1, 0, 0, 0, 0, time.UTC)
	until := time.Date(2025, 3, 1, 0, 0, 0, 0, time.UTC)
	partiesPage, err := svc.StatementParties(ctx, weighbridge.StatementQuery{Direction: "outbound", From: &from, Until: &until, Page: 1, PageSize: 20})
	if err != nil || partiesPage.Total != 1 {
		t.Fatalf("statement parties: %+v %v", partiesPage, err)
	}
	partyRow := partiesPage.Records[0]
	if partyRow.TicketCount != 5 || partyRow.SettledTicketCount != 4 || partyRow.UnsettledTicketCount != 1 ||
		partyRow.SettledAmountCents != wantConfirmed+wantPending || partyRow.SettledAmount == "" ||
		partyRow.UnsettledAmountCents != wantUnsettled || partyRow.UnsettledAmount == "" {
		t.Fatalf("statement party settlement: %+v", partyRow)
	}
	statementTickets, err := svc.StatementTickets(ctx, weighbridge.StatementQuery{Direction: "outbound", SiteCode: "CS", PartyCode: "CS1", From: &from, Until: &until, Page: 1, PageSize: 20})
	if err != nil || len(statementTickets) != 5 {
		t.Fatalf("statement tickets: %+v %v", statementTickets, err)
	}
	settledCount, unsettledAmountTickets := 0, int64(0)
	for _, ticket := range statementTickets {
		if ticket.Settled {
			settledCount++
			if (ticket.SettledRequestNo != paid.RequestNo && ticket.SettledRequestNo != secondRequest.RequestNo) || ticket.SettledAmountCents == 0 {
				t.Fatalf("settled statement ticket: %+v", ticket)
			}
		} else if ticket.UnsettledAmountCents > 0 {
			unsettledAmountTickets += ticket.UnsettledAmountCents
		}
	}
	if settledCount != 4 || unsettledAmountTickets != wantUnsettled {
		t.Fatalf("settled statement tickets = %d, unsettled amount = %d", settledCount, unsettledAmountTickets)
	}

	router := gin.New()
	mobile.New(db.GORM).Register(router.Group("/api/v1"))
	workspaceRequest := httptest.NewRequest(http.MethodGet, "/api/v1/app/workspace", nil).
		WithContext(auth.ContextWithPrincipal(ctx, auth.Principal{UserID: 502}))
	workspaceResponse := httptest.NewRecorder()
	router.ServeHTTP(workspaceResponse, workspaceRequest)
	if workspaceResponse.Code != http.StatusOK {
		t.Fatalf("workspace: %d %s", workspaceResponse.Code, workspaceResponse.Body.String())
	}
	var workspaceEnvelope struct {
		Data mobile.Workspace `json:"data"`
	}
	if err := json.Unmarshal(bytes.TrimSpace(workspaceResponse.Body.Bytes()), &workspaceEnvelope); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, queue := range workspaceEnvelope.Data.Queues {
		if queue.ModuleID != "customer-settlement" {
			continue
		}
		found = true
		if !queue.Available || queue.Total != 1 || len(queue.Items) != 1 || queue.Items[0].Subtitle == "" {
			t.Fatalf("customer settlement workspace queue: %+v", queue)
		}
	}
	if !found {
		t.Fatalf("missing customer-settlement queue: %+v", workspaceEnvelope.Data.Queues)
	}
}
