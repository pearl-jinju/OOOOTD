import assert from 'node:assert/strict';
import test from 'node:test';
import {connectAccount} from '../frontend/account.mjs';

test('Google sign-in remains reachable and returns to the explicit presentation control',async()=>{
 const overrides=['document','location'];
 const original=Object.fromEntries(overrides.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const origin='https://test.invalid';
 const user={id:'former-admin'};
 const loginCalls=[];
 const sessionChanges=[];
 async function visit(path,sessionUser=user){
  const auth={
   async getSession(){return {data:{user:sessionUser}}},
   signIn:{async social(options){loginCalls.push(options);return {}}},
  };
  const elements=new Map();
  globalThis.location=new URL(path,origin);
  globalThis.document={getElementById(id){
   if(!elements.has(id))elements.set(id,{
    setAttribute(){},
    addEventListener(type,listener){this[type]=listener},
   });
   return elements.get(id);
  }};
  connectAccount(auth,value=>sessionChanges.push(value));
  await new Promise(resolve=>setImmediate(resolve));
  return elements.get('account-login');
 }
 try{
  const controlLogin=await visit('/?presentation=control');
  assert.equal(controlLogin.hidden,false);
  assert.equal(controlLogin.disabled,false);
  await controlLogin.click();
  assert.deepEqual(loginCalls.at(-1),{provider:'google',callbackURL:origin+'/?presentation=control'});

  const regularLogin=await visit('/?demo=daily');
  assert.equal(regularLogin.hidden,true);
  const guestLogin=await visit('/?demo=daily',null);
  assert.equal(guestLogin.hidden,false);
  await guestLogin.click();
  assert.deepEqual(loginCalls.at(-1),{provider:'google',callbackURL:origin+'/'});
  assert.deepEqual(sessionChanges,[user,user,null]);
 }finally{
  for(const [key,descriptor] of Object.entries(original)){
   if(descriptor)Object.defineProperty(globalThis,key,descriptor);
   else delete globalThis[key];
  }
 }
});
