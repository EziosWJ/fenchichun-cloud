//go:build integration

package integration

import (
	"context"
	"os/exec"
	"testing"
	"time"

	"fenchichun.local/server/internal/audit"
	"fenchichun.local/server/internal/weighbridge"
)

func TestPostgresDistillerGrainsStatsIncludesPerTicketRecords(t *testing.T) {
	if _, err := exec.LookPath("docker"); err != nil {
		t.Skip("Docker is required")
	}
	tmp := startMigratedPostgres(t)
	db := openTemporaryDatabase(t, tmp.dsn)
	defer db.Close()
	ctx := context.Background()
	repo := weighbridge.NewRepository(db.GORM)
	event := audit.Event{Action: "save", Resource: "weighbridge-site", Metadata: audit.Metadata{ActorID: 1}}
	if _, err := repo.CreateSite(ctx, weighbridge.SiteInput{Code: "A", Name: "甲厂"}, event); err != nil {
		t.Fatal(err)
	}
	zone := time.FixedZone("Asia/Shanghai", 8*60*60)
	// 11-02 18:30 UTC is 11-03 02:30 Beijing, so it still belongs to business day 11-02.
	first := time.Date(2026, 11, 1, 2, 0, 0, 0, time.UTC)
	second := time.Date(2026, 11, 2, 3, 0, 0, 0, time.UTC)
	afterCutover := time.Date(2026, 11, 2, 18, 30, 0, 0, time.UTC)
	issues := []weighbridge.Change{
		statementTicket("A", "JZ-1", "J1", "outbound", "P4", "客户甲", "C-M-0006", "酒糟", 20000, 10000, 0, first),
		statementTicket("A", "JZ-2", "J2", "outbound", "P5", "客户乙", "C-M-0006", "酒糟", 15000, 5000, 0, second),
		statementTicket("A", "JZ-3", "J3", "outbound", "P4", "客户甲", "C-M-0006", "酒糟", 30000, 8000, 0, afterCutover),
	}
	for _, issue := range issues {
		if _, err := repo.ApplyChange(ctx, issue); err != nil {
			t.Fatalf("issue %s: %v", issue.TicketNo, err)
		}
	}

	stats, err := repo.DistillerGrainsStats(ctx, weighbridge.DistillerGrainsQuery{
		From:           time.Date(2026, 11, 1, 0, 0, 0, 0, zone),
		To:             time.Date(2026, 11, 2, 0, 0, 0, 0, zone),
		IncludeRecords: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	if stats.TicketCount != 3 || stats.TotalNetMilliTonne != 42000 {
		t.Fatalf("stats totals = %+v", stats)
	}
	if len(stats.Days) != 2 || stats.Days[0].Date != "2026-11-01" || stats.Days[0].TicketCount != 1 || stats.Days[1].Date != "2026-11-02" || stats.Days[1].TicketCount != 2 {
		t.Fatalf("stats days = %+v", stats.Days)
	}
	if len(stats.Records) != 3 {
		t.Fatalf("expected three per-ticket records, got %+v", stats.Records)
	}
	for _, record := range stats.Records {
		if record.SiteCode != "A" {
			t.Fatalf("record %s site = %q", record.TicketNo, record.SiteCode)
		}
	}
	if len(stats.Customers) != 2 {
		t.Fatalf("customers = %+v", stats.Customers)
	}
}
