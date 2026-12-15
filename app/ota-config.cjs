/* global __dirname */
const { readFileSync } = require('node:fs');
const { relative, resolve } = require('node:path');
const { android } = require('./ota-runtime.json');

// Expo 将此文件原文写入 AndroidManifest，拒绝混入私钥或其它 PEM 块。
function checkCertificate(path) {
  const pem = readFileSync(path, 'utf8').trim();
  if (!/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem)) {
    throw new Error('OTA_CERT_PATH 必须只包含一张 PEM 公钥证书');
  }
  const { pki } = require('node-forge');
  const cert = pki.certificateFromPem(pem);
  if (cert.publicKey.n.bitLength() < 2048 || !cert.verify(cert)) {
    throw new Error('OTA 需要至少 2048 位的 RSA 自签名证书');
  }
  const now = new Date();
  if (now < cert.validity.notBefore || now > cert.validity.notAfter) {
    throw new Error('OTA 证书不在有效期内');
  }
  if (!cert.getExtension('keyUsage')?.digitalSignature || !cert.getExtension('extKeyUsage')?.codeSigning) {
    throw new Error('OTA 证书必须允许 digitalSignature 和 codeSigning');
  }
}

function androidOTA(appEnv, { OTA_BASE_URL: base, OTA_CERT_PATH: path, OTA_APP_SLUG: slug }) {
  if (!Number.isSafeInteger(android) || android < 1) {
    throw new Error('ota-runtime.json 中的 android 必须为正整数');
  }
  const appSlug = (slug || 'fenchichun').trim();
  // 保留 runtimeVersion，确保从开启切换到关闭时支持增量 prebuild。
  const runtimeVersion = `${appEnv}-android-${android}`;
  if (!base && !path) return { runtimeVersion, updates: { enabled: false } };
  if (!base || !path) throw new Error('OTA_BASE_URL 和 OTA_CERT_PATH 必须同时配置');
  if (!['staging', 'production'].includes(appEnv)) {
    throw new Error('OTA 仅支持 staging 和 production');
  }
  if (!/^https:\/\/[^/?#@\\\s]+\/?$/.test(base) || !URL.canParse(base)) {
    throw new Error('OTA_BASE_URL 必须为 HTTPS 源地址，不含路径、凭据或查询参数');
  }
  const certificate = resolve(__dirname, path);
  checkCertificate(certificate);
  return {
    runtimeVersion,
    updates: {
      enabled: true,
      url: `${new URL(base).origin}/ota/${appSlug}/manifest`,
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      useEmbeddedUpdate: true,
      codeSigningCertificate: relative(__dirname, certificate),
      codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
    },
  };
}

function androidRelease(
  appEnv,
  { RELEASE_BASE_URL: releaseBase, EXPO_PUBLIC_RELEASE_BASE_URL: publicBase, OTA_APP_SLUG: slug } = {},
) {
  const raw = (releaseBase ?? publicBase ?? '').trim();
  if (!raw) return null;
  const appSlug = (slug || 'fenchichun').trim();
  if (!/^[A-Za-z0-9._-]+$/.test(appSlug)) {
    throw new Error('OTA_APP_SLUG 只能包含字母、数字、点、下划线和连字符');
  }
  const pattern =
    appEnv === 'development'
      ? /^https?:\/\/[^/?#@\\\s]+\/?$/
      : /^https:\/\/[^/?#@\\\s]+\/?$/;
  if (!pattern.test(raw) || !URL.canParse(raw)) {
    throw new Error(
      appEnv === 'development'
        ? 'RELEASE_BASE_URL 必须为 HTTP/HTTPS 源地址，不含路径、凭据或查询参数'
        : 'RELEASE_BASE_URL 必须为 HTTPS 源地址，不含路径、凭据或查询参数',
    );
  }
  const baseUrl = new URL(raw).origin;
  return {
    baseUrl,
    appSlug,
    metadataUrl: `${baseUrl}/releases/${appSlug}/latest.json`,
    defaultApkUrl: `${baseUrl}/releases/${appSlug}/latest.apk`,
  };
}

module.exports = { androidOTA, androidRelease };
