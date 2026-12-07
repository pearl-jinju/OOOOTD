import assert from 'node:assert/strict';
import test from 'node:test';
import {withMemberTraffic} from '../backend/member-traffic.mjs';
import {withOperations} from '../backend/operations.mjs';

const origin = 'https://ooootd.onrender.com';
const allowedOrigins = [origin];
const owner = '11111111-1111-1111-1111-111111111111';
const member = '22222222-2222-2222-2222-222222222222';

test('the traffic gate counts only verified members and runs before the underlying API',async()=>{
 let decision = 'allow';
 let calls = 0;
 const accounted = [];
 const app = withMemberTraffic({async fetch(){calls++;return new Response('app');}},{
  pool:{async query(sql,params){accounted.push(params);return {rows:[{decision}]};}},
  verify:async token=>token==='signed.test.token' ? member : null,
  allowedOrigins,
 });
 const send = (headers,method='GET',path='/closet')=>app.fetch(new Request('https://test.invalid'+path,{
  method,headers:{Origin:origin,...headers}
 }));
 assert.equal((await send({Authorization:'Bearer device-session','X-OOOOTD-Member':'signed.test.token'})).status,200);
 assert.equal((await send({Authorization:'Bearer forged.test.token'})).status,200);
 assert.equal((await send({Authorization:'Bearer device-session'})).status,200);
 assert.equal((await send({Authorization:'Bearer signed.test.token'},'OPTIONS')).status,200);
 assert.equal((await send({Authorization:'Bearer signed.test.token'},'POST','/cron/catalog')).status,200);
 assert.deepEqual(accounted,[[member,60,120,240]]);
 assert.equal(calls,5);

 decision='limited';
 const limited=await send({Authorization:'Bearer signed.test.token'});
 assert.equal(limited.status,429);
 assert.equal(limited.headers.get('retry-after'),'60');
 decision='blocked';
 const blocked=await send({Authorization:'Bearer device-session','X-OOOOTD-Member':'signed.test.token'});
 assert.equal(blocked.status,403);
 assert.equal(blocked.headers.get('access-control-allow-origin'),origin);
 assert.equal((await blocked.json()).code,'member_traffic_blocked');
 decision='inactive';
 assert.equal((await send({Authorization:'Bearer signed.test.token'})).status,403);
 assert.equal(calls,5);
});

test('only a full administrator can release a member block through the operations route',async()=>{
 const actors=[];
 let blocked=true;
 const ops=withOperations({},{
  pool:{async query(sql,params){
   if(sql.startsWith('SELECT access_role')) {
    return {rows:[{access_role:params[0]===owner?'admin':'manager'}]};
   }
   assert.match(sql,/DELETE FROM ooootd_member_traffic/);
   actors.push(params);
   const changed=blocked;
   blocked=false;
   return {rows:[{authorized:true,found:true,changed}]};
  }},
  verify:async token=>token,
  allowedOrigins,
 });
 const release=(actor,target=member)=>ops.fetch(new Request('https://test.invalid/admin/members',{
  method:'POST',headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},
  body:JSON.stringify({memberId:target,action:'unblock_traffic'})
 }));
 assert.equal((await release(member)).status,403);
 assert.equal((await release(owner,'unverified-account')).status,400);
 assert.deepEqual(actors,[]);
 assert.deepEqual(await (await release(owner)).json(),{changed:true});
 assert.deepEqual(await (await release(owner)).json(),{changed:false});
 assert.deepEqual(actors,[[owner,member],[owner,member]]);
});
