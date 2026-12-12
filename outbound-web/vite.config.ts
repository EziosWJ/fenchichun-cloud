import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const { viteBranding } = createRequire(import.meta.url)('../branding/sync.cjs') as {
  viteBranding: (target: 'outbound-web') => Plugin;
};

const defaultWeighbridgeRoot = fileURLToPath(new URL('../../weigh-bridge', import.meta.url));

function devFactoryScanPlugin(): Plugin {
  const weighbridgeRoot = process.env.WEIGHBRIDGE_ROOT || defaultWeighbridgeRoot;
  const serialAgent =
    process.env.WEIGHBRIDGE_SERIAL_AGENT_BIN ||
    path.join(weighbridgeRoot, 'bin', 'weighbridge-serial-agent');
  const socket =
    process.env.WEIGHBRIDGE_SERIAL_AGENT_SOCKET || '/tmp/weighbridge-serial-agent.sock';

  return {
    name: 'dev-factory-scan',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/dev/factory-scan', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += chunk.toString();
          if (body.length > 8_000) req.destroy();
        });
        req.on('end', () => {
          let code = '';
          try {
            code = String((JSON.parse(body || '{}') as { code?: unknown }).code || '');
          } catch {
            code = '';
          }
          if (!code.startsWith('fc-handoff:')) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, message: '二维码内容无效' }));
            return;
          }

          let answered = false;
          const answer = (status: number, payload: unknown) => {
            if (answered) return;
            answered = true;
            res.statusCode = status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify(payload));
          };

          const child = spawn(serialAgent, ['-stdin', '-socket', socket, '-id', 'outbound-web-dev'], {
            stdio: ['pipe', 'pipe', 'pipe'],
          });
          let stdout = '';
          let stderr = '';
          const timer = setTimeout(() => {
            child.kill('SIGTERM');
            answer(504, { ok: false, message: '厂端扫码处理超时' });
          }, 10_000);

          child.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
            if (stdout.includes('"msg":"serial scan accepted"')) {
              clearTimeout(timer);
              answer(200, { ok: true, message: '厂端已受理扫码' });
              child.kill('SIGTERM');
            } else if (stdout.includes('"msg":"serial scan rejected"')) {
              clearTimeout(timer);
              const match = stdout.match(/"error":"([^"]*)"/);
              answer(409, { ok: false, message: match?.[1] || '厂端拒绝扫码' });
              child.kill('SIGTERM');
            }
          });
          child.stderr.on('data', (chunk) => {
            stderr += chunk.toString();
          });
          child.on('error', (error) => {
            clearTimeout(timer);
            answer(503, {
              ok: false,
              message: `无法启动厂端扫码 Agent：${error.message}`,
            });
          });
          child.on('close', () => {
            clearTimeout(timer);
            if (!answered) {
              answer(502, {
                ok: false,
                message: stderr.trim() || stdout.trim() || '厂端扫码未返回结果',
              });
            }
          });

          child.stdin.write(`${code}\r\n`);
          child.stdin.end();
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const proxyTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8101';
  const segment = (env.VITE_BASE_PATH || '').trim().replace(/^\/+|\/+$/g, '');
  return {
    base: segment ? '/' + segment + '/' : '/',
    plugins: [viteBranding('outbound-web'), react(), devFactoryScanPlugin()],
    server: {
      host: '0.0.0.0',
      port: 8091,
      strictPort: true,
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/health': { target: proxyTarget, changeOrigin: true },
        '/ready': { target: proxyTarget, changeOrigin: true },
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 8092,
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/health': { target: proxyTarget, changeOrigin: true },
        '/ready': { target: proxyTarget, changeOrigin: true },
      },
    },
  };
});
