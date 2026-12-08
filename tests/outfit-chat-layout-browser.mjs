import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {chromium} from 'playwright-core';

const root=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root));
const [markup,productFile]=await Promise.all([read('index.html'),read('tests/fixtures/style-catalog.json')]);
const products=JSON.parse(productFile);
const origin='https://chat-layout.test';
const contentTypes={'.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
const browser=await chromium.launch({channel:process.env.OOOOTD_TEST_BROWSER_CHANNEL,headless:true});
const errors=[];

async function openLookbook(viewport,replyToChat){
 const page=await browser.newPage({viewport,hasTouch:viewport.width<600,isMobile:viewport.width<600});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.fulfill({contentType:contentTypes[extname(url.pathname)]||'text/plain',body:''});
  switch(url.pathname){
   case '/':return route.fulfill({contentType:'text/html; charset=utf-8',body:markup});
   case '/cloud-config.json':return route.fulfill({json:{apiUrl:origin}});
   case '/catalog':return route.fulfill({json:{items:products}});
   case '/presentation/state':return route.fulfill({json:{active:false,revision:0,index:0}});
   case '/weather':return route.fulfill({json:{current_weather:{temperature:18,weathercode:0,windspeed:2}}});
   case '/session':return route.fulfill({json:{userId:'local-test-guest',token:'local-test-session'}});
   case '/closet':return route.fulfill({json:{items:[]}});
   case '/profile':return route.fulfill({json:{sizes:{}}});
   case '/chat/interpret':if(replyToChat)return route.fulfill(await replyToChat());break;
  }
  if(url.pathname.startsWith('/assets/')&&contentTypes[extname(url.pathname)]){
   try{return route.fulfill({contentType:contentTypes[extname(url.pathname)],body:await read(url.pathname.slice(1))});}catch{}
  }
  return route.fulfill({status:204});
 });
 await page.goto(origin+'/?demo=daily');
 await page.waitForFunction(()=>!document.getElementById('favorite-lookbook-items').disabled);
 return page;
}

async function assertPanelFits(page){
 const bounds=await page.locator('.outfit-chat-body').evaluate(el=>{
  const box=el.getBoundingClientRect(),v=window.visualViewport;
  return {left:box.left,top:box.top,right:box.right,bottom:box.bottom,vLeft:v.offsetLeft,vTop:v.offsetTop,vRight:v.offsetLeft+v.width,vBottom:v.offsetTop+v.height};
 });
 assert.ok(bounds.left>=bounds.vLeft&&bounds.top>=bounds.vTop&&bounds.right<=bounds.vRight&&bounds.bottom<=bounds.vBottom,
  'open chat fits the visual viewport '+JSON.stringify(bounds));
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),page.viewportSize().width);
}

try{
 const mobile=await openLookbook({width:375,height:667});
 const launcher=mobile.locator('#outfit-chat-launcher');
 await launcher.tap();
 await assertPanelFits(mobile);
 const close=mobile.getByRole('button',{name:'코디 채팅 닫기',exact:true});
 assert.ok(await close.isVisible());
 await mobile.waitForFunction(()=>document.activeElement?.id==='outfit-chat-close');
 await mobile.setViewportSize({width:375,height:330});
 await assertPanelFits(mobile);
 await close.tap();
 assert.equal(await mobile.locator('#outfit-chat').evaluate(el=>el.open),false);
 assert.equal(await launcher.evaluate(el=>el===document.activeElement),true);
 await mobile.close();

 const desktop=await openLookbook({width:1280,height:800});
 await desktop.locator('#lookbook-settings > summary').click();
 const favorite=desktop.locator('#favorite-lookbook-items');
 await favorite.evaluate(el=>window.scrollTo(0,window.scrollY+el.getBoundingClientRect().top-window.innerHeight+34));
 const pair=await desktop.locator('#outfit-chat-launcher').evaluate(el=>{
  const launcher=el.getBoundingClientRect();
  const favorite=document.getElementById('favorite-lookbook-items');
  const button=favorite.getBoundingClientRect();
  const intersects=launcher.left<button.right&&launcher.right>button.left&&launcher.top<button.bottom&&launcher.bottom>button.top;
  const center=document.elementFromPoint(button.left+button.width/2,Math.min(button.top+button.height/2,window.innerHeight-1));
  return {intersects,clickable:favorite.contains(center),chatPosition:getComputedStyle(el.closest('details')).position};
 });
 assert.equal(pair.intersects,false,'closed chat launcher does not cover the lookbook favorite at desktop size');
 assert.equal(pair.clickable,true,'the lookbook favorite receives clicks at desktop size');
 assert.notEqual(pair.chatPosition,'fixed');
 const desktopLauncher=desktop.locator('#outfit-chat-launcher');
 await desktopLauncher.focus();
 await desktopLauncher.press('Enter');
 await assertPanelFits(desktop);
 await desktop.keyboard.press('Escape');
 assert.equal(await desktop.locator('#outfit-chat').evaluate(el=>el.open),false);
 assert.equal(await desktopLauncher.evaluate(el=>el===document.activeElement),true);

 const success={json:{source:'gemini',intent:{action:'respond',reply:'테스트 답변입니다.'}}};
 const failure={status:503,json:{error:'테스트 연결 오류입니다.'}};
 const question='오늘 이 신발은 왜 골랐어요?';
 for(const scenario of [
  {name:'successful mobile reply',viewport:{width:375,height:667},response:success,answer:'테스트 답변입니다.'},
  {name:'desktop retry after failure',viewport:{width:1280,height:800},response:failure,answer:'테스트 연결 오류입니다.',retry:true},
  {name:'manual close while waiting',viewport:{width:375,height:667},response:success,answer:'테스트 답변입니다.',keepClosed:true},
 ]){
  const held=Promise.withResolvers();
  const page=await openLookbook(scenario.viewport,async()=>{await held.promise;return scenario.response;});
  try{
   await page.waitForFunction(()=>window.ooootdCloudReady===true);
   const panel=page.locator('#outfit-chat'),launch=page.locator('#outfit-chat-launcher');
   const progress=page.locator('#outfit-chat-progress'),input=page.locator('#outfit-chat-input');
   await launch.click();
   await input.fill(question);
   const sent=page.waitForRequest(request=>new URL(request.url()).pathname==='/chat/interpret');
   await page.locator('#outfit-chat-send').click();
   assert.equal((await sent).postDataJSON().message,question,scenario.name);
   await progress.waitFor({state:'visible'});
   assert.equal((await progress.textContent()).trim(),'대답하는 중…',scenario.name);
   assert.equal(await panel.evaluate(el=>el.open),true,scenario.name);
   assert.equal(await progress.evaluate(el=>el.parentElement.id),'outfit-chat-log',scenario.name);
   assert.equal(await progress.evaluate(el=>el.previousElementSibling.querySelector('p').textContent),question,scenario.name);
   assert.equal(await page.locator('#outfit-chat-send').isDisabled(),true,scenario.name);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),scenario.viewport.width,scenario.name);
   if(scenario.keepClosed){
    await page.locator('#outfit-chat-close').click();
    assert.equal(await panel.evaluate(el=>el.open),false,scenario.name);
   }
   held.resolve();
   await progress.waitFor({state:'hidden'});
   assert.equal(await panel.evaluate(el=>el.open),!scenario.keepClosed,scenario.name);
   const answer=page.locator('#outfit-chat-log').getByText(scenario.answer,{exact:true});
   await answer.waitFor({state:scenario.keepClosed?'attached':'visible'});
   if(!scenario.keepClosed)assert.equal(await page.locator('#outfit-chat-send').isEnabled(),true,scenario.name);
   if(scenario.retry)assert.equal(await input.inputValue(),question,'the failed request text is available to retry');
  }finally{
   held.resolve();
   await page.close();
  }
 }
 const aborted=await openLookbook({width:375,height:667});
 await aborted.waitForFunction(()=>window.ooootdCloudReady===true);
 await aborted.evaluate(()=>{
  window.ooootdChatRequest=()=>new Promise(resolve=>{
   window.finishLateChatFixture=()=>resolve({intent:{action:'respond',reply:'이미 취소된 답변입니다.'},source:'gemini'});
  });
 });
 await aborted.locator('#outfit-chat-launcher').click();
 await aborted.locator('#outfit-chat-input').fill(question);
 await aborted.locator('#outfit-chat-send').click();
 await aborted.locator('#outfit-chat-progress').waitFor({state:'visible'});
 await aborted.waitForFunction(()=>typeof window.finishLateChatFixture==='function');
 await aborted.evaluate(async()=>{
  window.dispatchEvent(new CustomEvent('ooootd-outfit-conditions-cleared',{detail:['budget']}));
  window.finishLateChatFixture();
  await Promise.resolve();
 });
 await aborted.locator('#outfit-chat-progress').waitFor({state:'hidden'});
 assert.equal(await aborted.locator('#outfit-chat').evaluate(el=>el.open),true,'an aborted reply leaves the open chat in place');
 assert.equal(await aborted.locator('#outfit-chat-log').getByText('이미 취소된 답변입니다.',{exact:true}).count(),0);
 await aborted.close();

 const dates=await openLookbook({width:1280,height:800});
 await dates.waitForFunction(()=>window.ooootdCloudReady===true);
 await dates.evaluate(()=>{
  window.appliedChatDates=[];
  const intents=[{dayOffset:7,city:'Daegu'},{day:'today'},{dayOffset:7}];
  window.ooootdChatRequest=async()=>({source:'gemini',intent:{action:'recommend',...intents.shift()}});
  window.ooootdOutfitChat.apply=async conditions=>{
   window.appliedChatDates.push(conditions);
   return {hasOutfit:true,reason:'날짜 조건 확인'};
  };
 });
 await dates.locator('#outfit-chat-launcher').click();
 for(const [index,prompt] of ['7일 뒤 대구 나들이','오늘로 바꿔줘','다시 7일 뒤로 바꿔줘'].entries()){
  await dates.locator('#outfit-chat-input').fill(prompt);
  await dates.locator('#outfit-chat-send').click();
  await dates.waitForFunction(count=>window.appliedChatDates.length===count,index+1);
  await dates.locator('#outfit-chat-progress').waitFor({state:'hidden'});
 }
 assert.deepEqual(await dates.evaluate(()=>window.appliedChatDates),[
  {dayOffset:7,city:'Daegu'},{day:'today',city:'Daegu'},{dayOffset:7,city:'Daegu'},
 ]);
 await dates.close();
 assert.deepEqual(errors,[]);
 console.log('Chat stays open at 375px and 1280px, with in-chat reply progress, retry and manual close.');
}finally{await browser.close();}
