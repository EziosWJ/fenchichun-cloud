package patrol

import (
	"testing"
	"time"
)

func TestEvaluateWindowSchedule_FourTimesAndMidnight(t *testing.T) {
	tpl := ScheduleTemplate{
		ID:                1,
		Name:              "一天四次",
		Mode:              "windows",
		Weekdays:          127,
		YellowLeadMinutes: 15,
		Enabled:           true,
	}
	windows := []ScheduleWindow{
		{ID: 1, Name: "早班", StartMinute: 480, EndMinute: 600, SortOrder: 1},   // 08:00-10:00
		{ID: 2, Name: "下午", StartMinute: 840, EndMinute: 960, SortOrder: 2},   // 14:00-16:00
		{ID: 3, Name: "晚班", StartMinute: 1200, EndMinute: 1320, SortOrder: 3}, // 20:00-22:00
		{ID: 4, Name: "跨夜", StartMinute: 1380, EndMinute: 60, SortOrder: 4},   // 23:00-01:00
	}
	startedAt := time.Date(2026, 12, 1, 0, 0, 0, 0, patrolZone)

	// 09:50 inside 早班, not punched, within 15min lead -> yellow
	nowYellow := time.Date(2026, 12, 8, 9, 50, 0, 0, patrolZone)
	// Simulate yesterday's 跨夜 was punched at 2026-12-08 00:30
	recs := []time.Time{time.Date(2026, 12, 8, 0, 30, 0, 0, patrolZone)}
	eval := EvaluateWindowSchedule(nowYellow, startedAt, tpl, windows, recs)
	if eval.Status != "yellow" {
		t.Fatalf("expected yellow near end of window, got %q", eval.Status)
	}

	// Punched at 09:51 -> normal
	recs = append(recs, time.Date(2026, 12, 8, 9, 51, 0, 0, patrolZone))
	eval = EvaluateWindowSchedule(nowYellow, startedAt, tpl, windows, recs)
	if eval.Status != "normal" {
		t.Fatalf("expected normal after punch, got %q", eval.Status)
	}

	// 16:30 after 下午 ended without punch -> red
	nowRed := time.Date(2026, 12, 8, 16, 30, 0, 0, patrolZone)
	eval = EvaluateWindowSchedule(nowRed, startedAt, tpl, windows, recs)
	if eval.Status != "red" {
		t.Fatalf("expected red when previous window missed, got %q", eval.Status)
	}
}

func TestComputeWindowStats(t *testing.T) {
	tpl := ScheduleTemplate{
		ID:       1,
		Mode:     "windows",
		Weekdays: 127,
		Enabled:  true,
	}
	windows := []ScheduleWindow{
		{ID: 1, Name: "早班", StartMinute: 480, EndMinute: 600, SortOrder: 1},
		{ID: 2, Name: "下午", StartMinute: 840, EndMinute: 960, SortOrder: 2},
	}
	day := time.Date(2026, 12, 8, 0, 0, 0, 0, patrolZone)
	now := time.Date(2026, 12, 8, 18, 0, 0, 0, patrolZone)
	ctx := PointScheduleContext{
		PointID:   10,
		PointCode: "NFC001",
		PointName: "东门",
		StartedAt: day.Add(-24 * time.Hour),
		Required:  true,
		Template:  &tpl,
		Windows:   windows,
	}
	recs := map[int64][]time.Time{
		10: {time.Date(2026, 12, 8, 9, 0, 0, 0, patrolZone)},
	}
	expected, missed := ComputeWindowStats(day, day, now, []PointScheduleContext{ctx}, recs)
	if expected != 2 {
		t.Fatalf("expected 2 windows, got %d", expected)
	}
	if len(missed) != 1 || missed[0].WindowName != "下午" {
		t.Fatalf("expected 1 missed window (下午), got %+v", missed)
	}
}

func TestEvaluateWindowSchedule_WeekdayLookback7Days(t *testing.T) {
	// Only Monday..Friday active (bits 0..4 => 31)
	tpl := ScheduleTemplate{
		ID:                2,
		Mode:              "windows",
		Weekdays:          31,
		YellowLeadMinutes: 15,
		Enabled:           true,
	}
	windows := []ScheduleWindow{
		{ID: 1, Name: "日班", StartMinute: 480, EndMinute: 1080, SortOrder: 1},
	}
	startedAt := time.Date(2026, 12, 1, 0, 0, 0, 0, patrolZone)
	// 2026-12-06 is Sunday; Friday 2026-12-04 was missed -> Sunday should still be red
	sunday := time.Date(2026, 12, 6, 12, 0, 0, 0, patrolZone)
	eval := EvaluateWindowSchedule(sunday, startedAt, tpl, windows, nil)
	if eval.Status != "red" {
		t.Fatalf("expected red on Sunday after Friday miss, got %q", eval.Status)
	}
}
