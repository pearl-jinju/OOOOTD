import {connectOperations,memberApiHeaders} from '../assets/operations.js';
import {createAuthClient} from '@neon/auth';
import {connectAccount} from './account.mjs';
import {connectWeatherLocation} from './weather-location.mjs';
import {connectWeatherPreferences,createWeatherPreferenceRequest} from './weather-preferences.mjs';
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {requestForecast} from '../shared/weather-provider.mjs';
import {connectPresentation} from './presentation-control.mjs';
import {createPresentationTransport} from '../assets/presentation-state.js';
import {connectClosetPhoto} from './closet-photo.mjs';
import {interpretChatLocally} from '../backend/chat.mjs';
const startup=await window.ooootdCatalogStartup;
delete window.ooootdCatalogStartup;
const config=startup?.config??await (await fetch('/cloud-config.json')).json();
let initialCatalogRequest=startup?.catalog;

const $=id=>document.getElementById(id);
const attemptedExpansion=new Set();
const options=OOOOTD_RULES.OCCASIONS;
$('upload-occasion').replaceChildren(...options.map(o=>Object.assign(document.createElement('option'),{value:o.id,textContent:o.name})));
window.cloudEnsureCatalog=async occasion=>{
 if(!session||attemptedExpansion.has(occasion))return;
 attemptedExpansion.add(occasion);
 const status=$('catalog-expansion-status');status.hidden=false;
 status.textContent='이 종류에 맞는 상품이 부족해 추가 의상을 수집하고 있어요.';
 try{
  const result=await api('/catalog/expand',{method:'POST',body:{occasion}});
  await loadCatalog();
  status.textContent=result.throttled?'추가 수집이 진행 중이거나 최근에 완료됐어요. 현재 DB에서 추천합니다.':'종류에 맞는 상품을 추가했어요.';
 }catch(e){status.textContent='추가 상품 수집을 완료하지 못했어요. 현재 확인된 의상으로 추천합니다.'}
};

const SESSION_KEY='ooootd_private_session_v1';
let session=null,epoch=0;
const say=(message,error=false)=>{$('cloud-message').textContent=message;$('cloud-message').style.color=error?'#b91c1c':'#475569'};
async function api(path,{method='GET',body,signal}={}){
 const generation=epoch;
 if(!session?.token)throw Error('개인 옷장에 연결 중입니다.');
 const extraHeaders=await memberApiHeaders(auth);
 if(generation!==epoch)throw Error('사용자가 변경되어 요청을 취소했습니다.');
 const response=await fetch(config.apiUrl+path,{method,signal,headers:{...extraHeaders,Authorization:'Bearer '+session.token,...(body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(error=>{
  if(response.ok)throw error;
  return null;
 });
 if(generation!==epoch)throw Error('사용자가 변경되어 요청을 취소했습니다.');
 if(!response.ok)throw Object.assign(Error(data?.error||'요청에 실패했습니다.'),{status:response.status,code:data?.code});
 return data;
}
const auth=config.authUrl ? createAuthClient(config.authUrl) : null;
window.ooootdChatRequest=async (path,body,signal)=>{
 if(path!=='/chat/interpret')return api(path,{method:'POST',body,signal});
 signal?.throwIfAborted();
 const generation=epoch;
 if(session?.token){
  const deadline=AbortSignal.timeout(16000);
  const requestSignal=signal&&typeof AbortSignal.any==='function'?AbortSignal.any([signal,deadline]):signal??deadline;
  try{return await api(path,{method:'POST',body,signal:requestSignal});}
  catch(error){
   signal?.throwIfAborted();
   const quota=error.status===402&&error.code==='functions_free_tier_allowance_exhausted';
   const unavailable=error instanceof TypeError||error.name==='TimeoutError'||error.status===408||error.status>=500;
   if(generation!==epoch||(!quota&&!unavailable))throw error;
  }
 }
 return interpretChatLocally(body);
};
window.cloudFetchWeather=async (city, days=2)=>{
 const query=new URLSearchParams({city});
 if(days!==2)query.set('days',String(days));
 const request=url=>fetch(url+'?'+query,{signal:AbortSignal.timeout(12000)});
 let response;
 try{
  response=await request(config.apiUrl+'/weather');
 }catch(error){
  if(!(error instanceof TypeError||error?.name==='TimeoutError'))throw error;
 }
 if(!response||response.status===402||response.status===408||response.status>=500){
  return requestForecast(city,fetch,days);
 }
 if(!response.ok)throw Error('날씨 조회에 실패했습니다.');
 return response.json();
};
window.setWeatherCities(WEATHER_CITIES);
window.dispatchEvent(new Event('ooootd-weather-source-ready'));
const citySelect = $('city-select'), daySelect = $('forecast-day');
const weatherSettingsStatus = document.createElement('span');
weatherSettingsStatus.className = 'weather-location-status';
weatherSettingsStatus.setAttribute('role','status');
weatherSettingsStatus.hidden = true;
$('weather-location-status').after(weatherSettingsStatus);
const weatherPreferences = auth ? connectWeatherPreferences({
 city:citySelect,day:daySelect,
 request:createWeatherPreferenceRequest(auth,config.apiUrl),
 apply({city,day}) {
  if (city) {
   window.cancelAutomaticLocation?.();
   if (citySelect.value !== city) {
    citySelect.value = city;
    window.changeCity(city,{keepDemo:true});
   }
  }
  if (day && ['today','tomorrow'].includes(daySelect.value) && daySelect.value !== day) {
   daySelect.value = day;
   window.changeForecastDay(day,{keepDemo:true});
  }
 },
 showStatus(message) {
  weatherSettingsStatus.textContent = message;
  weatherSettingsStatus.hidden = !message;
 },
}) : null;
window.cancelAutomaticLocation=connectWeatherLocation({
 select:citySelect,button:$('weather-use-location'),status:$('weather-location-status'),
 onCity(city,{explicit}) {
  window.changeCity(city,{keepDemo:!explicit});
  if (explicit) weatherPreferences?.saveCity(city);
  else weatherPreferences?.rememberGuestCity(city);
 },
});
const presentationRequest=createPresentationTransport(config);
const presentation=connectPresentation(presentationRequest);
const refreshOperations=auth ? connectOperations(auth,config.apiUrl,presentation,presentationRequest) : null;
connectAccount(auth,user=>{
 window.ooootdChatAccount=user?.id??null;
 window.ooootdSetChatAccount?.();
 void weatherPreferences?.setAccount(user);
 window.fetchLiveWeather();
 refreshOperations?.();
});
async function loadCloset(){
 const gen=epoch,data=await api('/closet');
 if(gen===epoch)window.applyCloudCloset(data.items,session.userId);
}
async function loadProfile(){
 const gen=epoch,data=await api('/profile');
 if(gen!==epoch)return;
 $('size-form').reset();
 for(const [key,value]of Object.entries(data.sizes||{})){const field=$('size-'+key);if(field)field.value=value}
}
async function newSession(claim=null){
 epoch++;session=null;$('closet-new-look').hidden=true;window.applyCloudCloset([],null);$('size-form').reset();
 const response=await fetch(config.apiUrl+'/session',{method:'POST',...(claim?{headers:{'Content-Type':'application/json'},body:JSON.stringify({claim})}:{})});
 if(!response.ok)throw Error('개인 옷장 생성에 실패했습니다.');
 session=await response.json();
 try{localStorage.setItem(SESSION_KEY,JSON.stringify(session))}catch{say('브라우저 저장을 허용해야 다음 방문에도 같은 옷장을 볼 수 있어요.',true)}
}
async function connect(){
 const fragment=new URLSearchParams(window.location.hash.slice(1));
 const claim=fragment.get('closet');
 if(claim){
  history.replaceState(null,'',window.location.pathname+window.location.search);
  await newSession(claim);
 }else{try{session=JSON.parse(localStorage.getItem(SESSION_KEY))}catch{}}
 if(!session?.token)await newSession();
 try{await loadCloset()}catch(e){if(e.status!==401)throw e;await newSession();await loadCloset()}
 await loadProfile();
 $('auth-user').textContent='이 브라우저의 개인 옷장 · 다른 사용자와 분리되어 있어요.';
 $('member-panel').hidden=false;
 say('내 옷만으로 코디를 추천합니다.');
}
$('new-user').onclick=async()=>{
 if(!confirm('새 사용자로 전환하면 현재 브라우저에서는 새 빈 옷장을 사용합니다. 계속할까요?'))return;
 try{photoForm.reset();await newSession();await loadCloset();await loadProfile();say('새 사용자의 빈 옷장으로 전환했어요.')}
 catch(e){say(e.message,true)}
};
const photoForm=$('upload-form');
connectClosetPhoto({
 async save(body){
  body.set('gender',currentGender);
  return api('/closet',{method:'POST',body});
 },
 onSaved(saved){
  const generation=epoch;
  const view=$('closet-new-look');
  view.hidden=true;
  say('내 옷에 등록했어요.');
  void loadCloset().then(()=>{
   if(generation!==epoch)return;
   view.hidden=!Number.isSafeInteger(saved.id);
   view.onclick=()=>{
    if(!window.showNewClosetLook(saved.id))say('현재 날씨·용도로는 이 옷을 포함한 조합을 만들기 어려워요. 코디 용도를 바꿔 보세요.',true);
   };
  }).catch(()=>{
   if(generation===epoch)say('등록을 완료했어요. 목록은 화면을 다시 열면 확인할 수 있어요.');
  });
 },
});
$('size-form').onsubmit=async e=>{
 e.preventDefault();$('size-save').disabled=true;
 try{await api('/profile',{method:'PUT',body:Object.fromEntries(new FormData(e.target))});say('신체 사이즈를 나만 볼 수 있도록 저장했어요.')}
 catch(e){say(e.message,true)}finally{$('size-save').disabled=false}
};
window.cloudPriceCheck=async items=>api('/prices',{method:'POST',body:{ids:items.map(item=>item.id)}});
window.cloudDeleteCloth=async id=>{
 try{await api('/closet/'+id,{method:'DELETE'});await loadCloset();say('내 옷장에서 삭제했어요.')}
 catch(e){say(e.message,true)}
};
let pendingCatalog;
function loadCatalog(){
 if(pendingCatalog)return pendingCatalog;
 window.setPublicCatalogState('loading');
 pendingCatalog=(async()=>{
  try{
   const request=initialCatalogRequest??fetch(config.apiUrl+'/catalog',{signal:AbortSignal.timeout(20000)});
   initialCatalogRequest=undefined;
   const primary=await request.catch(()=>null);
   const useSnapshot=!primary||primary.status===402||primary.status===408||primary.status>=500;
   const response=useSnapshot
    ? await fetch('/catalog-fallback.json',{signal:AbortSignal.timeout(8000)})
    : primary;
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!Array.isArray(data?.items)||useSnapshot&&!data.items.length)throw Error();
   window.applyPublicCatalog(data.items);
   const date=Date.parse(data.lastRun?.created_at);
   if(useSnapshot){
    const label='임시 공개 상품 '+data.items.length.toLocaleString('ko-KR')+'개';
    const snapshotTime=Number.isFinite(date)?new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' 수집 기준':'';
    $('catalog-updated').textContent=label;
    $('catalog-freshness').textContent=[label,snapshotTime,'가격과 재고는 판매처에서 확인해 주세요.'].filter(Boolean).join(' · ');
   }else{
    const message=Number.isFinite(date)?'마지막 정상 갱신 '+new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'마지막 갱신 시각 미확인';
    $('catalog-updated').textContent=message;
    const schedule=config.catalogSchedule;
    $('catalog-freshness').textContent=[message,schedule?.label,schedule?.checkedOn&&'운영 설정 '+schedule.checkedOn+' 확인'].filter(Boolean).join(' · ');
   }
  }catch{
   window.setPublicCatalogState('error');
  }finally{pendingCatalog=undefined;}
 })();
 return pendingCatalog;
}
window.cloudReloadCatalog=loadCatalog;
$('catalog-retry').onclick=loadCatalog;
const schedule=config.catalogSchedule;
if(schedule?.label)$('catalog-freshness').textContent=[schedule.label,schedule.checkedOn&&'운영 설정 '+schedule.checkedOn+' 확인'].filter(Boolean).join(' · ');
window.addEventListener('focus',()=>{if(session)loadCloset().catch(()=>{})});
const catalogLoad=loadCatalog();
try{await connect()}catch(e){window.applyCloudCloset([],null);say(e.message,true)}
await catalogLoad;
window.ooootdCloudReady=true;
