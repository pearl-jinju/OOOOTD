import assert from 'node:assert/strict';
import test from 'node:test';
import {withOperations} from '../backend/operations.mjs';
import {createPresentationService} from '../backend/presentation.mjs';
import {closestWeatherCity,WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {interpretLocally} from '../backend/chat.mjs';

test('public viewers can read the slide and only administrators can change it',async()=>{
 const state={active:true,id:'11111111-1111-4111-8111-111111111111',index:4,revision:8,total:10};
 let actions=0;
 const app=withOperations({},{
  pool:{async query(_sql,[user]){return {rows:[{access_role:user}]};}},
  verify:async token=>token,
  allowedOrigins:['https://ooootd.onrender.com'],
  presentation:{read:async()=>state,command:async()=>{actions++;return {status:200,state};}},
 });
 const publicView=await app.fetch(new Request('https://test.invalid/presentation/state'));
 assert.equal(publicView.status,200);
 assert.deepEqual(await publicView.json(),state);
 const change=token=>app.fetch(new Request('https://test.invalid/admin/presentation',{
  method:'POST',headers:token?{Authorization:'Bearer '+token}:{},
  body:JSON.stringify({action:'step',id:state.id,direction:1})
 }));
 assert.equal((await change()).status,401);
 assert.equal((await change('manager')).status,403);
 assert.equal(actions,0);
 assert.equal((await change('admin')).status,200);
 assert.equal(actions,1);
});
test('invalid moves do not touch state and expired or replaced shows are rejected',async()=>{
 const queries=[];
 const service=createPresentationService({async query(sql,values){
  queries.push({sql,values});
  return {rows:[]};
 }});
 const id='11111111-1111-4111-8111-111111111111';
 assert.equal((await service.command({action:'step',id,direction:2})).status,400);
 assert.equal((await service.command({action:'stop',id:'invalid'})).status,400);
 assert.equal(queries.length,0);
 assert.equal((await service.command({action:'step',id,direction:-1})).status,409);
 assert.match(queries[0].sql,/WHERE singleton=true AND run_id=\$1::uuid AND active/);
 assert.deepEqual(queries[0].values,[id,-1,9]);
});
test('Ulsan is selected for nearby coordinates and recognized by the outfit chat',()=>{
 assert.equal(closestWeatherCity(35.548,129.335),'Ulsan');
 assert.equal(closestWeatherCity(35.176,129.093),'Busan');
 assert.equal(closestWeatherCity(37.564,126.98),'Seoul');
 assert.equal(closestWeatherCity(NaN,129.3),null);
 assert.equal(WEATHER_CITIES.Ulsan.name,'울산');
 assert.equal(interpretLocally('내일 울산에서 면접 코디').city,'Ulsan');
});
