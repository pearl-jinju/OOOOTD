import test from 'node:test';
import assert from 'node:assert/strict';
import {createGatewayChatRequest} from '../backend/chat-gateway.mjs';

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
