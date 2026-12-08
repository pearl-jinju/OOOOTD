import {strict as assert} from 'node:assert';
import {mkdir,readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {forecastSeoulDate} from '../shared/forecast-days.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root));
const [markup, productsFile] = await Promise.all([
 read('index.html'), read('tests/fixtures/style-catalog.json'),
]);
const products = JSON.parse(productsFile);
const origin = 'https://ooootd-demo.test';
const screenshotDir = new URL('.build/first-look-check/', root);
const capture = process.env.OOOOTD_CAPTURE_FIRST_LOOK === '1';
const errors = [];
const browser = await chromium.launch({channel:process.env.OOOOTD_TEST_BROWSER_CHANNEL, headless:true});

const mime = {'.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript',
 '.json':'application/json', '.webp':'image/webp', '.png':'image/png'};
const deferred = () => {
 let resolve;
 const promise = new Promise(done => {resolve=done;});
 return {promise, resolve};
};

async function setup({catalog,cloudBundle,weather,interpret,openPath='/',viewport={width:375,height:812}}) {
 const page=await browser.newPage({viewport,reducedMotion:'reduce'});
 const calls={catalog:0,weather:0,renderer:0,allowedWrites:[]};
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error'&&!message.text().includes('the server responded with a status of 503'))errors.push(message.text());
 });
 await page.route('**/*',async route=>{
  const request=route.request();
  const url=new URL(request.url());
  if(url.origin!==origin){
   if(url.pathname.endsWith('/html2canvas.min.js')){
    calls.renderer++;
    return route.fulfill({contentType:'text/javascript',body:'window.html2canvas=async()=>document.createElement("canvas");'});
   }
   if(request.resourceType()==='image'&&capture&&url.hostname==='image.msscdn.net'){
    try{
     const image=await route.fetch({timeout:3500,maxRetries:0});
     if(image.ok())return route.fulfill({response:image});
    }catch{}
   }
   return route.fulfill({status:200,contentType:mime[extname(url.pathname)]??'text/plain',body:''});
  }
  if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:markup});
  if(url.pathname==='/cloud-config.json')return route.fulfill({json:{apiUrl:origin}});
  if(url.pathname==='/catalog')return route.fulfill(await catalog(++calls.catalog));
  if(url.pathname==='/presentation/state')return route.fulfill({json:{active:false,index:0,revision:0}});
  if(url.pathname==='/weather'){
   calls.weather++;
   return route.fulfill(weather?await weather(url.searchParams):{json:{current_weather:{temperature:15,weathercode:0,windspeed:3}}});
  }
  if(url.pathname==='/chat/interpret'&&interpret)return route.fulfill(await interpret(request.postDataJSON()));
  if(url.pathname==='/session'){
   calls.allowedWrites.push('local device fixture');
   return route.fulfill({json:{userId:'guest-fixture',token:'guest-fixture-token'}});
  }
  if(url.pathname==='/closet')return route.fulfill({json:{items:[]}});
  if(url.pathname==='/profile')return route.fulfill({json:{sizes:{}}});
  if(url.pathname.startsWith('/assets/')&&!url.pathname.includes('..')){
   if(url.pathname==='/assets/cloud.js')await cloudBundle;
   const type=mime[extname(url.pathname)];
   if(type){
    try{return route.fulfill({contentType:type,body:await read(url.pathname.slice(1))});}
    catch{}
   }
  }
  return route.fulfill({status:204});
 });
 await page.goto(origin+openPath,{waitUntil:cloudBundle?'commit':'domcontentloaded'});
 return {page,calls};
}

async function screenshot(page, name){
 if(!capture)return;
 await mkdir(screenshotDir,{recursive:true});
 await page.evaluate(async()=>{
  await document.fonts.ready;
  const visibleImages=[...document.images].filter(img=>{
   const rect=img.getBoundingClientRect();
   return img.getAttribute('src')&&rect.width&&rect.height&&rect.bottom>0&&rect.top<window.innerHeight;
  });
  await Promise.race([Promise.allSettled(visibleImages.map(img=>img.decode())),new Promise(resolve=>setTimeout(resolve,4500))]);
 });
 await page.screenshot({path:fileURLToPath(new URL(name+'.png',screenshotDir))});
}
async function noOverflow(page){
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),page.viewportSize().width);
}

try{
 const gate=deferred();
 const {page,calls}=await setup({catalog:async count=>{
  if(count===1){
   await gate.promise;
   return {status:503,json:{error:'test_catalog_unavailable'}};
  }
  return {json:{items:products}};
 }});
 await page.locator('.first-look').waitFor();
 assert.equal(await page.locator('#account-guest').getAttribute('aria-pressed'),'false');
 await noOverflow(page);
 await screenshot(page,'start');
 const demo=page.getByRole('button',{name:'일상 코디 보기',exact:true});
 await demo.click();
 assert.equal(await demo.getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('#account-guest').getAttribute('aria-pressed'),'true');
 const status=page.locator('#first-look-status');
 await status.filter({hasText:'공개 상품을 불러오는 중'}).waitFor();
 assert.match(await page.locator('#lookbook-reason').textContent(),/추천의상을 불러오는 중/);
 await screenshot(page,'run');
 gate.resolve();
 const retry=page.locator('#first-look-retry');
 await retry.waitFor();
 assert.match(await status.textContent(),/상품을 불러오지 못했어요/);
 assert.match(await page.locator('#lookbook-reason').textContent(),/추천의상 연결/);
 await retry.click();
 await status.filter({hasText:'코디를 준비했어요'}).waitFor();
 assert.equal(await retry.isHidden(),true);
 assert.equal(calls.catalog,2);
 const title=page.locator('#lookbook-day-title');
 assert.equal(await title.textContent(),'예시 룩북');
 assert.equal(await title.evaluate(el=>document.activeElement===el),true);
 assert.match(await page.locator('#lookbook-demo-source').textContent(),/예시 날씨 18°C.*공개 상품/);
 assert.match(await page.locator('#lookbook-reason').textContent(),/추천의상/);
 assert.ok(await page.locator('#board-img-top').getAttribute('alt'));
 await noOverflow(page);
 await screenshot(page,'result');
 await page.getByRole('button',{name:'실제 날씨 보기'}).click();
 await page.waitForFunction(()=>document.getElementById('lookbook-demo').hidden);
 assert.equal(await demo.getAttribute('aria-pressed'),'false');
 assert.ok(calls.weather>0);
 await page.close();

 const cloudGate=deferred();
 const catalogStarted=deferred();
 const deep=await setup({
  openPath:'/?demo=daily',
  cloudBundle:cloudGate.promise,
  catalog:async()=>{catalogStarted.resolve();return {json:{items:products}};}
 });
 let catalogTimeout;
 try{
  await Promise.race([
   catalogStarted.promise,
   new Promise((_,reject)=>{catalogTimeout=setTimeout(()=>reject(Error('Catalog should start before the cloud bundle loads')),2500);})
  ]);
 }finally{
  clearTimeout(catalogTimeout);
  cloudGate.resolve();
 }
 assert.equal(deep.calls.catalog,1);
 await deep.page.locator('#first-look-status').filter({hasText:'코디를 준비했어요'}).waitFor();
 assert.equal(await deep.page.locator('#account-guest').getAttribute('aria-pressed'),'true');
 assert.match(await deep.page.locator('#lookbook-demo-source').textContent(),/예시 날씨 18°C.*공개 상품/);
 assert.equal(deep.calls.catalog,1);
 assert.equal(deep.calls.renderer,0);
 await deep.page.locator('.lookbook-options summary').click();
 const [downloaded]=await Promise.all([
  deep.page.waitForEvent('download',{timeout:10000}),
  deep.page.locator('[onclick="downloadOotdCard()"]').click({timeout:8000})
 ]);
 assert.match(downloaded.suggestedFilename(),/^OOOOTD-.*\.png$/);
 assert.equal(deep.calls.renderer,1);
 await deep.page.close();

 const weatherSourceGate=deferred();
 const weatherResponseGate=deferred();
 const weatherOpened=deferred();
 const initial=await setup({cloudBundle:weatherSourceGate.promise,catalog:async()=>({json:{items:[]}}),weather:async()=>{
  weatherOpened.resolve();
  await weatherResponseGate.promise;
  return {status:503,json:{error:'test_weather_unavailable'}};
 }});
 const forecast=initial.page.locator('#weather-condition');
 await forecast.waitFor();
 assert.match(await forecast.textContent(),/날씨 (확인|조회) 중/);
 assert.equal(initial.calls.weather,0);
 weatherSourceGate.resolve();
 await Promise.race([weatherOpened.promise,initial.page.waitForTimeout(8000).then(()=>{throw Error('Weather did not start');})]);
 assert.match(await forecast.textContent(),/날씨 조회 중/);
 weatherResponseGate.resolve();
 await forecast.filter({hasText:'날씨 조회 실패'}).waitFor();
 assert.equal(initial.calls.weather,1);
 await initial.page.close();

 const empty=await setup({catalog:async()=>({json:{items:[]}}),openPath:'/?demo=interview'});
 await empty.page.locator('#first-look-status').filter({hasText:'예시 조건에 맞는 조합을 찾지 못했어요'}).waitFor();
 assert.equal(await empty.page.locator('#first-look-retry').isHidden(),true);
 await noOverflow(empty.page);
 await empty.page.close();
 const times=Array.from({length:8},(_,offset)=>forecastSeoulDate(offset));
 const future=await setup({
  openPath:'/?demo=daily',catalog:async()=>({json:{items:products}}),
  interpret:async body=>{
   assert.equal(body.message,'7일뒤 대구 나들이');
   return {json:{intent:{action:'recommend',city:'Daegu',occasion:'shopping',dayOffset:7},reply:'대구 나들이 코디를 찾았어요.'}};
  },
  weather:async params=>{
   if(params.get('city')!=='Daegu')return {json:{current_weather:{temperature:30,weathercode:0}}};
   assert.equal(params.get('days'),'8');
   return {json:{current_weather:{temperature:30,weathercode:0},daily:{time:times,
    temperature_2m_min:[1,1,1,1,1,1,1,4],temperature_2m_max:[2,2,2,2,2,2,2,12],
    weather_code:[0,0,0,0,0,0,0,61],precipitation_probability_max:[0,0,0,0,0,0,0,95]}}};
  }
 });
 await future.page.locator('#first-look-status').filter({hasText:'코디를 준비했어요'}).waitFor();
 await future.page.locator('#outfit-chat-launcher').click();
 await future.page.locator('#outfit-chat-input').fill('7일뒤 대구 나들이');
 await future.page.locator('#outfit-chat-input').press('Enter');
 await future.page.locator('#weather-condition').filter({hasText:/대구.*비/}).waitFor();
 await future.page.locator('#outfit-chat-progress').waitFor({state:'hidden'});
 assert.equal(await future.page.locator('#forecast-day').inputValue(),'7');
 assert.equal(await future.page.locator('#city-select').inputValue(),'Daegu');
 assert.equal(await future.page.locator('#weather-temp').textContent(),'8°C');
 assert.match(await future.page.locator('#weather-tip').textContent(),new RegExp(times[7]));
 assert.match(await future.page.locator('#lookbook-day-title').textContent(),/7일 뒤/);
 assert.equal(await future.page.locator('#outfit-chat').evaluate(element=>element.open),true);
 await future.page.close();
 assert.deepEqual(errors,[]);
 console.log('PASS: real 375px markup, slow catalog, failure and retry, example/real weather, guest HTTPS deep link, seven-day Daegu forecast, empty result and no uncaught or unexpected console errors.');
}finally{
 await browser.close();
}
