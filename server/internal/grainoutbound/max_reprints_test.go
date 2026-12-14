package grainoutbound

import "testing"

func TestParseMaxReprints(t *testing.T) {
	cases := []struct {
		raw      string
		expected int
	}{
		{"5", 5},
		{" 3 ", 3},
		{"1", 1},
		{"20", 20},
		{"0", maxReprintsDefault},
		{"21", maxReprintsDefault},
		{"-1", maxReprintsDefault},
		{"abc", maxReprintsDefault},
		{"", maxReprintsDefault},
	}
	for _, tc := range cases {
		if got := parseMaxReprints(tc.raw); got != tc.expected {
			t.Fatalf("parseMaxReprints(%q) = %d, want %d", tc.raw, got, tc.expected)
		}
	}
}
