// Command ota-publish creates a signed Expo update in the local OTA store.
package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"fenchichun.local/server/internal/ota"
)

type options struct {
	root, export, runtime, baseURL, key, cert, rollback string
}

func main() {
	var o options
	flag.StringVar(&o.root, "root", "", "OTA 目录")
	flag.StringVar(&o.export, "export", "", "Expo Android 导出目录")
	flag.StringVar(&o.runtime, "runtime", "", "例如 production-android-1")
	flag.StringVar(&o.baseURL, "base-url", "", "外部 HTTPS 源地址，如 https://updates.example.com")
	flag.StringVar(&o.key, "key", "", "RSA 签名私钥 PEM")
	flag.StringVar(&o.cert, "cert", "", "APK 内嵌的自签名证书 PEM")
	flag.StringVar(&o.rollback, "rollback", "", "重发指定历史版本 UUID，替代 -export")
	flag.Parse()
	if flag.NArg() != 0 {
		log.Fatal("不接受位置参数")
	}
	id, err := publish(o)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(id)
}

const expoTime = "2006-01-02T15:04:05.000Z"

type manifest struct {
	ID        string                     `json:"id"`
	CreatedAt string                     `json:"createdAt"`
	Runtime   string                     `json:"runtimeVersion"`
	Launch    asset                      `json:"launchAsset"`
	Assets    []asset                    `json:"assets"`
	Metadata  map[string]string          `json:"metadata"`
	Extra     map[string]json.RawMessage `json:"extra"`
}

var uuidPattern = regexp.MustCompile(`^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$`)

func publish(o options) (string, error) {
	if o.root == "" || o.key == "" || o.cert == "" || !ota.ValidRuntime(o.runtime) || (o.export == "") == (o.rollback == "") || (o.rollback != "" && !uuidPattern.MatchString(o.rollback)) {
		return "", errors.New("请指定 -root -runtime -key -cert 以及 -export 或 -rollback UUID")
	}
	u, err := url.Parse(o.baseURL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || o.baseURL != "https://"+u.Host {
		return "", errors.New("-base-url 必须是无路径的 HTTPS 源地址")
	}
	key, err := signingKey(o)
	if err != nil {
		return "", err
	}
	channel := filepath.Join(o.root, "channels", o.runtime)
	history := filepath.Join(channel, "history")
	assets := filepath.Join(o.root, "assets")
	for _, dir := range []string{history, assets} {
		if err := os.MkdirAll(dir, 0750); err != nil {
			return "", err
		}
	}
	lock := filepath.Join(channel, ".publishing")
	if err := os.Mkdir(lock, 0700); err != nil {
		return "", fmt.Errorf("获取发布锁失败: %w", err)
	}
	defer os.Remove(lock)
	current := filepath.Join(channel, "current.json")
	var m manifest
	if o.rollback != "" {
		m, err = readSigned(filepath.Join(history, o.rollback+".json"), key, o.runtime)
		if err == nil && m.ID != o.rollback {
			return "", errors.New("历史记录 ID 不匹配")
		}
		if err == nil {
			err = o.restoreAssets(m)
		}
	} else {
		m, err = o.buildManifest()
	}
	if err != nil {
		return "", err
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	previous, err := readSigned(current, key, o.runtime)
	if err == nil {
		last, err := time.Parse(expoTime, previous.CreatedAt)
		if err != nil {
			return "", err
		}
		if !now.After(last) {
			now = last.Add(time.Millisecond)
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	var id [16]byte
	rand.Read(id[:])
	id[6] = id[6]&0x0f | 0x40
	id[8] = id[8]&0x3f | 0x80
	m.ID = fmt.Sprintf("%x-%x-%x-%x-%x", id[:4], id[4:6], id[6:8], id[8:10], id[10:])
	m.CreatedAt = now.Format(expoTime)
	data, err := sign(m, key)
	if err != nil {
		return "", err
	}
	if err := atomicWrite(filepath.Join(history, m.ID+".json"), data); err != nil {
		return "", err
	}
	// Commit last. Readers always see an entire signed release with all its assets.
	if err := atomicWrite(current, data); err != nil {
		return "", err
	}
	return m.ID, nil
}

func atomicWrite(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".ota-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(data); err == nil {
		err = f.Chmod(0640)
	}
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
