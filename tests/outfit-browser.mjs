import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {OCCASIONS, appropriate, genderCompatible, outerwearPolicy, suitableWeatherItem} from '../shared/outfits.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const [html, fixture] = await Promise.all([
 read('index.html'), read('tests/fixtures/style-catalog.json').then(JSON.parse),
]);
const allowedAssets = new Set([
 'outfit-rules-layers.js','admin.css','operations.js','member-admin.js','automation-report.js',
 'site-launch.js','weather-verification.js','course-operations.js',
]);
const origin = 'https://outfit-check.test';
const channel = process.env.OOOOTD_TEST_BROWSER_CHANNEL;
const browser = await chromium.launch({headless:true, channel});
const categories = ['outer','top','bottom','shoes'];
const core = ['top','bottom','shoes'];
const errors = [];
const memberId = '11111111-1111-1111-1111-111111111111';
const observedFilters = [];
const verificationRuns = [];
const courseActions=[];
const reportRun={id:'12',kind:'catalog_daily_report',status:'success',time:'2026-12-08T00:00:00Z',succeeded:2};
const courseData={runs:[reportRun],lastReport:reportRun,records:[],reviews:[],memos:[],cards:[],heartbeat:null};

try {
 const page = await browser.newPage({viewport:{width:1280,height:900}});
 page.on('pageerror', error => errors.push(error.message));
 await page.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (url.origin !== origin) return route.abort();
  if (url.pathname === '/') return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  const asset=url.pathname.slice('/assets/'.length);
  if (url.pathname.startsWith('/assets/') && allowedAssets.has(asset)) {
   const contentType=asset.endsWith('.css') ? 'text/css' : 'text/javascript';
   return route.fulfill({contentType:contentType+'; charset=utf-8',body:await read('assets/'+asset)});
  }
  if (url.pathname === '/cloud-config.json') return route.fulfill({json:{apiUrl:origin}});
  if (['/site/activity','/member/activity'].includes(url.pathname)) {
   return route.fulfill({json:{admin:true,canManageRoles:true}});
  }
  if (url.pathname === '/weather/verification') {
   const runId=url.searchParams.get('run');
   verificationRuns.push(runId);
   return route.fulfill({json:{audit:{
    runId,time:'2026-11-20T00:00:00Z',accountAlias:'admin',
    action:'weather_provider_verification',decision:'allowed',providerCalls:1,
   }}});
  }
  if (url.pathname === '/admin/course-operations') {
   if(route.request().method()==='POST'){
    const command=route.request().postDataJSON();
    courseActions.push(command.action);
    if(command.action==='review')courseData.reviews.push({run_id:'12',proposed:command.proposed,actual:2,verified:command.proposed===2,reviewed_at:reportRun.time});
    if(command.action==='memo')courseData.memos.push({run_id:'12',fact:command.fact,unknown:command.unknown,next_check:command.nextCheck,saved_at:reportRun.time});
    if(command.action==='scan')courseData.cards.push({card_key:'failed:11',run_id:'11',category:'failed_run',opened_at:reportRun.time});
    if(command.action==='close')Object.assign(courseData.cards[0],{resolution:command.resolution,closed_at:reportRun.time});
    return route.fulfill({json:{}});
   }
   return route.fulfill({json:courseData});
  }
  if (url.pathname === '/admin/operations') {
   observedFilters.push(url.searchParams.get('member'));
   return route.fulfill({json:{
    traffic:[{requests:15,method:'GET',route:'/weather'}],runs:[],catalog:[{category:'outer',products:4}],
    canManageRoles:true,
    members:[{id:memberId,name:'테스트 회원',member:'te***@example.invalid'}],
    memberLogins:[],visits:[],searches:[],
    closetActivity:[{member:'te***@example.invalid',action:'added',category:'outer',garment_name:'검증용 코트',created_at:'2026-11-20T00:00:00Z'}],
   }});
  }
  // The browser exercises the site's own recommendation code against a fixed catalog and weather.
  return route.abort();
 });
 await page.goto(origin);
 await page.locator('#account-guest').click();
 await page.evaluate(items => window.applyPublicCatalog(items), fixture);

 const verify = async ({occasion, gender, temp}) => {
  const weather = {temp};
  const policy = outerwearPolicy(weather, occasion);
  const label = [gender, occasion, temp].join('/');
  const cards = await page.evaluate(({occasion,gender,temp,categories}) => {
   currentWeather = {temp};
   selectGender(gender);
   selectOccasion(occasion, false);
   selectRecommendationMode('catalog');
   return categories.flatMap(category => {
    const card = document.getElementById('lookbook-' + category);
    return card.hidden ? [] : [{category, name:card.querySelector('img').alt}];
   });
  }, {occasion,gender,temp,categories});
  assert.deepEqual(cards.map(card => card.category).filter(category => category !== 'outer'), core, label);
  if (policy === 'required') assert(cards.some(card => card.category === 'outer'), label + ' requires outerwear');
  if (policy === 'omit') assert(!cards.some(card => card.category === 'outer'), label + ' must omit outerwear');
  for (const card of cards) {
   assert(fixture.some(item => item.category === card.category && item.name === card.name &&
    appropriate(item, occasion, gender) && genderCompatible(item, gender) && suitableWeatherItem(item, weather)),
   label + ' displayed an unsuitable garment: ' + card.name);
  }
 };

 for (const gender of ['men','women']) {
  for (const {id:occasion} of OCCASIONS) await verify({occasion,gender,temp:15});
  await verify({occasion:'daily',gender,temp:31});
  await verify({occasion:'daily',gender,temp:4});
 }
 await page.evaluate(() => {
  currentWeather = {temp:15};
  selectGender('men');
  selectOccasion('daily',false);
  selectRecommendationMode('catalog');
 });
 const currentTop = () => page.locator('#board-img-top').getAttribute('alt');
 const originalTop = await currentTop();
 const before = await page.evaluate(() => rankedCombos[currentRankIndex].items.map(item=>item.id));
 const pin = page.locator('#outfit-pin-top');
 await pin.click();
 assert.equal(await pin.getAttribute('aria-pressed'),'true');
 assert.equal(await currentTop(),originalTop);
 await page.locator('#next-combo-btn').click();
 assert.equal(await currentTop(),originalTop);
 const after = await page.evaluate(() => rankedCombos[currentRankIndex].items.map(item=>item.id));
 assert.notDeepEqual(after,before);
 await pin.click();
 assert.equal(await pin.getAttribute('aria-pressed'),'false');

 await page.evaluate(() => {
  const make = (id,category,name,color) => ({id,category,name,color,season:'mild',gender:'men',occasion:'interview'});
  window.applyPublicCatalog([
   make(101,'outer','클래식 울 블레이저','navy'),
   make(102,'top','긴팔 스판 언더셔츠 BOK-352 (검정)','black'),
   make(103,'bottom','울 슬랙스','navy'),
   make(104,'shoes','클래식 가죽 옥스포드 구두','black'),
  ]);
  selectOccasion('daily',false);
  selectRecommendationMode('catalog');
 });
 await pin.click();
 await page.evaluate(() => selectOccasion('interview',false));
 assert(await page.locator('#lookbook-top').isHidden());
 assert.match(await page.locator('#outfit-pin-status').textContent(),/고정 해제/);
 await page.evaluate(() => {
  window.applyPublicCatalog([...CATALOG_ITEMS,{
   id:105,category:'top',name:'솔리드 긴소매 드레스 셔츠',color:'white',season:'mild',gender:'men',occasion:'interview',
  }]);
 });
 assert.equal(await currentTop(),'솔리드 긴소매 드레스 셔츠');
 await page.evaluate(async () => {
  const products=[
   [201,'top','순면 민소매 러닝(메리야스)'],[202,'top','러닝 싱글렛'],
   [203,'top','기능성 러닝 긴소매 티셔츠'],[204,'top','속건 러닝 반팔 티셔츠'],
   [205,'outer','경량 바람막이 러닝 재킷'],[206,'outer','경량 방수 러닝 재킷'],
   [207,'bottom','트레이닝 레깅스'],[208,'bottom','러닝 쇼츠'],
   [209,'shoes','데일리 러닝화'],[210,'shoes','고어텍스 러닝화'],
  ].map(([id,category,name])=>({id,category,name,gender:'men',color:'black',season:'mild',occasion:'running'}));
  window.applyPublicCatalog(products);
  selectOccasion('running',false);
  window.cloudFetchWeather=async()=>({
   current_weather:{weathercode:0,temperature:25,windspeed:4},
   daily:{time:['2026-12-08','2026-12-09'],temperature_2m_min:[9,8],temperature_2m_max:[24,12],
    weather_code:[0,3],precipitation_probability_max:[0,70]},
  });
  await fetchLiveWeather();
  const singlet=CATALOG_ITEMS.find(item=>item.id===202);
  if(!rankedCombos.some(combo=>combo.items.some(item=>item.id===202)))throw Error('dry warm singlet missing');
  if(rankedCombos.some(combo=>combo.items.some(item=>item.id===201)))throw Error('base layer in dry ranks');
  pinnedGarments.set('top',singlet);
  chatConditions={mode:'catalog'};
  forecastDay='tomorrow';
  await fetchLiveWeather();
 });
 assert.equal(await currentTop(),'기능성 러닝 긴소매 티셔츠');
 assert.equal(await page.locator('#board-img-outer').getAttribute('alt'),'경량 방수 러닝 재킷');
 assert.equal(await page.locator('#board-img-shoes').getAttribute('alt'),'고어텍스 러닝화');
 assert.match(await page.locator('#lookbook-reason').textContent(),/비 대비 러닝.*접지 정보 없음/);
 assert.match(await page.locator('#outfit-pin-status').textContent(),/고정 해제.*싱글렛/);
 await page.evaluate(async () => {
  forecastDay='today';
  window.cloudFetchWeather=async()=>({current_weather:{weathercode:95,temperature:14,windspeed:10}});
  await fetchLiveWeather();
 });
 assert.match(await page.locator('#lookbook-reason').textContent(),/실내 운동/);
 assert(await page.locator('#lookbook-top').isHidden());

 await page.evaluate(async () => {
  const {connectOperations} = await import('/assets/operations.js');
  const auth = {getSession:async()=>({data:{user:{},session:{token:'mock.session.token'}}})};
  document.getElementById('account-content').hidden = false;
  await connectOperations(auth,location.origin)();
 });
 await page.getByRole('button',{name:'관리자 기능'}).click();
 const dialog = page.getByRole('dialog',{name:'관리 콘솔'});
 await dialog.locator('#operations-metric-requests').waitFor({state:'visible'});
 assert.equal(await dialog.locator('#operations-metric-requests').textContent(),'15');
 assert(await dialog.locator('#operations-member-select').isHidden());
 await dialog.getByRole('button',{name:'실제 제공자 확인'}).click();
 await dialog.getByText(/허용 · 호출 1회/).waitFor({state:'visible'});
 assert.equal(verificationRuns.length,1);
 assert.match(verificationRuns[0],/^[0-9a-f-]{36}$/);
 assert.match(await dialog.getByText(/허용 · 호출 1회/).textContent(),new RegExp(verificationRuns[0]));
 await dialog.getByRole('button',{name:'옷장 변경'}).click();
 await dialog.locator('#operations-member-select').selectOption(memberId);
 await dialog.getByText('검증용 코트',{exact:true}).waitFor({state:'visible'});
 assert.equal(observedFilters.at(-1),memberId);
 await dialog.getByRole('button',{name:'상품 검색'}).click();
 assert(await dialog.locator('[data-operations-view="closet"]').isHidden());
 assert.equal(await dialog.locator('#operations-member-select').inputValue(),memberId);
 await page.setViewportSize({width:390,height:844});
 await dialog.getByRole('button',{name:'운영 점검',exact:true}).click();
 const course=page.locator('#course-dialog');
 await course.getByText(/성공 건수 2/).waitFor({state:'visible'});
 await course.locator('#course-review-input').fill('7');
 await course.getByRole('button',{name:'원본과 비교'}).click();
 await course.getByText(/초안 7 \/ 원본 2/).waitFor({state:'visible'});
 await course.locator('#course-unknown').fill('기록이 늦게 도착한 이유');
 await course.locator('#course-next').fill('다음 수집 점검');
 await course.getByRole('button',{name:'메모 승인 및 저장'}).click();
 await course.getByText('근거 실행 아래 조사 메모를 저장했어요.').waitFor({state:'visible'});
 await course.getByRole('button',{name:'지금 점검'}).click();
 await course.getByText('실행 실패 #11').waitFor({state:'visible'});
 await course.getByRole('textbox',{name:'조치',exact:true}).fill('다음 수집 정상 확인');
 await course.getByRole('button',{name:'카드 닫기'}).click();
 await course.getByText(/다음 수집 정상 확인/).waitFor({state:'visible'});
 assert.deepEqual(courseActions,['review','memo','scan','close']);
 await course.getByRole('button',{name:'닫기',exact:true}).click();
 await dialog.getByRole('button',{name:'사이트로 돌아가기'}).click();
 assert(await dialog.isHidden());
 assert.deepEqual(errors,[]);
 console.log('PASS: 40 outfit scenarios, rainy-running forecast and wet-weather ranks, garment pinning, interview base layers, admin views, weather verification receipt and report/memo/alert actions.');
} finally {
 await browser.close();
}
