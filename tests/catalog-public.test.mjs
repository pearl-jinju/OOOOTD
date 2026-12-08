import assert from 'node:assert/strict';
import test from 'node:test';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {createApp,imageType} from '../backend/app.mjs';
import {RequestError} from '../backend/request-error.mjs';

const endpoint='https://test.invalid/catalog';
const fakePrivateText='test-only-token-not-for-public-output';

test('concurrent catalogue requests share both reads and expose only public run metadata',async()=>{
 const readCalls=[];
 const sample={status:'success',created_at:'2026-12-07T00:00:00Z',details:{private:fakePrivateText}};
 const pending=Promise.withResolvers();
 const app=createApp({pool:{query(sql){
  readCalls.push(sql);
  return sql.includes('FROM catalog_items')?pending.promise:Promise.resolve({rows:[sample]});
 }}});
 const plain=app.fetch(new Request(endpoint));
 const compressed=app.fetch(new Request(endpoint,{headers:{'Accept-Encoding':'gzip'}}));
 const modern=app.fetch(new Request(endpoint,{headers:{'Accept-Encoding':'gzip, br'}}));
 const refusesCompression=app.fetch(new Request(endpoint,{headers:{'Accept-Encoding':'gzip;q=0, br;q=0'}}));
 assert.equal(readCalls.length,2);
 assert.doesNotMatch(readCalls[1],/details/);
 pending.resolve({rows:[]});
 const [response,gzipResponse,brotliResponse,identityResponse]=await Promise.all([plain,compressed,modern,refusesCompression]);
 const expected={items:[],lastRun:{status:sample.status,created_at:sample.created_at}};
 assert.deepEqual(await response.json(),expected);
 assert.equal(gzipResponse.headers.get('content-encoding'),'gzip');
 assert.match(gzipResponse.headers.get('vary'),/Accept-Encoding/);
 assert.deepEqual(JSON.parse(gunzipSync(new Uint8Array(await gzipResponse.arrayBuffer()))),expected);
 assert.equal(brotliResponse.headers.get('content-encoding'),'br');
 assert.deepEqual(JSON.parse(brotliDecompressSync(new Uint8Array(await brotliResponse.arrayBuffer()))),expected);
 assert.equal(identityResponse.headers.get('content-encoding'),null);
 const weighted=await app.fetch(new Request(endpoint,{headers:{'Accept-Encoding':'gzip;q=1, br;q=0.5'}}));
 assert.equal(weighted.headers.get('content-encoding'),'gzip');
 assert.deepEqual(await identityResponse.json(),expected);
 assert.deepEqual(await (await app.fetch(new Request(endpoint))).json(),expected);
 assert.equal(readCalls.length,2);
});

test('unexpected upstream errors do not expose their message and the next request recovers',async t=>{
 const log=t.mock.method(console,'error',()=>{});
 let failure=true;
 const app=createApp({pool:{async query(sql){
  if(failure&&sql.includes('FROM catalog_items'))throw Object.assign(Error(fakePrivateText),{code:'08006',status:400});
  return {rows:[]};
 }}});
 const denied=await app.fetch(new Request(endpoint));
 assert.equal(denied.status,500);
 assert.doesNotMatch(await denied.text(),new RegExp(fakePrivateText));
 assert.deepEqual(log.mock.calls[0].arguments,['OOOOTD API failed','08006']);
 failure=false;
 assert.equal((await app.fetch(new Request(endpoint))).status,200);
 assert.throws(()=>imageType(new Uint8Array(8)),RequestError);
});
