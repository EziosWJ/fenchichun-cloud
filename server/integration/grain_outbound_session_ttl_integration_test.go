//go:build integration

package integration

import (
	"context"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/grainoutbound"
)

func TestPostgresGrainOutboundExpiredFirstExposesPreviousFactoryTask(t *testing.T) {
	if testing.Short() {
		t.Skip("integration test")
	}
	temporary := startMigratedPostgres(t)
	database := openTemporaryDatabase(t, temporary.dsn)
	defer database.Close()
	var userID int64
	if err := database.GORM.Raw(`SELECT id FROM sys_user ORDER BY id LIMIT 1`).Scan(&userID).Error; err != nil || userID == 0 {
		t.Fatalf("seed user: %d %v", userID, err)
	}
	if err := database.GORM.Exec(`INSERT INTO wb_cloud_site (code,name,enabled) VALUES ('S1','测试厂',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.GORM.Exec(`INSERT INTO wb_cloud_party (code,name,nature,is_customer) VALUES ('P1','测试客户','enterprise',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	repo := grainoutbound.NewRepository(database.GORM)
	ctx := context.Background()
	account := grainoutbound.Account{UserID: userID, PartyCode: "P1", PartyName: "测试客户", Plate: "晋A12345", SiteCode: "S1", SiteName: "测试厂", ScaleCode: "WB01"}
	if err := database.GORM.Exec(`INSERT INTO grain_outbound_account (user_id,party_code,plate,site_code,scale_code,enabled)
		VALUES (?,?,?,?,?,true) ON CONFLICT (user_id) DO UPDATE SET plate=EXCLUDED.plate`,
		account.UserID, account.PartyCode, account.Plate, account.SiteCode, account.ScaleCode).Error; err != nil {
		t.Fatal(err)
	}
	admission, err := repo.Admission(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ClaimAdmission(ctx, admission.QRValue, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	firstAt := time.Now().UTC().Truncate(time.Second)
	first, err := repo.CreateFirstQR(ctx, account, "", 10000, firstAt)
	if err != nil {
		t.Fatal(err)
	}
	firstToken := strings.TrimPrefix(first.QR.Value, "fc-handoff:")
	if _, err := repo.Claim(ctx, firstToken, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: firstToken, SiteCode: "S1", ScaleCode: "WB01", Action: "first", Status: "first_recorded",
		FactoryTaskNo: "OLD-TASK", FirstWeightMilliTonne: 10000, FirstAt: firstAt,
	}); err != nil {
		t.Fatal(err)
	}
	if err := database.GORM.Exec(`UPDATE grain_outbound_weighing SET expires_at = ? WHERE id = ?`,
		time.Now().UTC().Add(-time.Hour), first.ID).Error; err != nil {
		t.Fatal(err)
	}
	current, err := repo.Current(ctx, account)
	if err != nil {
		t.Fatal(err)
	}
	if current == nil || current.Status != "expired" || !strings.Contains(current.Message, "回磅有效期") {
		t.Fatalf("expired current = %+v", current)
	}

	if _, err := repo.ClaimAdmission(ctx, admission.QRValue, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	second, err := repo.CreateFirstQR(ctx, account, "", 13600, time.Now().UTC().Truncate(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	secondToken := strings.TrimPrefix(second.QR.Value, "fc-handoff:")
	claim, err := repo.Claim(ctx, secondToken, "S1", "WB01")
	if err != nil {
		t.Fatal(err)
	}
	if claim.PreviousFactoryTaskNo != "OLD-TASK" {
		t.Fatalf("previous factory task = %q, want OLD-TASK", claim.PreviousFactoryTaskNo)
	}
}
