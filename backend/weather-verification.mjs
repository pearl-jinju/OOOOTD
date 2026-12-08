
import {randomUUID} from 'node:crypto';
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {requestForecast} from '../shared/weather-provider.mjs';
export {requestForecast};

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function verifyWeatherProvider(request,{resolveSession,pool,weatherFetch,writeWeatherAudit,reply}) {
 const query = new URL(request.url).searchParams;
 const requestedRun = query.get('run');
 const runId = uuidV4.test(requestedRun ?? '') ? requestedRun : randomUUID();
 let accountAlias = 'anonymous';
 let providerCalls = 0;
 const finish = (decision, status) => {
  const audit = {
   runId, time:new Date().toISOString(), accountAlias,
   action:'weather_provider_verification', decision, providerCalls,
  };
  writeWeatherAudit(audit);
  return reply({audit},status);
 };

 try {
  const {userId,role} = await resolveSession(request);
  if (role !== 'member') {
   if (role === 'guest') accountAlias = 'guest';
   return finish('authentication_required',401);
  }
  accountAlias = 'member';
  const {rows} = await pool.query(
   "SELECT 1 FROM ooootd_admins WHERE user_id=$1 AND access_role='admin'",[userId],
  );
  if (!rows.length) return finish('permission_denied',403);
  accountAlias = 'admin';
 } catch {
  return finish('authorization_unavailable',503);
 }

 const city = query.get('city') || 'Seoul';
 if (!Object.hasOwn(WEATHER_CITIES,city)) return finish('invalid_city',400);
 try {
  providerCalls++;
  await requestForecast(city,weatherFetch);
 } catch {
  return finish('provider_failed',502);
 }
 return finish('allowed',200);
}
