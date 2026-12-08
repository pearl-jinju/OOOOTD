import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';

const root=new URL('../',import.meta.url);
const origin='https://dialogue-check.test';
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.png':'image/png'};
const ownAssets=new Set([
 '/assets/outfit-rules-layers.js','/assets/outfit-chat.js','/assets/outfit-chat.css',
 '/assets/chat-faq.js','/assets/favorite-approval.js','/assets/favorites.js','/assets/favorite-commands.js','/assets/chat-history.js'
]);
const browser=await chromium.launch({headless:true,channel:process.env.OOOOTD_TEST_BROWSER_CHANNEL});
const page=await browser.newPage({viewport:{width:1220,height:900},reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.route('**/*',async route=>{
 const {origin:host,pathname}=new URL(route.request().url());
 if(host!==origin||pathname!=='/'&&!ownAssets.has(pathname)&&!pathname.startsWith('/pbl/dialogue/'))return route.abort();
 const file=pathname.endsWith('/')?pathname+'index.html':pathname;
 const fileType=file.slice(file.lastIndexOf('.'));
 const body=await readFile(new URL('.'+file,root));
 await route.fulfill({contentType:types[fileType]+'; charset=utf-8',body});
});
const text=(selector,value)=>page.locator(selector).getByText(value,{exact:false}).first().waitFor();

try{
 await page.goto(origin+'/pbl/dialogue/');
 const questions=page.locator('#faq-question');
 await page.getByRole('button',{name:'질문 보내기'}).click();
 await questions.selectOption({label:'방금 물어본 메뉴는 어디 있어?'});
 await page.getByRole('button',{name:'질문 보내기'}).click();
 await page.reload();
 await text('#chat-record','방금 질문과 관련된 메뉴는 내 옷장예요.');
 await text('#usage-record','최근 질문 이어서 답변');
 await text('#api-metrics','HTTP 200');
 const capture=process.argv.includes('--capture');
 if(capture)await page.locator('#dialogue').screenshot({path:fileURLToPath(new URL('pbl/dialogue/faq-records.png',root))});
 const requests=page.locator('#favorite-request');
 const submit=page.getByRole('button',{name:'문장으로 요청'});
 await requests.selectOption({label:'수영복 코디 찜해 줘'});
 await submit.click();
 await text('#favorite-status','일치하는 연습용 코디가 없어요');
 await requests.selectOption({label:'출근 코디 찜해 줘'});
 await submit.click();
 await text('#favorite-description','2개예요');
 await page.getByRole('button',{name:'울산 출근 코디',exact:true}).click();
 await page.getByRole('button',{name:'취소',exact:true}).click();
 await text('#favorite-trace','누적 저장 0회');
 assert.equal(await page.locator('#favorite-count').textContent(),'0');
 await requests.selectOption({label:'울산 출근 코디 찜해 줘'});
 await submit.click();
 await page.getByRole('button',{name:'승인',exact:true}).click();
 assert.equal(await page.locator('#favorite-count').textContent(),'1');
 await submit.click();
 await page.getByRole('button',{name:'승인',exact:true}).click();
 await text('#favorite-status','이미 저장된 코디');
 await text('#favorite-trace','누적 저장 1회');
 if(capture)await page.locator('#favorite').screenshot({path:fileURLToPath(new URL('pbl/dialogue/favorite-approval.png',root))});
 await page.getByRole('button',{name:'찜 시연 초기화'}).click();
 await page.getByRole('button',{name:'코디 찜 버튼'}).click();
 await text('#favorite-trace','누적 저장 1회');
 assert.equal(await page.locator('#favorite-count').textContent(),'1');
 await page.getByRole('button',{name:'실습 대화 지우기'}).click();
 await page.reload();
 await text('#chat-record','저장된 질문이 없어요.');
 console.log('Teaching UI checked: chat reload/deletion, real API evidence, 0/1/2 candidate branching, approval/cancel/duplicate, button path.');

 await page.goto(origin+'/');
 const fixture=JSON.parse(await readFile(new URL('tests/fixtures/style-catalog.json',root),'utf8'));
 await page.evaluate(items=>{
  window.applyPublicCatalog(items);
  currentWeather={temp:15};
  selectGender('men');
  selectOccasion('daily',false);
  selectRecommendationMode('catalog');
  window.ooootdChatRequest=async()=>({intent:{action:'favorite',favoriteTarget:'lookbookItems'},source:'local'});
  const writes=[];
  window.favoriteTestWrites=writes;
  const original=Storage.prototype.setItem;
  Storage.prototype.setItem=function(key,value){
   if(key==='ooootd_favorites_v1')writes.push(JSON.parse(value).length);
   return original.call(this,key,value);
  };
 },fixture);
 await page.locator('#outfit-chat-launcher').click();
 const ask=async value=>{
  await page.locator('#outfit-chat-input').fill(value);
  await page.locator('#outfit-chat-send').click();
 };
 const buttons={save:page.getByRole('button',{name:'찜 저장 확인',exact:true}),cancel:page.getByRole('button',{name:'취소',exact:true})};
 await ask('옷 사진은 어떻게 등록해?');
 await text('#outfit-chat-log','사진을 골라주세요');
 await ask('지금 코디 찜해 줘');
 await buttons.save.last().waitFor();
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[]);
 await buttons.cancel.last().click();
 await text('#outfit-chat-log','찜 변경을 취소했어요');
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[]);
 await ask('지금 코디 찜해 줘');
 await buttons.save.last().click();
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[1]);
 await ask('지금 코디 찜해 줘');
 await ask('예');
 await text('#outfit-chat-log','이미 찜 목록에 있어요');
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[1]);

 await ask('지금 코디 찜 해제해 줘');
 await page.getByRole('button',{name:'찜 해제 확인',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[1,0]);
 await ask('지금 룩북 전체 찜해 줘');
 await page.evaluate(()=>selectOccasion('date',false));
 await buttons.save.last().click();
 await text('#outfit-chat-log','룩북이나 볼 수 있는 의상이 달라졌어요');
 assert.deepEqual(await page.evaluate(()=>window.favoriteTestWrites),[1,0]);

 await ask('화면의 아이템을 하나하나 저장할래');
 await buttons.save.last().click();
 assert.ok((await page.evaluate(()=>window.favoriteTestWrites)).at(-1)>0);

 await page.locator('#outfit-chat-reset').click();
 await page.evaluate(()=>{
  window.chatTrace={requests:[],applied:[]};
  const engine=window.ooootdOutfitChat;
  engine.result=()=>({
   hasOutfit:true,conditions:'내일 · 서울 · 데이트',weather:'18°C',
   items:[{category:'top',color:'navy',name:'시연용 상의'}],focusedCategories:['top'],
  });
  engine.apply=async(conditions,{action})=>{
   window.chatTrace.applied.push({action,conditions});
   if(action==='shop')return {products:[],productCount:0,shortage:[]};
   return {...engine.result(),reason:'요청 조건 확인 완료'};
  };
  const turns=[
   {action:'recommend',occasion:'date',day:'tomorrow',budget:75000},
   {action:'shop',category:'shoes',budget:42000},
   {action:'clarify',reply:'어느 품목을 조정할까요?'},
   {action:'recommend',tone:'neutral'},
  ];
  window.ooootdChatRequest=async(_,body)=>{
   window.chatTrace.requests.push(body);
   return {intent:turns.shift(),source:'local'};
  };
 });
 await ask('내일 나들이 차림 좀 봐줘');
 await text('#outfit-chat-log','요청 조건 확인 완료');
 await ask('신을 만한 것도 보고 싶네');
 await text('#outfit-chat-log','조건에 맞는 상품을 현재 카탈로그에서 찾지 못했어요.');
 await ask('느낌을 좀 바꾸고 싶어');
 await text('#outfit-chat-log','어느 품목을 조정할까요?');
 assert.equal(await page.locator('#outfit-chat-input').evaluate(el=>el===document.activeElement),true);
 await ask('전체 색감이요');
 await page.waitForFunction(()=>window.chatTrace.applied.length===3);
 const trace=await page.evaluate(()=>window.chatTrace);
 assert.deepEqual(trace.requests.at(-1).lookbookItems,[{category:'top',color:'navy'}]);
 assert.deepEqual(trace.requests.at(-1).focusedCategories,['top']);
 assert.deepEqual(trace.requests.at(-1).history.at(-1),{role:'assistant',text:'어느 품목을 조정할까요?'});
 assert.deepEqual(trace.applied[1],{action:'shop',conditions:{category:'shoes',budget:42000}});
 assert.deepEqual(trace.applied[2],{action:'recommend',conditions:{occasion:'date',day:'tomorrow',budget:75000,tone:'neutral'}});
 assert.deepEqual(errors,[]);
 console.log('Homepage UI checked: authored FAQ; direct chat save/cancel/repeat/removal; changed lookbook blocked; interpreted batch path approval; clarification and isolated chat intent.');
}finally{await browser.close()}
