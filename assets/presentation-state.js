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

const statePath='/presentation/state';
const controlPath='/admin/presentation';
const memberActivityPath='/member/activity';
const quotaCode='functions_free_tier_allowance_exhausted';
const recoveryWindowMs=10000;

async function isFunctionsQuota(response){
 if(response.status!==402)return false;
 try{return (await response.clone().json())?.code===quotaCode;}
 catch{return false;}
}

export function createPresentationTransport({apiUrl,presentationRecoveryApiUrl},send=fetch){
 let primaryUnavailableUntil=0;
 return async function request(path,{timeout=15000,...options}={}){
  const to=base=>send(base+path,{...options,signal:AbortSignal.timeout(timeout)});
  const recoverable=path===statePath||path===controlPath||path===memberActivityPath;
  if(!presentationRecoveryApiUrl||!recoverable)return to(apiUrl);
  // A failed write can already have changed the slide. Select the verified recovery
  // endpoint before sending the command; only an explicit quota response may retry it.
  if(path===controlPath&&Date.now()<primaryUnavailableUntil)return to(presentationRecoveryApiUrl);
  async function recover(){
   const response=await to(presentationRecoveryApiUrl);
   if(response.ok&&path!==controlPath)primaryUnavailableUntil=Date.now()+recoveryWindowMs;
   return response;
  }
  let response;
  try{response=await to(apiUrl);}
  catch(error){
   if(path===controlPath||!(error instanceof TypeError||error?.name==='TimeoutError'))throw error;
   return recover();
  }
  if(await isFunctionsQuota(response))return recover();
  if(path===statePath||path===memberActivityPath)primaryUnavailableUntil=0;
  return response;
 };
}

export function watchPresentation(transport,onState){
 const request=typeof transport==='string'?createPresentationTransport({apiUrl:transport}):transport;
 let timer,inFlight=false,active=false;
 async function check(){
  if(inFlight||document.hidden)return;
  clearTimeout(timer);
  inFlight=true;
  try{
   const response=await request(statePath,{cache:'no-store',timeout:4500});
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
