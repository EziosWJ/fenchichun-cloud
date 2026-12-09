package grainoutbound

import (
	"testing"
	"time"
)

func TestParseSessionTTLUsesConfiguredMinutes(t *testing.T) {
	for _, tc := range []struct {
		raw      string
		expected time.Duration
	}{
		{"30", 30 * time.Minute},
		{"360", 6 * time.Hour},
		{"1440", 24 * time.Hour},
		{"10080", 7 * 24 * time.Hour},
		{" 720 ", 12 * time.Hour},
	} {
		if got := parseSessionTTL(tc.raw); got != tc.expected {
			t.Fatalf("parseSessionTTL(%q) = %s, want %s", tc.raw, got, tc.expected)
		}
	}
}

func TestParseSessionTTLFallsBackForInvalidValues(t *testing.T) {
	for _, raw := range []string{"", "abc", "0", "29", "10081", "-60"} {
		if got := parseSessionTTL(raw); got != sessionTTLDefault {
			t.Fatalf("parseSessionTTL(%q) = %s, want default %s", raw, got, sessionTTLDefault)
		}
	}
}
