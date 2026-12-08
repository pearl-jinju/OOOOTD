import {connectOperations,memberApiHeaders} from '../assets/operations.js';
import {createAuthClient} from '@neon/auth';
import {connectAccount} from './account.mjs';
import {connectWeatherLocation} from './weather-location.mjs';
import {connectWeatherPreferences,createWeatherPreferenceRequest} from './weather-preferences.mjs';
import {WEATHER_CITIES} from '../shared/weather-cities.mjs';
import {connectPresentation} from './presentation-control.mjs';
import {analyzeGarmentPhoto} from './photo-analysis.mjs';
const config=await (await fetch('/cloud-config.json')).json();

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
 const data=await response.json();
 if(generation!==epoch)throw Error('사용자가 변경되어 요청을 취소했습니다.');
 if(!response.ok)throw Object.assign(Error(data.error||'요청에 실패했습니다.'),{status:response.status});
 return data;
}
const auth=config.authUrl ? createAuthClient(config.authUrl) : null;
window.ooootdChatRequest=(path,body,signal)=>api(path,{method:'POST',body,signal});
window.cloudFetchWeather=async city=>{
 const response=await fetch(config.apiUrl+'/weather?city='+encodeURIComponent(city),{
  signal:AbortSignal.timeout(12000),
 });
 if(!response.ok)throw Error('날씨 조회에 실패했습니다.');
 return response.json();
};
window.setWeatherCities(WEATHER_CITIES);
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
    window.changeCity(city);
   }
  }
  if (day && daySelect.value !== day) {
   daySelect.value = day;
   window.changeForecastDay(day);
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
  window.changeCity(city);
  if (explicit) weatherPreferences?.saveCity(city);
  else weatherPreferences?.rememberGuestCity(city);
 },
});
const presentation=connectPresentation(config.apiUrl);
const refreshOperations=auth ? connectOperations(auth,config.apiUrl,presentation) : null;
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
 try{await newSession();photoForm.reset();await loadCloset();await loadProfile();say('새 사용자의 빈 옷장으로 전환했어요.')}
 catch(e){say(e.message,true)}
};
const cameraInput=$('capture-image'),galleryInput=$('upload-image');
const photoForm=$('upload-form');
const photoStatus=$('selected-photo');
const photoLimit=5*1024*1024;

const analysisDetails=$('photo-details'),analysisSummary=$('photo-analysis');
let photoRevision=0,photoJob=null,suggestedName='';
const quickColor=$('photo-color-quick');
const photoFields=['category','color','season','occasion'];
const photoLabels={category:'분류',color:'색상',season:'계절',occasion:'용도'};
function showPhotoSummary(review=[]){
 const values=photoFields.map(key=>$('upload-'+key).selectedOptions[0]?.textContent).filter(Boolean);
 analysisSummary.textContent=values.join(' · ')+(review.length?' / 확인할 항목: '+review.map(key=>photoLabels[key]).join(', '):'');
}
let reviewFields=[];
photoFields.forEach(key=>$('upload-'+key).addEventListener('change',()=>{
 reviewFields=reviewFields.filter(field=>field!==key);
 showPhotoSummary(reviewFields);
}));
quickColor.onclick=()=>{
 analysisDetails.open=true;
 $('upload-color').focus();
};
$('take-photo').onclick=()=>cameraInput.click();
$('choose-photo').onclick=()=>galleryInput.click();
for(const [input,other] of [[cameraInput,galleryInput],[galleryInput,cameraInput]]){
 input.addEventListener('change',()=>{
  if(!input.files.length)return;
  other.value='';
  photoStatus.textContent=input.files[0].name;
  analyzeSelection();
 });
}
photoForm.addEventListener('reset',()=>{
 photoRevision++;photoJob=null;suggestedName='';
 photoStatus.textContent='사진을 찍거나 선택해 주세요.';
 quickColor.hidden=true;reviewFields=[];
 analysisSummary.textContent='';analysisDetails.open=false;analysisDetails.hidden=true;
 $('upload-submit').disabled=false;
});
function analyzeSelection(){
 const revision=++photoRevision,generation=epoch;
 const current=()=>revision===photoRevision&&generation===epoch;
 $('upload-submit').disabled=true;
 analysisDetails.hidden=true;analysisDetails.open=false;quickColor.hidden=true;reviewFields=[];
 for(const key of ['category','color','season','occasion'])$('upload-'+key).selectedIndex=0;
 analysisSummary.textContent='사진 속 옷을 분석 중이에요. 처음에는 분석 모델을 불러오는 데 시간이 걸릴 수 있어요.';
 photoJob=(async()=>{
  const file=await uploadPhoto();
  if(!current())return null;
  let modelUnavailable=false;
  const result=await analyzeGarmentPhoto(file).catch(()=>{modelUnavailable=true;return null;});
  if(!current())return null;
  if(result){
   const name=$('upload-name');
   if(!name.value.trim()||name.value===suggestedName)name.value=result.name;
   suggestedName=result.name;
   for(const key of ['category','color','season','occasion'])$('upload-'+key).value=result[key];
   reviewFields=result.reviewFields||[];
   showPhotoSummary(reviewFields);
   analysisDetails.hidden=false;
   analysisDetails.open=reviewFields.length>0;
   quickColor.hidden=false;
  }else{
   analysisSummary.textContent=modelUnavailable?"사진 분석 모델을 불러오지 못했어요. 다시 찍거나 자동 분류 항목을 직접 확인해 주세요.":'옷을 확실히 구분하기 어려워요. 옷 한 벌이 화면 가운데 오도록 다시 찍거나 분류를 확인해 주세요.';
   analysisDetails.hidden=false;analysisDetails.open=true;quickColor.hidden=false;
  }
  return file;
 })().catch(error=>{
  if(current())analysisSummary.textContent=error.message;
  return null;
 }).finally(()=>{if(current())$('upload-submit').disabled=false;});
}
async function uploadPhoto(){
 const file=cameraInput.files[0]||galleryInput.files[0];
 if(!file)throw Error('사진을 먼저 찍거나 선택해주세요.');
 if(['image/jpeg','image/png','image/webp'].includes(file.type)&&file.size<=photoLimit)return file;
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();
  image.src=url;
  await image.decode();
  const scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const context=canvas.getContext('2d',{alpha:false});
  context.drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
  if(blob&&blob.size<=photoLimit)return new File([blob],'closet-photo.jpg',{type:'image/jpeg'});
 }catch{}finally{URL.revokeObjectURL(url)}
 throw Error('이 사진을 열 수 없어요. 카메라로 다시 찍거나 JPG·PNG·WebP 사진을 선택해 주세요.');
}

photoForm.onsubmit=async e=>{
 e.preventDefault();
 const generation=epoch,revision=photoRevision;
 $('upload-submit').disabled=true;
 try{
  const file=await (photoJob||uploadPhoto());
  if(!file||generation!==epoch||revision!==photoRevision)return;
  const body=new FormData(photoForm);body.set('image',file);
  body.set('gender',currentGender);
  const saved=await api('/closet',{method:'POST',body});
  if(revision===photoRevision)photoForm.reset();
  await loadCloset();
  if(generation!==epoch)return;
  const view=$('closet-new-look');
  view.hidden=!Number.isSafeInteger(saved.id);
  view.onclick=()=>{
   if(!window.showNewClosetLook(saved.id))say('현재 날씨·용도로는 이 옷을 포함한 조합을 만들기 어려워요. 코디 용도를 바꿔 보세요.',true);
  };
  say('내 옷에 등록했어요.');
 }catch(e){say(e.message,true)}finally{if(revision===photoRevision)$('upload-submit').disabled=false;}
};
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
   const r=await fetch(config.apiUrl+'/catalog',{signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error();
   const data=await r.json();
   if(!Array.isArray(data.items))throw Error();
   window.applyPublicCatalog(data.items);
   const date=Date.parse(data.lastRun?.created_at);
   const message=Number.isFinite(date)?'마지막 정상 갱신 '+new Date(date).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'마지막 갱신 시각 미확인';
   $('catalog-updated').textContent=message;
   const schedule=config.catalogSchedule;
   $('catalog-freshness').textContent=[message,schedule?.label,schedule?.checkedOn&&'운영 설정 '+schedule.checkedOn+' 확인'].filter(Boolean).join(' · ');
  }catch{
   window.setPublicCatalogState('error');
  }finally{pendingCatalog=undefined;}
 })();
 return pendingCatalog;
}
$('catalog-retry').onclick=loadCatalog;
const schedule=config.catalogSchedule;
if(schedule?.label)$('catalog-freshness').textContent=[schedule.label,schedule.checkedOn&&'운영 설정 '+schedule.checkedOn+' 확인'].filter(Boolean).join(' · ');
window.addEventListener('focus',()=>{if(session)loadCloset().catch(()=>{})});
const catalogLoad=loadCatalog();
try{await connect()}catch(e){window.applyCloudCloset([],null);say(e.message,true)}
window.fetchLiveWeather();
await catalogLoad;
window.ooootdCloudReady=true;
