package grainoutbound

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestParseTonneString(t *testing.T) {
	for _, tc := range []struct {
		value string
		want  int64
	}{
		{"32.5", 32500},
		{"32.500", 32500},
		{"8.2", 8200},
		{"0.001", 1},
		{"100", 100000},
		{"-1.5", -1500},
	} {
		got, err := parseTonneString(tc.value)
		if err != nil || got != tc.want {
			t.Fatalf("%s: got %d, %v", tc.value, got, err)
		}
	}
	if _, err := parseTonneString("1.2345"); err == nil {
		t.Fatal("four decimals should be rejected")
	}
}

func TestFormatTonnes(t *testing.T) {
	if got := formatTonnes(32500); got != "32.500" {
		t.Fatalf("formatTonnes = %s", got)
	}
	if got := formatTonnes(8200); got != "8.200" {
		t.Fatalf("formatTonnes = %s", got)
	}
}

func TestScaleStaleAfterFromEnv(t *testing.T) {
	if got := scaleStaleAfterFromEnv(); got != 5*time.Second {
		t.Fatalf("default stale after = %s", got)
	}
	t.Setenv("WEIGHBRIDGE_STALE_AFTER", "20")
	if got := scaleStaleAfterFromEnv(); got != 20*time.Second {
		t.Fatalf("configured stale after = %s", got)
	}
	t.Setenv("WEIGHBRIDGE_STALE_AFTER", "bad")
	if got := scaleStaleAfterFromEnv(); got != 5*time.Second {
		t.Fatalf("invalid stale after = %s", got)
	}
}

func TestPlateCandidates(t *testing.T) {
	now := time.Now().UTC().Truncate(time.Second)
	expired := now.Add(-time.Minute).Format(time.RFC3339)
	valid := now.Add(5 * time.Minute).Format(time.RFC3339)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/weighing/plate-candidates":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{
				"code": 200,
				"message": "ok",
				"data": {
					"serverTime": "` + now.Format(time.RFC3339) + `",
					"items": [
						{"id": 1, "plate": "晋a·88888", "expiresAt": "` + valid + `"},
						{"id": 2, "plate": "晋A88888", "expiresAt": "` + valid + `"},
						{"id": 3, "plate": "晋B99999", "expiresAt": "` + expired + `"},
						{"id": "4", "plate": "晋C77777", "expiresAt": "` + valid + `"}
					]
				}
			}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client := &ScaleClient{
		baseURL:      srv.URL + "/api",
		defaultScale: "WB01",
		http:         srv.Client(),
	}
	res := client.PlateCandidates(context.Background(), "WB01")
	if !res.Available {
		t.Fatalf("expected available, got message=%s", res.Message)
	}
	if len(res.Items) != 2 || res.Items[0].Plate != "晋A88888" || res.Items[1].Plate != "晋C77777" {
		t.Fatalf("unexpected items = %+v", res.Items)
	}
	if res.Items[0].ID != "1" || res.Items[1].ID != "4" {
		t.Fatalf("unexpected ids = %q, %q", res.Items[0].ID, res.Items[1].ID)
	}

	errSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer errSrv.Close()
	errClient := &ScaleClient{
		baseURL:      errSrv.URL + "/api",
		defaultScale: "WB01",
		http:         errSrv.Client(),
	}
	errRes := errClient.PlateCandidates(context.Background(), "WB01")
	if errRes.Available || len(errRes.Items) != 0 {
		t.Fatalf("expected degraded response on 403, got %+v", errRes)
	}
}
