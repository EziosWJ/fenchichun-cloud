#!/usr/bin/env node
/**
 * 本地预览导出的 Expo Web 包（司机端）。
 *
 * 特点：
 * - SPA 回退：刷新 /outbound-weigh 不会 404
 * - /api/* 代理到本机 Go API，浏览器同源访问，避免本地 CORS 配置
 * - 静态文本资源 gzip，方便手机通过局域网测试首屏
 *
 * 用法：
 *   node scripts/serve-web.mjs
 *   PORT=8089 WEB_API_PROXY=http://127.0.0.1:8100 node scripts/serve-web.mjs
 */
import { Buffer } from 'node:buffer';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { networkInterfaces } from 'node:os';

const scriptDir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(process.env.WEB_ROOT ?? join(scriptDir, '..', 'dist'));
const port = Number(process.env.PORT ?? 8089);
const apiTarget = new URL(process.env.WEB_API_PROXY ?? 'http://127.0.0.1:8100');
const mockSite = process.env.WEB_MOCK_SITE ?? 'SITE01';
const mockScale = process.env.WEB_MOCK_SCALE ?? 'WB01';
const agentMockTarget = new URL(process.env.WEB_AGENT_MOCK ?? 'http://127.0.0.1:8090');

// 本地开发用：记录页面上最后一次请求的二维码，供 /__mock 模拟厂端扫码。
const mockState = { qr: null };

function qrKind(value) {
  if (value.startsWith('fc-admit:')) return '进场确认';
  if (value.startsWith('fc-handoff:')) return '称重交接';
  if (value.startsWith('fc-print:')) return '补打';
  return '未知二维码';
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 8192) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

async function cloudPost(path, body) {
  const response = await fetch(new URL(path, apiTarget), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

async function simulateFactoryScan(token) {
  if (token.startsWith('fc-admit:')) {
    const result = await cloudPost('/api/v1/grain-outbound/admissions/claim', {
      token,
      siteCode: mockSite,
      scaleCode: mockScale,
    });
    return {
      ok: result.status === 200,
      message: result.status === 200
        ? '进场确认已模拟完成，回到司机页面点击“首磅”'
        : result.json.message || '进场确认失败',
      detail: result.json,
    };
  }

  if (token.startsWith('fc-handoff:')) {
    const claim = await cloudPost('/api/v1/grain-outbound/handoffs/claim', {
      token,
      siteCode: mockSite,
      scaleCode: mockScale,
    });
    if (claim.status !== 200 || !claim.json?.data) {
      return { ok: false, message: claim.json.message || '厂端领取二维码失败', detail: claim.json };
    }
    const action = claim.json.data.action;
    const taskNo = `MOCK-TASK-${Date.now()}`;
    const isSecond = action === 'second';
    const result = await cloudPost('/api/v1/grain-outbound/handoffs/result', {
      token,
      siteCode: mockSite,
      scaleCode: mockScale,
      action,
      status: isSecond ? 'completed' : 'first_recorded',
      factoryTaskNo: taskNo,
      ...(isSecond ? { factoryTicketNo: `MOCK-TICKET-${Date.now()}` } : {}),
      captureStatus: 'captured',
      message: isSecond ? '本地模拟回磅' : '本地模拟首磅',
    });
    return {
      ok: result.status === 200,
      message: result.status === 200
        ? isSecond ? '回磅已模拟完成，厂端出单' : '首磅已模拟完成，请回磅前重新扫称重码'
        : result.json.message || '厂端回传失败',
      detail: { claim: claim.json, result: result.json },
    };
  }

  if (token.startsWith('fc-print:')) {
    const result = await cloudPost('/api/v1/grain-outbound/factory/mobile-prints/scan', {
      siteCode: mockSite,
      token,
    });
    return {
      ok: result.status === 200,
      message: result.status === 200 ? '补打二维码已模拟扫描' : result.json.message || '补打扫码失败',
      detail: result.json,
    };
  }

  return { ok: false, message: '未知二维码类型' };
}

function mockPageHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>本地模拟厂端扫码</title>
<style>
  body { margin: 0; padding: 24px; font: 14px/1.6 system-ui, "Microsoft YaHei", sans-serif; color: #111827; background: #f5f7fa; }
  main { max-width: 720px; margin: 0 auto; padding: 20px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  .hint { color: #6b7280; margin: 0 0 16px; }
  .status { padding: 10px 12px; background: #eff6ff; border-radius: 8px; color: #1d4ed8; }
  .qr { margin: 12px 0; padding: 10px 12px; background: #f9fafb; border: 1px dashed #d1d5db; border-radius: 8px; word-break: break-all; font-family: ui-monospace, monospace; font-size: 12px; color: #374151; min-height: 20px; }
  .row { display: flex; align-items: center; gap: 12px; margin: 16px 0; flex-wrap: wrap; }
  button { padding: 9px 16px; border: 0; border-radius: 8px; background: #2563eb; color: #fff; font: inherit; cursor: pointer; }
  button.secondary { background: #059669; }
  button:disabled { background: #93c5fd; cursor: not-allowed; }
  .weight-status { color: #6b7280; font-size: 12px; }
  label { display: inline-flex; align-items: center; gap: 6px; color: #374151; }
  pre { white-space: pre-wrap; word-break: break-all; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; font-size: 12px; color: #374151; }
  .warn { margin-top: 16px; padding: 10px 12px; background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; color: #92400e; font-size: 12px; }
</style>
</head>
<body>
<main>
  <h1>本地模拟厂端扫码</h1>
  <p class="hint">仅本地开发使用。先打开司机端页面并让二维码显示出来，本页会自动读取最近一次二维码。</p>
  <div id="status" class="status">正在读取二维码…</div>
  <div id="qr" class="qr"></div>
  <div class="row">
    <button id="scan" disabled>模拟扫码</button>
    <label><input id="auto" type="checkbox" /> 自动模拟（二维码出现后自动扫）</label>
  </div>
  <div class="row">
    <button class="secondary" data-weight="15.500">首磅重量 15.500</button>
    <button class="secondary" data-weight="30.500">回磅重量 30.500</button>
    <span id="weightStatus" class="weight-status"></span>
  </div>
  <pre id="result">等待操作…</pre>
  <p class="warn">这个页面替代的是厂端扫码枪 + serial-agent。正式环境不要暴露此页面。</p>
</main>
<script>
let current = null;
let busy = false;
let lastAuto = '';
const statusEl = document.getElementById('status');
const qrEl = document.getElementById('qr');
const resultEl = document.getElementById('result');
const scanButton = document.getElementById('scan');
const autoEl = document.getElementById('auto');

async function refresh() {
  try {
    const response = await fetch('/__mock/state', { cache: 'no-store' });
    const state = await response.json();
    let qr = state.qr;

    // 页面可能复用同一张进场二维码图片，浏览器不一定再次请求；
    // 这里用当前登录态直接查 /me，保证首磅完成后能重新拿到进场码。
    try {
      const session = JSON.parse(localStorage.getItem('fenchichun.auth.session.v1') || 'null');
      const token = session && session.tokenValue;
      if (token) {
        const meResponse = await fetch('/api/v1/grain-outbound/me', {
          headers: { Authorization: token },
          cache: 'no-store',
        });
        const me = await meResponse.json();
        const data = me && me.data;
        const currentStatus = data && data.current && data.current.status;
        const handoffActive = currentStatus === 'first_qr_ready' || currentStatus === 'second_qr_ready';
        const admitted = data && data.admission && data.admission.admitted;
        const admissionVisible = !currentStatus || currentStatus === 'first_recorded' ||
          currentStatus === 'terminated' || currentStatus === 'expired';
        if (handoffActive) {
          qr = state.qr && state.qr.kind === '称重交接' ? state.qr : null;
        } else if (admissionVisible && !admitted && data && data.admission && data.admission.qrValue) {
          qr = { value: data.admission.qrValue, kind: '进场确认' };
        } else {
          qr = null;
        }
      }
    } catch {
      // /me 失败时继续用最近捕获的二维码
    }

    current = qr;
    statusEl.textContent = current
      ? '当前二维码：' + current.kind + '（' + state.siteCode + ' / ' + state.scaleCode + '）'
      : '还没有读到二维码。请先在司机端页面显示二维码。';
    qrEl.textContent = current ? current.value : '';
    scanButton.disabled = !current || busy;
    if (autoEl.checked && current && current.value !== lastAuto) {
      lastAuto = current.value;
      setTimeout(() => { if (!busy) scan(); }, 1200);
    }
  } catch (error) {
    statusEl.textContent = '读取状态失败：' + error.message;
  }
}

async function scan() {
  if (!current || busy) return;
  busy = true;
  scanButton.disabled = true;
  resultEl.textContent = '正在模拟扫码…';
  try {
    const response = await fetch('/__mock/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: current.value }),
    });
    const result = await response.json();
    resultEl.textContent = (result.ok ? '✅ ' : '❌ ') + result.message + '\\n\\n' + JSON.stringify(result.detail ?? {}, null, 2);
  } catch (error) {
    resultEl.textContent = '❌ ' + error.message;
  } finally {
    busy = false;
    await refresh();
  }
}

scanButton.addEventListener('click', scan);

document.querySelectorAll('[data-weight]').forEach((button) => {
  button.addEventListener('click', async () => {
    const weight = button.dataset.weight;
    const weightStatus = document.getElementById('weightStatus');
    weightStatus.textContent = '正在设置 ' + weight + ' 吨…';
    try {
      const response = await fetch('/__mock/weight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weight }),
      });
      const result = await response.json();
      weightStatus.textContent = (result.ok ? '✅ ' : '❌ ') + result.message;
    } catch (error) {
      weightStatus.textContent = '❌ ' + error.message;
    }
  });
});

setInterval(refresh, 1000);
refresh();
</script>
</body>
</html>`;
}

async function handleMockScan(req, res) {
  try {
    const body = await readJsonBody(req);
    const token = String(body.token ?? '').trim();
    if (!token) {
      sendJson(res, 400, { ok: false, message: '二维码内容为空' });
      return;
    }
    const result = await simulateFactoryScan(token);
    sendJson(res, result.ok ? 200 : 409, result);
  } catch (error) {
    sendJson(res, 500, { ok: false, message: `模拟扫码失败：${error.message}` });
  }
}

async function handleMockWeight(req, res) {
  try {
    const body = await readJsonBody(req);
    const weight = String(body.weight ?? '').trim();
    if (!/^\d+(\.\d{1,3})?$/.test(weight) || Number(weight) <= 0) {
      sendJson(res, 400, { ok: false, message: '重量格式不正确' });
      return;
    }
    for (const payload of [{ action: 'up', weight }, { action: 'stable' }]) {
      const response = await fetch(new URL('/api/control', agentMockTarget), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`地磅模拟器返回 ${response.status}`);
      }
    }
    sendJson(res, 200, { ok: true, message: `地磅重量已设为 ${weight} 吨并稳定` });
  } catch (error) {
    sendJson(res, 500, { ok: false, message: `设置地磅失败：${error.message}` });
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.map', '.svg']);
const gzipCache = new Map();

if (!existsSync(root) || !statSync(root).isDirectory()) {
  console.error(`未找到 Web 产物目录：${root}`);
  console.error('请先在 app/ 下执行：');
  console.error('  EXPO_PUBLIC_DEPLOY_TARGET=driver EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8089 npx expo export --platform web --output-dir dist');
  process.exit(1);
}

function contentForFile(filePath, acceptEncoding) {
  const ext = extname(filePath).toLowerCase();
  const type = MIME[ext] ?? 'application/octet-stream';
  const info = statSync(filePath);
  const shouldGzip = COMPRESSIBLE.has(ext) && acceptEncoding.includes('gzip');
  if (!shouldGzip) {
    return { type, info, body: null };
  }

  const cacheKey = `${filePath}:${info.mtimeMs}:${info.size}`;
  let body = gzipCache.get(cacheKey);
  if (!body) {
    body = gzipSync(readFileSync(filePath));
    if (gzipCache.size > 80) gzipCache.clear();
    gzipCache.set(cacheKey, body);
  }
  return { type, info, body };
}

function sendFile(req, res, filePath) {
  const { type, info, body } = contentForFile(filePath, req.headers['accept-encoding'] ?? '');
  const headers = {
    'Content-Type': type,
    'Content-Length': body ? body.length : info.size,
    // 本地预览始终回源，避免改完代码后浏览器拿旧缓存。
    'Cache-Control': 'no-cache',
  };
  if (body) {
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  if (body) {
    res.end(body);
    return;
  }
  createReadStream(filePath).pipe(res);
}

function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const relative = pathname.replace(/^\/+/, '');
  let filePath = resolve(root, relative || 'index.html');
  if (filePath !== root && !filePath.startsWith(root + sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (existsSync(filePath) && statSync(filePath).isFile()) {
    sendFile(req, res, filePath);
    return;
  }

  // 有扩展名或位于静态资源目录的请求不做 SPA 回退，避免把缺失 JS 返回成 HTML。
  const hasExtension = extname(pathname) !== '';
  if (hasExtension || pathname.startsWith('/_expo/') || pathname.startsWith('/assets/')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  filePath = join(root, 'index.html');
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('index.html not found');
    return;
  }
  sendFile(req, res, filePath);
}

function proxyApi(req, res) {
  const targetUrl = new URL(req.url ?? '/', apiTarget);
  if (targetUrl.pathname === '/api/v1/grain-outbound/handoffs/qr') {
    const value = targetUrl.searchParams.get('value');
    if (value) {
      mockState.qr = { value, kind: qrKind(value), at: Date.now() };
    }
  }
  const headers = { ...req.headers, host: targetUrl.host };
  // 本地页面代理到生产云端时不要带 Origin，避免生产 CORS 白名单拒绝 localhost。
  delete headers.origin;
  delete headers.referer;
  delete headers.referrer;
  const transport = targetUrl.protocol === 'https:' ? httpsRequest : httpRequest;
  const upstream = transport(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || undefined,
      method: req.method,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );

  upstream.on('error', (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(
      JSON.stringify({
        code: 502,
        message: `API 代理失败：${error.message}`,
      }),
    );
  });
  req.pipe(upstream);
}

const server = createServer((req, res) => {
  const pathname = req.url?.split('?')[0] ?? '/';

  if (pathname === '/__mock') {
    const body = mockPageHtml();
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
    return;
  }
  if (pathname === '/__mock/state') {
    sendJson(res, 200, { qr: mockState.qr, siteCode: mockSite, scaleCode: mockScale });
    return;
  }
  if (pathname === '/__mock/scan' && req.method === 'POST') {
    void handleMockScan(req, res);
    return;
  }
  if (pathname === '/__mock/weight' && req.method === 'POST') {
    void handleMockWeight(req, res);
    return;
  }

  if (pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health' || pathname === '/ready') {
    proxyApi(req, res);
    return;
  }
  serveStatic(req, res);
});

server.listen(port, '0.0.0.0', () => {
  console.log('酒糟司机 Web 本地预览已启动');
  console.log(`  本机访问: http://127.0.0.1:${port}`);
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) {
        console.log(`  手机访问: http://${address.address}:${port}`);
      }
    }
  }
  console.log(`  API 代理: ${apiTarget.origin}  (${'/api/*'})`);
  console.log(`  本地模拟厂端扫码: http://127.0.0.1:${port}/__mock`);
  console.log('  按 Ctrl+C 停止');
});

server.on('error', (error) => {
  console.error(`启动失败：${error.message}`);
  process.exit(1);
});
