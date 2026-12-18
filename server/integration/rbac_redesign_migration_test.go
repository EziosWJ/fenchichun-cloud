//go:build integration

package integration

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/app"
	"fenchichun.local/server/internal/filemgmt"
	"fenchichun.local/server/internal/finance"
	"fenchichun.local/server/internal/notification"
	"fenchichun.local/server/internal/patrol"
	"fenchichun.local/server/internal/weighbridge"
	"fenchichun.local/server/internal/workflow"
	"github.com/pressly/goose/v3"
)

func TestPostgresRBACRedesignMigrationAndUpgrade(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required for PostgreSQL integration tests")
	}

	temporary := startPostgres(t)
	db := openTemporaryDatabase(t, temporary.dsn)
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	migrations := filepath.Join(projectRoot(t), "migrations")
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}

	// Simulate an existing production database before 00051 / 00044.
	goose.SetTableName("goose_schema_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "schema"), 50); err != nil {
		t.Fatal(err)
	}
	goose.SetTableName("goose_seed_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 43); err != nil {
		t.Fatal(err)
	}

	for _, sql := range []string{
		`INSERT INTO sys_user(id, username, nickname, password, status, deleted)
		 SELECT 9101, 'legacy_gm', '原审批老板', password, 1, 0 FROM sys_user WHERE id = 1`,
		`INSERT INTO sys_user_role(user_id, role_id)
		 SELECT 9101, id FROM sys_role WHERE role_code IN ('BOSS', 'DG_OWNER')`,
		`INSERT INTO sys_user(id, username, nickname, password, status, deleted)
		 SELECT 9102, 'legacy_dg_cashier', '互斥兼容测试', password, 1, 0 FROM sys_user WHERE id = 1`,
		`INSERT INTO sys_user_role(user_id, role_id)
		 SELECT 9102, id FROM sys_role WHERE role_code IN ('DG_OWNER', 'CASHIER')`,
		`INSERT INTO sys_role(id, role_name, role_code, status, sort_order, is_builtin, deleted)
		 VALUES (9201, '酒糟周报自定义', 'LEGACY_STATS_CUSTOM', 1, 99, 0, 0)`,
		`INSERT INTO sys_role_menu(role_id, menu_id)
		 SELECT 9201, id FROM sys_menu WHERE permission_code = 'distiller-grains:week' AND deleted = 0`,
	} {
		if _, err := db.SQL.ExecContext(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}

	// Run full migrations twice to verify upgrade and idempotency.
	runMigrations(t, projectRoot(t), temporary.dsn)
	runMigrations(t, projectRoot(t), temporary.dsn)

	var builtinRoles []string
	if err := db.GORM.Table("sys_role").
		Where("is_builtin = 1 AND deleted = 0").
		Order("sort_order ASC, id ASC").
		Pluck("role_code", &builtinRoles).Error; err != nil {
		t.Fatal(err)
	}
	wantRoles := []string{
		"ADMIN", "GM", "FINANCE", "CASHIER", "BIZ_STAFF",
		"STORE", "LAB", "GUARD", "PATROL", "PATROL_ADMIN", "DG_CUSTOMER",
	}
	if strings.Join(builtinRoles, ",") != strings.Join(wantRoles, ",") {
		t.Fatalf("builtin roles = %v, want %v", builtinRoles, wantRoles)
	}

	var obsoleteCount int64
	if err := db.GORM.Table("sys_role").Where("role_code IN ?", []string{"BOSS", "DG_OWNER", "GRAIN_OUT"}).Count(&obsoleteCount).Error; err != nil || obsoleteCount != 0 {
		t.Fatalf("obsolete role count = %d err=%v", obsoleteCount, err)
	}

	var legacyRoles []string
	if err := db.GORM.Table("sys_user_role ur").
		Joins("JOIN sys_role r ON r.id = ur.role_id").
		Where("ur.user_id = ?", 9101).
		Pluck("r.role_code", &legacyRoles).Error; err != nil {
		t.Fatal(err)
	}
	if len(legacyRoles) != 1 || legacyRoles[0] != "GM" {
		t.Fatalf("legacy user roles after upgrade = %v, want [GM]", legacyRoles)
	}

	var dgCashierRoles []string
	if err := db.GORM.Table("sys_user_role ur").
		Joins("JOIN sys_role r ON r.id = ur.role_id").
		Where("ur.user_id = ?", 9102).
		Order("r.role_code ASC").
		Pluck("r.role_code", &dgCashierRoles).Error; err != nil {
		t.Fatal(err)
	}
	if len(dgCashierRoles) != 1 || dgCashierRoles[0] != "CASHIER" {
		t.Fatalf("DG_OWNER+CASHIER roles after upgrade = %v, want [CASHIER]", dgCashierRoles)
	}

	var customStatsPerms []string
	if err := db.GORM.Table("sys_role_menu rm").
		Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0").
		Where("rm.role_id = ?", 9201).
		Order("m.permission_code ASC").
		Pluck("m.permission_code", &customStatsPerms).Error; err != nil {
		t.Fatal(err)
	}
	if strings.Join(customStatsPerms, ",") != "distiller-grains,weighbridge:analytics" {
		t.Fatalf("migrated custom role perms = %v, want [distiller-grains weighbridge:analytics]", customStatsPerms)
	}

	var disabledSeedUsers int64
	if err := db.GORM.Table("sys_user").
		Where("username IN ? AND deleted = 0 AND status = 0", []string{"lab01", "guard01", "store01"}).
		Count(&disabledSeedUsers).Error; err != nil || disabledSeedUsers != 3 {
		t.Fatalf("disabled untouched seed test users = %d err=%v, want 3", disabledSeedUsers, err)
	}

	var typeCounts []struct {
		MenuType string
		Total    int64
	}
	if err := db.GORM.Table("sys_menu").
		Select("menu_type, COUNT(*) AS total").
		Where("is_builtin = 1 AND deleted = 0").
		Group("menu_type").
		Scan(&typeCounts).Error; err != nil {
		t.Fatal(err)
	}
	counts := map[string]int64{}
	for _, row := range typeCounts {
		counts[row.MenuType] = row.Total
	}
	if counts["DIR"] != 8 || counts["MENU"] != 56 || counts["BUTTON"] != 15 {
		t.Fatalf("menu counts = %+v, want DIR=8 MENU=56 BUTTON=15", counts)
	}

	var topDirs []string
	if err := db.GORM.Table("sys_menu").
		Where("parent_id = 0 AND menu_type = 'DIR' AND is_builtin = 1 AND deleted = 0").
		Order("sort_order ASC, id ASC").
		Pluck("permission_code", &topDirs).Error; err != nil {
		t.Fatal(err)
	}
	wantTopDirs := []string{"system", "ops", "grain-intake", "weighbridge", "finance", "grain-settlement", "patrol", "weighbridge:analytics"}
	if strings.Join(topDirs, ",") != strings.Join(wantTopDirs, ",") {
		t.Fatalf("top DIR order = %v, want %v", topDirs, wantTopDirs)
	}

	var visibleButtons int64
	if err := db.GORM.Table("sys_menu").Where("menu_type = 'BUTTON' AND visible <> 0 AND deleted = 0").Count(&visibleButtons).Error; err != nil || visibleButtons != 0 {
		t.Fatalf("visible BUTTON count = %d err=%v", visibleButtons, err)
	}

	var dgCustomerMenus int64
	if err := db.GORM.Table("sys_role_menu rm").
		Joins("JOIN sys_role r ON r.id = rm.role_id").
		Where("r.role_code = 'DG_CUSTOMER'").
		Count(&dgCustomerMenus).Error; err != nil || dgCustomerMenus != 0 {
		t.Fatalf("DG_CUSTOMER role_menu count = %d err=%v", dgCustomerMenus, err)
	}
}

func TestPostgresRBACRedesignAuthorizationContract(t *testing.T) {
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer func() { _ = db.Close() }()

	deps := testDependencies(t, db, t.TempDir())
	notices := notification.NewRepository(db.GORM)
	wf := workflow.NewService(workflow.NewRepository(db.GORM).WithMessages(notices))
	finRepo := finance.NewRepository(db.GORM).WithMessages(notices)
	fin := finance.NewService(finRepo, wf)
	fin.SetM2Store(finRepo)
	wf.SetCallback(fin)
	wf.SetRiskContextLoader(fin)
	deps.Workflow = workflow.NewHandler(wf)
	deps.Finance = finance.NewHandler(fin)
	deps.Weighbridge = weighbridge.NewHandler(weighbridge.NewService(weighbridge.NewRepository(db.GORM)))
	deps.Patrol = patrol.NewHandler(db.GORM)

	router, err := app.Build(testAPIConfig(), db, deps)
	if err != nil {
		t.Fatalf("app.Build() error = %v", err)
	}
	adminToken := loginAdmin(t, router)

	// 1. ADMIN protection & fallback even when a menu is disabled
	assertEnvelopeCode(t, serveJSON(router, http.MethodPatch, "/api/v1/system/role/1/status", `{"status":0}`, adminToken), http.StatusOK, 400, "内置数据受保护")
	assertEnvelopeCode(t, serveJSON(router, http.MethodPut, "/api/v1/system/role/1/menus", `{"menuIds":[]}`, adminToken), http.StatusOK, 400, "内置数据受保护")

	if err := db.GORM.Table("sys_menu").Where("permission_code = ?", "system:config").Update("status", 0).Error; err != nil {
		t.Fatal(err)
	}
	if res := serveJSON(router, http.MethodGet, "/api/v1/system/config/page?page=1&pageSize=10", "", adminToken); res.Code != http.StatusOK {
		t.Fatalf("ADMIN fallback with disabled menu = %d %s", res.Code, res.Body.String())
	}
	if err := db.GORM.Table("sys_menu").Where("permission_code = ?", "system:config").Update("status", 1).Error; err != nil {
		t.Fatal(err)
	}

	roleID := func(code string) int64 {
		var id int64
		if err := db.GORM.Table("sys_role").Select("id").Where("role_code = ? AND deleted = 0", code).Scan(&id).Error; err != nil || id <= 0 {
			t.Fatalf("role %s id=%d err=%v", code, id, err)
		}
		return id
	}
	createUser := func(username string, roleIDs ...int64) string {
		res := serveJSON(router, http.MethodPost, "/api/v1/system/user", fmt.Sprintf(`{"username":%q,"nickname":%q,"status":1}`, username, username), adminToken)
		assertEnvelopeCode(t, res, http.StatusOK, 200, "success")
		var uid int64
		if err := db.GORM.Table("sys_user").Select("id").Where("username = ?", username).Scan(&uid).Error; err != nil || uid <= 0 {
			t.Fatalf("user %s id=%d err=%v", username, uid, err)
		}
		ids, _ := json.Marshal(roleIDs)
		assign := serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/user/%d/roles", uid), fmt.Sprintf(`{"roleIds":%s}`, ids), adminToken)
		assertEnvelopeCode(t, assign, http.StatusOK, 200, "success")
		return loginUser(t, router, username, "admin123")
	}

	// 2. Role mutex conflicts
	testMutexRes := serveJSON(router, http.MethodPost, "/api/v1/system/user", `{"username":"mutex_user","nickname":"互斥测试","status":1}`, adminToken)
	assertEnvelopeCode(t, testMutexRes, http.StatusOK, 200, "success")
	var mutexUID int64
	if err := db.GORM.Table("sys_user").Select("id").Where("username = ?", "mutex_user").Scan(&mutexUID).Error; err != nil {
		t.Fatal(err)
	}
	for _, pair := range [][]int64{
		{roleID("CASHIER"), roleID("FINANCE")},
		{roleID("CASHIER"), roleID("GM")},
		{roleID("DG_CUSTOMER"), roleID("BIZ_STAFF")},
	} {
		payload, _ := json.Marshal(map[string][]int64{"roleIds": pair})
		resp := serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/user/%d/roles", mutexUID), string(payload), adminToken)
		if resp.Code != http.StatusConflict {
			t.Fatalf("role mutex %v = %d %s, want 409", pair, resp.Code, resp.Body.String())
		}
	}

	// 3. BIZ_STAFF boundary checks
	bizToken := createUser("biz_rbac", roleID("BIZ_STAFF"))
	if res := serveJSON(router, http.MethodGet, "/api/v1/system/dept/options", "", bizToken); res.Code != http.StatusOK {
		t.Fatalf("BIZ_STAFF shared dept options = %d %s", res.Code, res.Body.String())
	}
	if res := serveJSON(router, http.MethodGet, "/api/v1/finance/payment-requests?page=1&pageSize=10", "", bizToken); res.Code != http.StatusOK {
		t.Fatalf("BIZ_STAFF payment-requests = %d %s", res.Code, res.Body.String())
	}
	for _, forbiddenPath := range []string{
		"/api/v1/system/role/page",
		"/api/v1/system/login-log/page",
		"/api/v1/patrol/dashboard",
		"/api/v1/material-stats?report=woodChips&period=today",
	} {
		if res := serveJSON(router, http.MethodGet, forbiddenPath, "", bizToken); res.Code != http.StatusForbidden {
			t.Fatalf("BIZ_STAFF GET %s = %d %s, want 403", forbiddenPath, res.Code, res.Body.String())
		}
	}

	// 4. Workflow config user gets GET /system/role/page & /system/user/page only
	wfRoleRes := serveJSON(router, http.MethodPost, "/api/v1/system/role", `{"roleName":"流程专员","roleCode":"WF_ONLY","status":1}`, adminToken)
	assertEnvelopeCode(t, wfRoleRes, http.StatusOK, 200, "success")
	wfRoleID := roleID("WF_ONLY")
	var wfMenuID int64
	if err := db.GORM.Table("sys_menu").Select("id").Where("permission_code = ?", "finance:workflow:config").Scan(&wfMenuID).Error; err != nil || wfMenuID <= 0 {
		t.Fatal(err)
	}
	assertEnvelopeCode(t, serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/role/%d/menus", wfRoleID), fmt.Sprintf(`{"menuIds":[%d]}`, wfMenuID), adminToken), http.StatusOK, 200, "success")
	wfToken := createUser("wf_rbac", wfRoleID)
	for _, allowedPath := range []string{"/api/v1/system/role/page", "/api/v1/system/user/page"} {
		if res := serveJSON(router, http.MethodGet, allowedPath, "", wfToken); res.Code != http.StatusOK {
			t.Fatalf("WF_ONLY GET %s = %d %s", allowedPath, res.Code, res.Body.String())
		}
	}
	if res := serveJSON(router, http.MethodGet, "/api/v1/system/role/1", "", wfToken); res.Code != http.StatusForbidden {
		t.Fatalf("WF_ONLY GET /system/role/1 = %d, want 403", res.Code)
	}

	// 5. Granular material-stats dynamic report guard
	woodRoleRes := serveJSON(router, http.MethodPost, "/api/v1/system/role", `{"roleName":"木片查看","roleCode":"WOOD_VIEW","status":1}`, adminToken)
	assertEnvelopeCode(t, woodRoleRes, http.StatusOK, 200, "success")
	woodRoleID := roleID("WOOD_VIEW")
	var woodMenuID int64
	if err := db.GORM.Table("sys_menu").Select("id").Where("permission_code = ?", "material-stats:wood-chips").Scan(&woodMenuID).Error; err != nil || woodMenuID <= 0 {
		t.Fatal(err)
	}
	assertEnvelopeCode(t, serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/role/%d/menus", woodRoleID), fmt.Sprintf(`{"menuIds":[%d]}`, woodMenuID), adminToken), http.StatusOK, 200, "success")
	woodToken := createUser("wood_rbac", woodRoleID)
	if res := serveJSON(router, http.MethodGet, "/api/v1/material-stats?report=woodChips&period=today", "", woodToken); res.Code != http.StatusOK {
		t.Fatalf("WOOD_VIEW woodChips = %d %s", res.Code, res.Body.String())
	}
	if res := serveJSON(router, http.MethodGet, "/api/v1/material-stats?report=koji&period=today", "", woodToken); res.Code != http.StatusForbidden {
		t.Fatalf("WOOD_VIEW koji = %d, want 403", res.Code)
	}

	// 6. PATROL permission boundaries & DG_CUSTOMER isolation
	patrolToken := createUser("patrol_rbac", roleID("PATROL"))
	if res := serveJSON(router, http.MethodGet, "/api/v1/patrol/my/records", "", patrolToken); res.Code != http.StatusOK {
		t.Fatalf("PATROL my/records = %d %s", res.Code, res.Body.String())
	}
	for _, p := range []string{"/api/v1/patrol/dashboard", "/api/v1/patrol/points"} {
		if res := serveJSON(router, http.MethodGet, p, "", patrolToken); res.Code != http.StatusForbidden {
			t.Fatalf("PATROL GET %s = %d, want 403", p, res.Code)
		}
	}

	custToken := createUser("cust_rbac", roleID("DG_CUSTOMER"))
	for _, p := range []string{"/api/v1/system/dept/options", "/api/v1/system/role/options", "/api/v1/system/role/page"} {
		if res := serveJSON(router, http.MethodGet, p, "", custToken); res.Code != http.StatusForbidden {
			t.Fatalf("DG_CUSTOMER GET %s = %d, want 403", p, res.Code)
		}
	}
	if perms := serveJSON(router, http.MethodGet, "/api/v1/auth/permissions", "", custToken); perms.Code != http.StatusOK || !strings.Contains(perms.Body.String(), `"data":[]`) {
		t.Fatalf("DG_CUSTOMER permissions = %d %s", perms.Code, perms.Body.String())
	}

	menuID := func(code string) int64 {
		var id int64
		if err := db.GORM.Table("sys_menu").Select("id").Where("permission_code = ? AND deleted = 0", code).Scan(&id).Error; err != nil || id <= 0 {
			t.Fatalf("menu %s id=%d err=%v", code, id, err)
		}
		return id
	}
	createCustomRole := func(name, code string, permCodes ...string) int64 {
		res := serveJSON(router, http.MethodPost, "/api/v1/system/role", fmt.Sprintf(`{"roleName":%q,"roleCode":%q,"status":1}`, name, code), adminToken)
		assertEnvelopeCode(t, res, http.StatusOK, 200, "success")
		rid := roleID(code)
		mids := make([]int64, 0, len(permCodes))
		for _, pc := range permCodes {
			mids = append(mids, menuID(pc))
		}
		payload, _ := json.Marshal(map[string][]int64{"menuIds": mids})
		assertEnvelopeCode(t, serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/role/%d/menus", rid), string(payload), adminToken), http.StatusOK, 200, "success")
		return rid
	}

	// 7. finance:dashboard custom role can query finance companies
	finDashRoleID := createCustomRole("财务看板查看", "FIN_DASH_ONLY", "finance:dashboard")
	finDashToken := createUser("fin_dash_rbac", finDashRoleID)
	if res := serveJSON(router, http.MethodGet, "/api/v1/finance/companies", "", finDashToken); res.Code != http.StatusOK {
		t.Fatalf("FIN_DASH_ONLY GET /finance/companies = %d %s, want 200", res.Code, res.Body.String())
	}

	// 8. Empty-report material-stats requires all 4 stats permissions or ADMIN
	if res := serveJSON(router, http.MethodGet, "/api/v1/material-stats?period=today", "", woodToken); res.Code != http.StatusForbidden {
		t.Fatalf("WOOD_VIEW empty-report /material-stats = %d %s, want 403", res.Code, res.Body.String())
	}
	if res := serveJSON(router, http.MethodGet, "/api/v1/material-stats?period=today", "", adminToken); res.Code != http.StatusOK {
		t.Fatalf("ADMIN empty-report /material-stats = %d %s, want 200", res.Code, res.Body.String())
	}

	// 9. Delegated system:user / system:role bounds and DG_CUSTOMER menu lock
	userDelRoleID := createCustomRole("用户协管", "USER_DELEGATE", "system:user")
	userDelToken := createUser("user_del_rbac", userDelRoleID)
	_ = createUser("plain_target_rbac", roleID("BIZ_STAFF"))
	var plainUID int64
	if err := db.GORM.Table("sys_user").Select("id").Where("username = ?", "plain_target_rbac").Scan(&plainUID).Error; err != nil || plainUID <= 0 {
		t.Fatal(err)
	}
	if res := serveJSON(router, http.MethodPatch, "/api/v1/system/user/1/status", `{"status":0}`, userDelToken); res.Code != http.StatusForbidden {
		t.Fatalf("USER_DELEGATE disable admin = %d %s, want 403", res.Code, res.Body.String())
	}
	if res := serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/user/%d/roles", plainUID), fmt.Sprintf(`{"roleIds":[%d]}`, roleID("ADMIN")), userDelToken); res.Code != http.StatusForbidden {
		t.Fatalf("USER_DELEGATE assign ADMIN role = %d %s, want 403", res.Code, res.Body.String())
	}

	roleDelRoleID := createCustomRole("角色协管", "ROLE_DELEGATE", "system:role")
	roleDelToken := createUser("role_del_rbac", roleDelRoleID)
	if res := serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/role/%d/menus", finDashRoleID), fmt.Sprintf(`{"menuIds":[%d]}`, menuID("finance:dashboard")), roleDelToken); res.Code != http.StatusForbidden {
		t.Fatalf("ROLE_DELEGATE grant out-of-scope menu = %d %s, want 403", res.Code, res.Body.String())
	}
	assertEnvelopeCode(t, serveJSON(router, http.MethodPut, fmt.Sprintf("/api/v1/system/role/%d/menus", roleID("DG_CUSTOMER")), fmt.Sprintf(`{"menuIds":[%d]}`, menuID("finance:dashboard")), adminToken), http.StatusOK, 400, "内置数据受保护")

	// 10. Patrol file isolation across generic filemgmt download/view endpoint
	uploadedPatrol, uploadErr := deps.File.UploadContent(
		context.Background(),
		filemgmt.AuditMetadata{ActorID: 1},
		filemgmt.UploadInput{Filename: "patrol.txt", ContentType: "text/plain", Size: 6, Reader: strings.NewReader("patrol")},
		"patrol",
		"",
	)
	if uploadErr != nil {
		t.Fatalf("upload patrol test file: %v", uploadErr)
	}
	if res := serveJSON(router, http.MethodGet, fmt.Sprintf("/api/v1/system/file/%d/view", uploadedPatrol.ID), "", bizToken); res.Code != http.StatusForbidden {
		t.Fatalf("BIZ_STAFF GET patrol file view = %d %s, want 403", res.Code, res.Body.String())
	}
	if res := serveJSON(router, http.MethodGet, fmt.Sprintf("/api/v1/system/file/%d/view", uploadedPatrol.ID), "", adminToken); res.Code != http.StatusOK || res.Body.String() != "patrol" {
		t.Fatalf("ADMIN GET patrol file view = %d %q", res.Code, res.Body.String())
	}

	// 11. Grain settlement 7-menu split for GM and FINANCE
	rolePerms := func(code string) []string {
		var perms []string
		if err := db.GORM.Table("sys_role_menu rm").
			Joins("JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0").
			Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0 AND m.status = 1").
			Where("r.role_code = ? AND m.permission_code LIKE 'grain-settlement%'", code).
			Order("m.permission_code ASC").
			Pluck("m.permission_code", &perms).Error; err != nil {
			t.Fatal(err)
		}
		return perms
	}
	wantGM := []string{
		"grain-settlement",
		"grain-settlement:confirm",
		"grain-settlement:payments",
		"grain-settlement:price",
		"grain-settlement:prices",
		"grain-settlement:summary",
		"grain-settlement:tickets",
	}
	if got := rolePerms("GM"); strings.Join(got, ",") != strings.Join(wantGM, ",") {
		t.Fatalf("GM settlement perms = %v, want %v", got, wantGM)
	}
	wantFinance := []string{
		"grain-settlement",
		"grain-settlement:audit",
		"grain-settlement:opening",
		"grain-settlement:payments",
		"grain-settlement:prices",
		"grain-settlement:receipts",
		"grain-settlement:summary",
		"grain-settlement:tickets",
	}
	if got := rolePerms("FINANCE"); strings.Join(got, ",") != strings.Join(wantFinance, ",") {
		t.Fatalf("FINANCE settlement perms = %v, want %v", got, wantFinance)
	}
}

func TestPostgresGrainSettlement00045DisabledAndDown(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required for PostgreSQL integration tests")
	}

	temporary := startPostgres(t)
	db := openTemporaryDatabase(t, temporary.dsn)
	defer func() { _ = db.Close() }()

	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	migrations := filepath.Join(projectRoot(t), "migrations")
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}

	goose.SetTableName("goose_schema_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "schema"), 51); err != nil {
		t.Fatal(err)
	}
	goose.SetTableName("goose_seed_db_version")
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 44); err != nil {
		t.Fatal(err)
	}

	// Simulate admin having disabled audit & bind buttons before 00045 runs.
	for _, code := range []string{"grain-settlement:audit", "grain-settlement:bind"} {
		if err := db.GORM.Table("sys_menu").Where("permission_code = ?", code).Update("status", 0).Error; err != nil {
			t.Fatal(err)
		}
	}

	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 45); err != nil {
		t.Fatal(err)
	}

	var derivedDisabledCount int64
	if err := db.GORM.Table("sys_role_menu rm").
		Joins("JOIN sys_role r ON r.id = rm.role_id AND r.deleted = 0").
		Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0").
		Where("r.role_code = 'FINANCE' AND m.permission_code IN ?", []string{"grain-settlement:receipts", "grain-settlement:opening"}).
		Count(&derivedDisabledCount).Error; err != nil || derivedDisabledCount != 0 {
		t.Fatalf("disabled audit derived receipts/opening = %d err=%v", derivedDisabledCount, err)
	}

	// Re-enable buttons, create a child-only custom role, test Down backfill + idempotent Up.
	for _, code := range []string{"grain-settlement:audit", "grain-settlement:bind"} {
		if err := db.GORM.Table("sys_menu").Where("permission_code = ?", code).Update("status", 1).Error; err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.SQL.ExecContext(ctx, `
		INSERT INTO sys_role(id, role_name, role_code, status, sort_order, is_builtin, deleted)
		VALUES (9305, '仅看价格', 'CHILD_PRICES_ONLY', 1, 99, 0, 0);
		INSERT INTO sys_role_menu(role_id, menu_id)
		SELECT 9305, id FROM sys_menu WHERE permission_code = 'grain-settlement:prices' AND deleted = 0;
	`); err != nil {
		t.Fatal(err)
	}

	goose.SetTableName("goose_seed_db_version")
	if err := goose.DownToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 44); err != nil {
		t.Fatal(err)
	}

	var backfilled int64
	if err := db.GORM.Table("sys_role_menu rm").
		Joins("JOIN sys_menu m ON m.id = rm.menu_id AND m.deleted = 0").
		Where("rm.role_id = 9305 AND m.permission_code = 'grain-settlement'").
		Count(&backfilled).Error; err != nil || backfilled != 1 {
		t.Fatalf("expected CHILD_PRICES_ONLY backfilled to grain-settlement on Down, got %d err=%v", backfilled, err)
	}

	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 45); err != nil {
		t.Fatal(err)
	}
	if err := goose.UpToContext(ctx, db.SQL, filepath.Join(migrations, "seed"), 45); err != nil {
		t.Fatal(err)
	}
}
