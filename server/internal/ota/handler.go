// Package ota serves the Expo Updates v1 JSON subset used by Android SDK 58.
package ota

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"strings"
)

var digestPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)

type store struct{ root *os.Root }

// Handler exposes only the active signed manifest and content-addressed assets.
// The caller keeps root open for the lifetime of the server.
func Handler(root *os.Root) http.Handler {
	s := store{root}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"status":"ok"}`)
	})
	mux.HandleFunc("GET /ota/manifest", s.manifest)
	mux.HandleFunc("GET /ota/assets/{digest}", s.asset)
	return mux
}

func (s store) manifest(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Expo-Protocol-Version", "1")
	h.Set("Expo-SFV-Version", "0")
	if r.Header.Get("Expo-Protocol-Version") != "1" {
		w.WriteHeader(http.StatusNotAcceptable)
		return
	}
	runtime := r.Header.Get("Expo-Runtime-Version")
	if r.Header.Get("Expo-Platform") != "android" || !ValidRuntime(runtime) {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	data, err := s.root.ReadFile("channels/" + runtime + "/current.json")
	if errors.Is(err, os.ErrNotExist) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var release SignedManifest
	var info struct{ ID, RuntimeVersion string }
	if err != nil || json.Unmarshal(data, &release) != nil || json.Unmarshal(release.Manifest, &info) != nil ||
		info.ID == "" || info.RuntimeVersion != runtime || len(release.Signature) == 0 {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	if strings.EqualFold(info.ID, r.Header.Get("Expo-Current-Update-ID")) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	accept := r.Header.Get("Accept")
	switch {
	case accept == "" || accepts(accept, "application/expo+json") || accepts(accept, "*/*") || accepts(accept, "application/*"):
		h.Set("Content-Type", "application/expo+json")
	case accepts(accept, "application/json"):
		h.Set("Content-Type", "application/json")
	default:
		w.WriteHeader(http.StatusNotAcceptable)
		return
	}
	h.Set("Expo-Signature", fmt.Sprintf(`sig="%s", keyid="main", alg="rsa-v1_5-sha256"`, base64.StdEncoding.EncodeToString(release.Signature)))
	w.Write(release.Manifest)
}

func accepts(header, value string) bool {
	for item := range strings.SplitSeq(header, ",") {
		token, params, err := mime.ParseMediaType(item)
		if err != nil || token != value {
			continue
		}
		q, ok := params["q"]
		if !ok {
			return true
		}
		weight, err := strconv.ParseFloat(q, 64)
		return err == nil && weight > 0 && weight <= 1
	}
	return false
}

func (s store) asset(w http.ResponseWriter, r *http.Request) {
	digest := r.PathValue("digest")
	if !digestPattern.MatchString(digest) {
		http.NotFound(w, r)
		return
	}
	assets, err := s.root.OpenRoot("assets")
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer assets.Close()
	name := digest
	var file *os.File
	encoding := ""
	if accepts(r.Header.Get("Accept-Encoding"), "gzip") {
		file, err = assets.Open(name + ".gz")
		if err == nil {
			encoding = "gzip"
		}
	}
	if file == nil {
		file, err = assets.Open(name)
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	raw, _ := assets.ReadFile(name + ".mime")
	contentType, _, err := mime.ParseMediaType(strings.TrimSpace(string(raw)))
	if err != nil {
		contentType = "application/octet-stream"
	}
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Vary", "Accept-Encoding")
	h.Set("Cache-Control", "public, max-age=31536000, immutable")
	h.Set("ETag", strconv.Quote(digest+encoding))
	if encoding != "" {
		h.Set("Content-Encoding", encoding)
		// The file is already compressed. ServeContent omits the length for dynamic encoders.
		h.Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	}
	http.ServeContent(w, r, digest, info.ModTime(), file)
}
