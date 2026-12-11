//go:build integration

package integration

import (
	"context"
	"testing"
	"time"

	"fenchichun.local/server/internal/grainoutbound"
)

func TestPostgresGrainOutboundSecondHoldKeepsFirstRecorded(t *testing.T) {
	if testing.Short() {
		t.Skip("integration test")
	}
	temporary := startMigratedPostgres(t)
	database := openTemporaryDatabase(t, temporary.dsn)
	defer database.Close()

	if err := database.GORM.Exec(`INSERT INTO wb_cloud_site (code,name,enabled) VALUES ('S1','测试厂',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.GORM.Exec(`INSERT INTO wb_cloud_party (code,name,nature,is_customer) VALUES ('P1','测试客户','enterprise',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	var userID int64
	if err := database.GORM.Raw(`SELECT id FROM sys_user WHERE deleted=0 ORDER BY id LIMIT 1`).Scan(&userID).Error; err != nil || userID == 0 {
		t.Fatalf("seed user: %d %v", userID, err)
	}
	repo := grainoutbound.NewRepository(database.GORM)
	ctx := context.Background()
	account := grainoutbound.Account{UserID: userID, PartyCode: "P1", Plate: "晋A33333", SiteCode: "S1", ScaleCode: "WB01"}
	if err := database.GORM.Exec(`INSERT INTO grain_outbound_account (user_id,party_code,plate,site_code,scale_code,enabled)
		VALUES (?,?,?,?,?,true) ON CONFLICT (user_id) DO UPDATE SET plate=EXCLUDED.plate`,
		account.UserID, account.PartyCode, account.Plate, account.SiteCode, account.ScaleCode).Error; err != nil {
		t.Fatal(err)
	}
	admission, err := repo.Admission(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	claim := func() {
		t.Helper()
		if _, err := repo.ClaimAdmission(ctx, admission.QRValue, "S1", "WB01"); err != nil {
			t.Fatal(err)
		}
	}
	claim()
	now := time.Now().UTC().Truncate(time.Second)
	first, err := repo.CreateFirstQR(ctx, account, "", 10000, now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Claim(ctx, first.QR.Value, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: first.QR.Value, SiteCode: "S1", ScaleCode: "WB01", Action: "first",
		Status: "first_recorded", FactoryTaskNo: "TASK-2", FirstWeightMilliTonne: 10000, FirstAt: now,
	}); err != nil {
		t.Fatal(err)
	}

	// 首磅已由厂端确认，回磅二维码不再要求重新扫固定称重码。
	second, err := repo.CreateSecondQR(ctx, account, 30000, now.Add(time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if err := repo.ForceReleaseHold(ctx, "S1", "WB01", "回磅码未扫，释放占用", "测试主管"); err != nil {
		t.Fatal(err)
	}
	current, err := repo.Current(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	if current == nil || current.Status != "first_recorded" || current.SecondWeightMilliTonne != 0 || current.SecondAt != nil {
		t.Fatalf("force release of an unscanned second QR must keep first_recorded: %+v", current)
	}
	if hold, err := repo.HoldStatus(ctx, "S1", "WB01", account.UserID); err != nil || hold != nil {
		t.Fatalf("second hold must be released: %+v %v", hold, err)
	}
	if _, err := repo.Claim(ctx, second.QR.Value, "S1", "WB01"); err == nil {
		t.Fatal("released second QR token must not be claimable")
	}

	claim()
	third, err := repo.CreateSecondQR(ctx, account, 30000, now.Add(2*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	refreshed, err := repo.CreateSecondQR(ctx, account, 31000, now.Add(3*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.SecondWeightMilliTonne != 31000 {
		t.Fatalf("second refresh must re-lock the latest weight, got %d", refreshed.SecondWeightMilliTonne)
	}
	if !refreshed.QR.ExpiresAt.Equal(third.QR.ExpiresAt) {
		t.Fatalf("second refresh must not extend the hold: %v != %v", refreshed.QR.ExpiresAt, third.QR.ExpiresAt)
	}
	if _, err := repo.Claim(ctx, refreshed.QR.Value, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	// The factory already holds the ticket locally but its result report was
	// lost. Reconcile by weighing ID/action instead of terminating the task.
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		WeighingID: refreshed.ID, SiteCode: "S1", ScaleCode: "WB01", Action: "second",
		Status: "completed", FactoryTaskNo: "TASK-2", FactoryTicketNo: "T2",
		FirstWeightMilliTonne: 10000, SecondWeightMilliTonne: 31000,
	}); err != nil {
		t.Fatal(err)
	}
	current, err = repo.Current(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	if current == nil || current.Status != "completed" || current.TicketNo != "T2" {
		t.Fatalf("reconciled weighing = %+v", current)
	}
	if hold, err := repo.HoldStatus(ctx, "S1", "WB01", account.UserID); err != nil || hold != nil {
		t.Fatalf("completed reconciliation must release the hold: %+v %v", hold, err)
	}
}
