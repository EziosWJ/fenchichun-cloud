package grainoutbound

import (
	"strings"
	"testing"
)

func TestWebBearerToken(t *testing.T) {
	token, ok := webBearerToken("Bearer abc123")
	if !ok || token != "abc123" {
		t.Fatalf("unexpected token: %q %v", token, ok)
	}
	if _, ok := webBearerToken("abc123"); ok {
		t.Fatal("token without Bearer scheme must be rejected")
	}
	if _, ok := webBearerToken("Basic abc123"); ok {
		t.Fatal("non-Bearer scheme must be rejected")
	}
}

func TestWebEntryKeyConstantTimeMatch(t *testing.T) {
	h := &Handler{web: webConfig{EntryKey: "site-secret"}}
	if !h.entryKeyMatches("site-secret") {
		t.Fatal("expected exact entry key to match")
	}
	if !h.entryKeyMatches("  site-secret  ") {
		t.Fatal("entry key should be trimmed before comparison")
	}
	if h.entryKeyMatches("wrong") {
		t.Fatal("wrong entry key must not match")
	}
	if (&Handler{}).entryKeyMatches("") {
		t.Fatal("empty configured key must never match")
	}
}

func TestLoadWebConfigDevDefaults(t *testing.T) {
	t.Setenv("APP_ENV", "dev")
	t.Setenv(webEntryKeyEnv, "")
	t.Setenv(webSiteCodeEnv, "")
	t.Setenv(webScaleCodeEnv, "")
	cfg := loadWebConfig()
	if cfg.EntryKey != webLocalEntryKey {
		t.Fatalf("entry key = %q, want %q", cfg.EntryKey, webLocalEntryKey)
	}
	if cfg.SiteCode != webLocalSiteCode || cfg.ScaleCode != webLocalScaleCode {
		t.Fatalf("scope = %s/%s, want %s/%s", cfg.SiteCode, cfg.ScaleCode, webLocalSiteCode, webLocalScaleCode)
	}
}

func TestLoadWebConfigClampsSessionTTL(t *testing.T) {
	t.Setenv("APP_ENV", "dev")
	t.Setenv(webSessionTTLEnv, "999999")
	cfg := loadWebConfig()
	if cfg.SessionTTL != webSessionTTL {
		t.Fatalf("ttl = %s, want default %s", cfg.SessionTTL, webSessionTTL)
	}
}

func TestTruncateText(t *testing.T) {
	if got := truncateText("  hello  ", 10); got != "hello" {
		t.Fatalf("got %q", got)
	}
	if got := truncateText(strings.Repeat("a", 12), 5); got != "aaaaa" {
		t.Fatalf("got %q", got)
	}
}
