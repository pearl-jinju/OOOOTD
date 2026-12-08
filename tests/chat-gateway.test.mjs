import test from 'node:test';
import assert from 'node:assert/strict';
import {createGatewayChatRequest,gatewayCatalogReason} from '../backend/chat-gateway.mjs';

const env={NEON_AI_GATEWAY_TOKEN:'test',NEON_AI_GATEWAY_BASE_URL:'https://gateway.test',GEMINI_MODEL:'gemini-3.5-flash-lite'};
const requestBody={generationConfig:{responseJsonSchema:{type:'object'}}};

test('uses a callable native model, preserves the Gemini body and caches catalog discovery',async()=>{
 const calls=[];
 const invoke=createGatewayChatRequest({env,fetchImpl:async (url,init)=>{
  calls.push(url);
  assert.equal(init.headers.Authorization,'Bearer test');
  assert.equal(init.redirect,'error');
  assert.ok(init.signal instanceof AbortSignal);
  if(url.endsWith('/v1/models'))return Response.json({data:[
   {id:'gemini-3-5-flash-lite',enabled:false},{id:'gemini-3-1-flash-image',enabled:true},
   {id:'gemini-3-1-flash-lite',enabled:true}
  ]});
  assert.deepEqual(JSON.parse(init.body),requestBody);
  return Response.json({candidates:[{content:{parts:[{text:'{}'}]}}]});
 }});
 assert.equal((await invoke(requestBody,4000.5)).status,200);
 assert.equal((await invoke(requestBody,4000)).status,200);
 const model='https://gateway.test/gemini/v1beta/models/gemini-3-1-flash-lite:generateContent';
 assert.deepEqual(calls,['https://gateway.test/v1/models',model,model]);
});

test('skips inference without a callable model or when the caller budget is exhausted',async()=>{
 assert.equal(createGatewayChatRequest({env:{}}),null);
 const calls=[];
 const invoke=createGatewayChatRequest({env,fetchImpl:async url=>{
  calls.push(url);
  return Response.json({data:[{id:'gemini-3-1-flash-lite',enabled:false}]});
 }});
 await assert.rejects(invoke(requestBody,0),{name:'TimeoutError'});
 assert.equal((await invoke(requestBody,4000)).status,503);
 assert.equal((await invoke(requestBody,4000)).status,503);
 assert.deepEqual(calls,['https://gateway.test/v1/models']);
});


test('finds the approved enabled alternative and bounds the unified JSON reply request',async()=>{
 const calls=[];
 const body={
  systemInstruction:{parts:[{text:'Return JSON only.'}]},
  contents:[{parts:[{text:'{"message":"출근 코디"}'}]}],
  generationConfig:{maxOutputTokens:768}
 };
 const send=createGatewayChatRequest({env,fetchImpl:async(url,options)=>{
  assert.equal(options.redirect,'error');
  assert.equal(options.headers.Authorization,'Bearer test');
  calls.push(url);
  if(url.endsWith('/v1/models'))return Response.json({data:[
   {id:'gemini-3-1-flash-lite',enabled:true},
   {id:'databricks-gpt-5-mini',enabled:true},
   {id:'claude-fable-5-2',enabled:true}
  ]});
  assert.deepEqual(JSON.parse(options.body),{
   model:'gpt-5-mini',
   messages:[{role:'system',content:'Return JSON only.'},{role:'user',content:'{"message":"출근 코디"}'}],
   max_tokens:768,
   stream:false
  });
  return Response.json({choices:[{message:{content:'{"action":"recommend"}'}}]});
 }});
 assert.equal((await send(body,4000)).status,200);
 assert.deepEqual(calls,['https://gateway.test/v1/models','https://gateway.test/v1/chat/completions']);
});

test('distinguishes disabled, non-approved, and failed model discovery without inferring or broadening model selection',async()=>{
 const cases=[
   {catalog:()=>Response.json({data:[{id:'gpt-5-mini',enabled:false}]}),reason:'no_enabled_models',status:503},
   {catalog:()=>Response.json({data:[{id:'another-model',enabled:true}]}),reason:'no_approved_models',status:503},
   {catalog:()=>Response.json({data:{}}),reason:'invalid_catalog',status:502},
   {catalog:()=>new Response('provider service unavailable',{status:503}),reason:undefined,status:503}
 ];
 for(const {catalog,reason,status} of cases){
  const send=createGatewayChatRequest({env,fetchImpl:async url=>{
   assert.equal(url,'https://gateway.test/v1/models');
   return catalog();
  }});
  const response=await send(requestBody,4000);
  assert.equal(response.status,status);
  assert.equal(response[gatewayCatalogReason],reason);
 }
});
