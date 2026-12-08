import assert from 'node:assert/strict';
import test from 'node:test';
import {withOperations} from '../backend/operations.mjs';
import {createPresentationService,slideCount} from '../backend/presentation.mjs';
import {closestWeatherCity,WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {interpretLocally} from '../backend/chat.mjs';
import {connectPresentation} from '../frontend/presentation-control.mjs';

test('public viewers can read the slide and only administrators can change it',async()=>{
 const state={active:true,id:'11111111-1111-4111-8111-111111111111',index:2,revision:8,total:slideCount};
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
 assert.deepEqual(queries[0].values,[id,-1,3]);
});
test('old live states and movements stay within the four presentation slides',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const legacy={id,active:true,index:7,revision:8};
 const queries=[];
 const service=createPresentationService({async query(sql,values){
  queries.push({sql,values});
  if(sql.startsWith('SELECT'))return {rows:[legacy]};
  if(sql.startsWith('INSERT'))return {rows:[{...legacy,revision:9}]};
  return {rows:[{...legacy,index:2,revision:10}]};
 }});
 assert.equal(slideCount,4);
 assert.deepEqual(await service.read(),{...legacy,index:3,total:4});
 const resumed=await service.command({action:'start'});
 assert.deepEqual(resumed.state,{...legacy,index:3,revision:9,total:4});
 assert.match(queries[1].sql,/THEN LEAST\(\$2::int,live\.slide_index\)/);
 assert.equal(queries[1].values[1],3);
 const previous=await service.command({action:'step',id,direction:-1});
 assert.deepEqual(previous.state,{...legacy,index:2,revision:10,total:4});
 assert.match(queries[2].sql,/LEAST\(\$3::int,slide_index\)\+\$2::int/);
 assert.deepEqual(queries[2].values,[id,-1,3]);
});
test('a validated public demo stays interactive during a live presentation',async()=>{
 const original=Object.fromEntries(['document','window','location','sessionStorage','fetch','setTimeout','clearTimeout']
  .map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const state={active:true,index:7,total:10,revision:1};
 const redirects=[];
 async function visit({demo,search='',pathname='/'}){
  const elements=new Map();
  globalThis.document={hidden:false,addEventListener(){},getElementById(id){
   if(!elements.has(id))elements.set(id,{addEventListener(){}});
   return elements.get(id);
  }};
  globalThis.window={ooootdDemoRequested:demo};
  globalThis.location={pathname,search,hash:'',replace:path=>redirects.push(path)};
  globalThis.sessionStorage={setItem(){}};
  globalThis.fetch=async()=>({ok:true,json:async()=>state});
  connectPresentation('https://test.invalid');
  await new Promise(resolve=>setImmediate(resolve));
  return elements;
 }
 try{
  globalThis.setTimeout=()=>0;
  globalThis.clearTimeout=()=>{};
  const demo=await visit({demo:true,search:'?demo=daily'});
  assert.equal(demo.get('presentation-count').textContent,'4 / 4');
  assert.equal(demo.get('presentation-next').disabled,true);
  assert.deepEqual(redirects,[]);
  await visit({demo:false,search:'?demo=unknown'});
  await visit({demo:true,search:'?demo=daily',pathname:'/other'});
  assert.deepEqual(redirects,['/presentation/?live=1','/presentation/?live=1']);
 }finally{
  for(const [key,descriptor] of Object.entries(original)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor);
   else delete globalThis[key];
  }
 }
});
test('the presentation controller stays available for sign-in and closes when authorization expires',async()=>{
 const overrides=['document','window','location','sessionStorage','fetch','setTimeout','clearTimeout'];
 const original=Object.fromEntries(overrides.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const state={id:'11111111-1111-4111-8111-111111111111',active:true,index:1,total:slideCount,revision:1};
 const origin='https://test.invalid';
 const recovery=new URL('/?presentation=control',origin);
 const redirects=[], requests=[], elements=new Map();
 let nextPoll;
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const control=id=>globalThis.document.getElementById('presentation-'+id);
 try{
  globalThis.document={hidden:false,addEventListener(){},getElementById(id){
   if(!elements.has(id))elements.set(id,{
    open:false,
    addEventListener(type,listener){this[type]=listener},
    showModal(){this.open=true},
    close(){this.open=false},
    focus(){},
   });
   return elements.get(id);
  }};
  globalThis.window={ooootdDemoRequested:false};
  globalThis.location=Object.assign(recovery,{
   replace(path){redirects.push(new URL(path,origin).href)},
   assign(path){redirects.push(new URL(path,origin).href)},
   reload(){redirects.push(recovery.href)},
  });
  globalThis.sessionStorage={setItem(){}};
  globalThis.fetch=async()=>Response.json(state);
  globalThis.setTimeout=callback=>{nextPoll=callback;return 1};
  globalThis.clearTimeout=()=>{};
  const presentation=connectPresentation(origin);
  await flush();
  presentation.setAdmin(null);
  await nextPoll();
  assert.deepEqual(redirects,[]);
  assert.equal(control('controls').open,false);

  presentation.setAdmin(async(...args)=>{
   requests.push(args);
   return new Response(null,{status:401});
  });
  assert.equal(control('controls').open,true);
  assert.equal(control('count').textContent,'2 / '+slideCount);
  assert.deepEqual(requests,[]);
  const login=globalThis.document.getElementById('account-login');
  login.hidden=false;

  await control('next').click();
  assert.deepEqual(requests,[['/admin/presentation','POST',{action:'step',id:state.id,direction:1}]]);
  assert.equal(control('controls').open,false);
  assert.ok(!login.hidden||redirects.includes(recovery.href),'Google sign-in becomes reachable again');
  await control('stop').click();
  assert.equal(requests.length,1);
  await nextPoll();
  assert.ok(redirects.every(url=>url===recovery.href));
 }finally{
  for(const [key,descriptor] of Object.entries(original)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor);
   else delete globalThis[key];
  }
 }
});
test('Ulsan is selected for nearby coordinates and recognized by the outfit chat',()=>{
 assert.equal(closestWeatherCity(35.548,129.335),'Ulsan');
 assert.equal(closestWeatherCity(35.176,129.093),'Busan');
 assert.equal(closestWeatherCity(37.564,126.98),'Seoul');
 assert.equal(closestWeatherCity(NaN,129.3),null);
 assert.equal(WEATHER_CITIES.Ulsan.name,'울산');
 assert.equal(interpretLocally('내일 울산에서 면접 코디').city,'Ulsan');
});
