package grainoutbound

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestScaleBusyErrorUsesServerClock(t *testing.T) {
	err := error(&ScaleBusyError{Remaining: 9*time.Minute + 58*time.Second})
	if got := err.Error(); got != "称重台使用中，剩余 9 分 58 秒" {
		t.Fatalf("unexpected busy message: %s", got)
	}
	var busy *ScaleBusyError
	if !errors.As(err, &busy) {
		t.Fatal("busy error must keep its concrete type for HTTP mapping")
	}
}

func TestClaimNotExpiredErrorExplainsWait(t *testing.T) {
	err := error(&ClaimNotExpiredError{Remaining: 4*time.Minute + 5*time.Second})
	if got := err.Error(); !strings.Contains(got, "4 分 5 秒") {
		t.Fatalf("unexpected claim timeout message: %s", got)
	}
}

func TestFormatRemainingNeverShowsNegativeSeconds(t *testing.T) {
	if got := formatRemaining(-time.Second); got != "剩余 0 分 0 秒" {
		t.Fatalf("unexpected negative format: %s", got)
	}
}
