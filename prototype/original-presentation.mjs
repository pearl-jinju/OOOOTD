import pg from 'pg';
import {createRemoteJWKSet, jwtVerify} from 'jose';
import {createPresentationService, presentationControlPath, presentationStatePath} from '../backend/presentation.mjs';

const originalOrigin = 'https://ooootd.onrender.com';
const memberActivityPath = '/member/activity';
const routeMethods = new Map([
  [memberActivityPath, 'POST'],
  [presentationStatePath, 'GET'],
  [presentationControlPath, 'POST'],
]);

export function createOriginalPresentationHandler({pool, verify, readBody, json}) {
  const presentation = createPresentationService(pool);
  return async function originalPresentation(request, response, path) {
    const method = routeMethods.get(path);
    const isPublic = path === presentationStatePath;
    const {origin, authorization} = request.headers;
    const headers = {Vary: 'Origin'};
    const reply = (status, body) => json(response, status, body, headers);
    if (!method) return reply(404, {error: 'not_found'});
    if (origin !== originalOrigin && (!isPublic || origin)) {
      return reply(403, {error: 'origin_not_allowed'});
    }
    if (origin) headers['Access-Control-Allow-Origin'] = originalOrigin;
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        ...headers,
        'Access-Control-Allow-Methods': method + ', OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      });
      return response.end();
    }
    if (request.method !== method) {
      headers.Allow = method + ', OPTIONS';
      return reply(405, {error: 'method_not_allowed'});
    }
    if (isPublic) {
      try { return reply(200, await presentation.read()); }
      catch { return reply(503, {error: 'presentation_unavailable'}); }
    }

    const token = typeof authorization === 'string' && authorization.length <= 8192
      ? authorization.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i)?.[1] : null;
    if (!token) return reply(401, {error: 'login_required'});
    let userId;
    try { userId = await verify(token); } catch {}
    if (!userId) return reply(401, {error: 'login_required'});

    try {
      const {rows: [operator]} = await pool.query(
        'SELECT access_role FROM public.ooootd_presentation_recovery_admins WHERE user_id=$1', [userId],
      );
      const canManageRoles = operator?.access_role === 'admin';
      if (path === memberActivityPath) {
        return reply(200, {admin: canManageRoles || operator?.access_role === 'manager', canManageRoles});
      }
      if (!canManageRoles) return reply(403, {error: 'access_denied'});
      const input = await readBody(request, 1024);
      const result = await presentation.command(input);
      return result.state ? reply(result.status, result.state) : reply(result.status, {error: result.error});
    } catch (error) {
      if (error?.status === 400 || error?.status === 413 || error?.status === 415) {
        return reply(error.status, {error: error.message});
      }
      return reply(503, {error: 'presentation_unavailable'});
    }
  };
}

export function connectOriginalPresentation({connectionString, authUrl, readBody, json}) {
  const issuer = new URL(authUrl).origin;
  const jwks = createRemoteJWKSet(new URL(authUrl.replace(/\/$/, '') + '/.well-known/jwks.json'));
  const pool = new pg.Pool({
    connectionString,
    max: 3,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
  });
  pool.on('error', () => console.warn('OOOOTD presentation pool lost an idle connection.'));
  async function verify(token) {
    const {payload} = await jwtVerify(token, jwks, {
      issuer,
      algorithms: ['EdDSA'],
      requiredClaims: ['sub', 'exp'],
    });
    return typeof payload.sub === 'string' && payload.sub.length <= 128 && !payload.is_anonymous
      ? payload.sub : null;
  }
  return createOriginalPresentationHandler({pool, verify, readBody, json});
}
