import {CHAT_FAQ} from '../../assets/chat-faq.js';
import {createFavoriteApproval} from '../../assets/favorite-approval.js';
import {parseFavoriteCommand} from '../../assets/favorite-commands.js';
import {outfitFavoriteKey,readFavorites,updateFavorites} from '../../assets/favorites.js';
import {CONVERSATION_KEY,FOLLOWUP,loadConversation,makeTurn,saveTurn} from './scenarios.mjs';

const $=id=>document.getElementById(id);
function node(tag,label){
 const element=document.createElement(tag);
 element.textContent=label;
 return element;
}
function addButton(parent,label,run,secondary=false){
 const button=node('button',label);
 button.type='button';
 if(secondary)button.className='secondary';
 button.onclick=run;
 parent.append(button);
 return button;
}

const question=$('faq-question');
const browserStore={
 getItem:key=>localStorage.getItem(key),
 setItem:(key,value)=>localStorage.setItem(key,value)
};
const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'medium'});
const timeLabel=value=>Number.isFinite(Date.parse(value))?time.format(new Date(value)):'';
const usageLabels={faq_answer:'앱 FAQ 조회',recent_context:'최근 질문 이어서 답변'};
for(const text of [...CHAT_FAQ.map(({question})=>question),FOLLOWUP])question.add(new Option(text,text));

function showConversation(){
 const {chat,usage}=loadConversation(browserStore);
 const chatRows=chat.slice(-10).map(({at,role,text})=>{
  const row=node('li','');
  const stamp=node('time',timeLabel(at));
  stamp.dateTime=at;
  row.append(stamp,node('strong',role==='user'?'질문':'답변'),document.createTextNode(' · '+text));
  return row;
 });
 const usageRows=usage.slice(-10).map(({at,action})=>{
  const row=node('li',''),stamp=node('time',timeLabel(at));
  stamp.dateTime=at;
  row.append(stamp,document.createTextNode(usageLabels[action]||''));
  return row;
 });
 $('chat-record').replaceChildren(...(chatRows.length?chatRows:[node('li','저장된 질문이 없어요.')]));
 $('usage-record').replaceChildren(...(usageRows.length?usageRows:[node('li','저장된 사용 기록이 없어요.')]));
}

$('faq-form').onsubmit=event=>{
 event.preventDefault();
 const now=new Date().toISOString();
 const turns=loadConversation(browserStore).chat.slice(-4);
 const saved=saveTurn(browserStore,makeTurn(question.value,turns,now));
 $('chat-status').textContent=saved?'대화와 사용 기록을 저장했어요.':'이 브라우저에 기록을 저장할 수 없어요.';
 showConversation();
};
$('clear-chat').onclick=()=>{
 try{
  localStorage.removeItem(CONVERSATION_KEY);
  $('chat-status').textContent='실습 대화를 지웠어요.';
  showConversation();
 }catch{$('chat-status').textContent='이 브라우저에서 기록을 지울 수 없어요.'}
};
showConversation();

fetch('./api-evidence.json').then(response=>{
 if(!response.ok)throw new Error('API evidence unavailable');
 return response.json();
}).then(evidence=>{
 for(const [title,value] of [
  ['요청',evidence.operation],['응답 상태','HTTP '+evidence.httpStatus],['확인 시각',timeLabel(evidence.verifiedAt)]
 ]){
  const metric=node('div','');
  metric.append(node('dt',title),node('dd',value));
  $('api-metrics').append(metric);
 }
 $('api-request').textContent='예시 질문 “'+evidence.question+'”';
 $('api-result').textContent=JSON.stringify({source:evidence.source,intent:evidence.result},null,2);
 $('api-note').textContent=evidence.source==='local'?
  '운영 서버의 한국어 규칙 응답을 확인했습니다. 이 요청에서는 Gemini 모델 응답을 확인하지 못했습니다.':
  '운영 서버가 Gemini 모델로 해석한 응답을 확인했습니다.';
}).catch(()=>{
 $('api-note').textContent='운영 API 응답 자료를 불러오지 못했어요.';
});

const fixture=(title,start)=>({
 type:'outfit',title,items:['top','bottom','shoes'].map((category,index)=>({category,id:start+index,owned:false}))
});
const outfits=[fixture('울산 출근 코디',101),fixture('서울 출근 코디',201)];
const featured=outfits[0];
const scratch=new Map();
let writes=0,approval=null,trace=[];
const fixtureStorage={
 getItem:key=>scratch.get(key)??null,
 setItem:(key,value)=>{writes++;scratch.set(key,value)}
};
const candidates=$('favorite-candidates');
const previewPanel=$('favorite-preview');
const favoriteStatus=$('favorite-status');

function traceStep(request,operation,outcome,before=readFavorites(fixtureStorage).length){
 trace.unshift({request,operation,outcome,before,after:readFavorites(fixtureStorage).length,writes});
 trace=trace.slice(0,5);
 renderFavorites();
}
function renderFavorites(){
 const saved=readFavorites(fixtureStorage);
 $('favorite-count').value=String(saved.length);
 $('favorite-list').replaceChildren(...(saved.length?saved.map(item=>node('li',item.title)):[node('li','찜한 코디가 없어요.')]));
 $('favorite-trace').replaceChildren(...(trace.length?trace.map(entry=>{
  const result=node('li',entry.outcome+' · '+entry.before+'개 → '+entry.after+'개');
  result.append(node('small',entry.request),node('small',entry.operation+' / 누적 저장 '+entry.writes+'회'));
  return result;
 }):[node('li','실행한 요청이 없어요.')]));
}
function closePreview(){
 approval?.cancel();
 approval=null;
 previewPanel.hidden=true;
 candidates.replaceChildren();
}
function commit(request,action,target){
 const current=readFavorites(fixtureStorage);
 const result=updateFavorites(fixtureStorage,current,action==='remove'?outfitFavoriteKey(target.items,null):target,{addOnly:action==='add'});
 const outcome=result.error||(
  result.alreadySaved?'이미 저장된 코디':result.removed?'찜 해제':result.unchanged?'찜 목록에 없는 코디':'찜 저장'
 );
 favoriteStatus.textContent=outcome;
 traceStep(request,'updateFavorites · '+target.title,outcome,current.length);
 return result;
}
function preview(request,action,target){
 closePreview();
 const prepare=()=>({action,key:outfitFavoriteKey(target.items,null)});
 approval=createFavoriteApproval(prepare(),prepare,()=>commit(request,action,target));
 const pending=approval;
 $('favorite-description').textContent='“'+target.title+'” · 연습용 찜 목록에서 '+(action==='remove'?'해제':'저장')+'할까요?';
 previewPanel.hidden=false;
 addButton(candidates,'승인',()=>{
  pending.approve();
  closePreview();
 });
 addButton(candidates,'취소',()=>{
  if(!pending.cancel())return;
  favoriteStatus.textContent='취소했어요.';
  traceStep(request,'대기 종료','취소');
  closePreview();
 },true);
 traceStep(request,'확인 요청','승인 대기');
}
$('favorite-form').onsubmit=event=>{
 event.preventDefault();
 closePreview();
 const request=$('favorite-request').value;
 const command=parseFavoriteCommand(request);
 if(command?.action==='info'){
  favoriteStatus.textContent='현재 코디는 찜 버튼이나 채팅으로 저장할 수 있어요.';
  traceStep(request,'사용법 안내','문의');
  return;
 }
 if(command?.target==='outfit'){preview(request,command.action,featured);return}
 const found=outfits.filter(({title})=>title.includes(command?.query??''));
 if(!found.length){
  favoriteStatus.textContent='일치하는 연습용 코디가 없어요. 이름을 다시 골라주세요.';
  traceStep(request,'코디 검색','후보 0개');
  return;
 }
 if(found.length===1){preview(request,'add',found[0]);return}
 traceStep(request,'코디 검색','후보 '+found.length+'개');
 $('favorite-description').textContent='일치하는 코디가 '+found.length+'개예요. 저장할 코디를 선택해 주세요.';
 previewPanel.hidden=false;
 for(const candidate of found)addButton(candidates,candidate.title,()=>preview(request,'add',candidate),true);
};
$('favorite-direct').onclick=()=>{
 closePreview();
 commit('코디 찜 버튼','toggle',featured);
};
$('clear-favorites').onclick=()=>{
 closePreview();
 scratch.clear();
 writes=0;
 trace=[];
 favoriteStatus.textContent='찜 시연을 초기화했어요.';
 renderFavorites();
};
renderFavorites();
