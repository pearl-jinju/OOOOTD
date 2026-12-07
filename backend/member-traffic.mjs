const windowSeconds = 60;
const requestsPerWindow = 120;
const blockAt = 240;
const jwtPattern = /^[\w-]+\.[\w-]+\.[\w-]+$/;

const checkSql = `
 WITH member AS (
  SELECT u.id::text AS user_id, a.access_role
    FROM neon_auth."user" u
    LEFT JOIN ooootd_admins a ON a.user_id=u.id::text
   WHERE u.id=$1::text::uuid AND u.banned IS NOT TRUE
 ), counted AS (
  INSERT INTO ooootd_member_traffic AS traffic (user_id, window_started_at, request_count)
  SELECT member.user_id, statement_timestamp(), 1
    FROM member
   WHERE member.access_role IS DISTINCT FROM 'admin'
     AND NOT EXISTS (
      SELECT 1 FROM ooootd_member_traffic blocked
       WHERE blocked.user_id=member.user_id AND blocked.blocked_at IS NOT NULL
     )
  ON CONFLICT (user_id) DO UPDATE SET
   window_started_at=CASE
    WHEN traffic.window_started_at <= excluded.window_started_at - $2::int * interval '1 second'
     THEN excluded.window_started_at ELSE traffic.window_started_at END,
   request_count=CASE
    WHEN traffic.window_started_at <= excluded.window_started_at - $2::int * interval '1 second'
     THEN 1 ELSE traffic.request_count+1 END,
   blocked_at=CASE
    WHEN traffic.window_started_at > excluded.window_started_at - $2::int * interval '1 second'
      AND traffic.request_count+1 >= $4::int
     THEN excluded.window_started_at END
  WHERE traffic.blocked_at IS NULL
  RETURNING user_id, request_count, blocked_at
 ), recorded AS (
  INSERT INTO ooootd_member_traffic_events (member_id, action, request_count, created_at)
  SELECT user_id, 'blocked', request_count, blocked_at FROM counted WHERE blocked_at IS NOT NULL
 )
 SELECT CASE
  WHEN NOT EXISTS (SELECT 1 FROM member) THEN 'inactive'
  WHEN EXISTS (SELECT 1 FROM member WHERE access_role='admin') THEN 'allow'
  WHEN NOT EXISTS (SELECT 1 FROM counted) OR EXISTS (SELECT 1 FROM counted WHERE blocked_at IS NOT NULL) THEN 'blocked'
  WHEN EXISTS (SELECT 1 FROM counted WHERE request_count > $3::int) THEN 'limited'
  ELSE 'allow'
 END AS decision
`;
const unblockSql = `
 WITH administrator AS (
  SELECT a.user_id FROM ooootd_admins a
  JOIN neon_auth."user" u ON u.id=$1::text::uuid AND a.user_id=u.id::text
  WHERE a.access_role='admin' AND u.banned IS NOT TRUE
 ), target AS (
  SELECT id::text AS user_id FROM neon_auth."user" WHERE id=$2::text::uuid
 ), released AS (
  DELETE FROM ooootd_member_traffic traffic
  USING administrator, target
  WHERE traffic.user_id=target.user_id AND traffic.blocked_at IS NOT NULL
  RETURNING traffic.user_id, traffic.request_count, administrator.user_id AS actor_id
 ), recorded AS (
  INSERT INTO ooootd_member_traffic_events (member_id, action, request_count, actor_id)
  SELECT user_id, 'unblocked', request_count, actor_id FROM released
 )
 SELECT EXISTS (SELECT 1 FROM administrator) AS authorized,
        EXISTS (SELECT 1 FROM target) AS found,
        EXISTS (SELECT 1 FROM released) AS changed
`;

export async function unblockMemberTraffic(pool, actorId, memberId) {
 const {rows:[result]} = await pool.query(unblockSql,[actorId,memberId]);
 if (!result.authorized) return {status:403,error:'access_denied'};
 if (!result.found) return {status:404,error:'member_not_found'};
 return {status:200,changed:result.changed};
}

export function withMemberTraffic(app,{pool,verify,allowedOrigins}) {
 return {async fetch(request,...context) {
  const forward = () => app.fetch(request,...context);
  const origin = request.headers.get('origin');
  if (request.method==='OPTIONS' || (origin && !allowedOrigins.includes(origin))) return forward();

  const bearer = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const token = jwtPattern.test(bearer ?? '') ? bearer : request.headers.get('x-ooootd-member');
  if (!token || !jwtPattern.test(token) || new URL(request.url).pathname.startsWith('/cron/')) return forward();
  const memberId = await verify(token).catch(() => null);
  if (!memberId) return forward();

  const reject = (status,code,error) => {
   const headers = {'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
   if (origin) headers['Access-Control-Allow-Origin'] = origin;
   if (status===429) {
    headers['Retry-After'] = String(windowSeconds);
    headers['Access-Control-Expose-Headers'] = 'Retry-After';
   }
   return Response.json({error,code},{status,headers});
  };
  let decision;
  try {
   const {rows:[record]} = await pool.query(checkSql,[memberId,windowSeconds,requestsPerWindow,blockAt]);
   decision = record.decision;
  } catch (error) {
   const state = /^[A-Z0-9]{5}$/.test(error?.code) ? error.code : 'unknown';
   console.error('OOOOTD member traffic check failed',state);
   return reject(503,'traffic_unavailable','요청을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  if (decision==='allow') return forward();
  if (decision==='limited') return reject(429,'member_rate_limited','요청이 많아요. 잠시 후 다시 시도해 주세요.');
  if (decision==='blocked') return reject(403,'member_traffic_blocked','반복 요청으로 계정 이용이 차단됐어요. 관리자에게 문의해 주세요.');
  return reject(403,'member_inactive','사용할 수 없는 계정입니다.');
 }};
}
