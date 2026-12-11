//go:build integration

package integration

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"fenchichun.local/server/internal/grainoutbound"
)

func TestPostgresGrainOutboundKeepsQRGenerationLockedWeights(t *testing.T) {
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
	firstAt := time.Now().UTC().Add(-2 * time.Minute).Truncate(time.Second)
	weighing, err := repo.CreateFirstQR(ctx, account, "", 10000, firstAt)
	if err != nil {
		t.Fatal(err)
	}
	firstToken := strings.TrimPrefix(weighing.QR.Value, "fc-handoff:")
	claim, err := repo.Claim(ctx, firstToken, "S1", "WB01")
	if err != nil {
		t.Fatal(err)
	}
	if claim.FirstWeightMilliTonne != 10000 || !claim.FirstAt.Equal(firstAt) {
		t.Fatalf("first claim = %+v", claim)
	}
	// A factory D12 value must not replace the QR snapshot.
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: firstToken, SiteCode: "S1", ScaleCode: "WB01", Action: "first", Status: "first_recorded",
		FactoryTaskNo: "TASK-1", FirstWeightMilliTonne: 9000, FirstAt: firstAt.Add(5 * time.Minute),
	}); !errors.Is(err, grainoutbound.ErrLockedWeight) {
		t.Fatalf("first mismatched weight = %v", err)
	}
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: firstToken, SiteCode: "S1", ScaleCode: "WB01", Action: "first", Status: "first_recorded",
		FactoryTaskNo: "TASK-1", FirstWeightMilliTonne: 10000, FirstAt: firstAt,
	}); err != nil {
		t.Fatal(err)
	}

	secondAt := firstAt.Add(time.Minute)
	if _, err := repo.ClaimAdmission(ctx, admission.QRValue, "S1", "WB01"); err != nil {
		t.Fatal(err)
	}
	secondWeighing, err := repo.CreateSecondQR(ctx, account, 32000, secondAt)
	if err != nil {
		t.Fatal(err)
	}
	secondToken := strings.TrimPrefix(secondWeighing.QR.Value, "fc-handoff:")
	secondClaim, err := repo.Claim(ctx, secondToken, "S1", "WB01")
	if err != nil {
		t.Fatal(err)
	}
	if secondClaim.FirstWeightMilliTonne != 10000 || secondClaim.SecondWeightMilliTonne != 32000 || secondClaim.SecondAt == nil || !secondClaim.SecondAt.Equal(secondAt) {
		t.Fatalf("second claim = %+v", secondClaim)
	}
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: secondToken, SiteCode: "S1", ScaleCode: "WB01", Action: "second", Status: "completed",
		FactoryTaskNo: "TASK-1", FactoryTicketNo: "T1",
		FirstWeightMilliTonne: 10000, FirstAt: firstAt,
		SecondWeightMilliTonne: 31000, SecondAt: secondAt.Add(5 * time.Minute),
	}); !errors.Is(err, grainoutbound.ErrLockedWeight) {
		t.Fatalf("second mismatched weight = %v", err)
	}
	if err := repo.Result(ctx, grainoutbound.ResultRequest{
		Token: secondToken, SiteCode: "S1", ScaleCode: "WB01", Action: "second", Status: "completed",
		FactoryTaskNo: "TASK-1", FactoryTicketNo: "T1",
		FirstWeightMilliTonne: 10000, FirstAt: firstAt,
		SecondWeightMilliTonne: 32000, SecondAt: secondAt,
	}); err != nil {
		t.Fatal(err)
	}
	var firstWeight, secondWeight, net int64
	var status string
	var storedSecondAt time.Time
	if err := database.GORM.Raw(`SELECT first_weight_milli_tonne,second_weight_milli_tonne,net_milli_tonne,status,second_at FROM grain_outbound_weighing WHERE id=?`, weighing.ID).
		Row().Scan(&firstWeight, &secondWeight, &net, &status, &storedSecondAt); err != nil {
		t.Fatal(err)
	}
	if firstWeight != 10000 || secondWeight != 32000 || net != 22000 || status != "completed" || !storedSecondAt.Equal(secondAt) {
		t.Fatalf("stored weighing = %d/%d/%d %s %v", firstWeight, secondWeight, net, status, storedSecondAt)
	}
	replay, err := repo.Claim(ctx, secondWeighing.QR.Value, "S1", "WB01")
	if err != nil {
		t.Fatalf("completed handoff replay: %v", err)
	}
	if replay.Status != "completed" {
		t.Fatalf("completed handoff replay = %+v", replay)
	}
}
