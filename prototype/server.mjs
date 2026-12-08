import {createHash, createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile, realpath, stat} from 'node:fs/promises';
import {createServer} from 'node:http';
import {extname, isAbsolute, relative, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {requestForecast} from '../backend/weather-verification.mjs';
import {MAX_FORECAST_DAY_OFFSET, forecastSeoulDate} from '../shared/forecast-days.mjs';
import {PRESENTATION_SLIDE_COUNT} from '../shared/presentation-config.mjs';
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';

const originalSiteOrigin = 'https://ooootd.onrender.com';
const originalPresentationPrefix = '/original-site-api';
const originalWeatherPath = originalPresentationPrefix + '/weather';
const originalConnectionString = process.env.OOOOTD_PRESENTATION_DATABASE_URL;
const originalPresentation = originalConnectionString
  ? (await import('./original-presentation.mjs')).connectOriginalPresentation({
    connectionString: originalConnectionString,
    authUrl: JSON.parse(await readFile(new URL('../cloud-config.json', import.meta.url), 'utf8')).authUrl,
    readBody,
    json,
  }) : null;

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const distDir = fileURLToPath(new URL('../dist/', import.meta.url));
const [publicRoot, distRoot, catalogFile] = await Promise.all([
  realpath(publicDir),
  realpath(distDir),
  readFile(new URL('./catalog.json', import.meta.url), 'utf8'),
]);
const catalog = JSON.parse(catalogFile);
if (!Array.isArray(catalog.items) || catalog.items.length < 1 || catalog.items.length > 100) {
  throw new Error('The prototype catalog must contain between 1 and 100 items.');
}

const port = Number(process.env.PORT ?? 10000);
const host = process.env.OOOOTD_PROTOTYPE_BIND_HOST ?? '0.0.0.0';
const publicUrl = process.env.OOOOTD_PROTOTYPE_ORIGIN || process.env.RENDER_EXTERNAL_URL;
const origin = publicUrl ? new URL(publicUrl).origin : 'http://localhost:' + port;
if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^https?:\/\//.test(origin)) {
  throw new Error('Invalid port or public origin.');
}
const adminHashHex = process.env.OOOOTD_ADMIN_KEY_HASH?.trim();
if (adminHashHex && !/^[0-9a-f]{64}$/i.test(adminHashHex)) {
  throw new Error('Invalid prototype admin key configuration.');
}
const adminHash = adminHashHex ? Buffer.from(adminHashHex, 'hex') : null;
const sessionSigner = randomBytes(32);
const sessionLifetime = 2 * 60 * 60 * 1000;
const sessionCookieName = 'ooootd_prototype_admin';
const sessions = new Map();
const forecastCache = new Map();
const rateWindow = 60_000;
const rateLimit = 12;
let loginWindow = 0;
let failedAttempts = 0;
let presentation = {active: false, index: 0, total: PRESENTATION_SLIDE_COUNT, revision: 0, id: null};
let presentationExpires = 0;

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.pdf': 'application/pdf',
};
const publicFiles = new Set(['/prototype.js', '/prototype.css']);
const staticPrefixes = ['/presentation/', '/assets/', '/pbl/'];

function json(response, status, value, headers = {}) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(body);
}

function fail(response, status, error, headers) {
  json(response, status, {error}, headers);
}

function sameOrigin(request) {
  if (request.headers.origin === origin) return true;
  return !publicUrl && request.headers.origin === 'http://127.0.0.1:' + port;
}

async function readBody(request, maximumSize = 2048) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw Object.assign(new Error('unsupported_content_type'), {status: 415});
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({destroyOnReturn: false})) {
    size += chunk.length;
    if (size > maximumSize) {
      request.resume();
      throw Object.assign(new Error('body_too_large'), {status: 413});
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('invalid_json'), {status: 400});
  }
}

function signSession(id) {
  return createHmac('sha256', sessionSigner).update(id).digest('base64url');
}

function getSession(request) {
  const match = (request.headers.cookie ?? '').match(/(?:^|;\s*)ooootd_prototype_admin=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})(?:;|$)/);
  if (!match) return null;
  const [, id, signature] = match;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(signSession(id)))) return null;
  const expires = sessions.get(id);
  if (!expires || expires <= Date.now()) {
    sessions.delete(id);
    return null;
  }
  return id;
}

function adminCookie(value, maxAge) {
  return sessionCookieName + '=' + value + '; Path=/prototype-admin; HttpOnly; SameSite=Strict; Max-Age=' + maxAge
    + (origin.startsWith('https:') ? '; Secure' : '');
}

function snapshot() {
  if (presentation.active && Date.now() >= presentationExpires) {
    presentation = {...presentation, active: false, revision: presentation.revision + 1};
  }
  return presentation;
}

function updatePresentation(action) {
  const state = snapshot();
  if (action === 'start') {
    presentation = state.active
      ? {...state, revision: state.revision + 1}
      : {...state, active: true, index: 0, id: randomUUID(), revision: state.revision + 1};
  } else {
    if (!state.active) return null;
    if (action === 'stop') {
      presentation = {...state, active: false, revision: state.revision + 1};
    } else {
      const step = action === 'next' ? 1 : -1;
      const index = Math.min(state.total - 1, Math.max(0, state.index + step));
      presentation = {...state, index, revision: state.revision + 1};
    }
  }
  presentationExpires = Date.now() + sessionLifetime;
  return presentation;
}

async function handleAdmin(request, response, pathname) {
  if (request.method === 'GET' && pathname === '/prototype-admin/status') {
    return json(response, 200, {authenticated: Boolean(getSession(request)), state: snapshot()});
  }
  if (request.method !== 'POST') return fail(response, 404, 'not_found');
  if (!sameOrigin(request)) return fail(response, 403, 'invalid_origin');

  if (pathname === '/prototype-admin/login') {
    if (!adminHash) return fail(response, 503, 'admin_unavailable');
    const now = Date.now();
    if (now >= loginWindow) {
      loginWindow = now + rateWindow;
      failedAttempts = 0;
    }
    if (failedAttempts >= rateLimit) return fail(response, 429, 'too_many_attempts', {
      'Retry-After': Math.ceil((loginWindow - now) / 1000),
    });
    const input = await readBody(request);
    const key = input?.key;
    if (typeof key !== 'string' || key.length > 256) {
      failedAttempts++;
      return fail(response, 401, 'invalid_key');
    }
    const suppliedHash = createHash('sha256').update(key).digest();
    if (!timingSafeEqual(suppliedHash, adminHash)) {
      failedAttempts++;
      return fail(response, 401, 'invalid_key');
    }
    failedAttempts = 0;
    const oldSession = getSession(request);
    if (oldSession) sessions.delete(oldSession);
    for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
    if (sessions.size >= 20) sessions.delete(sessions.keys().next().value);
    const id = randomBytes(32).toString('base64url');
    sessions.set(id, now + sessionLifetime);
    return json(response, 200, {authenticated: true, state: snapshot()}, {
      'Set-Cookie': adminCookie(id + '.' + signSession(id), sessionLifetime / 1000),
    });
  }

  if (pathname !== '/prototype-admin/presentation' && pathname !== '/prototype-admin/logout') {
    return fail(response, 404, 'not_found');
  }
  const id = getSession(request);
  if (!id) return fail(response, 401, 'authentication_required');
  if (pathname === '/prototype-admin/logout') {
    sessions.delete(id);
    return json(response, 200, {authenticated: false, state: snapshot()}, {
      'Set-Cookie': adminCookie('', 0),
    });
  }
  const input = await readBody(request);
  if (!['start', 'prev', 'next', 'stop'].includes(input?.action)) {
    return fail(response, 400, 'invalid_action');
  }
  const state = updatePresentation(input.action);
  return state
    ? json(response, 200, {state})
    : json(response, 409, {error: 'presentation_not_active', state: snapshot()});
}

async function forecast(requestUrl, response, headers) {
  const city = requestUrl.searchParams.get('city') || 'Seoul';
  if (!Object.hasOwn(WEATHER_CITIES, city)) return fail(response, 400, 'invalid_city', headers);
  const requestedDays = requestUrl.searchParams.get('days') ?? '2';
  const days = Number(requestedDays);
  if (!/^\d{1,2}$/.test(requestedDays) || days < 1 || days > MAX_FORECAST_DAY_OFFSET + 1) {
    return fail(response, 400, 'invalid_days', headers);
  }
  const key = city + ':' + days;
  const now = Date.now();
  const date = forecastSeoulDate(0, now);
  let entry = forecastCache.get(key);
  if (!entry || entry.date !== date || entry.expires <= now) {
    entry = {date, expires: now + 60_000, data: requestForecast(city, fetch, days)};
    forecastCache.set(key, entry);
  }
  try {
    return json(response, 200, await entry.data, headers);
  } catch {
    if (forecastCache.get(key) === entry) forecastCache.delete(key);
    return fail(response, 502, 'weather_unavailable', headers);
  }
}

function originalWeather(request, response) {
  const requestOrigin = request.headers.origin;
  const headers = {Vary: 'Origin'};
  if (requestOrigin && requestOrigin !== originalSiteOrigin) {
    return fail(response, 403, 'origin_not_allowed', headers);
  }
  if (requestOrigin) headers['Access-Control-Allow-Origin'] = originalSiteOrigin;
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {...headers, 'Access-Control-Allow-Methods': 'GET, OPTIONS'});
    return response.end();
  }
  if (request.method !== 'GET') {
    return fail(response, 405, 'method_not_allowed', {...headers, Allow: 'GET, OPTIONS'});
  }
  return forecast(new URL(request.url, origin), response, headers);
}

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || !size || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) return null;
  return {start, end};
}

async function sendFile(request, response, root, name) {
  const mimeType = mime[extname(name).toLowerCase()];
  if (!mimeType) return fail(response, 404, 'not_found');
  let location, file;
  try {
    location = await realpath(resolve(root, name));
    const relativeName = relative(root, location);
    if (!relativeName || relativeName.startsWith('..') || isAbsolute(relativeName)) {
      return fail(response, 404, 'not_found');
    }
    file = await stat(location);
    if (!file.isFile()) return fail(response, 404, 'not_found');
  } catch {
    return fail(response, 404, 'not_found');
  }

  const headers = {
    'Content-Type': mimeType,
    'Content-Length': file.size,
    'Cache-Control': extname(name) === '.html' ? 'no-cache' : 'public, max-age=300',
    'Accept-Ranges': 'bytes',
  };
  let range;
  if (request.headers.range) {
    range = parseRange(request.headers.range, file.size);
    if (!range) {
      response.writeHead(416, {'Content-Range': 'bytes */' + file.size});
      return response.end();
    }
    headers['Content-Length'] = range.end - range.start + 1;
    headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + file.size;
  }
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD' || file.size === 0) return response.end();
  await pipeline(createReadStream(location, range), response);
}

async function handle(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'same-origin');
  response.setHeader('X-Frame-Options', 'DENY');
  let pathname;
  try { pathname = decodeURIComponent(request.url.split('?', 1)[0]); }
  catch { return fail(response, 400, 'invalid_path'); }
  if (!pathname.startsWith('/') || pathname.startsWith('//') || /[\\:\x00-\x1f\x7f]/.test(pathname)
      || pathname.split('/').some(segment => segment === '.' || segment === '..' || segment.startsWith('.'))) {
    return fail(response, 400, 'invalid_path');
  }
  if (pathname === originalWeatherPath) return originalWeather(request, response);
  if (pathname.startsWith(originalPresentationPrefix + '/')) {
    if (!originalPresentation) return fail(response, 404, 'not_found');
    return originalPresentation(request, response, pathname.slice(originalPresentationPrefix.length));
  }
  if (pathname.startsWith('/prototype-admin/')) return handleAdmin(request, response, pathname);
  if (!['GET', 'HEAD'].includes(request.method)) return fail(response, 405, 'method_not_allowed', {Allow: 'GET, HEAD'});
  if (pathname === '/healthz') return json(response, 200, {ok: true});
  if (pathname === '/catalog') return json(response, 200, catalog);
  if (pathname === '/presentation/state') return json(response, 200, snapshot());
  if (pathname === '/cloud-config.json') {
    // Use a truthy same-origin path so the original deck polls this server.
    return json(response, 200, {apiUrl: '/prototype-api'});
  }
  if (pathname === '/prototype-api/presentation/state') return json(response, 200, snapshot());
  if (pathname === '/weather') return forecast(new URL(request.url, origin), response);
  if (pathname === '/') return sendFile(request, response, publicRoot, 'index.html');
  if (publicFiles.has(pathname)) return sendFile(request, response, publicRoot, pathname.slice(1));
  if (pathname === '/presentation' || pathname === '/pbl') {
    response.writeHead(302, {Location: pathname + '/'});
    return response.end();
  }
  if (!staticPrefixes.some(prefix => pathname.startsWith(prefix)) && pathname !== '/shared/colors.mjs') {
    return fail(response, 404, 'not_found');
  }
  const filename = pathname.endsWith('/') ? pathname.slice(1) + 'index.html' : pathname.slice(1);
  return sendFile(request, response, distRoot, filename);
}

const server = createServer((request, response) => {
  handle(request, response).catch(error => {
    if (response.headersSent || response.destroyed) return response.destroy();
    if (Number.isInteger(error?.status)) return fail(response, error.status, error.message);
    fail(response, 500, 'server_error');
  });
});
server.listen(port, host, () => console.log('OOOOTD prototype listening on port ' + port));
