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

async function openLookbook(viewport){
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
 assert.deepEqual(errors,[]);
 console.log('Chat layout passed at 375px and 1280px with touch, close, Escape and an uncovered lookbook favorite.');
}finally{await browser.close();}
