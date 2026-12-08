import {CLOTHING_COLORS} from '../shared/colors.mjs';
import {createChatHandler} from './chat.mjs';
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {MAX_FORECAST_DAY_OFFSET,forecastSeoulDate} from '../shared/forecast-days.mjs';
import {requestForecast,verifyWeatherProvider} from './weather-verification.mjs';
import {weatherPreferences} from './weather-preferences.mjs';
import {brotliCompress,constants,gzip} from 'node:zlib';
import {promisify} from 'node:util';
import {RequestError,databaseErrorCode} from './request-error.mjs';
import {OCCASIONS as OUTFIT_TYPES} from '../shared/outfits.mjs';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {parseTriggerDelivery} from '@neon/functions/triggers';
import {attributes,refreshCatalog,checkPrices,expandCatalog,withCatalogTags} from './catalog.mjs';
const catalogCompressors={
 gzip:promisify(gzip),
 br:promisify(brotliCompress),
};
const catalogCompressionOptions={br:{params:{[constants.BROTLI_PARAM_QUALITY]:5}}};
function catalogEncoding(header){
 const accepted=new Map();
 for(const entry of (header??'').toLowerCase().split(',')){
  const [name,quality]=entry.trim().split(/\s*;\s*q=/);
  const weight=quality===undefined?1:Number(quality);
  if(weight>0&&weight<=1)accepted.set(name,weight);
 }
 const gzipWeight=accepted.get('gzip')??0;
 const brotliWeight=accepted.get('br')??0;
 if(brotliWeight>0&&brotliWeight>=gzipWeight)return 'br';
 if(gzipWeight>0)return 'gzip';
 return null;
}
function catalogBody(catalog,encoding){
 if(!encoding)return catalog.json;
 if(!catalog.compressed.has(encoding)){
  const pending=catalogCompressors[encoding](catalog.json,catalogCompressionOptions[encoding]).catch(error=>{
   catalog.compressed.delete(encoding);
   throw error;
  });
  catalog.compressed.set(encoding,pending);
 }
 return catalog.compressed.get(encoding);
}
export const BUCKET='closet-images';
const CATEGORIES=['outer','top','bottom','shoes'],GENDERS=['men','women'];
const COLORS=Object.keys(CLOTHING_COLORS);
const SEASONS=['winter','chilly','mild','warm','hot'];
const OCCASIONS=OUTFIT_TYPES.map(occasion=>occasion.id);
export function validateMetadata(input){
 const name=String(input.name||'').trim().slice(0,160);
 if(!name||!CATEGORIES.includes(input.category)||!GENDERS.includes(input.gender)||!COLORS.includes(input.color)||!SEASONS.includes(input.season)||!OCCASIONS.includes(input.occasion))throw new RequestError('옷 정보를 확인해주세요.');
 return {name,category:input.category,gender:input.gender,color:input.color,season:input.season,occasion:input.occasion};
}
export function imageType(bytes){
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return ['image/jpeg','jpg'];
 if(bytes[0]===137&&Buffer.from(bytes.subarray(1,8)).toString('hex')==='504e470d0a1a0a')return ['image/png','png'];
 if(Buffer.from(bytes.subarray(0,4)).toString()==='RIFF'&&Buffer.from(bytes.subarray(8,12)).toString()==='WEBP')return ['image/webp','webp'];
 throw new RequestError('JPG·PNG·WebP 이미지가 필요합니다.');
}
export function createApp({pool,verify,storage,analyze,weatherFetch=fetch,chatOptions,writeWeatherAudit=entry=>console.info(JSON.stringify(entry)),allowedOrigins=['https://ooootd.onrender.com','http://localhost:4173']}){
 const weatherCache=new Map();
 const chat=createChatHandler(chatOptions);
 let catalogCache=null,catalogLoading=null;
 function invalidateCatalog(){
  catalogCache=null;
  catalogLoading=null;
 }
 async function loadCatalog(){
  if(catalogCache&&Date.now()-catalogCache.time<15000)return catalogCache;
  if(catalogLoading)return catalogLoading;
  const pending=Promise.all([
   pool.query('SELECT data FROM catalog_items WHERE active=true ORDER BY id'),
   pool.query("SELECT status,created_at FROM agent_runs WHERE kind IN ('catalog_refresh','catalog_expand') AND status='success' ORDER BY id DESC LIMIT 1"),
  ]).then(([{rows},{rows:[run]}])=>{
   const lastRun=run?{status:run.status,created_at:run.created_at}:null;
   const json=JSON.stringify({items:rows.map(r=>withCatalogTags(r.data)),lastRun});
   const catalog={json,compressed:new Map(),time:Date.now()};
   if(catalogLoading===pending)catalogCache=catalog;
   return catalog;
  }).finally(()=>{
   if(catalogLoading===pending)catalogLoading=null;
  });
  catalogLoading=pending;
  return pending;
 }
 async function resolveSession(request){
   const token=request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
   let userId;
   let role;
   if(token){
    try{userId=await verify(token)}catch{}
    if(userId)role='member';
    if(!userId&&/^[A-Za-z0-9_-]{43}$/.test(token)){
     const {rows}=await pool.query('SELECT user_id FROM device_sessions WHERE token_hash=$1 AND expires_at>now()',[createHash('sha256').update(token).digest('hex')]);
     userId=rows[0]?.user_id;
     if(userId)role='guest';
    }
   }
   return {userId,role};
 }
 async function owned(userId,fn){
  const c=await pool.connect();
  try{
   await c.query('BEGIN');
   await c.query('SET LOCAL ROLE ooootd_app');
   await c.query("SELECT set_config('app.user_id',$1,true)",[userId]);
   const value=await fn(c);
   await c.query('COMMIT');return value;
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 }
 async function closetMember(request, userId, role){
  if(role==='member')return userId;
  const token=request.headers.get('x-ooootd-member');
  if(!token)return null;
  try{return await verify(token)||null}catch{return null}
 }
 function logCloset(c,userId,memberId,id,item,action){
  return c.query(
   'INSERT INTO ooootd_closet_activity(closet_owner_id,member_id,garment_id,garment_name,category,action) VALUES($1,$2,$3,$4,$5,$6)',
   [userId,memberId,id,String(item?.name??'').slice(0,160),item?.category??'unknown',action]
  );
 }
 return {async fetch(request){
  const origin=request.headers.get('origin');
  const headers={'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(origin&&allowedOrigins.includes(origin)){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Headers']='Authorization,Content-Type,X-OOOOTD-Member';headers['Access-Control-Allow-Methods']='GET,POST,PUT,DELETE,OPTIONS'}
  const reply=(data,status=200)=>Response.json(data,{status,headers});
  if(origin&&!allowedOrigins.includes(origin))return reply({error:'Origin not allowed'},403);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  const path=new URL(request.url).pathname.replace(/\/$/,'')||'/';
  try{
   if(path==='/cron/catalog'&&request.method==='POST'){
    const parsed=await parseTriggerDelivery(request);
    if(!parsed.ok||parsed.invocation.type!=='schedule')return reply({error:'Unauthorized trigger'},401);
    const result=await refreshCatalog(pool);invalidateCatalog();return reply(result);
   }
   if(path==='/weather/verification'&&request.method==='POST'){
    return await verifyWeatherProvider(request,{resolveSession,pool,weatherFetch,writeWeatherAudit,reply});
   }
   if(path==='/weather'&&request.method==='GET'){
    let providerCalls=0;
    const finish=(decision,body,status=200)=>{
     writeWeatherAudit({time:new Date().toISOString(),accountAlias:'anonymous',action:'weather_lookup',decision,providerCalls});
     return reply(body,status);
    };
    const params=new URL(request.url).searchParams;
    const city=params.get('city')||'Seoul';
    if(!Object.hasOwn(WEATHER_CITIES,city))return finish('invalid_city',{error:'Unknown city'},400);
    const requestedDays=params.get('days')??'2';
    const days=Number(requestedDays);
    if(!/^\d{1,2}$/.test(requestedDays)||days<1||days>MAX_FORECAST_DAY_OFFSET+1)return finish('invalid_days',{error:'Forecast range unavailable'},400);
    const cacheKey=city+':'+days,date=forecastSeoulDate();
    const cached=weatherCache.get(cacheKey);
    if(cached?.date===date&&Date.now()-cached.time<600000)return finish('allowed_cached',cached.data);
    let data;
    try{
     providerCalls++;
     data=await requestForecast(city,weatherFetch,days);
    }catch{return finish('provider_failed',{error:'Forecast unavailable'},502)}
    weatherCache.set(cacheKey,{time:Date.now(),date,data});
    return finish('allowed',data);
   }
   // This route contains only the public shopping catalog, never user clothes.
   if(path==='/catalog'&&request.method==='GET'){
    const catalog=await loadCatalog();
    const encoding=catalogEncoding(request.headers.get('accept-encoding'));
    const responseHeaders={...headers,'Vary':'Origin, Accept-Encoding','Content-Type':'application/json'};
    if(encoding)responseHeaders['Content-Encoding']=encoding;
    return new Response(await catalogBody(catalog,encoding),{headers:responseHeaders});
   }
   if(path==='/session'&&request.method==='POST'){
    const token=randomBytes(32).toString('base64url');
    let userId='device:'+randomUUID();
    if(request.headers.get('content-type')?.includes('application/json')){
     const body=await request.json();
     if(body.claim){
      const {rows}=await pool.query('UPDATE device_claims SET used=true WHERE claim_hash=$1 AND used=false AND expires_at>now() RETURNING user_id',[createHash('sha256').update(String(body.claim)).digest('hex')]);
      if(!rows[0])return reply({error:'옷장 연결 링크가 만료되었거나 이미 사용되었습니다.'},400);
      userId=rows[0].user_id;
     }
    }
    await pool.query('INSERT INTO device_sessions(token_hash,user_id) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash',[createHash('sha256').update(token).digest('hex'),userId]);
    return reply({token,userId},201);
   }
   const {userId,role}=await resolveSession(request);
   if(path==='/member/weather-preferences'&&['GET','PUT'].includes(request.method)){
    return await weatherPreferences(request,{userId,role,owned,reply});
   }
   if(!userId)return reply({error:'로그인이 필요합니다.'},401);
   if(request.method==='POST'&&(path==='/chat/interpret'||path==='/chat/transcribe'))return await chat(request,path,userId,reply);
   if(path==='/catalog/expand'&&request.method==='POST'){
    const {occasion}=await request.json();
    const result=await expandCatalog(pool,occasion);invalidateCatalog();return reply(result);
   }
   if(path==='/session/transfer'&&request.method==='POST'){
    const claim=randomBytes(24).toString('base64url');
    await pool.query('INSERT INTO device_claims(claim_hash,user_id) VALUES($1,$2)',[createHash('sha256').update(claim).digest('hex'),userId]);
    return reply({claim});
   }
   if(path==='/closet'&&request.method==='GET'){
    const rows=await owned(userId,async c=>(await c.query('SELECT id,item,image_key FROM user_closet WHERE user_id=$1 AND (image_key IS NOT NULL OR NOT (item ? \'sourceCatalogId\')) ORDER BY id',[userId])).rows);
    const items=await Promise.all(rows.map(async row=>({...row.item,id:Number(row.id),isOwned:true,image:row.image_key?await storage.url(row.image_key):row.item.image})));
    return reply({items});
   }
   if(path==='/closet'&&request.method==='POST'){
    if(Number(request.headers.get('content-length'))>8*1024*1024)return reply({error:'이미지는 5MB 이하로 올려주세요.'},413);
    const form=await request.formData(),file=form.get('image');
    if(!file||typeof file.arrayBuffer!=='function'||file.size>5*1024*1024)return reply({error:'5MB 이하 이미지가 필요합니다.'},400);
    const item=validateMetadata(Object.fromEntries(form));
    const bytes=new Uint8Array(await file.arrayBuffer()),[type,ext]=imageType(bytes);
    const count=await owned(userId,async c=>Number((await c.query('SELECT count(*) FROM user_closet WHERE user_id=$1 AND (image_key IS NOT NULL OR NOT (item ? \'sourceCatalogId\'))',[userId])).rows[0].count));
    if(count>=1000)return reply({error:'개인 옷장은 1,000개까지 등록할 수 있습니다.'},400);
    const key='users/'+encodeURIComponent(userId)+'/'+randomUUID()+'.'+ext;
    await storage.put(key,bytes,type);
    try{
     const memberId=await closetMember(request,userId,role);
     const row=await owned(userId,async c=>{
      const {rows:[inserted]}=await c.query('INSERT INTO user_closet(user_id,item,image_key) VALUES($1,$2,$3) RETURNING id',[userId,item,key]);
      await logCloset(c,userId,memberId,inserted.id,item,'added');
      return inserted;
     });
     return reply({id:Number(row.id)},201);
    }catch(e){await storage.remove(key).catch(()=>{});throw e}
   }
   if(path==='/profile'&&request.method==='GET'){
    const rows=await owned(userId,async c=>(await c.query('SELECT sizes FROM user_profiles WHERE user_id=$1',[userId])).rows);
    return reply({sizes:rows[0]?.sizes||{}});
   }
   if(path==='/profile'&&request.method==='PUT'){
    const input=await request.json(),sizes={};
    for(const [key,min,max]of [['height',80,230],['weight',20,300],['shoe',180,350]]){
     if(input[key]!==''&&input[key]!=null){
      const value=Number(input[key]);if(!Number.isFinite(value)||value<min||value>max)return reply({error:'사이즈 범위를 확인해주세요.'},400);sizes[key]=value;
     }
    }
    for(const key of ['top','bottom'])if(input[key]!=null)sizes[key]=String(input[key]).trim().slice(0,30);
    if(input.fit&&!['slim','regular','relaxed'].includes(input.fit))return reply({error:'선호 핏을 확인해주세요.'},400);
    if(input.fit)sizes.fit=input.fit;
    await owned(userId,c=>c.query('INSERT INTO user_profiles(user_id,sizes) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET sizes=excluded.sizes,updated_at=now()',[userId,sizes]));
    return reply({sizes});
   }
   const match=path.match(/^\/closet\/(\d+)$/);
   if(match&&request.method==='DELETE'){
    const memberId=await closetMember(request,userId,role);
    const row=await owned(userId,async c=>{
     const {rows:[removed]}=await c.query('DELETE FROM user_closet WHERE id=$1 AND user_id=$2 RETURNING image_key,item',[match[1],userId]);
     if(removed)await logCloset(c,userId,memberId,match[1],removed.item,'removed');
     return removed;
    });
    if(!row)return reply({error:'해당 옷을 찾을 수 없습니다.'},404);
    if(row.image_key)await storage.remove(row.image_key).catch(()=>{});
    return reply({ok:true});
   }
   if(path==='/analyze'&&request.method==='POST'){
    const form=await request.formData(),file=form.get('image');
    if(!file||file.size>5*1024*1024)return reply({error:'5MB 이하 이미지가 필요합니다.'},400);
    const bytes=new Uint8Array(await file.arrayBuffer()),[type]=imageType(bytes);
    return reply(await analyze(bytes,type,String(form.get('name')||'').slice(0,160)));
   }
   if(path==='/prices'&&request.method==='POST'){
    const {ids}=await request.json();
    if(!Array.isArray(ids)||ids.length>4||ids.some(id=>!Number.isSafeInteger(id)||id<=0))return reply({error:'상품을 확인해주세요.'},400);
    return reply({items:await checkPrices(pool,ids)});
   }
   return reply({error:'Not found'},404);
  }catch(e){
   if(e instanceof RequestError)return reply({error:e.message},400);
   console.error('OOOOTD API failed',databaseErrorCode(e));
   return reply({error:'요청 처리에 실패했습니다. 잠시 후 다시 시도해주세요.'},500);
  }
 }};
}
