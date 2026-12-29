import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_ENV_PATH = path.resolve(__dirname, '.env.test.local');
const ROLE_ENV_KEYS = {
  student: { email: 'TEST_STUDENT_EMAIL', password: 'TEST_STUDENT_PASSWORD' },
  teacher: { email: 'TEST_TEACHER_EMAIL', password: 'TEST_TEACHER_PASSWORD' },
  admin:   { email: 'TEST_ADMIN_EMAIL',   password: 'TEST_ADMIN_PASSWORD' },
};

function isLocalHost(host) {
  if (!host) return false;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host.trim());
}

function isLocalOrigin(origin) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function parseEnvValue(rawValue) {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function readTestEnvFile() {
  const values = {};
  if (!fs.existsSync(TEST_ENV_PATH)) return values;
  const content = fs.readFileSync(TEST_ENV_PATH, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1);
    values[key] = parseEnvValue(val);
  }
  return values;
}

function writeTestEnvValues(updates) {
  const existingLines = fs.existsSync(TEST_ENV_PATH)
    ? fs.readFileSync(TEST_ENV_PATH, 'utf8').split(/\r?\n/)
    : [
        '# Credenciales locales de prueba (IGNORADO POR GIT — NUNCA SE SUBE AL REPOSITORIO)',
        '# Usado únicamente en desarrollo local (npm run dev). Nunca se incluye en producción.',
        '',
        'TEST_STUDENT_EMAIL=',
        'TEST_STUDENT_PASSWORD=',
        '',
        'TEST_TEACHER_EMAIL=',
        'TEST_TEACHER_PASSWORD=',
        '',
        'TEST_ADMIN_EMAIL=',
        'TEST_ADMIN_PASSWORD=',
      ];

  const remaining = { ...updates };
  const nextLines = existingLines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) return line;
    const key = trimmed.slice(0, eqIdx).trim();
    if (Object.prototype.hasOwnProperty.call(remaining, key)) {
      const nextVal = remaining[key];
      delete remaining[key];
      return nextVal ? `${key}=${JSON.stringify(String(nextVal))}` : `${key}=`;
    }
    return line;
  });

  for (const [key, val] of Object.entries(remaining)) {
    nextLines.push(val ? `${key}=${JSON.stringify(String(val))}` : `${key}=`);
  }

  fs.writeFileSync(TEST_ENV_PATH, nextLines.join('\n').replace(/\n+$/, '\n'), 'utf8');
}

function getConfiguredSummary(envValues) {
  return {
    student: Boolean(envValues[ROLE_ENV_KEYS.student.email] && envValues[ROLE_ENV_KEYS.student.password]),
    teacher: Boolean(envValues[ROLE_ENV_KEYS.teacher.email] && envValues[ROLE_ENV_KEYS.teacher.password]),
    admin:   Boolean(envValues[ROLE_ENV_KEYS.admin.email]   && envValues[ROLE_ENV_KEYS.admin.password]),
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) {
        reject(new Error('Payload demasiado grande'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function devTestAccountsPlugin() {
  return {
    name: 'liater-dev-test-accounts',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const reqUrl = new URL(req.url || '/', 'http://localhost');
        const pathname = reqUrl.pathname;

        if (pathname !== '/__dev/test-accounts' && pathname !== '/__dev/test-login') {
          return next();
        }

        // Permitir exclusivamente acceso local
        if (!isLocalHost(req.headers.host) || !isLocalOrigin(req.headers.origin)) {
          return sendJson(res, 403, { ok: false, error: 'Solo disponible en entorno local.' });
        }

        try {
          if (pathname === '/__dev/test-accounts') {
            if (req.method === 'GET') {
              const envValues = readTestEnvFile();
              return sendJson(res, 200, { ok: true, configured: getConfiguredSummary(envValues) });
            }

            if (req.method === 'POST') {
              const body = await readJsonBody(req);
              const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
              const email = typeof body.email === 'string' ? body.email.trim() : '';
              const password = typeof body.password === 'string' ? body.password : '';

              if (!ROLE_ENV_KEYS[role]) {
                return sendJson(res, 400, { ok: false, error: 'Rol inválido.' });
              }
              if (!email || !password) {
                return sendJson(res, 400, { ok: false, error: 'Debes ingresar correo y contraseña.' });
              }

              const keys = ROLE_ENV_KEYS[role];
              writeTestEnvValues({ [keys.email]: email, [keys.password]: password });
              const envValues = readTestEnvFile();
              return sendJson(res, 200, { ok: true, configured: getConfiguredSummary(envValues) });
            }

            if (req.method === 'DELETE') {
              const body = await readJsonBody(req).catch(() => ({}));
              const role = String(body.role || reqUrl.searchParams.get('role') || '').trim().toLowerCase();
              if (!ROLE_ENV_KEYS[role]) {
                return sendJson(res, 400, { ok: false, error: 'Rol inválido.' });
              }
              const keys = ROLE_ENV_KEYS[role];
              writeTestEnvValues({ [keys.email]: '', [keys.password]: '' });
              const envValues = readTestEnvFile();
              return sendJson(res, 200, { ok: true, configured: getConfiguredSummary(envValues) });
            }

            return sendJson(res, 405, { ok: false, error: 'Método no permitido.' });
          }

          if (pathname === '/__dev/test-login') {
            if (req.method !== 'POST') {
              return sendJson(res, 405, { ok: false, error: 'Método no permitido.' });
            }

            const body = await readJsonBody(req);
            const role = typeof body.role === 'string' ? body.role.trim().toLowerCase() : '';
            if (!ROLE_ENV_KEYS[role]) {
              return sendJson(res, 400, { ok: false, error: 'Rol inválido.' });
            }

            const envValues = readTestEnvFile();
            const keys = ROLE_ENV_KEYS[role];
            const email = envValues[keys.email] || '';
            const password = envValues[keys.password] || '';

            if (!email || !password) {
              return sendJson(res, 404, {
                ok: false,
                error: 'Este rol aún no tiene credenciales locales configuradas.',
              });
            }

            const viteEnv = loadEnv('development', __dirname, 'VITE_');
            const supabaseUrl = (viteEnv.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
            const supabaseAnonKey = viteEnv.VITE_SUPABASE_ANON_KEY || '';

            if (!supabaseUrl || !supabaseAnonKey) {
              return sendJson(res, 500, {
                ok: false,
                error: 'Faltan VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en .env.',
              });
            }

            const authResp = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
              method: 'POST',
              headers: {
                apikey: supabaseAnonKey,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ email, password }),
            });

            const authData = await authResp.json().catch(() => ({}));

            if (!authResp.ok || !authData?.access_token || !authData?.refresh_token) {
              const rawMsg = String(authData?.error_description || authData?.msg || authData?.error || '');
              let message = 'No se pudo autenticar con las credenciales locales guardadas.';
              if (rawMsg.toLowerCase().includes('invalid login credentials')) {
                message = 'Correo o contraseña locales incorrectos para este rol.';
              } else if (rawMsg.toLowerCase().includes('email not confirmed')) {
                message = 'El correo de esta cuenta aún no está confirmado.';
              }
              return sendJson(res, 401, { ok: false, error: message });
            }

            return sendJson(res, 200, {
              ok: true,
              access_token: authData.access_token,
              refresh_token: authData.refresh_token,
            });
          }
        } catch (err) {
          return sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'Error interno en entorno local.',
          });
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), devTestAccountsPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src')
    }
  },
  server: {
    watch: {
      ignored: ['**/whatsapp-bot/**', '**/supabase/**', '**/.supabase/**']
    }
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('three')) {
              return 'vendor-three';
            }
            if (id.includes('@supabase')) {
              return 'vendor-supabase';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
              return 'vendor-react';
            }
            return 'vendor-misc';
          }
        }
      }
    }
  }
});
