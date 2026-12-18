//go:build integration

package integration

import (
	"context"
	"errors"
	"testing"
	"time"

	"fenchichun.local/server/internal/grainoutbound"
)

func TestPostgresGrainOutboundScaleHoldExclusivity(t *testing.T) {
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
	firstSession, err := repo.CreateWebSession(ctx, "S1", "WB01", time.Hour, "", "")
	if err != nil {
		t.Fatal(err)
	}
	secondSession, err := repo.CreateWebSession(ctx, "S1", "WB01", time.Hour, "", "")
	if err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	weighing, err := repo.CreateWebFirstQR(ctx, firstSession, "晋A11111", "P1", 10000, now)
	if err != nil {
		t.Fatal(err)
	}
	hold, err := repo.HoldStatusWeb(ctx, "S1", "WB01", "晋A11111", firstSession.ID)
	if err != nil {
		t.Fatal(err)
	}
	if hold == nil || !hold.Active || !hold.Mine || hold.Action != "first" {
		t.Fatalf("first hold = %+v", hold)
	}

	_, err = repo.CreateWebFirstQR(ctx, secondSession, "晋A22222", "P1", 11000, now.Add(time.Second))
	var busy *grainoutbound.ScaleBusyError
	if !errors.As(err, &busy) {
		t.Fatalf("second truck must be blocked by the scale hold, got %v", err)
	}

	// 同车牌（或未离开本车的首磅待扫态）在有效期内更新重量：必须复用同一条 scale_hold（不释锁、不延长到期时间）
	// 且通过同车牌刷新称重值时，旧 token 失效、新 token 拿到最新锁重。
	refreshed, err := repo.CreateWebFirstQR(ctx, firstSession, "晋A11111", "P1", 99000, now.Add(2*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.Plate != "晋A11111" {
		t.Fatalf("refresh must keep plate, got %q", refreshed.Plate)
	}
	holdAfterRefresh, err := repo.HoldStatusWeb(ctx, "S1", "WB01", "晋A11111", firstSession.ID)
	if err != nil || holdAfterRefresh == nil || holdAfterRefresh.ID != hold.ID || holdAfterRefresh.Status != "held" {
		t.Fatalf("in-place refresh must keep the same active hold: before=%+v after=%+v err=%v", hold, holdAfterRefresh, err)
	}
	if refreshed.FirstWeightMilliTonne != 99000 {
		t.Fatalf("refresh must re-lock the latest weight, got %d", refreshed.FirstWeightMilliTonne)
	}
	if !refreshed.QR.ExpiresAt.Equal(weighing.QR.ExpiresAt) {
		t.Fatalf("refresh must not extend the hold: %v != %v", refreshed.QR.ExpiresAt, weighing.QR.ExpiresAt)
	}
	if _, err := repo.Claim(ctx, weighing.QR.Value, "S1", "WB01"); !errors.Is(err, grainoutbound.ErrHandoff) {
		t.Fatalf("old token must be superseded, got %v", err)
	}

	claim, err := repo.Claim(ctx, refreshed.QR.Value, "S1", "WB01")
	if err != nil {
		t.Fatal(err)
	}
	if claim.FirstWeightMilliTonne != 99000 || claim.Status != "claimed" || claim.Plate != "晋A11111" {
		t.Fatalf("claim = %+v", claim)
	}
	hold, err = repo.HoldStatusWeb(ctx, "S1", "WB01", "晋A11111", firstSession.ID)
	if err != nil || hold == nil || hold.Status != "claimed" || hold.ClaimExpired {
		t.Fatalf("claimed hold = %+v %v", hold, err)
	}
	if err := repo.ForceReleaseHold(ctx, "S1", "WB01", "提前释放", "测试主管"); err == nil {
		t.Fatal("claimed hold must not be released before the five-minute timeout")
	} else {
		var notExpired *grainoutbound.ClaimNotExpiredError
		if !errors.As(err, &notExpired) {
			t.Fatalf("unexpected early release error: %v", err)
		}
	}

	if err := database.GORM.Exec(`UPDATE grain_outbound_scale_hold SET claimed_at=? WHERE weighing_id=? AND status='claimed'`,
		now.Add(-6*time.Minute), weighing.ID).Error; err != nil {
		t.Fatal(err)
	}
	if err := repo.ForceReleaseHold(ctx, "S1", "WB01", "主管强制释放", "测试主管"); err != nil {
		t.Fatal(err)
	}
	current, err := repo.WebWeighingByID(ctx, firstSession.ID, "S1", "WB01", weighing.ID)
	if err != nil {
		t.Fatal(err)
	}
	if current == nil || current.Status != "expired" {
		t.Fatalf("forced release must expire the unscanned first weighing: %+v", current)
	}
	if hold, err := repo.HoldStatusWeb(ctx, "S1", "WB01", "晋A11111", firstSession.ID); err != nil || hold != nil {
		t.Fatalf("forced release must clear the hold: %+v %v", hold, err)
	}

	blocked, err := repo.CreateWebFirstQR(ctx, secondSession, "晋A22222", "P1", 11000, now.Add(3*time.Second))
	if err != nil {
		t.Fatalf("second truck should use the scale after release: %v", err)
	}
	if err := database.GORM.Exec(`UPDATE grain_outbound_scale_hold SET expires_at=? WHERE weighing_id=? AND status='held'`,
		now.Add(-time.Minute), blocked.ID).Error; err != nil {
		t.Fatal(err)
	}
	if hold, err := repo.HoldStatusWeb(ctx, "S1", "WB01", "晋A22222", secondSession.ID); err != nil || hold != nil {
		t.Fatalf("expired hold must be released: %+v %v", hold, err)
	}
	expired, err := repo.WebWeighingByID(ctx, secondSession.ID, "S1", "WB01", blocked.ID)
	if err != nil {
		t.Fatal(err)
	}
	if expired == nil || expired.Status != "expired" {
		t.Fatalf("unscanned hold must expire the first weighing: %+v", expired)
	}
}
