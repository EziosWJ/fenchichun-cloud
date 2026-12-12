package main

import (
	"bytes"
	"compress/gzip"
	"crypto/md5"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

type asset struct {
	Key         string `json:"key"`
	Hash        string `json:"hash"`
	URL         string `json:"url"`
	ContentType string `json:"contentType"`
	Extension   string `json:"fileExtension,omitempty"`
}

type metadata struct {
	FileMetadata struct {
		Android struct {
			Bundle string
			Assets []struct{ Path, Ext string }
		}
	}
}

var extensionPattern = regexp.MustCompile(`^[a-zA-Z0-9]+$`)

func (o options) buildManifest() (manifest, error) {
	m := manifest{Runtime: o.runtime, Assets: []asset{}, Metadata: map[string]string{}, Extra: map[string]json.RawMessage{}}
	root, err := os.OpenRoot(o.export)
	if err != nil {
		return m, err
	}
	defer root.Close()
	config, err := root.ReadFile("expoConfig.json")
	if err != nil {
		return m, err
	}
	client, err := o.publicConfig(config)
	if err != nil {
		return m, err
	}
	m.Extra["expoClient"] = client
	data, err := root.ReadFile("metadata.json")
	if err != nil {
		return m, err
	}
	var meta metadata
	if err := json.Unmarshal(data, &meta); err != nil {
		return m, err
	}
	android := meta.FileMetadata.Android
	if android.Bundle == "" || android.Assets == nil {
		return m, errors.New("缺少 Android bundle 或 assets")
	}
	m.Launch, err = o.add(root, android.Bundle, "")
	if err != nil {
		return m, err
	}
	for _, info := range android.Assets {
		if !extensionPattern.MatchString(info.Ext) {
			return m, fmt.Errorf("资源扩展名无效: %q", info.Ext)
		}
		a, err := o.add(root, info.Path, "."+info.Ext)
		if err != nil {
			return m, err
		}
		m.Assets = append(m.Assets, a)
	}
	return m, nil
}

func (o options) publicConfig(data []byte) ([]byte, error) {
	var cfg struct {
		Android struct{ RuntimeVersion string }
		Updates struct {
			URL     string
			Enabled bool
		}
		Extra struct{ AppEnv string }
	}
	if err := json.Unmarshal(data, &cfg); err != nil {
		return nil, err
	}
	if cfg.Android.RuntimeVersion != o.runtime || cfg.Extra.AppEnv != strings.Split(o.runtime, "-")[0] || !cfg.Updates.Enabled || cfg.Updates.URL != o.baseURL+"/ota/manifest" {
		return nil, errors.New("expoConfig.json 环境、运行时或更新地址不匹配")
	}
	// Omit build-time fields such as local certificate paths.
	var client map[string]json.RawMessage
	if err := json.Unmarshal(data, &client); err != nil {
		return nil, err
	}
	delete(client, "updates")
	delete(client, "_internal")
	return json.Marshal(client)
}

func (o options) add(root *os.Root, path, ext string) (asset, error) {
	var a asset
	data, err := root.ReadFile(path)
	if err != nil {
		return a, err
	}
	if len(data) == 0 {
		return a, fmt.Errorf("资源为空: %s", path)
	}
	digest := sha256.Sum256(data)
	name := hex.EncodeToString(digest[:])
	a = asset{Key: name, Hash: base64.RawURLEncoding.EncodeToString(digest[:]), URL: o.baseURL + "/ota/assets/" + name, ContentType: "application/javascript", Extension: ext}
	if ext != "" {
		// Metro looks up assets by its MD5 filename. Integrity is enforced separately by the signed SHA-256 hash.
		a.Key = fmt.Sprintf("%x", md5.Sum(data))
		if filepath.Base(path) != a.Key {
			return a, fmt.Errorf("Metro 资源与文件名不匹配: %s", path)
		}
		a.ContentType, _, _ = strings.Cut(mime.TypeByExtension(ext), ";")
		if a.ContentType == "" {
			a.ContentType = "application/octet-stream"
		}
	}
	return a, storeAsset(filepath.Join(o.root, "assets", name), data, a.ContentType)
}

// A rollback must not sign changed bytes. Rebuild the gzip representation from verified originals.
func (o options) restoreAssets(m manifest) error {
	for _, a := range append(m.Assets, m.Launch) {
		digest, err := base64.RawURLEncoding.DecodeString(a.Hash)
		if err != nil || len(digest) != sha256.Size {
			return errors.New("历史资源摘要无效")
		}
		name := hex.EncodeToString(digest)
		path := filepath.Join(o.root, "assets", name)
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if a.URL != o.baseURL+"/ota/assets/"+name || sha256.Sum256(data) != [sha256.Size]byte(digest) {
			return fmt.Errorf("历史资源地址或摘要不匹配: %s", name)
		}
		if err := storeAsset(path, data, a.ContentType); err != nil {
			return err
		}
	}
	return nil
}

func storeAsset(path string, data []byte, contentType string) error {
	var buf bytes.Buffer
	zw := gzip.NewWriter(&buf)
	if _, err := zw.Write(data); err != nil {
		return err
	}
	if err := zw.Close(); err != nil {
		return err
	}
	if err := atomicWrite(path+".gz", buf.Bytes()); err != nil {
		return err
	}
	if err := atomicWrite(path+".mime", []byte(contentType)); err != nil {
		return err
	}
	return atomicWrite(path, data)
}
