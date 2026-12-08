import {MUSINSA_HOME,parseFavoriteCommand,retailerProductUrl,retailerSearchUrl} from './favorite-commands.js';

import {createFavoriteApproval} from './favorite-approval.js';
import {answerChatFaq} from './chat-faq.js';
import {chatHistoryScope,createChatHistoryStore} from './chat-history.js';

const $=id=>document.getElementById(id);
const panel=$('outfit-chat');
const launcher=$('outfit-chat-launcher');
const closeButton=$('outfit-chat-close');
const log=$('outfit-chat-log');
const form=$('outfit-chat-form');
const input=$('outfit-chat-input');
const status=$('outfit-chat-status');
const announcement=$('outfit-chat-announcement');
const send=$('outfit-chat-send');
const mic=$('outfit-chat-mic');
const engine=window.ooootdOutfitChat;
let context={},controller=null,recording=null,openingMic=false,revision=0;
let pendingReply=null;
let pendingFavorite=null,awaitingFavoriteApproval=null;
let dialogue=[];
let savedScope=null,savedAccount;
const saveControl=$('outfit-chat-save');
const storageStatus=$('outfit-chat-storage-status');
const chatHistory=createChatHistoryStore({
 getItem:key=>window.localStorage.getItem(key),
 setItem:(key,value)=>window.localStorage.setItem(key,value),
 removeItem:key=>window.localStorage.removeItem(key),
});

function element(tag,value){
 const node=document.createElement(tag);
 if(value!==undefined)node.textContent=value;
 return node;
}
function renderMessage(value,who){
 const entry=element('article');
 entry.append(element('strong',who),element('p',value));
 log.append(entry);
 while(log.children.length>16)log.firstElementChild.remove();
 log.scrollTop=log.scrollHeight;
 return entry;
}
function updateStorageStatus(state,reason=''){
 saveControl.disabled=!savedScope;
 saveControl.setAttribute('aria-pressed',String(Boolean(state?.enabled)));
 storageStatus.textContent=reason||(!savedScope?'옷장과 계정 상태를 확인하면 저장할 수 있어요.':state?.enabled
  ?'이 브라우저에 저장 중 · 보낸 요청 '+state.sent+'건':'대화 저장 꺼짐');
}
function message(value,who='코디 챗봇'){
 const role=who==='나'?'user':'assistant';
 if(role==='assistant'){
  dialogue.push({role,text:value.slice(0,400)});
  dialogue=dialogue.slice(-6);
 }
 const saved=chatHistory.append(savedScope,role,value);
 updateStorageStatus(saved||chatHistory.read(savedScope),saved?'':'이 브라우저에 대화를 저장하지 못했어요.');
 return renderMessage(value,who);
}
function actions(entry){
 const row=element('div');
 row.className='outfit-chat-actions';
 entry.append(row);
 return row;
}
function button(row,label,run){
 const node=element('button',label);
 node.type='button';
 node.addEventListener('click',run);
 row.append(node);
 return node;
}
function busy(value){
 send.disabled=value;
 mic.disabled=value;
}
function showReplyProgress(active){
 panel.toggleAttribute('data-reply-pending',active);
 announcement.textContent=active?'대답하는 중…':'';
}
function beginReply(task){
 pendingReply={task,reopen:panel.open,focusInput:false};
 showReplyProgress(true);
 if(panel.open){
  if(panel.contains(document.activeElement))launcher.focus({preventScroll:true});
  panel.open=false;
 }
}
function finishReply(task){
 const reply=pendingReply;
 if(reply?.task!==task)return;
 pendingReply=null;
 showReplyProgress(false);
 if(task.signal.aborted||!reply.reopen||panel.open)return;
 const focusWasOnLauncher=document.activeElement===launcher;
 panel.open=true;
 if(focusWasOnLauncher&&reply.focusInput)input.focus({preventScroll:true});
}
function openTab(tab,target){
 const button=[...document.querySelectorAll('.tab-btn')].find(node=>node.getAttribute('onclick')?.includes("'"+tab+"'"));
 panel.open=false;
 button?.click();
 const destination=$(target);
 if(destination){
  if(!destination.matches('button,input,select,a'))destination.tabIndex=-1;
  destination.focus({preventScroll:true});
  destination.scrollIntoView({block:'start'});
 }
}
function retailerLink(row,label,url){
 const link=element('a',label);
 Object.assign(link,{href:url,target:'_blank',rel:'noopener noreferrer'});
 row.append(link);
}
function outfitFavoriteResult(result){
 if(result.error){message(result.error);return}
 const text=result.removed?'OOOOTD 코디 찜을 해제했어요.':
  result.unchanged?'현재 코디는 찜 목록에 없어요.':
  result.alreadySaved?'이미 찜 목록에 있어요.':'OOOOTD 찜 목록에 저장했어요.';
 const row=actions(message(result.label+' · '+text));
 button(row,'OOOOTD 코디 찜 목록',()=>openTab('favoritesTab','favorites-title'));
}
function lookbookItemsResult(result){
 if(result.error){message(result.error);return}
 const added=result.added?'룩북에 보이는 의상 '+result.added+'개를 찜 목록에 담았어요.':'룩북에 보이는 의상이 이미 찜 목록에 있어요.';
 const detail=result.added&&result.existing?' 이미 담긴 '+result.existing+'개는 그대로 두었어요.':'';
 const row=actions(message(added+detail));
 button(row,'찜 목록 열기',()=>openTab('favoritesTab','favorites-title'));
}
function confirmFavorite(action){
 const favorites=window.ooootdFavorites;
 const preview=favorites.preview(action);
 if(preview.error){message(preview.error);return}
 const description=action==='lookbookItems'?
  preview.label+' · '+preview.count+'개('+preview.items.join(', ')+')를 각각 이 브라우저의 찜 목록에 담을까요?':
  preview.label+' · 현재 코디를 '+(action==='remove'?'이 브라우저의 찜 목록에서 해제':'이 브라우저의 찜 목록에 저장')+'할까요?';
 const row=actions(message(description));
 const operation=action==='lookbookItems'?'addLookbookItems':action==='remove'?'removeCurrent':'addCurrent';
 const approval=createFavoriteApproval(preview,favorites.preview,()=>favorites[operation]());
 const close=()=>{
  approve.disabled=true;
  cancel.disabled=true;
  if(awaitingFavoriteApproval===finish)awaitingFavoriteApproval=null;
 };
 const finish=choice=>{
  close();
  if(choice!=='approve'){
   if(approval.cancel()&&choice==='cancel')message('찜 변경을 취소했어요.');
   return;
  }
  const result=approval.approve();
  if(result.status==='closed')return;
  if(result.status==='changed'){
   message('룩북이나 볼 수 있는 의상이 달라졌어요. 화면을 확인하고 다시 요청해주세요.');
   return;
  }
  if(action==='lookbookItems')lookbookItemsResult(result.result);
  else outfitFavoriteResult(result.result);
 };
 const approve=button(row,action==='remove'?'찜 해제 확인':'찜 저장 확인',()=>finish('approve'));
 const cancel=button(row,'취소',()=>finish('cancel'));
 awaitingFavoriteApproval=finish;
}
function productRecordButton(row,item){
 const record=element('button','찜 완료 기록');
 record.type='button';
 record.dataset.likeRecord=String(item.id);
 record.setAttribute('aria-pressed','false');
 row.append(record);
 window.ooootdFavorites?.refreshProductRecords();
}
function showRetailerProduct(item){
 const url=retailerProductUrl(item.sourceUrl);
 if(!url){message('무신사 상품 링크를 확인할 수 없어요.');return}
 const row=actions(message(item.name+' · 무신사 상품 페이지에서 로그인한 뒤 ♡ 좋아요를 눌러주세요.'));
 retailerLink(row,'무신사에서 찜 ↗',url);
 productRecordButton(row,item);
}
function chooseRetailerProduct(query){
 const found=window.ooootdFavorites.searchProducts(query);
 pendingFavorite=null;
 if(found.length===1){showRetailerProduct(found[0]);return}
 if(!found.length){
  const row=actions(message('OOOOTD 추천의상에서 일치하는 상품을 찾지 못했어요. 무신사에서 직접 검색하거나 상품명을 다시 알려주세요.'));
  pendingFavorite={};
  retailerLink(row,'무신사에서 검색 ↗',retailerSearchUrl(query));
  return;
 }
 const candidates=found.slice(0,5);
 pendingFavorite={candidates};
 const row=actions(message('일치하는 상품이 '+found.length+'개예요. 링크를 열어 무신사에서 ♡ 좋아요를 누르거나, 상품 번호를 입력해 주세요.'));
 for(const [index,item] of candidates.entries()){
  const price=Number.isSafeInteger(item.price)&&item.price>0?' · '+item.price.toLocaleString('ko-KR')+'원(수집가)':'';
  retailerLink(row,(index+1)+'. '+item.name+price+' · 무신사 ↗',retailerProductUrl(item.sourceUrl));
 }
}
function handleFavorite(text){
 const command=parseFavoriteCommand(text);
 const favorites=window.ooootdFavorites;
 if(!command&&!pendingFavorite)return false;
 if(!favorites){message('찜 기능을 불러오는 중이에요. 잠시 후 다시 시도해주세요.');return true}
 if(command){
  pendingFavorite=null;
  if(command.action==='list'||command.action==='info'){
   const row=actions(message(command.action==='list'?
    '상품 좋아요는 무신사에서 확인할 수 있어요. OOOOTD에서 저장한 코디는 아래 목록을 열어주세요.':
    '“검정 로퍼 찜해 줘”라고 하면 무신사 상품으로 연결해 드려요. “지금 룩북 전체 찜해 줘”는 화면의 의상을 하나씩 찜 목록에 담아요.'));
   retailerLink(row,'무신사 열기 ↗',MUSINSA_HOME);
   button(row,'OOOOTD 코디 찜 목록',()=>openTab('favoritesTab','favorites-title'));
  }else if(command.action==='retailer'){
   if(command.query)chooseRetailerProduct(command.query);
   else retailerLink(actions(message('무신사에서 상품을 찾고 직접 ♡ 좋아요를 눌러주세요.')),'무신사 열기 ↗',MUSINSA_HOME);
  }else if(command.action==='remove')confirmFavorite('remove');
  else if(command.target==='lookbookItems'||command.target==='outfit')confirmFavorite(command.target);
  else if(command.target==='product')chooseRetailerProduct(command.query);
  else{
   pendingFavorite={};
   message('어떤 상품을 찜할까요? 상품명을 입력하거나 “지금 코디 찜해 줘”라고 말해주세요.');
  }
  return true;
 }
 const current=pendingFavorite;
 pendingFavorite=null;
 if(/^(?:그만|취소|안\s*할래)[.!]*$/.test(text)){message('찜을 취소했어요.');return true}
 const selected=text.match(/^([1-5])\s*(?:번|번째)?[.!]?$/);
 if(selected){
  const item=current.candidates?.[Number(selected[1])-1];
  if(item)showRetailerProduct(item);
  else{pendingFavorite=current;message('표시된 후보 번호나 상품명을 입력해주세요.')}
  return true;
 }
 if(/[?？]|추천|보여|어떻게|사용법|도움말|바꿔|\n/.test(text)||text.length>100)return false;
 chooseRetailerProduct(text);
 return true;
}

function showFaq(faq){
 const entry=message(faq.answer);
 if(faq.target){
  const [label,tab,target]=faq.target;
  button(actions(entry),label,()=>openTab(tab,target));
 }
}
function help(){
 const entry=message('날짜·지역은 날씨 영역에서, 용도와 다음·유사 코디는 룩북에서 바꿀 수 있어요. 내 옷장에서는 옷 사진을 등록할 수 있고, 룩북에서는 이미지 저장과 추천의상 구매 링크를 이용할 수 있어요. “지금 코디 찜해 줘”로 룩북을 저장할 수 있어요. 다른 기기에서 기존 옷장을 열려면 발급받은 옷장 연결 링크가 필요해요.');
 const row=actions(entry);
 button(row,'내 옷장',()=>openTab('closetTab','private-title'));
 button(row,'지역·날짜',()=>{panel.open=false;$('forecast-day').focus()});
 button(row,'룩북',()=>openTab('recommendTab','lookbook-day-title'));
 button(row,'추천의상',()=>openTab('catalogTab','catalog-search'));
 button(row,'찜 목록',()=>openTab('favoritesTab','favorites-title'));
}
function renderOutfit(result){
 const {conditions,weather,reason,mode,shortage,hasOutfit,closetReady}=result;
 const detail=reason||(
  mode==='owned'&&!closetReady?'내 옷장 연결을 확인해주세요.':
  mode==='owned'&&shortage.length?'내 옷장에서 조건에 맞는 '+shortage.join('·')+'이(가) 부족해요.':
  '현재 조건을 모두 만족하는 코디가 없어요. 예산, 제외 조건 또는 고정한 옷을 확인해주세요.');
 const entry=message([conditions,weather,result.budgetLabel,detail].filter(Boolean).join('\n'));
 const row=actions(entry);
 if(!hasOutfit){
  button(row,'내 옷장 열기',()=>openTab('closetTab','private-title'));
  if(mode!=='owned')button(row,'추천의상 보기',()=>openTab('catalogTab','catalog-search'));
  return;
 }
 button(row,'룩북 보기',()=>openTab('recommendTab','lookbook-day-title'));
 if(result.hasNext)button(row,'다른 코디',()=>execute({action:'next'}));
 if(result.hasSimilar)button(row,'비슷한 코디',()=>execute({action:'similar'}));
}
function renderProducts(result,conditions){
 const shortage=result.closetReady&&result.shortage.length?'내 옷장에서 조건에 맞는 '+result.shortage.join('·')+'이(가) 부족해요.':'';
 const detail=result.products.length?'조건에 맞는 상품 '+result.productCount+'개 중 '+result.products.length+
  '개를 보여드려요. 표시된 가격은 수집가예요. 현재 가격·재고는 판매처에서 확인해주세요.':
  '조건에 맞는 상품을 현재 카탈로그에서 찾지 못했어요.';
 const entry=message([result.conditions,result.weather,result.budgetLabel,shortage,detail].filter(Boolean).join('\n'));
 if(conditions.budget||conditions.minBudget){
  button(actions(entry),'같은 가격 범위로 더 보기',()=>{
   window.ooootdShowCatalogBudget?.(conditions.budget,conditions.category,conditions.searchQuery,conditions.minBudget);
   openTab('catalogTab',conditions.minBudget?'catalog-min-price':'catalog-max-price');
  });
 }
 const grid=element('div');
 grid.className='outfit-chat-products';
 for(const item of result.products){
  const card=element('section');
  const name=element('h3',item.name);
  try{
   const url=new URL(item.image);
   if(url.protocol==='https:'&&['image.msscdn.net','img.musinsa.com'].includes(url.hostname)){
    const img=element('img');
    img.src=url.href;
    img.alt='';
    img.loading='lazy';
    card.append(img);
   }
  }catch{}
  const observed=new Date(item.priceCheckedAt||'');
  const price=Number.isSafeInteger(item.price)&&item.price>0?item.price.toLocaleString('ko-KR')+'원':'가격 미확인';
  card.append(name,element('p','무신사 · '+price+
   (Number.isFinite(observed.valueOf())?' · '+observed.toLocaleDateString('ko-KR')+' 확인':'')));
  const row=actions(card);
  const url=retailerProductUrl(item.sourceUrl);
  if(url){
   retailerLink(row,'무신사에서 찜 ↗',url);
   productRecordButton(row,item);
  }
  button(row,'이 상품으로 코디',()=>{
   execute({action:'recommend'},{conditions:{...conditions,mode:conditions.mode==='catalog'?'catalog':'mixed'},productId:item.id,productName:item.name});
  });
  grid.append(card);
 }
 entry.append(grid);
 log.scrollTop=log.scrollHeight;
}
function merge(patch,base=context){
 const {action,...change}=patch;
 const merged={...base,...change};
 if('avoidColor' in change&&!('avoidCategory' in change))delete merged.avoidCategory;
 if('minBudget' in change&&!('budget' in change))delete merged.budget;
 if('budget' in change&&!('minBudget' in change))delete merged.minBudget;
 if(change.include||change.mode==='owned')delete merged.productId;
 if(change.mode==='owned'&&base.productId!==undefined&&!change.include)delete merged.include;
 return merged;
}
async function execute(patch,options={}){
 if(controller||recording||openingMic)return;
 const task=new AbortController();
 revision++;
 controller=task;
 if(!patch)beginReply(task);
 busy(true);
 try{
  if(!patch){
   const request=window.ooootdChatRequest;
   if(!request)throw Error('옷장에 연결 중이에요. 잠시 뒤 다시 시도해주세요.');
   const look=engine.result();
   const lookbook=look.hasOutfit?[look.conditions,look.weather,look.reason].filter(Boolean).join(' · '):'';
   const signal=typeof AbortSignal.any==='function'?AbortSignal.any([task.signal,AbortSignal.timeout(20000)]):task.signal;
   const result=await request('/chat/interpret',{
    message:options.text,context,history:options.history,lookbook,
    lookbookItems:look.items?.map(({category,color})=>({category,color})),
    focusedCategories:look.focusedCategories,
    lastReplacementCategory:look.lastReplacementCategory,
   },signal);
   if(task.signal.aborted)return;
   if(signal.aborted)throw signal.reason;
   patch=result.intent;
   status.textContent=result.source==='local'?'기본 한국어 해석을 사용 중이에요.':'';
  }
  if(task.signal.aborted)return;
  if(!patch?.action)throw Error('질문을 해석하지 못했어요. 다시 시도해주세요.');
  if(patch.action==='help'){help();return}
  if(patch.action==='clarify'||patch.action==='respond'){
   message(patch.reply||'바꾸고 싶은 품목이나 원하는 조건을 조금만 더 알려주세요.');
   if(patch.action==='clarify'){
    if(pendingReply?.task===task)pendingReply.focusInput=true;
    if(panel.open)input.focus({preventScroll:true});
   }
   return;
  }
  if(patch.action==='favorite'){
   if(!window.ooootdFavorites){message('찜 기능을 불러오는 중이에요. 잠시 후 다시 시도해주세요.');return}
   if(patch.favoriteTarget==='product'&&patch.favoriteQuery){
    chooseRetailerProduct(patch.favoriteQuery);
   }else if(patch.favoriteTarget==='lookbookItems'||patch.favoriteTarget==='outfit'){
    confirmFavorite(patch.favoriteTarget);
   }else{
    pendingFavorite={};
    message('어떤 상품을 찜하고 싶으세요? 상품명을 알려주세요.');
   }
   return;
  }
  if(patch.action==='replace'){
   const result=await engine.apply(patch,{action:'replace',signal:task.signal});
   if(task.signal.aborted)return;
   if(result.error){message(result.error);return}
   const details=result.replacements.map(({label,operation,previous,current})=>{
    if(operation==='remove')return label+'을(를) 뺐어요.';
    if(operation==='add')return label+'을(를) 추가했어요. '+current;
    return current?label+' · '+previous+' → '+current:
     label+'을(를) 바꿨어요. 게스트 모드를 켜면 바뀐 의상을 확인할 수 있어요.';
   });
   const row=actions(message([...details,result.budgetLabel].filter(Boolean).join('\n')));
   button(row,'룩북 보기',()=>openTab('recommendTab','lookbook-day-title'));
   if(result.replacements.length===1&&result.replacement.operation==='replace'){
    button(row,'다른 '+result.replacement.label+'으로 바꾸기',()=>execute({...patch,category:result.replacement.category||patch.category}));
   }
   return;
  }
  const conditions=merge(patch,options.conditions??(patch.action==='shop'?{}:context));
  if(options.productId!==undefined){
   conditions.productId=options.productId;
   if(typeof options.productName==='string')conditions.include=options.productName;
  }
  const hasChanges=Object.keys(patch).some(key=>key!=='action');
  const action=hasChanges&&['next','similar'].includes(patch.action)?'recommend':patch.action;
  const result=await engine.apply(conditions,{action,signal:task.signal,productId:conditions.productId});
  if(task.signal.aborted||!result)return;
  if(result.error){message(result.error);return}
  if(action==='shop'){
   renderProducts(result,conditions);
   return;
  }
  context=conditions;
  if(action==='similar'&&!result.similarChanged)message('현재 조건에 맞는 다른 유사 코디가 없어요.');
  else if(action==='next'&&(result.outfitChanged===false||!result.hasNext))message('현재 조건에 맞는 다른 코디가 없어요.');
  else if(action==='recommend'&&hasChanges&&result.hasOutfit&&result.outfitChanged===false){
   message('이 조건에서 결과가 달라지지 않았어요. 기존 코디를 유지했어요.');
  }else renderOutfit(result);
 }catch(error){
  if(!task.signal.aborted){
   if(options.text&&!input.value)input.value=options.text;
   if(pendingReply?.task===task)pendingReply.focusInput=true;
   const fallback='채팅 연결에 실패했어요. 연결을 확인한 뒤 다시 시도해주세요.';
   message(error.name==='TimeoutError'?'답변이 지연됐어요. 다시 보내 주세요.':
    error.status===404?'채팅 서버가 아직 연결되지 않았어요.':error instanceof TypeError?fallback:error.message||fallback);
  }
 }finally{
  if(controller===task){
   controller=null;busy(false);
   finishReply(task);
  }
 }
}

form.addEventListener('submit',event=>{
 event.preventDefault();
 const text=input.value.trim();
 if(controller||recording||openingMic)return;
 if(!text||text.length>input.maxLength){
  status.textContent=!text?'코디 조건을 입력하거나 예시 질문을 눌러 주세요.':'코디 조건은 400자 이내로 입력해 주세요.';
  input.focus();
  return;
}
 const history=dialogue.slice(-4);
 dialogue=[...dialogue,{role:'user',text}].slice(-6);
 message(text,'나');
 input.value='';
 status.textContent='';
 if(awaitingFavoriteApproval){
  if(/^(?:찜\s*)?(?:그만|취소|아니요|안\s*할래)[.!]*$/.test(text)){awaitingFavoriteApproval('cancel');return}
  if(/^(?:네|예|응|확인|승인)[.!]*$/.test(text)){awaitingFavoriteApproval('approve');return}
  awaitingFavoriteApproval('dismiss');
 }
 const faq=answerChatFaq(text);
 if(faq){pendingFavorite=null;showFaq(faq);return}
 if(handleFavorite(text))return;
 execute(null,{text,history});
});
$('outfit-chat-examples').addEventListener('click',event=>{
 const example=event.target.closest('button[data-prompt]');
 if(!example||controller||recording||openingMic)return;
 input.value=example.dataset.prompt;
 form.requestSubmit();
});

function stopRecording(cancel=false){
 if(!recording)return;
 const clip=recording;
 clip.cancelled||=cancel;
 clearTimeout(clip.timeout);
 if(clip.recorder.state!=='inactive')clip.recorder.stop();
 clip.stream.getTracks().forEach(track=>track.stop());
 mic.textContent='말하기';
 mic.setAttribute('aria-pressed','false');
 panel.classList.remove('outfit-chat-recording');
}
async function sendRecording(clip){
 if(recording!==clip)return;
 recording=null;
 if(clip.cancelled)return;
 const audio=new Blob(clip.chunks,{type:clip.recorder.mimeType||clip.chunks[0]?.type});
 if(!audio.size||audio.size>2*1024*1024){
  status.textContent='녹음 파일이 비어 있거나 너무 커요. 짧게 다시 녹음해주세요.';
  busy(false);
  return;
 }
 const task=new AbortController();
 controller=task;
 busy(true);
 status.textContent='한국어 음성을 인식하고 있어요.';
 const body=new FormData();
 body.set('audio',audio,'recording');
 try{
  const result=await window.ooootdChatRequest('/chat/transcribe',body,task.signal);
  if(task.signal.aborted)return;
  if(typeof result.text!=='string'||!result.text.trim())throw Error('인식된 음성이 없어요. 다시 말하거나 직접 입력해주세요.');
  input.value=result.text;
  status.textContent='인식한 문장을 수정하거나 확인한 뒤 보내주세요.';
  input.focus();
 }catch(error){
  if(!task.signal.aborted)status.textContent=error.status===404?'음성 서버가 아직 연결되지 않았어요. 텍스트로 입력해주세요.':
   error instanceof TypeError?'음성 서버 연결을 확인해주세요. 텍스트로 입력할 수 있어요.':
   error.message||'음성 인식에 실패했어요. 텍스트로 입력할 수 있어요.';
 }finally{
  if(controller===task){controller=null;busy(false)}
 }
}

mic.addEventListener('click',async ()=>{
 if(recording){busy(true);stopRecording();return}
 if(controller||openingMic)return;
 if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
  status.textContent='이 브라우저에서는 녹음을 사용할 수 없어요. 텍스트로 입력해주세요.';
  return;
 }
 if(!window.ooootdChatRequest){
  status.textContent='옷장에 연결 중이에요. 잠시 뒤 다시 시도해주세요.';
  return;
 }
 const turn=revision;
 openingMic=true;
 let stream;
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:true});
  if(turn!==revision||!panel.open){stream.getTracks().forEach(track=>track.stop());return}
  const mimeType=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
  const recorder=new MediaRecorder(stream,{...(mimeType?{mimeType}:{}),audioBitsPerSecond:32000});
  const clip={recorder,stream,chunks:[],cancelled:false};
  recording=clip;
  recorder.addEventListener('dataavailable',event=>{if(!clip.cancelled&&event.data.size)clip.chunks.push(event.data)});
  recorder.addEventListener('stop',()=>{stopRecording();sendRecording(clip)},{once:true});
  recorder.addEventListener('error',()=>{
   stopRecording(true);
   busy(false);
   status.textContent='녹음이 중단됐어요. 다시 말하거나 텍스트로 입력해주세요.';
  },{once:true});
  recorder.start();
  clip.timeout=setTimeout(()=>{busy(true);stopRecording()},20000);
  send.disabled=true;
  mic.textContent='녹음 중지';
  mic.setAttribute('aria-pressed','true');
  panel.classList.add('outfit-chat-recording');
  status.textContent='녹음 중 · 최대 20초. 음성은 전사를 위해 Google Gemini로 전송됩니다.';
 }catch(error){
  stream?.getTracks().forEach(track=>track.stop());
  recording=null;
  status.textContent=error.name==='NotAllowedError'?
   '마이크 권한이 거부됐어요. 브라우저 권한을 확인하거나 텍스트로 입력해주세요.':
   '마이크를 사용할 수 없어요. 텍스트로 입력해주세요.';
 }finally{openingMic=false}
});
function reset(){
 revision++;
 controller?.abort();
 controller=null;
 pendingReply=null;
 showReplyProgress(false);
 stopRecording(true);
 recording=null;
 context={};
 pendingFavorite=null;
 awaitingFavoriteApproval?.('dismiss');
 dialogue=[];
 input.value='';
 status.textContent='';
 log.replaceChildren();
 engine.reset();
 busy(false);
}
window.addEventListener('ooootd-outfit-conditions-cleared',event=>{
 controller?.abort();
 for(const key of event.detail)delete context[key];
});
function syncSavedConversation(){
 const account=window.ooootdChatAccount;
 const nextScope=chatHistoryScope(window.ooootdFavoriteData?.owner(),account);
 if(savedScope===nextScope&&savedAccount===account)return;
 reset();
 savedScope=nextScope;
 savedAccount=account;
 const saved=chatHistory.read(savedScope);
 for(const {role,text} of saved.messages)renderMessage(text,role==='user'?'나':'코디 챗봇');
 dialogue=saved.messages.slice(-6).map(({role,text})=>({role,text:text.slice(0,400)}));
 updateStorageStatus(saved);
}
saveControl.addEventListener('click',()=>{
 const enabled=chatHistory.read(savedScope).enabled;
 const saved=chatHistory.setEnabled(savedScope,!enabled);
 if(saved&&!saved.enabled)reset();
 updateStorageStatus(saved||chatHistory.read(savedScope),saved?'':'대화 저장 설정을 변경하지 못했어요.');
});
$('outfit-chat-reset').addEventListener('click',()=>{
 reset();
 const saved=chatHistory.clear(savedScope);
 updateStorageStatus(saved||chatHistory.read(savedScope),saved?'':'브라우저에 저장된 대화를 지우지 못했어요.');
});
window.addEventListener('ooootd-closet-changed',syncSavedConversation);
window.addEventListener('ooootd-account-changed',syncSavedConversation);
window.ooootdSetChatAccount=syncSavedConversation;
syncSavedConversation();
panel.addEventListener('toggle',()=>{
 if(panel.open){
  log.scrollTop=log.scrollHeight;
  if(document.activeElement===launcher||document.activeElement===document.body)closeButton.focus({preventScroll:true});
  return;
 }
 if(recording){
  stopRecording(true);
  recording=null;
  busy(false);
  status.textContent='';
 }
 if(openingMic)revision++;
});
window.addEventListener('pagehide',()=>stopRecording(true));

function closeChat(){
 if(pendingReply)pendingReply.reopen=false;
 panel.open=false;
 launcher.focus({preventScroll:true});
}
launcher.addEventListener('click',()=>{
 if(pendingReply)pendingReply.reopen=false;
});
closeButton.addEventListener('click',closeChat);
panel.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||!panel.open)return;
 event.preventDefault();
 closeChat();
});
const viewport=window.visualViewport;
if(viewport){
 const placeChat=()=>{
  const bottom=Math.max(0,document.documentElement.clientHeight-viewport.height-viewport.offsetTop);
  const right=Math.max(0,document.documentElement.clientWidth-viewport.width-viewport.offsetLeft);
  panel.style.setProperty('--outfit-chat-height',viewport.height+'px');
  panel.style.setProperty('--outfit-chat-width',viewport.width+'px');
  panel.style.setProperty('--outfit-chat-viewport-bottom',bottom+'px');
  panel.style.setProperty('--outfit-chat-viewport-right',right+'px');
 };
 viewport.addEventListener('resize',placeChat);
 viewport.addEventListener('scroll',placeChat);
 placeChat();
}
