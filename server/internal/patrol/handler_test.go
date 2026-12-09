package patrol

import (
	"encoding/json"
	"testing"
	"time"
)

func TestValidateLocationAllowsUnavailable(t *testing.T) {
	if err := validateLocation(nil, nil, nil, false); err != nil {
		t.Fatalf("expected nil error when optional location is missing, got %v", err)
	}
	lat := 37.25
	if err := validateLocation(&lat, nil, nil, false); err == nil {
		t.Fatal("expected error when only latitude is provided")
	}
	lng := 111.78
	if err := validateLocation(&lat, &lng, nil, false); err != nil {
		t.Fatalf("expected valid coordinates to pass, got %v", err)
	}
}

func TestNormalizeLocationStatus(t *testing.T) {
	cases := []struct {
		raw       string
		hasCoords bool
		want      string
	}{
		{"ok", true, "ok"},
		{"cached", true, "cached"},
		{"ok", false, "unavailable"},
		{"cached", false, "unavailable"},
		{"unavailable", false, "unavailable"},
		{"", true, "ok"},
		{"", false, "unavailable"},
		{"unknown", true, "ok"},
	}
	for _, tc := range cases {
		if got := normalizeLocationStatus(tc.raw, tc.hasCoords); got != tc.want {
			t.Fatalf("normalizeLocationStatus(%q, %v) = %q, want %q", tc.raw, tc.hasCoords, got, tc.want)
		}
	}
}

func TestApplyPlanStatus(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, patrolZone)
	last := now.Add(-150 * time.Minute)
	plan := Plan{
		PointEnabled:  true,
		Required:      true,
		YellowMinutes: 120,
		RedMinutes:    240,
		StartedAt:     now.Add(-48 * time.Hour),
		LastPunchAt:   &last,
	}
	applyPlanStatus(&plan, now)
	if plan.Status != "yellow" {
		t.Fatalf("expected yellow status, got %q", plan.Status)
	}
	if plan.ElapsedMinutes != 150 {
		t.Fatalf("expected 150 elapsed minutes, got %d", plan.ElapsedMinutes)
	}

	lastRed := now.Add(-250 * time.Minute)
	plan.LastPunchAt = &lastRed
	applyPlanStatus(&plan, now)
	if plan.Status != "red" {
		t.Fatalf("expected red status, got %q", plan.Status)
	}

	plan.PointEnabled = false
	applyPlanStatus(&plan, now)
	if plan.Status != "off" {
		t.Fatalf("expected off status when disabled, got %q", plan.Status)
	}
}

func TestSanitizeCSVCell(t *testing.T) {
	cases := map[string]string{
		"正常文本":          "正常文本",
		"=CMD()":        "'=CMD()",
		" +123":         "' +123",
		"-SUM(A1:A2)":   "'-SUM(A1:A2)",
		"@evil":         "'@evil",
		"\t=1+1":        "'\t=1+1",
		"":              "",
	}
	for input, want := range cases {
		if got := sanitizeCSVCell(input); got != want {
			t.Fatalf("sanitizeCSVCell(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestOptionalInt64Unmarshal(t *testing.T) {
	var u1 PlanUpdate
	if err := json.Unmarshal([]byte(`{"required":true,"yellowHours":2,"redHours":4}`), &u1); err != nil {
		t.Fatal(err)
	}
	if u1.TemplateID.Set {
		t.Fatal("expected omitted templateId to have Set=false")
	}

	var u2 PlanUpdate
	if err := json.Unmarshal([]byte(`{"required":true,"yellowHours":2,"redHours":4,"templateId":null}`), &u2); err != nil {
		t.Fatal(err)
	}
	if !u2.TemplateID.Set || u2.TemplateID.Value != nil {
		t.Fatal("expected null templateId to have Set=true and Value=nil")
	}

	var u3 PlanUpdate
	if err := json.Unmarshal([]byte(`{"required":true,"yellowHours":2,"redHours":4,"templateId":5}`), &u3); err != nil {
		t.Fatal(err)
	}
	if !u3.TemplateID.Set || u3.TemplateID.Value == nil || *u3.TemplateID.Value != 5 {
		t.Fatal("expected templateId 5")
	}
}

func TestApplyPlanStatusMinutes(t *testing.T) {
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, patrolZone)
	last := now.Add(-35 * time.Minute)
	plan := Plan{
		PointEnabled:  true,
		Required:      true,
		YellowMinutes: 30,
		RedMinutes:    90,
		StartedAt:     now.Add(-24 * time.Hour),
		LastPunchAt:   &last,
	}
	applyPlanStatus(&plan, now)
	if plan.Status != "yellow" {
		t.Fatalf("expected yellow at 35min for 30/90 template, got %q", plan.Status)
	}
}
