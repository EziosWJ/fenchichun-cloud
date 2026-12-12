// 用 APK 对应的公钥证书独立核对正在提供的更新，无需签名私钥。
import assert from 'node:assert/strict';
import { createHash, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { androidOTA } from '../app/ota-config.cjs';

const { runtimeVersion, updates } = androidOTA(process.env.EXPO_PUBLIC_APP_ENV, process.env);
assert(updates.enabled, '请指定 OTA_BASE_URL 和 OTA_CERT_PATH');
const cert = readFileSync(process.env.OTA_CERT_PATH);
const origin = new URL(updates.url).origin;
// 可在部署 HTTPS 反向代理前验证本机进程，清单中的资源地址仍须与正式源一致。
const target = process.argv[2] || origin;
assert(target === origin || /^http:\/\/127\.0\.0\.1:\d+$/.test(target));
const headers = {
  'Expo-Protocol-Version': '1',
  'Expo-Platform': 'android',
  'Expo-Runtime-Version': runtimeVersion,
  'Expo-Expect-Signature': 'sig, keyid="main", alg="rsa-v1_5-sha256"',
  Accept: 'multipart/mixed,application/expo+json,application/json',
};
const get = (path, headers) => fetch(target + path, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
const res = await get('/ota/manifest', headers);
assert.equal(res.status, 200, '未收到更新清单');
assert.equal(res.headers.get('expo-protocol-version'), '1');
const signature = res.headers.get('expo-signature');
const match = /^sig="([A-Za-z0-9+/=]+)", keyid="main", alg="rsa-v1_5-sha256"$/.exec(signature);
assert(match, '签名头格式错误');
const body = Buffer.from(await res.arrayBuffer());
assert(verify('sha256', body, cert, Buffer.from(match[1], 'base64')), '清单签名错误');
const manifest = JSON.parse(body);
assert.equal(manifest.runtimeVersion, runtimeVersion);
assert.equal(manifest.extra.expoClient.extra.appEnv, process.env.EXPO_PUBLIC_APP_ENV);
let bytes = 0;
for (const asset of [manifest.launchAsset, ...manifest.assets]) {
  const path = '/ota/assets/' + Buffer.from(asset.hash, 'base64url').toString('hex');
  assert.equal(asset.url, origin + path);
  const response = await get(path, { 'Accept-Encoding': 'gzip' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-encoding'), 'gzip');
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(createHash('sha256').update(data).digest('base64url'), asset.hash);
  bytes += Number(response.headers.get('content-length') ?? NaN);
}
const repeat = await get('/ota/manifest', { ...headers, 'Expo-Current-Update-ID': manifest.id });
assert.equal(repeat.status, 204);
console.log({ runtimeVersion, id: manifest.id, createdAt: manifest.createdAt, assets: manifest.assets.length, gzipBytes: Number.isFinite(bytes) ? bytes : 'unknown' });
