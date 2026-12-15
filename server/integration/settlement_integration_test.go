//go:build integration

package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http/httptest"
	"testing"
	"time"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/auth"
	"fenchichun.local/server/internal/mobile"
	s "fenchichun.local/server/internal/settlement"
	"fenchichun.local/server/internal/weighbridge"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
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
	for i, role := range []string{"DG_OWNER", "FINANCE", "DG_CUSTOMER", "DG_CUSTOMER"} {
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
	receipts := func(want int64) {
		t.Helper()
		var out struct{ Data mobile.Workspace }
		if err := json.Unmarshal(call(202, "app/workspace", nil, "", 200), &out); err != nil {
			t.Fatal(err)
		}
		for _, q := range out.Data.Queues {
			if q.ModuleID != "grain-settlement" {
				continue
			}
			if !q.Available || q.Total != want || len(q.Items) != int(want) {
				t.Fatal("receipt batches", q)
			}
			if want == 1 && (q.Items[0].AmountFen == nil || *q.Items[0].AmountFen != 303) {
				t.Fatal("receipt total", q)
			}
			return
		}
		t.Fatal("missing finance receipts")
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
	pay := s.Command{Action: "submit", Tickets: []int64{l.Tickets[0].ID, l.Tickets[1].ID}, Prices: []int64{200, 101}, Transfers: []s.Transfer{{Amount: 200, Proof: b.Bytes()}, {Amount: 103, Proof: b.Bytes()}}}
	bad := pay
	bad.Transfers = []s.Transfer{{Amount: 303}}
	cmd(203, bad, 400)
	bad.Transfers = []s.Transfer{{Amount: 302, Proof: b.Bytes()}}
	cmd(203, bad, 400)
	bad = pay
	bad.Prices = []int64{199, 101}
	cmd(203, bad, 409)
	cmd(202, pay, 403)
	cmd(204, pay, 409)
	cmd(203, pay, 200)
	receipts(1)
	messages(203, inbox, 0, 0)
	call(203, detail, struct{}{}, uuid.NewString(), 403)
	id := read(203, "").Payments[0].ID
	cmd(203, s.Command{Action: "withdraw", PaymentID: id}, 200)
	receipts(0)
	key := uuid.NewString()
	for range 2 {
		call(203, commands, pay, key, 200)
	}
	cmd(203, pay, 409)
	p := read(202, "").Payments[0]
	path := fmt.Sprint("grain-settlement/proofs/", p.Transfers[0].ID)
	call(204, path, nil, "", 403)
	call(202, path, nil, "", 200)
	cmd(202, s.Command{Action: "review", PaymentID: p.ID}, 200)
	receipts(1)
	cmd(203, s.Command{Action: "withdraw", PaymentID: p.ID}, 409)
	confirm := s.Command{Action: "confirm", PaymentID: p.ID, Transfers: []s.Transfer{{ID: p.Transfers[0].ID, Serial: "X", Received: "2025-02-01"}, {ID: p.Transfers[1].ID, Serial: "X", Received: "2025-02-02"}}}
	cmd(202, confirm, 409)
	confirm.Transfers[1].Serial = "Y"
	confirmKey := uuid.NewString()
	for range 2 {
		call(202, commands, confirm, confirmKey, 200)
	}
	receipts(0)
	messages(203, inbox, 1, 1)
	cmd(201, s.Command{Action: "price", Party: "DG1", Day: "2025-01-02", Cents: 300}, 200)
	if got := read(203, ""); got.Total.Paid != 303 || got.Total.Received != 303 {
		t.Fatal(got)
	}
	cmd(202, s.Command{Action: "reverse", PaymentID: p.ID}, 400)
	if got := read(203, "?from=2025-02-01&to=2025-02-01"); got.Total.Received != 200 || got.Total.Count != 0 {
		t.Fatal(got)
	}
	cmd(202, s.Command{Action: "reverse", PaymentID: p.ID, Reason: "错账"}, 200)
	cmd(202, s.Command{Action: "return", PaymentID: p.ID, Reason: "核对"}, 200)
	if got := read(203, ""); got.Total.Open != 404 || got.Total.Received != 0 {
		t.Fatal(got)
	}

	messages(203, inbox, 7, 5)
	pay.Prices = []int64{300, 101}
	pay.Transfers[0].Amount = 301
	cmd(203, pay, 200)
	changed := read(203, "").Payments[0]
	cmd(202, s.Command{Action: "review", PaymentID: changed.ID}, 200)
	exec("UPDATE wb_cloud_ticket SET status='void' WHERE ticket_no='T2'")
	exec(`INSERT INTO wb_cloud_ticket(site_code,issued_site_code,ticket_no,previous_site_code,previous_ticket_no,status,direction,plate,issued_at,material_code,party_code,final_net_milli_tonne,snapshot)
 SELECT site_code,issued_site_code,'T4',issued_site_code,ticket_no,'valid',direction,plate,issued_at,material_code,party_code,final_net_milli_tonne,snapshot FROM wb_cloud_ticket WHERE ticket_no='T2'`)
	if got := read(203, ""); got.Total.Count != 1 || !got.Payments[0].Changed {
		t.Fatal(got)
	}
	confirm.PaymentID = changed.ID
	for i := range confirm.Transfers {
		confirm.Transfers[i].ID = changed.Transfers[i].ID
	}
	cmd(202, confirm, 409)
	cmd(202, s.Command{Action: "return", PaymentID: changed.ID, Reason: "已重开"}, 200)
	// A replacement becomes payable only after finance releases its predecessor.
	if got := read(203, ""); got.Total.Count != 2 || got.Total.Open != 404 {
		t.Fatal(got)
	}
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DG3','丙','company',true)")
	cmd(1, s.Command{Action: "bind", UserID: 203, Party: "DG3", Account: "A"}, 200)
	messages(203, inbox, 0, 0)
	call(203, detail, struct{}{}, uuid.NewString(), 403)
}
