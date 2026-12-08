import {watchPresentation,redirectToPresentation,isPresentationControl,presentationControlUrl} from '../assets/presentation-state.js';
import {PRESENTATION_SLIDE_COUNT} from '../shared/presentation-config.mjs';

export function connectPresentation(request){
 const byId=id=>document.getElementById('presentation-'+id);
 const dialog=byId('controls'), start=byId('start'), prev=byId('prev'), next=byId('next');
 const stop=byId('stop'), counter=byId('count'), status=byId('status');
 const controlLink=isPresentationControl();
 const publicDemo=location.pathname==='/'&&window.ooootdDemoRequested===true;
 let adminRequest=null,controller=false,pending=false;
 let current={id:null,active:false,index:0,total:PRESENTATION_SLIDE_COUNT,revision:-1};

 function render(){
  start.hidden=current.active;
  start.disabled=pending||!adminRequest;
  prev.disabled=pending||!adminRequest||!current.active||current.index<=0;
  next.disabled=pending||!adminRequest||!current.active||current.index>=current.total-1;
  stop.disabled=pending||!adminRequest||!current.active;
  counter.textContent=current.active?(current.index+1)+' / '+current.total:'발표 종료';
 }
 function showCurrent(state){
  if(state.revision<current.revision)return;
  const total=Number.isInteger(state.total)&&state.total>0?Math.min(state.total,PRESENTATION_SLIDE_COUNT):PRESENTATION_SLIDE_COUNT;
  current={...state,total,index:Math.max(0,Math.min(state.index,total-1))};
  render();
  if(state.active&&!publicDemo&&!controlLink&&!controller)redirectToPresentation();
 }
 const refresh=watchPresentation(request,showCurrent);

 async function command(action,direction){
  if(!adminRequest||pending)return;
  pending=true;
  render();
  status.textContent=action==='start'?'발표 화면을 여는 중…':action==='stop'?'발표를 종료하는 중…':'';
  try{
   const body=action==='start'?{action}:{action,id:current.id,...(direction?{direction}:{})};
   const response=await adminRequest('/admin/presentation','POST',body);
   if(response.status===401){
    setAdmin(null);
    if(controlLink){
     const message=document.getElementById('account-status');
     if(message)message.textContent='로그인 세션이 만료됐어요. Google로 다시 로그인해 주세요.';
     const login=document.getElementById('account-login');
     if(login){
      login.hidden=false;
      login.focus();
     }
    }
    return;
   }
   if(!response.ok){
    if(response.status===409)void refresh();
    throw Error('Presentation command failed');
   }
   showCurrent(await response.json());
   status.textContent=current.active?'방문자가 공개 주소에서 이 장을 보고 있어요.':'발표를 종료했어요. 홈페이지에서 이동한 방문자는 돌아갑니다.';
  }catch{
   status.textContent='발표 상태를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.';
  }finally{
   pending=false;
   render();
  }
 }
 function open(launch=true){
  if(!adminRequest)return;
  controller=true;
  if(!dialog.open)dialog.showModal();
  render();
  if(launch&&!current.active)void command('start');
  else status.textContent=current.active?'방문자가 공개 주소에서 이 장을 보고 있어요.':'발표 시작을 누르면 홈페이지 방문자가 공개 주소로 이동합니다.';
 }
 function setAdmin(request){
  const wasController=controller;
  adminRequest=request;
  if(!request){
   controller=false;
   if(dialog.open)dialog.close();
   if(wasController&&!controlLink)location.replace(presentationControlUrl);
   render();
  }else if(controlLink&&!controller){open(false);}
 }
 start.addEventListener('click',()=>command('start'));
 prev.addEventListener('click',()=>command('step',-1));
 next.addEventListener('click',()=>command('step',1));
 stop.addEventListener('click',()=>command('stop'));
 dialog.addEventListener('keydown',event=>{
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
   event.preventDefault();
   if(current.active)void command('step',event.key==='ArrowLeft'?-1:1);
  }
 });
 render();
 return {open,setAdmin};
}
