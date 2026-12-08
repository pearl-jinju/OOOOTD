
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {createApp} from '../backend/app.mjs';
import {connectWeatherPreferences,createWeatherPreferenceRequest} from '../frontend/weather-preferences.mjs';

const tokenA='test-google-a';
const tokenB='test-google-b';
const tokenGuest='g'.repeat(43);
const memberId={'test-google-a':'member-secret-a','test-google-b':'member-secret-b'};
const runId=randomUUID();

function request(app,path,token,method='GET',body) {
 return app.fetch(new Request('https://test.invalid'+path,{
  method,headers:token ? {Authorization:'Bearer '+token} : {},
  body:body ? JSON.stringify(body) : undefined,
 }));
}

test('protected forecast verifies session and permission before the provider and audits one run',async () => {
 let calls=0;
 const audit=[];
 const app=createApp({
  pool:{async query(sql,[id]) {
   if (sql.includes('device_sessions')) return {rows:[{user_id:'device-guest'}]};
   assert.match(sql,/ooootd_admins WHERE user_id=\$1 AND access_role='admin'/);
   return {rows:id === memberId[tokenA] ? [{}] : []};
  }},
  verify:async token=>memberId[token],
  writeWeatherAudit:entry=>audit.push(entry),
  weatherFetch:async url=>{
   calls++;
   if (new URL(url).searchParams.get('latitude') === '35.1796') throw Error('Provider unavailable');
   return Response.json({current_weather:{temperature:19}});
  },
 });
 const cases=[
  {testAlias:'A',token:tokenA,city:'Ulsan',status:200,decision:'allowed',count:1,accountAlias:'admin'},
  {testAlias:'B',token:tokenB,city:'Ulsan',status:403,decision:'permission_denied',count:0,accountAlias:'member'},
  {testAlias:'A',token:tokenA,city:'Busan',status:502,decision:'provider_failed',count:1,accountAlias:'admin'},
  {testAlias:'anonymous',city:'Busan',status:401,decision:'authentication_required',count:0,accountAlias:'anonymous'},
  {testAlias:'guest',token:tokenGuest,city:'Busan',status:401,decision:'authentication_required',count:0,accountAlias:'guest'},
 ];
 for (const {testAlias,token,city,status,decision,count,accountAlias} of cases) {
  const before=calls;
  const response=await request(app,'/weather/verification?run='+runId+'&city='+city,token,'POST',{raw:'private raw request'});
  assert.equal(response.status,status);
  assert.equal(calls-before,count);
  const {audit:receipt}=await response.json();
  assert.deepEqual(receipt,audit.at(-1));
  const {time,...fields}=receipt;
  assert.equal(new Date(time).toISOString(),time);
  assert.deepEqual(fields,{runId,accountAlias,action:'weather_provider_verification',decision,providerCalls:count});
  console.info(JSON.stringify({...receipt,accountAlias:testAlias,environment:'test-double'}));
 }
 assert.equal(calls,2);
});

test('weather settings are stored and read in the verified member transaction',async () => {
 const records=new Map();
 let transactions=0;
 const app=createApp({
  verify:async token=>memberId[token],
  pool:{
   async query(sql) {
    assert.match(sql,/device_sessions/);
    return {rows:[{user_id:'device-guest'}]};
   },
   async connect() {
    transactions++;
    let user;
    return {
     release(){},
     async query(sql,args) {
      if (sql.includes('set_config')) { [user]=args;return; }
      if (!sql.includes('ooootd_weather_preferences')) return;
      assert.equal(user,args[0]);
      if (sql.startsWith('SELECT')) return {rows:records.has(user) ? [records.get(user)] : []};
      assert.match(sql,/ON CONFLICT\(user_id\) DO UPDATE/);
      const old=records.get(user) ?? {};
      const settings={city:args[1] ?? old.city ?? null,day:args[2] ?? old.day ?? null};
      records.set(user,settings);
      return {rows:[settings]};
     },
    };
   },
  },
 });
 const path='/member/weather-preferences';
 const response=async (token,method,body)=>request(app,path,token,method,body);
 assert.equal((await response(undefined)).status,401);
 assert.equal((await response(tokenGuest,'PUT',{city:'Ulsan'})).status,401);
 assert.equal((await response(tokenA,'PUT',{city:'toString'})).status,400);
 assert.equal((await response(tokenA,'PUT',{day:'next year'})).status,400);
 assert.equal(transactions,0);
 assert.deepEqual(await (await response(tokenA)).json(),{city:null,day:null});
 assert.deepEqual(await (await response(tokenA,'PUT',{city:'Ulsan',userId:memberId[tokenB]})).json(),{city:'Ulsan',day:null});
 assert.deepEqual(await (await response(tokenA,'PUT',{day:'tomorrow'})).json(),{city:'Ulsan',day:'tomorrow'});
 assert.deepEqual(await (await response(tokenB,'PUT',{city:'Busan',day:'today'})).json(),{city:'Busan',day:'today'});
 assert.deepEqual(await (await response(tokenA)).json(),{city:'Ulsan',day:'tomorrow'});
 assert.deepEqual(await (await response(tokenB)).json(),{city:'Busan',day:'today'});
});

function control(value) {
 return Object.assign(new EventTarget(),{value});
}

test('returning A sees A settings, B receives only B state and sign-out restores the guest selection',async () => {
 const city=control('Seoul'),day=control('today');
 const writes=[];
 const records={A:{city:'Ulsan',day:'tomorrow'},B:{city:'Busan',day:'today'}};
 const settings=connectWeatherPreferences({
  city,day,
  request:async (id,signal,patch)=>{
   assert.equal(signal.aborted,false);
   if (patch) {
    writes.push({id,patch});
    Object.assign(records[id],patch);
   }
   return records[id];
  },
  apply(fields) {
   if (fields.city) city.value=fields.city;
   if (fields.day) day.value=fields.day;
  },
  showStatus:()=>{},
 });
 city.value='Jeju';
 city.dispatchEvent(new Event('change'));
 await settings.setAccount({id:'A'});
 assert.deepEqual([city.value,day.value],['Ulsan','tomorrow']);
 await settings.setAccount({id:'B'});
 assert.deepEqual([city.value,day.value],['Busan','today']);
 city.value='Daegu';
 city.dispatchEvent(new Event('change'));
 await Promise.resolve();
 assert.deepEqual(writes,[{id:'B',patch:{city:'Daegu'}}]);
 await settings.setAccount({id:'A'});
 assert.deepEqual([city.value,day.value],['Ulsan','tomorrow']);
 await settings.setAccount(null);
 assert.deepEqual([city.value,day.value],['Jeju','today']);
});

test('a late A load or refreshed B token cannot cross a session boundary',async () => {
 const city=control('Seoul'),day=control('today');
 const signals=[];
 let finishA;
 const settings=connectWeatherPreferences({
  city,day,
  request:(id,signal)=>{
   signals.push(signal);
   if (id === 'A') return new Promise(resolve=>{finishA=resolve});
   return Promise.resolve({city:'Busan',day:'today'});
  },
  apply(fields) {city.value=fields.city;day.value=fields.day;},
  showStatus:()=>{},
 });
 const pendingA=settings.setAccount({id:'A'});
 await settings.setAccount({id:'B'});
 assert.equal(signals[0].aborted,true);
 finishA({city:'Ulsan',day:'tomorrow'});
 await pendingA;
 assert.deepEqual([city.value,day.value],['Busan','today']);

 const jwtFor = id => 'header.'+Buffer.from(JSON.stringify({sub:id})).toString('base64url')+'.signature';
 const request= createWeatherPreferenceRequest({
  getSession:async()=>({data:{user:{id:'A'},session:{token:'opaque'}}}),
  token:async()=>({data:{token:jwtFor('B')}}),
 },'https://test.invalid',()=>assert.fail('Credentials from B must not be sent for A'));
 await assert.rejects(request('A',new AbortController().signal,{city:'Ulsan'}),/Account changed/);
});
