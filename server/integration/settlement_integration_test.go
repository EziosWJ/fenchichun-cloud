//go:build integration

package integration

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/mobile"
	s "fenchichun.local/server/internal/settlement"
	"fenchichun.local/server/internal/weighbridge"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
)

func TestPostgresGrainSettlement(t *testing.T) {
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()
	exec := func(q string, args ...any) {
		t.Helper()
		if err := db.GORM.Exec(q, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	for i, role := range []string{"GM", "FINANCE", "DG_CUSTOMER", "DG_CUSTOMER"} {
		id := 201 + i
		exec("INSERT INTO sys_user(id,username,nickname,password) VALUES (?,?,?,?)", id, fmt.Sprint(id), role, "unused")
		exec("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,id FROM sys_role WHERE role_code=?", id, role)
	}
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DG1','甲','company',true),('DG2','乙','company',true)")
	r := weighbridge.NewRepository(db.GORM)
	ctx := context.Background()
	if _, err := r.CreateSite(ctx, weighbridge.SiteInput{Code: "DG", Name: "甲厂"}, audit.Event{Action: "save", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: 1}}); err != nil {
		t.Fatal(err)
	}
	for i, party := range []string{"DG1", "DG1", "DG2"} {
		n := fmt.Sprint(i + 1)
		if _, err := r.ApplyChange(ctx, statementTicket("DG", "T"+n, "C"+n, "outbound", party, "甲", "C-M-0006", "酒糟", 11005, 10000, 0, time.Date(2025, 1, i+1, 6, 0, 0, 0, time.UTC))); err != nil {
			t.Fatal(err)
		}
	}
	router := gin.New()
	g := router.Group("/api/v1")
	s.New(db.GORM).Register(g)
	mobile.New(db.GORM).Register(g)
	g.GET("/internal", func(c *gin.Context) { c.Status(200) })
	call := func(user int64, path string, in any, key string, status int) []byte {
		t.Helper()
		method := "GET"
		if in != nil {
			method = "POST"
		}
		body, _ := json.Marshal(in)
		req := httptest.NewRequest(method, "/api/v1/"+path, bytes.NewReader(body)).WithContext(auth.ContextWithPrincipal(ctx, auth.Principal{UserID: user}))
		req.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%d %s %s: got %d %s", user, path, body, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	messages := func(user int64, path string, total, unread int64) s.MessagePage {
		t.Helper()
		var out struct{ Data s.MessagePage }
		if err := json.Unmarshal(call(user, path, nil, "", 200), &out); err != nil {
			t.Fatal(err)
		}
		if out.Data.Total != total || out.Data.UnreadCount != unread {
			t.Fatalf("inbox %d %s: %+v", user, path, out)
		}
		return out.Data
	}
	receipts := func(want int64, wantAmount int64) {
		t.Helper()
		var gmOut struct{ Data mobile.Workspace }
		if err := json.Unmarshal(call(201, "app/workspace", nil, "", 200), &gmOut); err != nil {
			t.Fatal(err)
		}
		foundGM := false
		for _, q := range gmOut.Data.Queues {
			if q.ModuleID != "grain-settlement-confirm" {
				continue
			}
			foundGM = true
			if !q.Available || q.Total != want || len(q.Items) != int(want) {
				t.Fatal("gm confirm queue", q)
			}
			if want == 1 {
				if q.Items[0].Subtitle != "待确认收款" || q.Items[0].AmountFen == nil || *q.Items[0].AmountFen != wantAmount {
					t.Fatal("gm confirm item", q)
				}
			}
		}
		if !foundGM {
			t.Fatal("missing gm grain-settlement-confirm queue")
		}
		var finOut struct{ Data mobile.Workspace }
		if err := json.Unmarshal(call(202, "app/workspace", nil, "", 200), &finOut); err != nil {
			t.Fatal(err)
		}
		for _, q := range finOut.Data.Queues {
			if q.ModuleID == "grain-settlement" || q.ModuleID == "grain-settlement-confirm" {
				t.Fatalf("finance should not receive settlement confirm queue: %+v", q)
			}
		}
	}
	const inbox = "grain-settlement/messages"
	const employee = "app/messages"
	call(203, inbox, nil, "", 403)
	call(202, inbox, nil, "", 403)
	exec("INSERT INTO sys_notification(id,title,content,source_type) VALUES (81,'通知','内容','MANUAL'),(82,'角色','角色变化','ROLE_CHANGE')")
	exec("INSERT INTO sys_notification_recipient(notification_id,user_id) VALUES (81,202),(82,202),(81,203)")
	exec("INSERT INTO sys_announcement(id,title,content,scope,status,publisher_id,publish_time) VALUES (81,'公告','正文','INTERNAL','PUBLISHED',1,now()),(82,'已撤回','正文','INTERNAL','WITHDRAWN',1,now())")
	messages(202, employee+"?category=notice", 2, 3)
	call(202, employee+"/announcement/81/read", struct{}{}, uuid.NewString(), 200)
	messages(202, employee+"?category=notice&unread=true", 1, 2)
	call(202, employee+"/announcement/82/read", struct{}{}, uuid.NewString(), 403)
	call(202, employee+"/read-all", struct{}{}, uuid.NewString(), 200)
	messages(202, employee, 3, 0)
	messages(201, employee, 1, 1)
	exec("INSERT INTO sys_announcement(title,content,scope,status,publisher_id,publish_time) VALUES ('新到','正文','INTERNAL','PUBLISHED',1,now())")
	messages(202, employee+"?unread=true", 1, 1)
	const commands = "grain-settlement/commands"
	cmd := func(user int64, c s.Command, status int) {
		t.Helper()
		call(user, commands, c, uuid.NewString(), status)
	}
	read := func(user int64, q string) s.Ledger {
		t.Helper()
		var res struct{ Data s.Ledger }
		if err := json.Unmarshal(call(user, "grain-settlement/ledger"+q, nil, "", 200), &res); err != nil {
			t.Fatal(err)
		}
		return res.Data
	}
	call(203, "internal", nil, "", 403)
	for i := range 2 {
		cmd(1, s.Command{Action: "bind", UserID: int64(203 + i), Party: fmt.Sprint("DG", i+1), Account: "A"}, 200)
	}
	call(203, employee, nil, "", 403)
	messages(203, inbox, 0, 0)
	if got := read(203, ""); got.Start != "" || got.Total.Open != 0 {
		t.Fatal("disabled settlement", got)
	}
	hist := read(202, "?history=true")
	if len(hist.Tickets) != 3 {
		t.Fatal(hist)
	}
	cmd(202, s.Command{Action: "start", Day: "2025-01-02", Tickets: []int64{hist.Tickets[2].ID}}, 200)
	if l := read(203, "?party=DG2"); l.Total.Unpriced != 2010 || l.Total.Count != 2 || len(l.Parties) != 0 {
		t.Fatal(l)
	}
	price := s.Command{Action: "price", Day: "2025-01-01", Cents: 101}
	cmd(203, price, 403)
	cmd(201, price, 200)
	cmd(201, s.Command{Action: "price", Party: "DG1", Day: "2025-01-02", Cents: 200}, 200)
	l := read(203, "")
	if l.Total.Open != 303 || l.Total.Overdue != 0 || l.Days != 5 {
		t.Fatal(l)
	}
	first := messages(203, inbox+"?party=DG2", 2, 2).Records[0]
	detail := fmt.Sprintf("%s/settlement/%d/read", inbox, first.ID)
	call(204, detail, struct{}{}, uuid.NewString(), 403)
	call(203, detail, struct{}{}, uuid.NewString(), 200)
	messages(203, inbox+"?unread=true", 1, 1)
	exec("UPDATE dg_price SET created_at = now() - interval '130 hours' WHERE party='DG1'")
	if got := read(203, ""); got.Total.Open != 303 || got.Total.Overdue != 201 {
		t.Fatal("partial overdue", got.Total)
	}
	exec("UPDATE dg_price SET created_at = now() - interval '100 hours'")
	messages(203, inbox, 4, 3)
	var before, after int64
	if err := db.GORM.Raw("SELECT last_value FROM dg_message_id_seq").Scan(&before).Error; err != nil {
		t.Fatal(err)
	}
	messages(203, inbox, 4, 3)
	if err := db.GORM.Raw("SELECT last_value FROM dg_message_id_seq").Scan(&after).Error; err != nil {
		t.Fatal(err)
	}
	if after != before {
		t.Fatalf("unchanged reminders attempted inserts: %d -> %d", before, after)
	}
	call(203, inbox+"/read-all", struct{}{}, uuid.NewString(), 200)
	messages(203, inbox, 4, 0)
	exec("UPDATE sys_config SET config_value='3' WHERE config_key='grain.settlement-days'")
	messages(203, inbox, 4, 2)
	if got := read(203, ""); got.Total.Overdue != 303 {
		t.Fatal(got)
	}
	if got := read(204, ""); got.Total.Open != 102 {
		t.Fatal("统一价跨日沿用失败", got)
	}
	call(203, "grain-settlement/ledger?history=true", nil, "", 403)
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	img := b.Bytes()
	pay := s.Command{
		Action:  "submit",
		Tickets: []int64{l.Tickets[0].ID, l.Tickets[1].ID},
		Prices:  []int64{200, 101},
		Proofs:  [][]byte{img, img},
		Remark:  "  微信转账已付款  ",
	}
	bad := pay
	bad.Proofs = nil
	cmd(203, bad, 400)
	bad.Transfers = []s.Transfer{{Amount: 303, Proof: img}}
	bad.Proofs = [][]byte{img}
	cmd(203, bad, 400)
	bad = pay
	bad.Proofs = make([][]byte, 10)
	for i := range bad.Proofs {
		bad.Proofs[i] = img
	}
	cmd(203, bad, 400)
	bad = pay
	bad.Remark = strings.Repeat("备", 201)
	cmd(203, bad, 400)
	bad = pay
	bad.Proofs = [][]byte{[]byte("not-an-image")}
	cmd(203, bad, 400)
	bad = pay
	bad.Prices = []int64{199, 101}
	cmd(203, bad, 409)
	cmd(202, pay, 403)
	cmd(204, pay, 409)
	cmd(203, pay, 200)
	receipts(1, 303)
	messages(203, inbox, 0, 0)
	call(203, detail, struct{}{}, uuid.NewString(), 403)

	custLedger := read(203, "")
	pCust := custLedger.Payments[0]
	if pCust.Remark != "微信转账已付款" || len(pCust.Proofs) != 2 || len(pCust.Transfers) != 2 {
		t.Fatalf("unexpected v2 payment on customer ledger: %+v", pCust)
	}
	if pCust.SubmittedByName != "" || pCust.Transfers[0].Amount != 303 || pCust.Transfers[1].Amount != 0 || pCust.Transfers[0].ID != pCust.Proofs[0].ID {
		t.Fatalf("unexpected compat/redaction on customer payment: %+v", pCust)
	}
	pBoss := read(201, "").Payments[0]
	if pBoss.SubmittedByName == "" {
		t.Fatalf("expected submittedByName for GM, got %+v", pBoss)
	}
	proofPath := fmt.Sprint("grain-settlement/proofs/", pCust.Proofs[1].ID)
	call(204, proofPath, nil, "", 403)
	call(203, "grain-settlement/proofs/invalid", nil, "", 400)
	call(203, proofPath, nil, "", 200)
	call(201, proofPath, nil, "", 200)
	call(202, proofPath, nil, "", 200)

	// Withdraw, then test compatibility Transfers submit path + GM return.
	cmd(203, s.Command{Action: "withdraw", PaymentID: pCust.ID}, 200)
	receipts(0, 0)
	compatPay := s.Command{
		Action:    "submit",
		Tickets:   []int64{l.Tickets[0].ID, l.Tickets[1].ID},
		Prices:    []int64{200, 101},
		Transfers: []s.Transfer{{Amount: 200, Proof: img}, {Amount: 103, Proof: img}},
	}
	badCompat := compatPay
	badCompat.Transfers = []s.Transfer{{Amount: 302, Proof: img}}
	cmd(203, badCompat, 400)
	key := uuid.NewString()
	for range 2 {
		call(203, commands, compatPay, key, 200)
	}
	cmd(203, compatPay, 409)
	p := read(202, "").Payments[0]
	if len(p.Proofs) != 2 || len(p.Transfers) != 2 || p.Proofs[0].ID != p.Transfers[0].ID {
		t.Fatalf("compat transfer/proof alignment failed: %+v", p)
	}
	call(201, fmt.Sprint("grain-settlement/proofs/", p.Transfers[0].ID), nil, "", 200)

	// Legacy review / reverse and RBAC isolation checks.
	cmd(202, s.Command{Action: "review", PaymentID: p.ID}, 400)
	cmd(201, s.Command{Action: "review", PaymentID: p.ID}, 400)
	cmd(202, s.Command{Action: "reverse", PaymentID: p.ID, Reason: "错账"}, 400)
	cmd(201, s.Command{Action: "reverse", PaymentID: p.ID, Reason: "错账"}, 403)
	cmd(202, s.Command{Action: "confirm", PaymentID: p.ID}, 403)
	cmd(202, s.Command{Action: "return", PaymentID: p.ID, Reason: "核对"}, 403)
	cmd(201, s.Command{Action: "return", PaymentID: p.ID, Reason: "   "}, 400)
	cmd(201, s.Command{Action: "return", PaymentID: p.ID, Reason: strings.Repeat("退", 201)}, 400)
	cmd(201, s.Command{Action: "return", PaymentID: p.ID, Reason: "截图模糊"}, 200)
	receipts(0, 0)
	retMsgs := messages(203, inbox, 5, 3)
	if !strings.Contains(retMsgs.Records[0].Title, "付款凭证已退回") || !strings.Contains(retMsgs.Records[0].Content, "¥3.03") || !strings.Contains(retMsgs.Records[0].Content, "截图模糊") {
		t.Fatalf("unexpected return message: %+v", retMsgs.Records[0])
	}

	// Ticket changed while submitted: GM confirm is blocked (409), return unlocks replacement ticket.
	cmd(201, s.Command{Action: "price", Party: "DG1", Day: "2025-01-02", Cents: 300}, 200)
	pay.Prices = []int64{300, 101}
	cmd(203, pay, 200)
	changed := read(203, "").Payments[0]
	exec("UPDATE wb_cloud_ticket SET status='void' WHERE ticket_no='T2'")
	exec(`INSERT INTO wb_cloud_ticket(site_code,issued_site_code,ticket_no,previous_site_code,previous_ticket_no,status,direction,plate,issued_at,material_code,party_code,final_net_milli_tonne,snapshot)
 SELECT site_code,issued_site_code,'T4',issued_site_code,ticket_no,'valid',direction,plate,issued_at,material_code,party_code,final_net_milli_tonne,snapshot FROM wb_cloud_ticket WHERE ticket_no='T2'`)
	if got := read(203, ""); got.Total.Count != 1 || !got.Payments[0].Changed {
		t.Fatal(got)
	}
	cmd(201, s.Command{Action: "confirm", PaymentID: changed.ID}, 409)
	cmd(201, s.Command{Action: "return", PaymentID: changed.ID, Reason: "已重开"}, 200)
	// A replacement becomes payable only after its predecessor is released.
	reopened := read(203, "")
	if reopened.Total.Count != 2 || reopened.Total.Open != 404 {
		t.Fatal(reopened)
	}

	// Submit replacement with v2 Proofs + Remark, then GM directly confirms receipt (irreversible).
	payFinal := s.Command{
		Action:  "submit",
		Tickets: []int64{reopened.Tickets[0].ID, reopened.Tickets[1].ID},
		Prices:  []int64{300, 101},
		Proofs:  [][]byte{img, img, img},
		Remark:  "最终凭证",
	}
	cmd(203, payFinal, 200)
	receipts(1, 404)
	submitted := read(201, "").Payments[0]
	confirmKey := uuid.NewString()
	for range 2 {
		call(201, commands, s.Command{Action: "confirm", PaymentID: submitted.ID}, confirmKey, 200)
	}
	receipts(0, 0)
	confMsgs := messages(203, inbox, 3, 3)
	if confMsgs.Records[0].Title != "收款已确认" || !strings.Contains(confMsgs.Records[0].Content, "¥4.04") {
		t.Fatalf("unexpected confirm message: %+v", confMsgs.Records[0])
	}

	shanghaiToday := time.Now().In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
	afterConfirm := read(203, "")
	if afterConfirm.Total.Paid != 404 || afterConfirm.Total.Received != 404 {
		t.Fatalf("expected Paid=404 Received=404, got %+v", afterConfirm.Total)
	}
	pDone := afterConfirm.Payments[0]
	if pDone.State != "confirmed" || pDone.ConfirmedAt == nil || pDone.ConfirmedByName == "" || pDone.Transfers[0].Received != shanghaiToday {
		t.Fatalf("unexpected confirmed payment: %+v", pDone)
	}
	for _, tk := range afterConfirm.Tickets {
		if tk.State != "paid" || tk.PaymentState != "confirmed" {
			t.Fatalf("expected ticket paid/confirmed, got %+v", tk)
		}
	}
	if got := read(203, fmt.Sprintf("?from=%s&to=%s", shanghaiToday, shanghaiToday)); got.Total.Received != 404 {
		t.Fatalf("expected in-range received=404, got %+v", got.Total)
	}
	if got := read(203, "?from=2020-01-01&to=2020-01-02"); got.Total.Received != 0 {
		t.Fatalf("expected out-of-range received=0, got %+v", got.Total)
	}

	// Confirmed payment is locked and irreversible.
	cmd(203, s.Command{Action: "withdraw", PaymentID: submitted.ID}, 409)
	cmd(201, s.Command{Action: "confirm", PaymentID: submitted.ID}, 409)
	cmd(201, s.Command{Action: "return", PaymentID: submitted.ID, Reason: "尝试退回"}, 409)
	cmd(202, s.Command{Action: "reverse", PaymentID: submitted.ID, Reason: "尝试撤销"}, 400)

	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DG3','丙','company',true)")
	cmd(1, s.Command{Action: "bind", UserID: 203, Party: "DG3", Account: "A"}, 200)
	messages(203, inbox, 0, 0)
	call(203, detail, struct{}{}, uuid.NewString(), 403)

	// Verify customer isolation on all new internal settlement endpoints.
	for _, path := range []string{
		fmt.Sprintf("grain-settlement/payments/%d/events", p.ID),
		"grain-settlement/receipts",
		"grain-settlement/price-history",
		"grain-settlement/exports/summary",
		"grain-settlement/exports/tickets",
		"grain-settlement/exports/receipts",
		"grain-settlement/exports/statement?party=DG3",
		"grain-settlement/ledger?opening=true",
	} {
		call(203, path, nil, "", 403)
	}
	call(203, "grain-settlement/customer-accounts", map[string]any{
		"username": "evil", "nickname": "evil", "party": "DG3", "account": "默认",
	}, uuid.NewString(), 403)

	// GM can read prices on PC, cannot access finance-only receipts or exports/receipts.
	gmLedger := read(201, "")
	if len(gmLedger.Prices) == 0 || len(gmLedger.PriceHistory) == 0 {
		t.Fatalf("GM should read prices and priceHistory: %+v", gmLedger)
	}
	if gmLedger.StartInfo == nil || gmLedger.StartInfo.Day != "2025-01-02" || gmLedger.StartInfo.OpeningCount != 1 {
		t.Fatalf("unexpected startInfo: %+v", gmLedger.StartInfo)
	}
	call(201, "grain-settlement/receipts", nil, "", 403)
	call(201, "grain-settlement/exports/receipts", nil, "", 403)

	// FINANCE can read prices (read-only), opening tickets, payment events, and receipts.
	finLedger := read(202, "")
	if len(finLedger.Prices) == 0 || len(finLedger.PriceHistory) == 0 {
		t.Fatalf("FINANCE should read prices and priceHistory")
	}
	openingLedger := read(202, "?opening=true")
	if len(openingLedger.Tickets) != 1 {
		t.Fatalf("opening=true expected 1 ticket, got %+v", openingLedger.Tickets)
	}
	var eventsOut struct{ Data []s.PaymentEvent }
	if err := json.Unmarshal(call(202, fmt.Sprintf("grain-settlement/payments/%d/events", submitted.ID), nil, "", 200), &eventsOut); err != nil {
		t.Fatal(err)
	}
	if len(eventsOut.Data) < 2 {
		t.Fatalf("expected timeline events for payment %d, got %+v", submitted.ID, eventsOut.Data)
	}
	// Seed an internal reverse event note to confirm non-finance viewer (GM) never receives internal reverse reason.
	exec(`INSERT INTO dg_event(actor,request_id,fingerprint,action,details) VALUES (202, ?, '\x01', 'reverse', ?::jsonb)`,
		uuid.NewString(), fmt.Sprintf(`{"action":"reverse","paymentId":%d,"reason":"内部对账说明"}`, submitted.ID))
	var gmEventsOut struct{ Data []s.PaymentEvent }
	if err := json.Unmarshal(call(201, fmt.Sprintf("grain-settlement/payments/%d/events", submitted.ID), nil, "", 200), &gmEventsOut); err != nil {
		t.Fatal(err)
	}
	for _, ev := range gmEventsOut.Data {
		if ev.Action == "reverse" && ev.Reason != "" {
			t.Fatalf("GM should not receive internal reverse reason: %+v", ev)
		}
	}

	// Confirm another payment so receipts query & export return verified data.
	cmd(203, s.Command{Action: "bind"}, 403) // customer cannot bind
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DG4','丁','company',true)")
	createKey := uuid.NewString()
	createPayload := map[string]any{
		"username": "dg_cust_4",
		"nickname": "丁老板",
		"phone":    "13800138000",
		"password": "secret-password-99",
		"party":    "DG4",
		"account":  "建行公户",
	}
	// Non-admin (FINANCE/GM) cannot create customer accounts.
	call(202, "grain-settlement/customer-accounts", createPayload, uuid.NewString(), 403)
	call(201, "grain-settlement/customer-accounts", createPayload, uuid.NewString(), 403)
	// Admin one-step create + bind succeeds and is idempotent.
	var createdRes struct{ Data s.CreateCustomerAccountResult }
	rawCreated := call(1, "grain-settlement/customer-accounts", createPayload, createKey, 200)
	if err := json.Unmarshal(rawCreated, &createdRes); err != nil {
		t.Fatal(err)
	}
	if createdRes.Data.Username != "dg_cust_4" || createdRes.Data.Party != "DG4" {
		t.Fatalf("unexpected created customer result: %+v", createdRes.Data)
	}
	call(1, "grain-settlement/customer-accounts", createPayload, createKey, 200)
	// Missing password or UTF-8 > 72 bytes is rejected.
	call(1, "grain-settlement/customer-accounts", map[string]any{
		"username": "dg_cust_bad", "nickname": "无密", "party": "DG4", "account": "默认",
	}, uuid.NewString(), 400)
	call(1, "grain-settlement/customer-accounts", map[string]any{
		"username": "dg_cust_bad", "nickname": "长密", "password": strings.Repeat("密", 25), "party": "DG4", "account": "默认",
	}, uuid.NewString(), 400)
	// Duplicate username or already-bound party returns 409.
	call(1, "grain-settlement/customer-accounts", map[string]any{
		"username": "dg_cust_4", "nickname": "重名", "password": "another-password-88", "party": "DG4", "account": "默认",
	}, uuid.NewString(), 409)
	// Rebinding later does not alter idempotent replay of original create_customer_account receipt.
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DG5','戊','company',true)")
	cmd(1, s.Command{Action: "bind", UserID: createdRes.Data.UserID, Party: "DG5", Account: "新账户"}, 200)
	var replayCreated struct{ Data s.CreateCustomerAccountResult }
	if err := json.Unmarshal(call(1, "grain-settlement/customer-accounts", createPayload, createKey, 200), &replayCreated); err != nil {
		t.Fatal(err)
	}
	if replayCreated.Data.Party != "DG4" || replayCreated.Data.Account != "建行公户" {
		t.Fatalf("idempotent replay mutated bound party: %+v", replayCreated.Data)
	}
	var leakedDetails int64
	if err := db.GORM.Raw(`SELECT count(*) FROM dg_event WHERE action='create_customer_account' AND (details::text LIKE '%secret-password-99%' OR details::text LIKE '%13800138000%' OR details ? 'phone')`).Scan(&leakedDetails).Error; err != nil || leakedDetails != 0 {
		t.Fatalf("sensitive data leaked into dg_event: count=%d err=%v", leakedDetails, err)
	}

	// Custom role with ONLY grain-settlement:prices (+ parent DIR) cannot access tickets, payments, or exports.
	exec(`INSERT INTO sys_user(id,username,nickname,password) VALUES (205,'205','查价专员','unused')`)
	exec(`INSERT INTO sys_role(id,role_name,role_code,status,is_builtin,deleted) VALUES (9301,'仅查价','PRICE_VIEWER_ONLY',1,0,0)`)
	exec(`INSERT INTO sys_user_role(user_id,role_id) VALUES (205,9301)`)
	exec(`INSERT INTO sys_role_menu(role_id,menu_id) SELECT 9301,id FROM sys_menu WHERE permission_code IN ('grain-settlement','grain-settlement:prices') AND deleted=0`)
	priceOnlyLedger := read(205, "")
	if len(priceOnlyLedger.Prices) == 0 || len(priceOnlyLedger.Tickets) != 0 || len(priceOnlyLedger.Payments) != 0 || len(priceOnlyLedger.Summary) != 0 {
		t.Fatalf("PRICE_VIEWER_ONLY leaked data: tickets=%d payments=%d summary=%d", len(priceOnlyLedger.Tickets), len(priceOnlyLedger.Payments), len(priceOnlyLedger.Summary))
	}
	readPriceHistory := func(user int64, query string) s.PriceHistoryPage {
		t.Helper()
		var out struct{ Data s.PriceHistoryPage }
		if err := json.Unmarshal(call(user, "grain-settlement/price-history"+query, nil, "", 200), &out); err != nil {
			t.Fatal(err)
		}
		return out.Data
	}
	if page := readPriceHistory(205, ""); page.Total != 3 || len(page.Records) != 3 || page.Page != 1 || page.PageSize != 20 {
		t.Fatalf("unexpected all price history page: %+v", page)
	}
	if page := readPriceHistory(202, "?scope=uniform"); page.Total != 1 || len(page.Records) != 1 || page.Records[0].Party != "" || page.Records[0].CreatedBy == "" {
		t.Fatalf("unexpected uniform price history: %+v", page)
	}
	if page := readPriceHistory(201, "?scope=exclusive&party=DG1&from=2025-01-02&to=2025-01-02"); page.Total != 2 || len(page.Records) != 2 {
		t.Fatalf("unexpected DG1 exclusive price history: %+v", page)
	}
	if page := readPriceHistory(202, "?page=2&pageSize=2"); page.Total != 3 || len(page.Records) != 1 || page.Page != 2 || page.PageSize != 2 {
		t.Fatalf("unexpected paginated price history: %+v", page)
	}
	for _, bad := range []string{"?scope=unknown", "?scope=uniform&party=DG1", "?from=2025-02-01&to=2025-01-01", "?page=0", "?pageSize=101"} {
		call(202, "grain-settlement/price-history"+bad, nil, "", 400)
	}
	for _, forbiddenPath := range []string{
		fmt.Sprintf("grain-settlement/payments/%d/events", p.ID),
		"grain-settlement/receipts",
		"grain-settlement/price-history",
		"grain-settlement/exports/summary",
		"grain-settlement/exports/tickets",
		"grain-settlement/exports/receipts",
		"grain-settlement/exports/statement?party=DG1",
		"grain-settlement/ledger?opening=true",
	} {
		call(205, forbiddenPath, nil, "", 403)
	}

	// Verify GM confirmation, historical paid+transfer receipts query, and all 4 XLSX exports.
	confirmPay := read(203, "")
	if len(confirmPay.Tickets) == 0 {
		// Create a ticket for DG3 so we can test Boss confirmation and statement/ticket exports.
		if _, err := r.ApplyChange(ctx, statementTicket("DG", "T99", "C99", "outbound", "DG3", "丙", "C-M-0006", "酒糟", 12000, 10000, 0, time.Date(2025, 1, 5, 6, 0, 0, 0, time.UTC))); err != nil {
			t.Fatal(err)
		}
		confirmPay = read(203, "")
	}
	if len(confirmPay.Tickets) == 0 {
		t.Fatal("expected payable ticket for DG3")
	}
	paidTicketID := confirmPay.Tickets[0].ID
	cmd(203, s.Command{
		Action:  "submit",
		Tickets: []int64{paidTicketID},
		Prices:  []int64{confirmPay.Tickets[0].Cents},
		Proofs:  [][]byte{img},
		Remark:  "DG3 确认单",
	}, 200)
	pay3 := read(201, "?party=DG3").Payments[0]
	cmd(201, s.Command{Action: "confirm", PaymentID: pay3.ID}, 200)
	// Exporting statement for already-confirmed/paid ticket must return 409 Conflict.
	call(202, fmt.Sprintf("grain-settlement/exports/statement?party=DG3&ticketIds=%d", paidTicketID), nil, "", 409)
	// Seed a historical paid + bank transfer record (00053 backfill shape) so receipts query & export verify both paths,
	// and verify GM does not see internal transfer serial/received date or internal reverse note.
	if _, err := r.ApplyChange(ctx, statementTicket("DG", "T98", "C98", "outbound", "DG3", "丙", "C-M-0006", "酒糟", 12000, 10000, 0, time.Date(2025, 1, 5, 7, 0, 0, 0, time.UTC))); err != nil {
		t.Fatal(err)
	}
	histTicketLedger := read(202, "?party=DG3")
	var t98ID, t98Amount, t98Cents, t98Kg int64
	for _, tkt := range histTicketLedger.Tickets {
		if tkt.Number == "T98" && tkt.State == "open" {
			t98ID = tkt.ID
			t98Amount = tkt.Amount
			t98Cents = tkt.Cents
			t98Kg = tkt.Kg
		}
	}
	if t98ID == 0 {
		t.Fatalf("missing open T98 ticket for DG3: %+v", histTicketLedger.Tickets)
	}
	var legacyPayID int64
	if err := db.GORM.Raw("INSERT INTO dg_payment(party,account,submitted_by,state,reason,confirmed_by,confirmed_at) VALUES ('DG3','A',203,'paid','历史说明',201,now()) RETURNING id").Scan(&legacyPayID).Error; err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO dg_line(payment_id,ticket_id,day,kg,cents,amount,booked,booked_by,booked_at) VALUES (?,?,?,?,?,?,true,202,now())",
		legacyPayID, t98ID, "2025-01-05", t98Kg, t98Cents, t98Amount)
	var legacyProofID int64
	if err := db.GORM.Raw("INSERT INTO dg_proof(payment_id,sort_order,proof) VALUES (?,0,?) RETURNING id", legacyPayID, img).Scan(&legacyProofID).Error; err != nil {
		t.Fatal(err)
	}
	exec("INSERT INTO dg_transfer(id,payment_id,amount,proof,serial,received) OVERRIDING SYSTEM VALUE VALUES (?,?,?,?,'SERIAL-DG3-002','2025-02-10')",
		legacyProofID, legacyPayID, t98Amount, img)
	exec(`SELECT setval(pg_get_serial_sequence('dg_transfer','id'), COALESCE((SELECT MAX(id) FROM dg_transfer),1), true)`)
	exec(`INSERT INTO dg_event(actor,request_id,fingerprint,action,details) VALUES (202, ?, '\x02', 'confirm', ?::jsonb)`,
		uuid.NewString(), fmt.Sprintf(`{"action":"confirm","paymentId":%d}`, legacyPayID))

	gmPrivacyCheck := read(201, "?party=DG3")
	for _, payItem := range gmPrivacyCheck.Payments {
		if payItem.State != "returned" && payItem.Reason != "" {
			t.Fatalf("GM ledger leaked non-return reason: %+v", payItem)
		}
		for _, tr := range payItem.Transfers {
			if tr.Received != "" || tr.Serial != "" {
				t.Fatalf("GM ledger leaked transfer details: %+v", tr)
			}
		}
	}
	custPrivacyCheck := read(203, "")
	for _, payItem := range custPrivacyCheck.Payments {
		if payItem.State != "returned" && payItem.Reason != "" {
			t.Fatalf("customer ledger leaked non-return reason: %+v", payItem)
		}
	}
	// Create an open ticket on DG3 to test open statement export.
	if _, err := r.ApplyChange(ctx, statementTicket("DG", "T100", "C100", "outbound", "DG3", "丙", "C-M-0006", "酒糟", 12000, 10000, 0, time.Date(2025, 1, 6, 6, 0, 0, 0, time.UTC))); err != nil {
		t.Fatal(err)
	}
	openDG3 := read(202, "?party=DG3")
	var openDG3TicketID int64
	for _, tkt := range openDG3.Tickets {
		if tkt.Number == "T100" && tkt.State == "open" {
			openDG3TicketID = tkt.ID
		}
	}
	if openDG3TicketID == 0 {
		t.Fatalf("missing open T100 ticket for DG3: %+v", openDG3.Tickets)
	}

	var receiptsRes struct{ Data s.ReceiptsResponse }
	if err := json.Unmarshal(call(202, "grain-settlement/receipts?account=A&serial=DG3", nil, "", 200), &receiptsRes); err != nil {
		t.Fatal(err)
	}
	if receiptsRes.Data.TotalCount != 1 || len(receiptsRes.Data.Items) != 1 || receiptsRes.Data.Items[0].Serial != "SERIAL-DG3-002" {
		t.Fatalf("unexpected receipts response: %+v", receiptsRes.Data)
	}

	checkXLSX := func(user int64, path string, wants ...string) {
		t.Helper()
		raw := call(user, path, nil, "", 200)
		zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
		if err != nil {
			t.Fatalf("%s invalid xlsx zip: %v", path, err)
		}
		entries := map[string]string{}
		for _, f := range zr.File {
			rc, _ := f.Open()
			content, _ := io.ReadAll(rc)
			_ = rc.Close()
			entries[f.Name] = string(content)
		}
		sheet, ok := entries["xl/worksheets/sheet1.xml"]
		if !ok {
			t.Fatalf("%s xlsx missing sheet1.xml", path)
		}
		if entries["xl/styles.xml"] == "" {
			t.Fatalf("%s xlsx missing xl/styles.xml", path)
		}
		for _, w := range wants {
			if !strings.Contains(sheet, w) {
				t.Fatalf("%s xlsx missing %q in %s", path, w, sheet)
			}
		}
	}
	checkXLSX(202, "grain-settlement/exports/summary", "合计", `t="n"`)
	checkXLSX(202, "grain-settlement/exports/tickets", "T99", `t="n"`)
	checkXLSX(202, "grain-settlement/exports/receipts", "SERIAL-DG3-002", `<c r="F2" t="n" s="1"><v>`)
	checkXLSX(202, fmt.Sprintf("grain-settlement/exports/statement?party=DG3&ticketIds=%d", openDG3TicketID), "T100", `t="n"`)

	// Opening ledger keeps voided historical opening tickets visible with state=void.
	exec("UPDATE wb_cloud_ticket SET status='void' WHERE id=?", hist.Tickets[2].ID)
	openingAfterVoid := read(202, "?opening=true")
	if len(openingAfterVoid.Tickets) != 1 || openingAfterVoid.Tickets[0].State != "void" {
		t.Fatalf("expected 1 void opening ticket, got %+v", openingAfterVoid.Tickets)
	}
}

func TestPostgresGrainSettlementOpeningAdjustmentAndDaysConfig(t *testing.T) {
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()
	exec := func(q string, args ...any) {
		t.Helper()
		if err := db.GORM.Exec(q, args...).Error; err != nil {
			t.Fatal(err)
		}
	}
	for i, role := range []string{"GM", "FINANCE", "DG_CUSTOMER"} {
		id := 401 + i
		exec("INSERT INTO sys_user(id,username,nickname,password) VALUES (?,?,?,?)", id, fmt.Sprint(id), role, "unused")
		exec("INSERT INTO sys_user_role(user_id,role_id) SELECT ?,id FROM sys_role WHERE role_code=?", id, role)
	}
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('P1','客户甲','company',true)")
	r := weighbridge.NewRepository(db.GORM)
	ctx := context.Background()
	if _, err := r.CreateSite(ctx, weighbridge.SiteInput{Code: "S1", Name: "一厂"}, audit.Event{Action: "save", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: 1}}); err != nil {
		t.Fatal(err)
	}
	// Four valid tickets on business days 2025-01-01, 2025-01-02, 2025-01-03, 2025-01-04.
	for i := range 4 {
		n := fmt.Sprint(i + 1)
		if _, err := r.ApplyChange(ctx, statementTicket("S1", "OT"+n, "晋A00"+n, "outbound", "P1", "客户甲", "C-M-0006", "酒糟", 11000, 10000, 0, time.Date(2025, 1, i+1, 6, 0, 0, 0, time.UTC))); err != nil {
			t.Fatal(err)
		}
	}

	router := gin.New()
	g := router.Group("/api/v1")
	s.New(db.GORM).Register(g)
	call := func(user int64, path string, in any, key string, status int) []byte {
		t.Helper()
		method := "GET"
		if in != nil {
			method = "POST"
		}
		body, _ := json.Marshal(in)
		req := httptest.NewRequest(method, "/api/v1/"+path, bytes.NewReader(body)).WithContext(auth.ContextWithPrincipal(ctx, auth.Principal{UserID: user}))
		req.Header.Set("Idempotency-Key", key)
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%d %s %s: got %d %s", user, path, body, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	cmd := func(user int64, c s.Command, status int) []byte {
		t.Helper()
		return call(user, "grain-settlement/commands", c, uuid.NewString(), status)
	}
	read := func(user int64, q string) s.Ledger {
		t.Helper()
		var res struct{ Data s.Ledger }
		if err := json.Unmarshal(call(user, "grain-settlement/ledger"+q, nil, "", 200), &res); err != nil {
			t.Fatal(err)
		}
		return res.Data
	}

	cmd(1, s.Command{Action: "bind", UserID: 403, Party: "P1", Account: "ACC1"}, 200)
	cmd(401, s.Command{Action: "price", Day: "2025-01-01", Cents: 100}, 200)

	// 1. In-place set_days writes directly to sys_config (single source of truth).
	cmd(403, s.Command{Action: "set_days", Days: 7}, 403)
	cmd(401, s.Command{Action: "set_days", Days: 7}, 403)
	cmd(402, s.Command{Action: "set_days", Days: 0}, 400)
	cmd(402, s.Command{Action: "set_days", Days: 36501}, 400)
	cmd(402, s.Command{Action: "set_days", Days: 12}, 200)
	var cfgVal string
	if err := db.GORM.Raw("SELECT config_value FROM sys_config WHERE config_key='grain.settlement-days' AND deleted=0 AND status=1").Scan(&cfgVal).Error; err != nil || cfgVal != "12" {
		t.Fatalf("expected sys_config=12, got %q err=%v", cfgVal, err)
	}
	if got := read(402, ""); got.Days != 12 {
		t.Fatalf("expected ledger.days=12, got %d", got.Days)
	}
	cmd(1, s.Command{Action: "set_days", Days: 9}, 200)
	if got := read(402, ""); got.Days != 9 {
		t.Fatalf("expected admin set_days=9, got %d", got.Days)
	}

	// 2. update_start fails before initial start.
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-02"}, 400)

	// Initial start at 2025-01-03 with OT1 (2025-01-01) as opening.
	allHist := read(402, "?history=true&to=2025-01-04")
	byNo := map[string]int64{}
	for _, tkt := range allHist.Tickets {
		byNo[tkt.Number] = tkt.ID
	}
	cmd(402, s.Command{Action: "start", Day: "2025-01-03", Tickets: []int64{byNo["OT1"]}}, 200)
	// Non-finance cannot adjust start.
	cmd(401, s.Command{Action: "update_start", Day: "2025-01-02"}, 403)
	cmd(403, s.Command{Action: "update_start", Day: "2025-01-02"}, 403)

	// After start, ?history=true&to=2025-01-03 returns all eligible tickets <= 2025-01-03 (including opening OT1 and post-start OT3).
	cand := read(402, "?history=true&to=2025-01-03")
	if len(cand.Tickets) != 3 {
		t.Fatalf("expected 3 candidate tickets <= 2025-01-03, got %d: %+v", len(cand.Tickets), cand.Tickets)
	}

	// Without active payments, moving start later (2025-01-03 -> 2025-01-04) and changing opening to [OT1, OT2] succeeds.
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-04", Tickets: []int64{byNo["OT1"], byNo["OT2"]}}, 200)
	afterLater := read(402, "")
	if afterLater.Start != "2025-01-04" || afterLater.StartInfo == nil || afterLater.StartInfo.OpeningCount != 2 || afterLater.StartInfo.UpdatedAt == nil || afterLater.StartInfo.MaxDay != "" {
		t.Fatalf("unexpected ledger after moving start later: %+v", afterLater.StartInfo)
	}
	// Ledger should have OT1, OT2 (opening) + OT4 (day >= 2025-01-04) = 3 tickets.
	if len(afterLater.Tickets) != 3 {
		t.Fatalf("expected 3 tickets in scope, got %d", len(afterLater.Tickets))
	}

	// Move start earlier to 2025-01-02 with opening [OT1].
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-02", Tickets: []int64{byNo["OT1"]}}, 200)
	// Reject opening ticket on or after new start day.
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-02", Tickets: []int64{byNo["OT2"]}}, 400)

	// Submit payment on opening OT1 (2025-01-01) and non-opening OT3 (2025-01-03).
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	img := buf.Bytes()
	cmd(403, s.Command{
		Action:  "submit",
		Tickets: []int64{byNo["OT1"], byNo["OT3"]},
		Prices:  []int64{100, 100},
		Proofs:  [][]byte{img},
	}, 200)

	// MaxDay must now be 2025-01-03 (earliest active non-opening payment ticket).
	withPay := read(402, "")
	if withPay.StartInfo == nil || withPay.StartInfo.MaxDay != "2025-01-03" {
		t.Fatalf("expected maxDay=2025-01-03, got %+v", withPay.StartInfo)
	}
	// Moving start past 2025-01-03 (to 2025-01-04) must be blocked!
	body := cmd(402, s.Command{Action: "update_start", Day: "2025-01-04", Tickets: []int64{byNo["OT1"], byNo["OT3"]}}, 400)
	if !strings.Contains(string(body), "2025-01-03") {
		t.Fatalf("expected earliest active day in error, got %s", string(body))
	}
	// Moving start to 2025-01-03 (equal to MaxDay) succeeds as long as locked opening OT1 is kept; OT2 can also be added.
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-03", Tickets: []int64{byNo["OT2"]}}, 400) // missing locked OT1
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-03", Tickets: []int64{byNo["OT1"], byNo["OT2"]}}, 200)

	// Moving start earlier to 2025-01-01 covers OT1 directly, so dg_opening can become empty.
	cmd(402, s.Command{Action: "update_start", Day: "2025-01-01", Tickets: []int64{}}, 200)
	finalLedger := read(402, "")
	if finalLedger.Start != "2025-01-01" || finalLedger.StartInfo.OpeningCount != 0 || finalLedger.StartInfo.MaxDay != "2025-01-01" {
		t.Fatalf("unexpected final startInfo: %+v", finalLedger.StartInfo)
	}
	if len(finalLedger.Tickets) != 4 {
		t.Fatalf("expected all 4 tickets in scope, got %d", len(finalLedger.Tickets))
	}
}

func TestPostgresGrainSettlementV2Migration(t *testing.T) {
	tmp := startPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()

	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	migrations := filepath.Join(projectRoot(t), "migrations")
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}

	goose.SetTableName("goose_schema_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "schema"), 52); err != nil {
		t.Fatal(err)
	}
	goose.SetTableName("goose_seed_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 45); err != nil {
		t.Fatal(err)
	}

	exec := func(q string, args ...any) {
		t.Helper()
		if _, err := db.SQL.ExecContext(ctx, q, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO sys_user(id,username,nickname,password) VALUES (301,'gm301','总经理','unused'),(302,'cust302','客户','unused')")
	exec("INSERT INTO sys_user_role(user_id,role_id) SELECT 301,id FROM sys_role WHERE role_code='GM'")
	exec("INSERT INTO sys_user_role(user_id,role_id) SELECT 302,id FROM sys_role WHERE role_code='DG_CUSTOMER'")
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('M1','迁客户','company',true)")
	exec("INSERT INTO dg_customer(user_id,party,account) VALUES (302,'M1','ACC')")
	exec("INSERT INTO wb_cloud_site(code,name,enabled) VALUES ('MS','迁厂',true)")
	exec("INSERT INTO wb_cloud_site_code(code,site_code) VALUES ('MS','MS')")
	exec(`INSERT INTO wb_cloud_ticket(id,site_code,issued_site_code,ticket_no,status,direction,plate,issued_at,material_code,party_code,final_net_milli_tonne,snapshot)
 VALUES (701,'MS','MS','MT1','valid','outbound','晋M1',now(),'C-M-0006','M1',10000,'{}'::jsonb),
        (702,'MS','MS','MT2','valid','outbound','晋M2',now(),'C-M-0006','M1',10000,'{}'::jsonb)`)
	exec("INSERT INTO dg_payment(id,party,account,submitted_by,state) OVERRIDING SYSTEM VALUE VALUES (801,'M1','ACC',302,'paid'),(802,'M1','ACC',302,'review')")
	exec("SELECT setval(pg_get_serial_sequence('dg_payment','id'), 802, true)")
	exec("INSERT INTO dg_line(payment_id,ticket_id,day,kg,cents,amount,active) VALUES (801,701,'2025-01-01',10000,100,1000,true),(802,702,'2025-01-02',10000,100,1000,true)")
	exec("INSERT INTO dg_transfer(id,payment_id,amount,proof,serial,received) OVERRIDING SYSTEM VALUE VALUES (901,801,1000,'\\x89504e47'::bytea,'SER-1','2025-01-02'),(902,802,1000,'\\xffd8ff'::bytea,NULL,NULL)")
	exec("SELECT setval(pg_get_serial_sequence('dg_transfer','id'), 902, true)")
	exec(`INSERT INTO dg_event(actor,request_id,fingerprint,action,details) VALUES (301,'11111111-1111-1111-1111-111111111111','\\x01','confirm','{"paymentId":801}'::jsonb)`)

	runMigrations(t, projectRoot(t), tmp.dsn)

	var reviewState string
	if err := db.GORM.Raw("SELECT state FROM dg_payment WHERE id=802").Scan(&reviewState).Error; err != nil || reviewState != "submitted" {
		t.Fatalf("review migration state = %q err=%v, want submitted", reviewState, err)
	}
	var paidRow struct {
		ConfirmedBy *int64
		ConfirmedAt *time.Time
	}
	if err := db.GORM.Raw("SELECT confirmed_by,confirmed_at FROM dg_payment WHERE id=801").Scan(&paidRow).Error; err != nil || paidRow.ConfirmedBy == nil || *paidRow.ConfirmedBy != 301 || paidRow.ConfirmedAt == nil {
		t.Fatalf("paid backfill failed: %+v err=%v", paidRow, err)
	}
	var proofCount int64
	if err := db.GORM.Raw("SELECT count(*) FROM dg_proof WHERE id IN (901,902)").Scan(&proofCount).Error; err != nil || proofCount != 2 {
		t.Fatalf("dg_proof backfill count = %d err=%v", proofCount, err)
	}
	var booked bool
	if err := db.GORM.Raw("SELECT booked FROM dg_line WHERE payment_id=801 AND ticket_id=701").Scan(&booked).Error; err != nil || !booked {
		t.Fatalf("dg_line booked backfill = %v err=%v", booked, err)
	}
	var nextProofID int64
	if err := db.GORM.Raw("INSERT INTO dg_proof(payment_id,sort_order,proof) VALUES (802,1,'\\x89504e47'::bytea) RETURNING id").Scan(&nextProofID).Error; err != nil || nextProofID <= 902 {
		t.Fatalf("dg_proof identity advance failed: id=%d err=%v", nextProofID, err)
	}
}
