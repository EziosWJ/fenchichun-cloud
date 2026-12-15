import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const localRequire = createRequire(import.meta.url);
const { androidOTA, androidRelease } = localRequire('../ota-config.cjs');
const { android } = localRequire('../ota-runtime.json');
const { pki, md } = localRequire('node-forge');
const directory = mkdtempSync(join(tmpdir(), 'fcc-ota-'));
const path = join(directory, 'certificate.pem');
const env = { OTA_BASE_URL: 'https://updates.example.org:8443/', OTA_CERT_PATH: path };
const keys = pki.rsa.generateKeyPair(2048);

afterAll(() => rmSync(directory, { recursive: true, force: true }));

function makeCertificate({ digitalSignature = true, codeSigning = true, expired = false } = {}) {
  const cert = pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.setIssuer([{ name: 'commonName', value: 'OTA test' }]);
  cert.setSubject(cert.issuer.attributes);
  cert.validity.notBefore = new Date(Date.now() - 120_000);
  cert.validity.notAfter = new Date(Date.now() + (expired ? -60_000 : 60_000));
  cert.setExtensions([
    { name: 'keyUsage', digitalSignature },
    { name: 'extKeyUsage', codeSigning },
  ]);
  cert.sign(keys.privateKey, md.sha256.create());
  writeFileSync(path, pki.certificateToPem(cert));
}

describe('Android OTA', () => {
  it('默认关闭，禁止缺少证书、地址或在开发环境开启', () => {
    expect(androidOTA('production', {}).updates).toEqual({ enabled: false });
    expect(() => androidOTA('development', env)).toThrow(/staging/);
    expect(() => androidOTA('staging', { OTA_BASE_URL: env.OTA_BASE_URL })).toThrow(/OTA_CERT_PATH/);
    expect(() => androidOTA('production', { OTA_CERT_PATH: path })).toThrow(/OTA_BASE_URL/);
  });

  it.each(['http://lan', 'https://user@lan', 'https://lan/a', 'https://lan?q=1', 'https://lan#x'])(
    '拒绝非 HTTPS 源地址 %s',
    (url) => expect(() => androidOTA('production', { ...env, OTA_BASE_URL: url })).toThrow(/HTTPS/),
  );

  it('拒绝私钥、用途不符或已过期的证书', () => {
    writeFileSync(path, '-----BEGIN PRIVATE KEY-----');
    expect(() => androidOTA('production', env)).toThrow(/PEM/);
    makeCertificate({ digitalSignature: false });
    expect(() => androidOTA('production', env)).toThrow(/digitalSignature/);
    makeCertificate({ codeSigning: false });
    expect(() => androidOTA('production', env)).toThrow(/codeSigning/);
    makeCertificate({ expired: true });
    expect(() => androidOTA('production', env)).toThrow(/有效期/);
  });

  it.each(['staging', 'production'])('%s 启动检查签名更新，不等待下载，保留内置版本', (appEnv) => {
    makeCertificate();
    expect(androidOTA(appEnv, env)).toEqual({
      runtimeVersion: `${appEnv}-android-${android}`,
      updates: {
        enabled: true,
        url: 'https://updates.example.org:8443/ota/fenchichun/manifest',
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
        useEmbeddedUpdate: true,
        codeSigningCertificate: expect.stringMatching(/certificate\.pem$/),
        codeSigningMetadata: { keyid: 'main', alg: 'rsa-v1_5-sha256' },
      },
    });
  });
});

describe('Android APK Release', () => {
  it('默认未配置时返回 null', () => {
    expect(androidRelease('production', {})).toBeNull();
    expect(androidRelease('staging', { RELEASE_BASE_URL: '   ' })).toBeNull();
  });

  it('staging 和 production 拒绝非 HTTPS 或含路径、凭据的源地址', () => {
    for (const url of [
      'http://release.example.com',
      'https://user@release.example.com',
      'https://release.example.com/releases',
      'https://release.example.com?q=1',
      'https://release.example.com#hash',
      'not-a-url',
    ]) {
      expect(() => androidRelease('production', { RELEASE_BASE_URL: url })).toThrow(/HTTPS/);
      expect(() => androidRelease('staging', { RELEASE_BASE_URL: url })).toThrow(/HTTPS/);
    }
  });

  it('development 允许 HTTP 与 HTTPS 源地址并拒绝不合法 slug', () => {
    expect(androidRelease('development', { RELEASE_BASE_URL: 'http://127.0.0.1:9000/' })).toEqual({
      baseUrl: 'http://127.0.0.1:9000',
      appSlug: 'fenchichun',
      metadataUrl: 'http://127.0.0.1:9000/releases/fenchichun/latest.json',
      defaultApkUrl: 'http://127.0.0.1:9000/releases/fenchichun/latest.apk',
    });
    expect(() =>
      androidRelease('production', {
        RELEASE_BASE_URL: 'https://fcc.release.jianwang.de',
        OTA_APP_SLUG: 'bad/slug',
      }),
    ).toThrow(/OTA_APP_SLUG/);
  });

  it('支持自定义 OTA_APP_SLUG 与 EXPO_PUBLIC_RELEASE_BASE_URL 回退', () => {
    expect(
      androidRelease('production', {
        EXPO_PUBLIC_RELEASE_BASE_URL: 'https://fcc.release.jianwang.de/',
        OTA_APP_SLUG: 'fcc-prod',
      }),
    ).toEqual({
      baseUrl: 'https://fcc.release.jianwang.de',
      appSlug: 'fcc-prod',
      metadataUrl: 'https://fcc.release.jianwang.de/releases/fcc-prod/latest.json',
      defaultApkUrl: 'https://fcc.release.jianwang.de/releases/fcc-prod/latest.apk',
    });
  });
});
