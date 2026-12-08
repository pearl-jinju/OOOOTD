import assert from 'node:assert/strict';
import test from 'node:test';
import {connectAccount} from '../frontend/account.mjs';

const origin='https://test.invalid';
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function visit(context,path,auth){
 const elements=new Map();
 const restore=new Map();
 const sessionChanges=[];
 for(const [key,value] of Object.entries({
  location:new URL(path,origin),
  document:{getElementById(id){return elements.get(id)??null}},
 })){
  restore.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 }
 context.after(()=>{
  for(const [key,descriptor] of restore){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor);
   else delete globalThis[key];
  }
 });

 for(const id of ['panel','login','login-dialog','form','email','password','submit',
  'login-status','guest','menu','content','status','sign-out']){
  const listeners=new Map();
  elements.set('account-'+id,{
   hidden:false,disabled:false,open:false,textContent:'',value:'',
   setAttribute(){},
   addEventListener(type,listener){
    if(!listeners.has(type))listeners.set(type,[]);
    listeners.get(type).push(listener);
   },
   focus(){},
   showModal(){this.open=true},
   async close(){
    this.open=false;
    await this.fire('close');
   },
   async fire(type,event={preventDefault(){}}){
    for(const listener of listeners.get(type)??[])await listener(event);
   },
  });
 }
 const get=id=>elements.get('account-'+id);
 get('form').reset=()=>{
  get('email').value='';
  get('password').value='';
 };
 connectAccount(auth,user=>sessionChanges.push(user));
 return {get,sessionChanges};
}

test('email sign-in verifies the session and stays reachable from presentation control',async context=>{
 const initialUser={id:'initial-member'};
 const verifiedUser={id:'verified-member'};
 const credentialCalls=[];
 let checks=0;
 const auth={
  async getSession(){return {data:{user:checks++===0?initialUser:verifiedUser}}},
  signIn:{async email(options){
   credentialCalls.push(options);
   return {data:{user:{id:'unverified-response'}}};
  }},
 };
 const {get,sessionChanges}=visit(context,'/?presentation=control',auth);
 await flush();
 assert.equal(get('login').hidden,false);
 assert.equal(get('login').disabled,false);
 await get('login').fire('click');
 assert.equal(get('login-dialog').open,true);
 get('email').value='  member@example.invalid  ';
 get('password').value='fixture-password';
 await get('form').fire('submit');
 assert.deepEqual(credentialCalls,[{email:'member@example.invalid',password:'fixture-password'}]);
 assert.equal(checks,2);
 assert.deepEqual(sessionChanges,[initialUser,verifiedUser]);
 assert.equal(get('password').value,'');
 assert.equal(get('login-dialog').open,false);
 assert.equal(get('login').hidden,false);
});

test('an unavailable session and a failed email sign-in leave a safe path to retry',async context=>{
 const upstreamMessage='internal upstream details';
 const member={id:'verified-member'};
 let attempts=0;
 let checks=0;
 const auth={
  async getSession(){
   if(checks++===0)throw {error:{status:402,message:upstreamMessage}};
   return {data:{user:member}};
  },
  signIn:{async email(){
   if(attempts++===0)return {error:{status:402,message:upstreamMessage}};
   return {data:{user:member}};
  }},
 };
 const {get,sessionChanges}=visit(context,'/?demo=daily',auth);
 await flush();
 assert.equal(get('login').disabled,false);
 await get('login').fire('click');
 get('email').value='member@example.invalid';
 get('password').value='fixture-password';
 await get('form').fire('submit');
 assert.equal(get('login-dialog').open,true);
 assert.equal(get('password').value,'');
 assert.equal(get('submit').disabled,false);
 assert.match(get('login-status').textContent,/로그인|계정|인증/);
 assert.ok(!get('login-status').textContent.includes(upstreamMessage));
 assert.deepEqual(sessionChanges.filter(Boolean),[]);
 get('email').value='member@example.invalid';
 get('password').value='fixture-password';
 await get('form').fire('submit');
 assert.equal(get('login').hidden,true);
 assert.deepEqual(sessionChanges.filter(Boolean),[member]);
});
