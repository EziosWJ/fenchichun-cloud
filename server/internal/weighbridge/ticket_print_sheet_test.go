package weighbridge

import (
	"strings"
	"testing"
	"time"
)

func TestBuildTicketPrintSheetMatchesFactoryLayout(t *testing.T) {
	first := time.Date(2026, 12, 7, 21, 30, 0, 0, time.UTC)
	second := first.Add(50 * time.Minute)
	previous := "SITE01-20261201-0001"
	result := TicketResult{
		Status: "valid",
		Ticket: TicketSnapshot{
			EntryType:         "manual_supplement",
			TicketNo:          "SITE01-20261208-T004",
			PreviousTicketNo:  &previous,
			Title:             "山西汾池春酒业有限公司过磅单",
			Plate:             "晋JU1969",
			Direction:         "inbound",
			MaterialName:      "酒曲",
			MaterialSpec:      "散装 / 优级",
			PartyName:         "满洲里市润达贸易有限公司",
			FirstConfirmedAt:  second.Add(-24 * time.Hour),
			SecondConfirmedAt: second.Add(-24 * time.Hour),
			FirstWeighedAt:    &first,
			SecondWeighedAt:   &second,
			IssuerName:        "李建国",
			FinalGross:        "33.875",
			FinalTare:         "13.300",
			FinalNet:          "20.575",
		},
	}

	sheet := BuildTicketPrintSheet(result)
	if sheet.Template != "weighing-compact-v2" || sheet.WidthMM != 241 || sheet.HeightMM != 93 || sheet.Layers != 5 {
		t.Fatalf("unexpected paper metadata: %+v", sheet)
	}
	if sheet.Title != "山西汾池春酒业有限公司过磅单" {
		t.Fatalf("title = %q", sheet.Title)
	}
	if strings.Join(sheet.Marks, ",") != "人工补单,重开单" {
		t.Fatalf("marks = %v", sheet.Marks)
	}
	if len(sheet.Rows) != 6 {
		t.Fatalf("rows = %d", len(sheet.Rows))
	}
	fields := map[string]string{}
	for _, row := range sheet.Rows {
		for _, field := range row {
			fields[field.Label] = field.Value
		}
	}
	for label, want := range map[string]string{
		"单号":    "SITE01-20261208-T004",
		"车牌":    "晋JU1969",
		"业务":    "入厂卸货",
		"供货方":   "满洲里市润达贸易有限公司",
		"物料":    "酒曲 / 散装 / 优级",
		"毛重（吨）": "33.875",
		"皮重（吨）": "13.300",
		"净重（吨）": "20.575",
		"首次称重":  "2026-12-08 05:30:00",
		"二次称重":  "2026-12-08 06:20:00",
		"操作员":   "李建国",
		"司机签字":  "________________",
	} {
		if fields[label] != want {
			t.Errorf("%s = %q, want %q", label, fields[label], want)
		}
	}
}

func TestBuildTicketPrintSheetOutboundAdjustmentAndVoid(t *testing.T) {
	result := TicketResult{
		Status: "void",
		Ticket: TicketSnapshot{
			TicketNo:      "SITE01-20261208-T011",
			Title:         "",
			Plate:         "晋JN0432",
			Direction:     "outbound",
			MaterialName:  "成品白酒",
			MaterialSpec:  "53%vol / 500ml",
			PartyName:     "张帅",
			IssuerName:    "",
			FinalGross:    "25.000",
			FinalTare:     "15.200",
			FinalNet:      "9.800",
			NetAdjustment: "-0.500",
		},
	}
	sheet := BuildTicketPrintSheet(result)
	if sheet.Title != "酒厂过磅单" {
		t.Fatalf("title fallback = %q", sheet.Title)
	}
	if strings.Join(sheet.Marks, ",") != "已作废" {
		t.Fatalf("marks = %v", sheet.Marks)
	}
	if sheet.Rows[2][0].Label != "收货方" || sheet.Rows[2][1].Value != "成品白酒 / 53%vol / 500ml" {
		t.Fatalf("business rows = %+v", sheet.Rows[2])
	}
	if sheet.Rows[1][1].Value != "出厂装货" {
		t.Fatalf("direction = %q", sheet.Rows[1][1].Value)
	}
	if sheet.Rows[3][2].Label != "净重（吨，增0.5）" || sheet.Rows[3][2].Value != "9.800" {
		t.Fatalf("net adjustment = %+v", sheet.Rows[3][2])
	}
	if sheet.Rows[4][0].Value != "—" || sheet.Rows[4][1].Value != "—" {
		t.Fatalf("missing times should stay empty marks: %+v", sheet.Rows[4])
	}
}
