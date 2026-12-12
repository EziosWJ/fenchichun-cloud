package main

import (
	"bytes"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"os"
	"slices"
	"time"

	"fenchichun.local/server/internal/ota"
)

func signingKey(o options) (*rsa.PrivateKey, error) {
	data, err := os.ReadFile(o.key)
	if err != nil {
		return nil, err
	}
	block, _ := pem.Decode(data)
	if block == nil {
		return nil, errors.New("无效的私钥 PEM")
	}
	var key *rsa.PrivateKey
	if block.Type == "RSA PRIVATE KEY" {
		key, err = x509.ParsePKCS1PrivateKey(block.Bytes)
	} else {
		var parsed any
		parsed, err = x509.ParsePKCS8PrivateKey(block.Bytes)
		key, _ = parsed.(*rsa.PrivateKey)
	}
	if err != nil || key == nil || key.N.BitLen() < 2048 {
		return nil, errors.New("需要至少 2048 位 RSA 私钥（PKCS#1 或 PKCS#8）")
	}
	data, err = os.ReadFile(o.cert)
	if err != nil {
		return nil, err
	}
	block, _ = pem.Decode(data)
	if block == nil || block.Type != "CERTIFICATE" {
		return nil, errors.New("无效的证书 PEM")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return nil, err
	}
	if !key.PublicKey.Equal(cert.PublicKey) || !bytes.Equal(cert.RawIssuer, cert.RawSubject) || cert.CheckSignature(cert.SignatureAlgorithm, cert.RawTBSCertificate, cert.Signature) != nil {
		return nil, errors.New("需要与私钥匹配的自签名证书")
	}
	now := time.Now()
	if now.Before(cert.NotBefore) || now.After(cert.NotAfter) || cert.KeyUsage&x509.KeyUsageDigitalSignature == 0 || !slices.Contains(cert.ExtKeyUsage, x509.ExtKeyUsageCodeSigning) {
		return nil, errors.New("证书需在有效期内且包含 digitalSignature 和 codeSigning 用途")
	}
	return key, nil
}

func sign(m manifest, key *rsa.PrivateKey) ([]byte, error) {
	body, err := json.Marshal(m)
	if err != nil {
		return nil, err
	}
	digest := sha256.Sum256(body)
	signature, err := rsa.SignPKCS1v15(nil, key, crypto.SHA256, digest[:])
	if err != nil {
		return nil, err
	}
	return json.Marshal(ota.SignedManifest{Manifest: body, Signature: signature})
}

func readSigned(path string, key *rsa.PrivateKey, runtime string) (manifest, error) {
	var m manifest
	data, err := os.ReadFile(path)
	if err != nil {
		return m, err
	}
	var s ota.SignedManifest
	if err := json.Unmarshal(data, &s); err != nil {
		return m, err
	}
	digest := sha256.Sum256(s.Manifest)
	if err := rsa.VerifyPKCS1v15(&key.PublicKey, crypto.SHA256, digest[:], s.Signature); err != nil {
		return m, err
	}
	if err := json.Unmarshal(s.Manifest, &m); err != nil {
		return m, err
	}
	if m.Runtime != runtime {
		return m, errors.New("历史版本的运行时不匹配")
	}
	return m, nil
}
