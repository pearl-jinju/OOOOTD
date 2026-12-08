
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';

const valid = {
 city: value => typeof value === 'string' && Object.hasOwn(WEATHER_CITIES,value),
 day: value => value === 'today' || value === 'tomorrow',
};
const fields = Object.keys(valid);

function subject(token) {
 try {
  const encoded = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
  return JSON.parse(atob(encoded)).sub;
 } catch {
  return null;
 }
}

export function createWeatherPreferenceRequest(auth,apiUrl,send = fetch) {
 return async function request(userId,signal,patch) {
  const {data} = await auth.getSession();
  if (signal.aborted || data?.user?.id !== userId) throw Error('Account changed');
  const call = token => send(apiUrl+'/member/weather-preferences',{
   method:patch ? 'PUT' : 'GET', signal,
   headers:{Authorization:'Bearer '+token,...(patch ? {'Content-Type':'application/json'} : {})},
   body:patch ? JSON.stringify(patch) : undefined,
  });
  const sessionToken = data.session?.token;
  let response;
  if (subject(sessionToken) === userId) response = await call(sessionToken);
  if (!response || response.status === 401) {
   const {data:tokenResult} = await auth.token();
   const token = tokenResult?.token;
   if (signal.aborted || subject(token) !== userId) throw Error('Account changed');
   if (token !== sessionToken || !response) response = await call(token);
  }
  if (!response.ok) throw Error('Weather preferences unavailable');
  return response.json();
 };
}

export function connectWeatherPreferences({city,day,request,apply,showStatus}) {
 let account = null;
 let guest;
 const readSelections = () => ({city:city.value,day:day.value});
 function save(field,value) {
  const current = account;
  if (!current || !valid[field](value)) return;
  current.touched.add(field);
  current.save = current.save.then(async () => {
   if (account !== current) return;
   try {
    await request(current.id,current.controller.signal,{[field]:value});
    if (account === current) showStatus('날씨 설정을 계정에 저장했어요.');
   } catch {
    if (account === current) showStatus('날씨 설정을 저장하지 못했어요. 다시 선택해 주세요.');
   }
  });
 }

 city.addEventListener('change',()=>save('city',city.value));
 day.addEventListener('change',()=>save('day',day.value));

 return {
  saveCity:value=>save('city',value),
  rememberGuestCity(value) {
   if (guest && valid.city(value)) guest.city = value;
  },
  async setAccount(user) {
   const id = user?.id ?? null;
   if ((account?.id ?? null) === id) return;
   if (account) {
    account.controller.abort();
    apply(guest);
   } else {
    guest = readSelections();
   }
   showStatus('');
   account = id ? {id,controller:new AbortController(),touched:new Set(),save:Promise.resolve()} : null;
   if (!account) return;
   const current = account;
   try {
    const result = await request(id,current.controller.signal);
    if (account !== current) return;
    const settings = Object.fromEntries(fields
     .filter(field => !current.touched.has(field) && valid[field](result[field]))
     .map(field => [field,result[field]]));
    if (Object.keys(settings).length) {
     apply(settings);
     if (!current.touched.size) showStatus('계정에 저장한 날씨 설정을 불러왔어요.');
    }
   } catch {
    if (account === current && !current.touched.size) showStatus('계정의 날씨 설정을 불러오지 못했어요.');
   }
  },
 };
}
