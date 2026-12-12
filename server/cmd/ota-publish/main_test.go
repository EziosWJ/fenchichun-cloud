package main

import (
	"bytes"
	"compress/gzip"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func write(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
}
func read(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func fixture(t *testing.T) (options, *rsa.PrivateKey) {
	t.Helper()
	dir := t.TempDir()
	o := options{root: t.TempDir(), export: t.TempDir(), baseURL: "https://updates.example.test", runtime: "production-android-1", cert: filepath.Join(dir, "cert.pem"), key: filepath.Join(dir, "key.pem")}
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	cert := x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-time.Minute), NotAfter: time.Now().Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageCodeSigning}}
	der, err := x509.CreateCertificate(rand.Reader, &cert, &cert, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	write(t, o.key, pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)}))
	write(t, o.cert, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
	if err := os.Mkdir(filepath.Join(o.export, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(o.export, "metadata.json"), []byte(`{"fileMetadata":{"android":{"bundle":"entry.hbc","assets":[{"path":"assets/900150983cd24fb0d6963f7d28e17f72","ext":"png"}]}}}`))
	write(t, filepath.Join(o.export, "expoConfig.json"), []byte(`{"android":{"runtimeVersion":"production-android-1"},"extra":{"appEnv":"production"},"updates":{"enabled":true,"url":"https://updates.example.test/ota/manifest","codeSigningCertificate":"local-path"}}`))
	write(t, filepath.Join(o.export, "assets", "900150983cd24fb0d6963f7d28e17f72"), []byte("abc"))
	write(t, filepath.Join(o.export, "entry.hbc"), []byte("bundle"))
	return o, key
}

func TestPublishAndRollback(t *testing.T) {
	o, key := fixture(t)
	channel := filepath.Join(o.root, "channels", o.runtime)
	publishAndRead := func() manifest {
		t.Helper()
		id, err := publish(o)
		if err != nil {
			t.Fatal(err)
		}
		current := read(t, filepath.Join(channel, "current.json"))
		if !bytes.Equal(current, read(t, filepath.Join(channel, "history", id+".json"))) {
			t.Fatal("history != current")
		}
		var env struct {
			Manifest  json.RawMessage
			Signature string
		}
		if err := json.Unmarshal(current, &env); err != nil {
			t.Fatal(err)
		}
		sig, err := base64.StdEncoding.DecodeString(env.Signature)
		if err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256(env.Manifest)
		if err := rsa.VerifyPKCS1v15(&key.PublicKey, crypto.SHA256, digest[:], sig); err != nil {
			t.Fatal(err)
		}
		var m manifest
		if err := json.Unmarshal(env.Manifest, &m); err != nil {
			t.Fatal(err)
		}
		if m.ID != id || !uuidPattern.MatchString(id) || m.Runtime != o.runtime || len(m.Assets) != 1 || len(m.Extra["expoClient"]) == 0 || strings.Contains(string(env.Manifest), "local-path") {
			t.Fatalf("invalid manifest %s", env.Manifest)
		}
		return m
	}
	first := publishAndRead()
	image := first.Assets[0]
	if image.Key != "900150983cd24fb0d6963f7d28e17f72" || image.Extension != ".png" || image.ContentType != "image/png" || first.Launch.Extension != "" {
		t.Fatal(image, first.Launch)
	}
	for _, a := range []asset{first.Launch, image} {
		p := filepath.Join(o.root, "assets", filepath.Base(a.URL))
		data := read(t, p)
		digest := sha256.Sum256(data)
		if base64.RawURLEncoding.EncodeToString(digest[:]) != a.Hash || string(read(t, p+".mime")) != a.ContentType {
			t.Fatal(a)
		}
		zr, err := gzip.NewReader(bytes.NewReader(read(t, p+".gz")))
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(zr)
		zr.Close()
		if err != nil || !bytes.Equal(got, data) {
			t.Fatal(err, a)
		}
	}
	write(t, filepath.Join(o.export, "entry.hbc"), []byte("bundle2"))
	second := publishAndRead()
	o.rollback, o.export = first.ID, ""
	third := publishAndRead()
	if first.Launch == second.Launch || first.Launch != third.Launch || first.ID == third.ID || first.CreatedAt >= second.CreatedAt || second.CreatedAt >= third.CreatedAt {
		t.Fatal("rollback must republish old assets under a new ID and timestamp")
	}
}

func TestFailedPublishPreservesCurrent(t *testing.T) {
	o, _ := fixture(t)
	id, err := publish(o)
	if err != nil {
		t.Fatal(err)
	}
	channel := filepath.Join(o.root, "channels", o.runtime)
	current := filepath.Join(channel, "current.json")
	before := read(t, current)
	reject := func(bad options) {
		t.Helper()
		if _, err := publish(bad); err == nil || !bytes.Equal(before, read(t, current)) {
			t.Fatal("expected failure and unchanged current")
		}
	}
	bad := o
	bad.baseURL = "http://insecure"
	reject(bad)
	bad = o
	bad.runtime = "staging-android-1"
	reject(bad)
	bad = o
	bad.runtime = "../outside"
	reject(bad)
	bad = o
	bad.cert = o.key
	reject(bad)
	config := filepath.Join(o.export, "expoConfig.json")
	saved := read(t, config)
	if err := os.Remove(config); err != nil {
		t.Fatal(err)
	}
	reject(o)
	write(t, config, saved)
	write(t, filepath.Join(o.export, "metadata.json"), []byte(`{"fileMetadata":{"android":{"bundle":"../key.pem","assets":[]}}}`))
	reject(o)
	o.rollback, o.export = id, ""
	history := filepath.Join(channel, "history", id+".json")
	write(t, history, bytes.Replace(before, []byte("image/png"), []byte("image/jpg"), 1))
	reject(o)
	write(t, history, before)
	var env struct{ Manifest manifest }
	if err := json.Unmarshal(before, &env); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(o.root, "assets", filepath.Base(env.Manifest.Launch.URL)), []byte("changed"))
	reject(o)
}
