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
	if err := database.GORM.Exec(`INSERT INTO wb_cloud_site (code,name,enabled) VALUES ('S1','测试厂',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	if err := database.GORM.Exec(`INSERT INTO wb_cloud_party (code,name,nature,is_customer) VALUES ('P1','测试客户','enterprise',true) ON CONFLICT (code) DO NOTHING`).Error; err != nil {
		t.Fatal(err)
	}
	repo := grainoutbound.NewRepository(database.GORM)
	ctx := context.Background()
	session, err := repo.CreateWebSession(ctx, "S1", "WB01", time.Hour, "", "")
	if err != nil {
		t.Fatal(err)
	}
	firstAt := time.Now().UTC().Truncate(time.Second)
	first, err := repo.CreateWebFirstQR(ctx, session, "晋A12345", "P1", 10000, firstAt)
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
	active, err := repo.ActiveWebByPlate(ctx, "S1", "WB01", "晋A12345")
	if err != nil {
		t.Fatal(err)
	}
	if active != nil {
		t.Fatalf("expired weighing should no longer be active: %+v", active)
	}
	expired, err := repo.WebWeighingByID(ctx, session.ID, "S1", "WB01", first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if expired == nil || expired.Status != "expired" || !strings.Contains(expired.Message, "回磅有效期") {
		t.Fatalf("expired current = %+v", expired)
	}

	second, err := repo.CreateWebFirstQR(ctx, session, "晋A12345", "P1", 13600, time.Now().UTC().Truncate(time.Second))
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
