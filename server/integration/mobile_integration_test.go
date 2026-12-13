//go:build integration

package integration

import (
	"bufio"
	"encoding/json"
	"fenchichun.local/server/internal/app"
	"fenchichun.local/server/internal/finance"
	"fenchichun.local/server/internal/grainintake"
	"fenchichun.local/server/internal/mobile"
	"fenchichun.local/server/internal/notification"
	"fenchichun.local/server/internal/settlement"
	"fenchichun.local/server/internal/workflow"
	"fmt"
	"gorm.io/gorm"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func mobileRouter(t *testing.T) (http.Handler, *gorm.DB) {
	t.Helper()
	tmp := startMigratedPostgres(t)
	database := openTemporaryDatabase(t, tmp.dsn)
	t.Cleanup(func() { database.Close() })
	db := database.GORM
	d := testDependencies(t, database, t.TempDir())
	d.Mobile = mobile.New(db)
	d.Settlement = settlement.New(db)
	d.GrainIntake = grainintake.NewHandler(grainintake.NewService(grainintake.NewRepository(db)))
	notices := notification.NewRepository(db)
	wf := workflow.NewService(workflow.NewRepository(db).WithMessages(notices))
	repo := finance.NewRepository(db).WithMessages(notices)
	fin := finance.NewService(repo, wf)
	fin.SetM2Store(repo)
	wf.SetCallback(fin)
	wf.SetRiskContextLoader(fin)
	d.Workflow = workflow.NewHandler(wf)
	d.Finance = finance.NewHandler(fin)
	router, err := app.Build(testAPIConfig(), database, d)
	if err != nil {
		t.Fatal(err)
	}
	return router, db
}

func TestPostgresMobileAccess(t *testing.T) {
	router, db := mobileRouter(t)
	token := loginAdmin(t, router)
	exec := func(query string) {
		t.Helper()
		if err := db.Exec(query).Error; err != nil {
			t.Fatal(err)
		}
	}
	call := func(path, body string, code int) string {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "PUT"
		}
		res := serveJSON(router, method, "/api/v1/"+path, body, token)
		var out struct {
			Code int
			Data json.RawMessage
		}
		if err := json.Unmarshal(res.Body.Bytes(), &out); err != nil || out.Code != code {
			t.Fatalf("%s expected %d got %d: %.280s", path, code, res.Code, res.Body.String())
		}
		return string(out.Data)
	}
	const prefs = "app/me/preferences"
	expect := func(value, fragment string) {
		t.Helper()
		if !strings.Contains(value, fragment) {
			t.Fatalf("missing %s in %.300s", fragment, value)
		}
	}
	expect(call("auth/me", "", 200), `"appIdentity":"employee"`)
	expect(call(prefs, "", 200), `"moduleIds":null`)
	call(prefs, `{"moduleIds":[]}`, 200)
	expect(call(prefs, "", 200), `"moduleIds":[]`)
	call(prefs, `{"moduleIds":["finance-dashboard","finance-dashboard"]}`, 400)
	call(prefs, `{"moduleIds":["unknown"]}`, 403)
	call(prefs, `{"moduleIds":[],"primaryAction":"unknown"}`, 403)
	call(prefs, `{"moduleIds":["a","b","c","d","e","f","g","h","i"]}`, 400)
	call(prefs, `{"moduleIds":["finance-dashboard","finance-requests"],"primaryAction":"finance-dashboard"}`, 200)
	token = loginAdmin(t, router)
	expect(call(prefs, "", 200), `"moduleIds":["finance-dashboard","finance-requests"]`)
	call("app/workspace", "", 200)
	exec("INSERT INTO sys_user_role(user_id,role_id) SELECT 1,id FROM sys_role WHERE role_code='DG_CUSTOMER'")
	expect(call("auth/me", "", 200), `"appIdentity":"restricted"`)
	call("app/workspace", "", 403)
	exec("INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DGTEST','甲','company',true)")
	exec("INSERT INTO dg_customer(user_id,party,account) VALUES(1,'DGTEST','secret-account')")
	me := call("auth/me", "", 200)
	expect(me, `"appIdentity":"customer"`)
	expect(me, `"moduleIds":[]`)
	if strings.Contains(me, "secret-account") || strings.Contains(me, "ADMIN") {
		t.Fatal("customer received internal data")
	}
	for _, path := range []string{prefs, "app/workspace", "app/messages", "system/user/page", "system/notification/page", "finance/payment-requests", "grain-intake/trips"} {
		call(path, "", 403)
	}
	call("system/user/me/avatar", `{"avatar":"https://example.org/a.png"}`, 400)
	call("system/user/me/avatar", `{"avatar":"/app-avatars/sun.svg"}`, 200)
	expect(call("auth/me", "", 200), "/app-avatars/sun.svg")
	call("system/user/me/password", `{"oldPassword":"admin123","newPassword":"mobile-test-123"}`, 200)
	call("auth/me", "", 401)
	token = loginUser(t, router, "admin", "mobile-test-123")
	exec("UPDATE wb_cloud_party SET enabled=false WHERE code='DGTEST'")
	expect(call("auth/me", "", 200), `"appIdentity":"restricted"`)
	exec("DELETE FROM sys_user_role WHERE user_id=1 AND role_id IN (SELECT id FROM sys_role WHERE role_code='DG_CUSTOMER')")
	expect(call("auth/me", "", 200), `"appIdentity":"restricted"`)
	call("system/user/page", "", 403)
}

func TestPostgresMobileQueues(t *testing.T) {
	router, db := mobileRouter(t)
	exec := func(sql string) {
		t.Helper()
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO wb_cloud_site(code,name,enabled) VALUES('MX','甲',true),('MY','乙',true),('MZ','丙',false)")
	exec(`INSERT INTO grain_trip(number,plate,site_code,material_code,material_name,inspection_method,visual_conclusion,created_by,exited_at)
 SELECT 'MT-'||n,'晋A'||n,case when n=31 then 'MZ' when n%2=0 then 'MX' else 'MY' end,'C-M-0010','原粮',
 case when n<=25 or n=31 then 'lab' else 'visual' end,
 case when n in (26,27) then 'accept' when n in (28,29) then 'reject' else '' end,
 1,case when n=29 then now() end FROM generate_series(1,31)n`)
	token := loginAdmin(t, router)
	call := func(path, body string) json.RawMessage {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		out := serveJSON(router, method, "/api/v1/"+path, body, token)
		var result struct {
			Code int
			Data json.RawMessage
		}
		if json.Unmarshal(out.Body.Bytes(), &result) != nil || result.Code != 200 {
			t.Fatalf("%s %.300s", path, out.Body.String())
		}
		return result.Data
	}
	for _, tc := range []struct {
		site              string
		lab, store, guard int64
	}{{"", 25, 2, 1}, {"MX", 12, 1, 1}, {"MY", 13, 1, 0}, {"MZ", 0, 0, 0}, {"unknown", 0, 0, 0}} {
		suffix := ""
		if tc.site != "" {
			suffix = "?siteCode=" + tc.site
		}
		var workspace mobile.Workspace
		if err := json.Unmarshal(call("app/workspace"+suffix, ""), &workspace); err != nil {
			t.Fatal(err)
		}
		want := map[string]int64{"grain-intake-guard": tc.guard, "grain-intake-lab": tc.lab, "grain-intake-store": tc.store}
		for _, q := range workspace.Queues {
			n, ok := want[q.ModuleID]
			if !ok {
				continue
			}
			if !q.Available || q.Total != n || len(q.Items) != int(min(n, 2)) {
				t.Fatalf("%s %+v", tc.site, q)
			}
			delete(want, q.ModuleID)
		}
		if len(want) > 0 {
			t.Fatalf("missing queues %v: %+v", want, workspace)
		}
	}
	var page grainintake.TripPage
	if err := json.Unmarshal(call("grain-intake/trips?queue=lab&page=2&pageSize=20", ""), &page); err != nil || len(page.Records) != 5 || page.Total != 25 {
		t.Fatal("second page mismatch", err, page.Total)
	}
	exec("INSERT INTO sys_user_role(user_id,role_id) SELECT 1,id FROM sys_role WHERE role_code='BOSS' ON CONFLICT DO NOTHING")
	exec("INSERT INTO sys_user(id,username,nickname,password) SELECT 890,'mobilebiz','经办',password FROM sys_user WHERE id=1")
	exec("INSERT INTO sys_user_role(user_id,role_id) SELECT 890,id FROM sys_role WHERE role_code='BIZ_STAFF'")
	exec(`INSERT INTO fin_payment_request(id,company_id,request_no,expense_type_id,party_id,payee_name_snapshot,amount,applicant_id,purpose)
 SELECT 810+n,(SELECT id FROM fin_company LIMIT 1),'AP'||n,(SELECT id FROM fin_expense_type WHERE code='OFFICE'),(SELECT id FROM wb_cloud_party WHERE code='C-P-0001'),'验收收款方',100+n,890,'验收事由'||n FROM generate_series(1,3)n`)
	token = loginUser(t, router, "mobilebiz", "admin123")
	for _, id := range []string{"811", "812", "813"} {
		call("finance/payment-requests/"+id+"/submit", "{}")
	}
	token = loginAdmin(t, router)
	for n := 3; n >= 0; n-- {
		var tasks workflow.TaskPage
		if err := json.Unmarshal(call("workflow/tasks/pending?pageSize=2", ""), &tasks); err != nil || tasks.Total != int64(n) || len(tasks.Records) != min(n, 2) {
			t.Fatalf("tasks mismatch %v %+v", err, tasks)
		}
		if n == 0 {
			break
		}
		task := tasks.Records[0]
		if task.RiskContext == nil {
			t.Fatal("missing business summary")
		}
		call(fmt.Sprintf("workflow/tasks/%d/approve", task.TaskID), "{}")
	}
	var total int64
	if err := db.Raw("SELECT count(*) FROM sys_notification WHERE source_type='BUSINESS' AND jump_path LIKE '%requestId=81%'").Scan(&total).Error; err != nil || total != 6 {
		t.Fatalf("approval notifications %d %v", total, err)
	}
}

func TestPostgresMobileEvents(t *testing.T) {
	router, db := mobileRouter(t)
	token := loginAdmin(t, router)
	server := httptest.NewServer(router)
	defer server.Close()
	defer server.CloseClientConnections()
	client := http.Client{Timeout: 5 * time.Second}
	watch := func(path string) *bufio.Scanner {
		req, _ := http.NewRequest("GET", server.URL+"/api/v1/"+path, nil)
		req.Header.Set("Authorization", token)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		if res.StatusCode != 200 {
			res.Body.Close()
			t.Fatal(path, res.StatusCode)
		}
		return bufio.NewScanner(res.Body)
	}
	expect := func(stream *bufio.Scanner, event string) {
		t.Helper()
		if !stream.Scan() || stream.Text() != `data: {"type":"`+event+`"}` || !stream.Scan() || stream.Text() != "" {
			t.Fatalf("expected %s %q %v", event, stream.Text(), stream.Err())
		}
	}
	staff := watch("system/notification/events")
	expect(staff, "ready")
	serveJSON(router, "POST", "/api/v1/app/messages/read-all", "{}", token)
	expect(staff, "read")
	for _, sql := range []string{
		"INSERT INTO sys_user_role(user_id,role_id) SELECT 1,id FROM sys_role WHERE role_code='DG_CUSTOMER'",
		"INSERT INTO wb_cloud_party(code,name,nature,is_customer) VALUES ('DGTEST','甲','company',true)",
		"INSERT INTO dg_customer(user_id,party,account) VALUES(1,'DGTEST','hidden')",
	} {
		if err := db.Exec(sql).Error; err != nil {
			t.Fatal(err)
		}
	}
	if res := serveJSON(router, "GET", "/api/v1/system/notification/events", "", token); res.Code != 403 {
		t.Fatal("customer could open employee stream")
	}
	customer := watch("grain-settlement/messages/events")
	expect(customer, "ready")
	serveJSON(router, "POST", "/api/v1/grain-settlement/messages/read-all", "{}", token)
	expect(customer, "settlement")
}

func TestPostgresMobileReadAllSnapshot(t *testing.T) {
	router, db := mobileRouter(t)
	token := loginAdmin(t, router)
	const path = "/api/v1/app/messages"
	// Block the first write after the repeatable-read snapshot has been taken.
	// A new announcement committed before the second write must remain unread.
	tx := db.Begin()
	defer tx.Rollback()
	if err := tx.Exec("LOCK TABLE sys_notification_recipient IN SHARE MODE").Error; err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() { done <- serveJSON(router, "POST", path+"/read-all", "{}", token).Code }()
	deadline := time.Now().Add(5 * time.Second)
	for {
		var blocked bool
		if err := tx.Raw("SELECT EXISTS (SELECT FROM pg_locks WHERE relation='sys_notification_recipient'::regclass AND NOT granted AND mode='RowExclusiveLock')").Scan(&blocked).Error; err != nil {
			t.Fatal(err)
		}
		if blocked {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("read-all did not reach first write")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := tx.Exec("INSERT INTO sys_announcement(title,content,scope,status,publisher_id,publish_time) VALUES ('并发新公告','正文','INTERNAL','PUBLISHED',1,now())").Error; err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit().Error; err != nil {
		t.Fatal(err)
	}
	if code := <-done; code != 200 {
		t.Fatal(code)
	}
	res := serveJSON(router, "GET", path+"?category=notice&unread=true", "", token)
	if !strings.Contains(res.Body.String(), "并发新公告") {
		t.Fatal(res.Body.String())
	}
}
