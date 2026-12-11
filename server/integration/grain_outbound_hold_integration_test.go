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
	var users []int64
	if err := database.GORM.Raw(`SELECT id FROM sys_user WHERE deleted=0 ORDER BY id LIMIT 2`).Scan(&users).Error; err != nil {
		t.Fatal(err)
	}
	if len(users) < 2 {
		t.Skip("need two seeded users")
	}
	repo := grainoutbound.NewRepository(database.GORM)
	ctx := context.Background()
	first := grainoutbound.Account{UserID: users[0], PartyCode: "P1", Plate: "晋A11111", SiteCode: "S1", ScaleCode: "WB01"}
	second := grainoutbound.Account{UserID: users[1], PartyCode: "P1", Plate: "晋A22222", SiteCode: "S1", ScaleCode: "WB01"}
	for _, account := range []grainoutbound.Account{first, second} {
		if err := database.GORM.Exec(`INSERT INTO grain_outbound_account (user_id,party_code,plate,site_code,scale_code,enabled)
			VALUES (?,?,?,?,?,true) ON CONFLICT (user_id) DO UPDATE SET plate=EXCLUDED.plate`,
			account.UserID, account.PartyCode, account.Plate, account.SiteCode, account.ScaleCode).Error; err != nil {
			t.Fatal(err)
		}
	}

	firstAdmission, err := repo.Admission(ctx, first)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ClaimAdmission(ctx, firstAdmission.QRValue, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	weighing, err := repo.CreateFirstQR(ctx, first, "", 10000, now)
	if err != nil {
		t.Fatal(err)
	}
	hold, err := repo.HoldStatus(ctx, "S1", "WB01", first.UserID)
	if err != nil {
		t.Fatal(err)
	}
	if hold == nil || !hold.Active || !hold.Mine || hold.Action != "first" {
		t.Fatalf("first hold = %+v", hold)
	}
	if admission, err := repo.Admission(ctx, first); err != nil || admission.Admitted {
		t.Fatalf("admission should be consumed: %+v %v", admission, err)
	}

	secondAdmission, err := repo.Admission(ctx, second)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ClaimAdmission(ctx, secondAdmission.QRValue, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	_, err = repo.CreateFirstQR(ctx, second, "", 11000, now.Add(time.Second))
	var busy *grainoutbound.ScaleBusyError
	if !errors.As(err, &busy) {
		t.Fatalf("second account must be blocked by the scale hold, got %v", err)
	}

	// 原地修改车牌并刷新首磅码：必须复用同一条 scale_hold（不释锁、不延长到期时间）
	refreshed, err := repo.CreateFirstQR(ctx, first, "晋A99999", 99000, now.Add(2*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	if refreshed.Plate != "晋A99999" {
		t.Fatalf("refresh must update plate in-place, got %q", refreshed.Plate)
	}
	holdAfterRefresh, err := repo.HoldStatus(ctx, "S1", "WB01", first.UserID)
	if err != nil || holdAfterRefresh == nil || holdAfterRefresh.ID != hold.ID || holdAfterRefresh.Status != "held" {
		t.Fatalf("in-place plate update must keep the same active hold: before=%+v after=%+v err=%v", hold, holdAfterRefresh, err)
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
	if claim.FirstWeightMilliTonne != 99000 || claim.Status != "claimed" || claim.Plate != "晋A99999" {
		t.Fatalf("claim = %+v", claim)
	}
	hold, err = repo.HoldStatus(ctx, "S1", "WB01", first.UserID)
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
	current, err := repo.Current(ctx, first)
	if err != nil {
		t.Fatal(err)
	}
	if current == nil || current.Status != "expired" {
		t.Fatalf("forced release must expire the unscanned first weighing: %+v", current)
	}
	if hold, err := repo.HoldStatus(ctx, "S1", "WB01", first.UserID); err != nil || hold != nil {
		t.Fatalf("forced release must clear the hold: %+v %v", hold, err)
	}

	blocked, err := repo.CreateFirstQR(ctx, second, "", 11000, now.Add(3*time.Second))
	if err != nil {
		t.Fatalf("second account should use the scale after release: %v", err)
	}
	if err := database.GORM.Exec(`UPDATE grain_outbound_scale_hold SET expires_at=? WHERE weighing_id=? AND status='held'`,
		now.Add(-time.Minute), blocked.ID).Error; err != nil {
		t.Fatal(err)
	}
	expired, err := repo.Current(ctx, second)
	if err != nil {
		t.Fatal(err)
	}
	if expired == nil || expired.Status != "expired" {
		t.Fatalf("unscanned hold must expire the first weighing: %+v", expired)
	}
	if hold, err := repo.HoldStatus(ctx, "S1", "WB01", second.UserID); err != nil || hold != nil {
		t.Fatalf("expired hold must be released: %+v %v", hold, err)
	}
}
