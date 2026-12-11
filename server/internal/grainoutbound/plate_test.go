package grainoutbound

import (
	"errors"
	"testing"
)

func TestNormalizePlate(t *testing.T) {
	cases := []struct {
		raw  string
		want string
	}{
		{" 晋a·88888 ", "晋A88888"},
		{"晋B-12345", "晋B12345"},
		{"晋C•D12345", "晋CD12345"},
		{"   ", ""},
	}
	for _, tc := range cases {
		if got := NormalizePlate(tc.raw); got != tc.want {
			t.Fatalf("NormalizePlate(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}
}

func TestValidatePlate(t *testing.T) {
	valid := []string{
		"晋A88888",
		"晋a·1234挂",
		"京AD12345",
		"沪AF12345",
		"粤B12345D",
		"陕A00001",
	}
	for _, plate := range valid {
		if err := ValidatePlate(plate); err != nil {
			t.Fatalf("ValidatePlate(%q) unexpected error: %v", plate, err)
		}
	}

	if err := ValidatePlate("   "); !errors.Is(err, ErrPlateRequired) {
		t.Fatalf("empty plate err = %v, want ErrPlateRequired", err)
	}

	invalid := []string{
		"晋A123",
		"A12345",
		"晋123456",
		"晋AO1234",
		"晋AI1234",
		"晋A1234567",
	}
	for _, plate := range invalid {
		if err := ValidatePlate(plate); !errors.Is(err, ErrInvalidPlate) {
			t.Fatalf("ValidatePlate(%q) err = %v, want ErrInvalidPlate", plate, err)
		}
	}
}
