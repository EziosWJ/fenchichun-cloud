package ota

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func releases(t *testing.T) (*os.Root, http.Handler) {
	t.Helper()
	root, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	return root, Handler(root)
}

func put(t *testing.T, root *os.Root, path, content string) {
	t.Helper()
	if err := root.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	if err := root.WriteFile(path, []byte(content), 0644); err != nil {
		t.Fatal(err)
	}
}

func TestManifest(t *testing.T) {
	root, handler := releases(t)
	const id = "f0c8acc2-f9d7-487d-a95f-cf7f61945130"
	const runtime = "staging-android-1"
	const manifest = `{"runtimeVersion":"staging-android-1","id":"` + id + `","metadata":{"name":"测试&<>"}}`
	const envelope = `{"manifest":` + manifest + `,"signature":"AQIDBA=="}`
	const current = "channels/staging-android-1/current.json"
	req := httptest.NewRequest("GET", "/ota/manifest", nil)
	req.Header.Set("Expo-Platform", "android")
	req.Header.Set("Expo-Protocol-Version", "1")
	req.Header.Set("Expo-Runtime-Version", runtime)
	req.Header.Set("Accept", "multipart/mixed,application/expo+json,application/json")
	req.Header.Set("Expo-Expect-Signature", `sig, keyid="main", alg="rsa-v1_5-sha256"`)
	check := func(status int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		h := w.Header()
		if w.Code != status || h.Get("Expo-Protocol-Version") != "1" || h.Get("Expo-SFV-Version") != "0" || h.Get("Cache-Control") != "no-store" {
			t.Fatalf("expected %d, got %d %v", status, w.Code, h)
		}
		if status != 200 && (w.Body.Len() != 0 || h.Get("Expo-Signature") != "" || h.Get("Content-Type") != "") {
			t.Fatalf("unexpected content %s %v", w.Body, h)
		}
		return w
	}
	check(204)
	put(t, root, current, envelope)
	w := check(200)
	if w.Body.String() != manifest || w.Header().Get("Expo-Signature") != `sig="AQIDBA==", keyid="main", alg="rsa-v1_5-sha256"` || w.Header().Get("Content-Type") != "application/expo+json" {
		t.Fatalf("signed bytes or headers changed: %s %v", w.Body, w.Header())
	}
	for _, test := range []struct {
		key, value string
		status     int
	}{
		{"Expo-Current-Update-ID", strings.ToUpper(id), 204},
		{"Expo-Runtime-Version", "production-android-1", 204},
		{"Expo-Runtime-Version", "staging-android-2", 204},
		{"Expo-Runtime-Version", "../staging-android-1", 400},
		{"Expo-Runtime-Version", "", 400},
		{"Expo-Platform", "ios", 400},
		{"Expo-Protocol-Version", "0", 406},
		{"Accept", "text/html", 406},
	} {
		original := req.Header.Get(test.key)
		req.Header.Set(test.key, test.value)
		check(test.status)
		req.Header.Set(test.key, original)
	}
	for _, invalid := range []string{"{", strings.Replace(envelope, runtime, "production-android-1", 1), strings.Replace(envelope, "AQIDBA==", "", 1), strings.Replace(envelope, "AQIDBA==", "!!!", 1)} {
		put(t, root, current, invalid)
		check(500)
	}
}

func TestAssets(t *testing.T) {
	root, handler := releases(t)
	const plain = "Hermes bytecode"
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(plain)))
	path := "assets/" + digest
	put(t, root, path, plain)
	put(t, root, path+".mime", "application/javascript\n")
	get := func(accept, etag string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("GET", "/ota/"+path, nil)
		req.Header.Set("Accept-Encoding", accept)
		req.Header.Set("If-None-Match", etag)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Header().Get("Vary") != "Accept-Encoding" || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
			t.Fatal(w.Header())
		}
		return w
	}
	if w := get("gzip", ""); w.Body.String() != plain || w.Header().Get("Content-Encoding") != "" {
		t.Fatal("missing gzip fallback")
	}
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	if _, err := gz.Write([]byte(plain)); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	put(t, root, path+".gz", buf.String())
	identity := get("br, gzip;q=0", "")
	if identity.Code != 200 || identity.Body.String() != plain || identity.Header().Get("Content-Type") != "application/javascript" {
		t.Fatal(identity)
	}
	compressed := get("br, gzip", identity.Header().Get("ETag"))
	if compressed.Code != 200 || compressed.Result().ContentLength != int64(buf.Len()) || compressed.Body.String() != buf.String() || compressed.Header().Get("Content-Encoding") != "gzip" {
		t.Fatal(compressed)
	}
	if w := get("gzip", compressed.Header().Get("ETag")); w.Code != 304 {
		t.Fatal(w.Code)
	}
}

func TestReadOnlyScope(t *testing.T) {
	root, handler := releases(t)
	digest := strings.Repeat("a", 64)
	put(t, root, "assets/secret", "not a release")
	put(t, root, "channels/staging-android-1/current.json", "private envelope")
	if err := root.Symlink("../channels/staging-android-1/current.json", "assets/"+digest); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		method, path string
		status       int
	}{
		{"GET", "/health", 200},
		{"POST", "/ota/manifest", 405},
		{"PUT", "/ota/assets/" + digest, 405},
		{"GET", "/ota/assets/" + digest, 404},
		{"GET", "/ota/assets/secret", 404},
		{"GET", "/ota/assets/" + digest + ".mime", 404},
		{"GET", "/ota/assets/" + digest + ".gz", 404},
		{"GET", "/channels/staging-android-1/current.json", 404},
	} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest(test.method, test.path, nil))
		if w.Code != test.status {
			t.Fatalf("%s %s: %d", test.method, test.path, w.Code)
		}
	}
}
