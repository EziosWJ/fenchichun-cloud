package ota

import (
	"encoding/json"
	"regexp"
)

// SignedManifest keeps the signed JSON and its RSA signature in one atomic file.
// The server must send Manifest verbatim without re-encoding its JSON.
type SignedManifest struct {
	Manifest  json.RawMessage `json:"manifest"`
	Signature []byte          `json:"signature"`
}

var runtimePattern = regexp.MustCompile(`^(production|staging)-android-[1-9][0-9]*$`)

// ValidRuntime restricts both publication and download to Android release channels.
func ValidRuntime(s string) bool {
	return len(s) <= 64 && runtimePattern.MatchString(s)
}
