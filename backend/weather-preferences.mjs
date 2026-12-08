
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';

export async function weatherPreferences(request,{role,userId,owned,reply}) {
 if (role !== 'member') return reply({error:'Google 로그인이 필요해요.'},401);
 if (request.method === 'GET') {
  const {rows} = await owned(userId, client => client.query(
   'SELECT city, day FROM ooootd_weather_preferences WHERE user_id=$1',[userId],
  ));
  return reply({city:rows[0]?.city ?? null,day:rows[0]?.day ?? null});
 }

 const input = await request.json().catch(()=>null);
 if (!input || typeof input !== 'object' || Array.isArray(input)) {
  return reply({error:'날씨 지역이나 코디 날짜를 확인해 주세요.'},400);
 }
 const city = Object.hasOwn(input,'city') ? input.city : undefined;
 const day = Object.hasOwn(input,'day') ? input.day : undefined;
 if ((city === undefined && day === undefined) ||
     (city !== undefined && (typeof city !== 'string' || !Object.hasOwn(WEATHER_CITIES,city))) ||
     (day !== undefined && day !== 'today' && day !== 'tomorrow')) {
  return reply({error:'날씨 지역이나 코디 날짜를 확인해 주세요.'},400);
 }

 const {rows:[preferences]} = await owned(userId, client => client.query(
  `INSERT INTO ooootd_weather_preferences(user_id,city,day) VALUES($1,$2,$3)
   ON CONFLICT(user_id) DO UPDATE SET
    city=coalesce(excluded.city,ooootd_weather_preferences.city),
    day=coalesce(excluded.day,ooootd_weather_preferences.day)
   RETURNING city,day`,
  [userId,city ?? null,day ?? null],
 ));
 return reply(preferences);
}
