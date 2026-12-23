package weighbridge

import "testing"

func TestCSPriceCentsValidation(t *testing.T) {
	cases := []struct {
		price float64
		cents int64
		ok    bool
	}{
		{2.35, 235, true},
		{0, 0, true},
		{100.5, 10050, true},
		{2.345, 0, false},
		{-1, 0, false},
	}
	for _, tc := range cases {
		got, ok := csPriceCents(tc.price)
		if ok != tc.ok || (ok && got != tc.cents) {
			t.Fatalf("csPriceCents(%v) = (%d,%v), want (%d,%v)", tc.price, got, ok, tc.cents, tc.ok)
		}
	}
	date, ok := csNormalizeDate("2026-12-01")
	if !ok || date != "2026-12-01" {
		t.Fatalf("csNormalizeDate = (%q,%v)", date, ok)
	}
	if _, ok := csNormalizeDate("2026-13-01"); ok {
		t.Fatal("invalid date must be rejected")
	}
}

func TestCSAmountCentsUsesSettlementWeightAndDatePrice(t *testing.T) {
	// Weight is stored in thousandths of a tonne; price is yuan per tonne in cents.
	if got := csAmountCents(12345, 235); got != 2901 {
		t.Fatalf("amount = %d, want 2901", got)
	}
	if got := csAmountCents(1000, 200); got != 200 {
		t.Fatalf("amount = %d, want 200", got)
	}
}
