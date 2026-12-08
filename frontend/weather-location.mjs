import {WEATHER_CITIES,closestWeatherCity} from '../shared/weather-cities.mjs';

export function connectWeatherLocation({select,button,status,onCity,geolocation=navigator.geolocation,permissions=navigator.permissions}){
 const previous=select.value;
 select.replaceChildren(...Object.entries(WEATHER_CITIES).map(([id,city])=>new Option(city.name,id)));
 select.value=Object.hasOwn(WEATHER_CITIES,previous)?previous:'Seoul';
 let revision=0;
 const indicate=message=>{status.textContent=message;status.hidden=!message;};
 function cancel(){
  revision++;
  button.disabled=!geolocation;
  indicate('');
 }
 function locate(announce){
  if(!geolocation)return;
  const attempt=++revision;
  button.disabled=true;
  if(announce)indicate('현재 위치로 가까운 지역을 찾는 중…');
  const fail=()=>{
   if(attempt!==revision)return;
   button.disabled=false;
   if(announce)indicate('위치를 사용할 수 없어요. 날씨 지역을 직접 선택해 주세요.');
  };
  geolocation.getCurrentPosition(({coords})=>{
   if(attempt!==revision)return;
   const city=closestWeatherCity(coords.latitude,coords.longitude);
   if(!city){fail();return;}
   const changed=select.value!==city;
   select.value=city;
   button.disabled=false;
   indicate(announce?'가까운 날씨 지역을 선택했어요.':'');
   if(changed||announce)onCity(city,{explicit:announce});
  },fail,{enableHighAccuracy:false,timeout:6500,maximumAge:300000});
 }
 select.addEventListener('change',cancel);
 button.addEventListener('click',()=>locate(true));
 button.disabled=!geolocation;
 if(geolocation){
  const initialRevision=revision;
  if(permissions?.query){
   permissions.query({name:'geolocation'}).then(({state})=>{
    if(revision===initialRevision&&state!=='denied')locate(false);
   }).catch(()=>{
    if(revision===initialRevision)locate(false);
   });
  }else locate(false);
 }
 return cancel;
}
