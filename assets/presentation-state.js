export const presentationUrl='/presentation/';
export const presentationControlUrl='/?presentation=control';

export function isPresentationControl(){
 return location.pathname==='/'&&new URLSearchParams(location.search).get('presentation')==='control';
}
const returnKey='ooootd_presentation_return';

export function redirectToPresentation(){
 try{sessionStorage.setItem(returnKey,location.pathname+location.search+location.hash);}catch{}
 location.replace(presentationUrl+'?live=1');
}
export function returnFromPresentation(){
 let route='/';
 try{
  const saved=sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  if(saved){
   const url=new URL(saved,location.origin);
   if(url.origin===location.origin&&url.pathname==='/')route=url.pathname+url.search+url.hash;
  }
 }catch{}
 location.replace(route);
}

export function watchPresentation(apiUrl,onState){
 let timer,inFlight=false,active=false;
 async function check(){
  if(inFlight||document.hidden)return;
  clearTimeout(timer);
  inFlight=true;
  try{
   const response=await fetch(apiUrl+'/presentation/state',{cache:'no-store',signal:AbortSignal.timeout(4500)});
   if(!response.ok)return;
   const result=await response.json();
   if(typeof result.active!=='boolean'||!Number.isInteger(result.index)||!Number.isInteger(result.revision))return;
   active=result.active;
   onState(result);
  }catch{
   // Keep the last known slide or the normal homepage while reconnecting.
  }finally{
   inFlight=false;
   timer=setTimeout(check,active?950:2600);
  }
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
 check();
 return check;
}
