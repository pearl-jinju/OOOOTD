const labels={catalog_refresh:'정기 상품 수집',catalog_expand:'추가 수집',catalog_cleanup:'상품 정리',catalog_daily_report:'일일 보고서'};
const localTime=value=>new Date(value).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
const make=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const runName=run=>labels[run.kind]+' #'+run.id;

export function connectCourseOperations(request){
 const byId=id=>document.getElementById('course-'+id);
 const dialog=byId('dialog');
 const status=byId('status'), content=byId('content'), notesForm=byId('memo-form');
 let data=null,busy=false,allowed=false,revision=0;

 function updateMemo(){
  const id=byId('run').value;
  const run=data?.runs.find(r=>r.id===id);
  const memo=data?.memos.find(m=>m.run_id===id);
  byId('fact').value=memo?.fact??(run?runName(run)+' · '+run.status+(run.reason?' · '+run.reason:''):'');
  byId('unknown').value=memo?.unknown??'';
  byId('next').value=memo?.next_check??'';
  byId('memo-time').textContent=memo?'저장 '+localTime(memo.saved_at):'';
  byId('memo-save').disabled=!run;
 }
 function render(){
  const last=data.lastReport;
  const reviewForm=byId('review-form');
  reviewForm.hidden=last?.succeeded==null;
  byId('review-input').value=last?.succeeded??'';
  byId('report').textContent=last
   ?runName(last)+' · '+localTime(last.time)+' · 성공 건수 '+(last.succeeded??'자료 없음')
   :'검토할 성공 보고서가 아직 없어요.';
  byId('mismatch').replaceChildren(...data.reviews.map(r=>make('li',
   '#'+r.run_id+' · 초안 '+r.proposed+' / 원본 '+r.actual+' · '+
   (r.verified?'검토 통과':'숫자가 달라요. 마지막 성공 보고서를 유지했어요.')+
   ' · '+localTime(r.reviewed_at))));
  const selected=byId('run').value;
  byId('run').replaceChildren(...data.runs.map(r=>new Option(runName(r)+' · '+r.status,r.id)));
  if(data.runs.some(r=>r.id===selected))byId('run').value=selected;
  updateMemo();

  const heartbeat=data.heartbeat;
  byId('heartbeat').textContent=heartbeat
   ?'마지막 점검 '+localTime(heartbeat.checked_at)+' · '+(heartbeat.stalled?'점검 멈춤':'점검 중')
   :'아직 점검 기록이 없어요.';
  const cards=byId('cards');
  cards.replaceChildren();
  if(!data.cards.length)cards.append(make('p','확인할 카드가 없어요.'));
  for(const card of data.cards){
   const article=make('article','');
   article.className='course-card';
   const label=card.category==='failed_run'?'실행 실패 #'+card.run_id:'마지막 보고서 뒤 새 기록 '+card.amount+'건';
   article.append(make('h4',label),make('p',localTime(card.opened_at)+' · '+(card.closed_at?'닫힘':'열림')));
   if(card.closed_at)article.append(make('p',card.resolution+' · '+localTime(card.closed_at)));
   else{
    const form=document.createElement('form');
    form.className='admin-members-search';
    const input=document.createElement('input');
    input.type='text';input.required=true;input.maxLength=300;input.placeholder='처리한 조치';
    input.setAttribute('aria-label','조치');
    const button=make('button','카드 닫기');button.className='admin-button';button.type='submit';
    form.append(input,button);article.append(form);
    form.addEventListener('submit',e=>{e.preventDefault();void command({action:'close',key:card.card_key,resolution:input.value},'카드를 닫았어요.');});
   }
   cards.append(article);
  }
  content.hidden=false;
 }
 async function refresh(){
  const current=++revision;
  try{
   const response=await request('/admin/course-operations');
   if(!response.ok)throw Error('데이터를 가져오지 못했어요.');
   const output=await response.json();
   if(current!==revision||!allowed)return false;
   data=output;
   render();
   return true;
  }catch{
   if(current===revision)status.textContent='운영 점검 기록을 불러오지 못했어요.';
   return false;
  }
 }
 async function command(input,message){
  if(busy||!allowed)return;
  busy=true;
  try{
   const response=await request('/admin/course-operations','POST',input);
   const output=await response.json();
   if(!allowed)return;
   if(!response.ok)throw Error(output.error||'기록을 저장하지 못했어요.');
   if(await refresh())status.textContent=message;
  }catch(error){
   if(allowed)status.textContent=error.message||'요청을 완료하지 못했어요.';
  }finally{busy=false;}
 }
 byId('refresh').addEventListener('click',()=>void refresh());
 byId('scan').addEventListener('click',()=>void command({action:'scan'},'실행 기록을 점검했어요.'));
 byId('review-form').addEventListener('submit',e=>{
  e.preventDefault();
  if(data?.lastReport)void command({action:'review',runId:data.lastReport.id,proposed:byId('review-input').valueAsNumber},'초안과 원본을 비교했어요.');
 });
 byId('run').addEventListener('change',updateMemo);
 notesForm.addEventListener('submit',e=>{
  e.preventDefault();
  void command({action:'memo',runId:byId('run').value,fact:byId('fact').value,unknown:byId('unknown').value,nextCheck:byId('next').value},'근거 실행 아래 조사 메모를 저장했어요.');
 });
 byId('export').addEventListener('click',()=>{
  if(!data||!allowed)return;
  const {runs,lastReport,records}=data;
  const url=URL.createObjectURL(new Blob([JSON.stringify({runs,lastReport,records},null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=url;link.download='ooootd-runs.json';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 dialog.addEventListener('close',()=>{revision++;content.hidden=true;data=null;});
 return {
  setAccess(value){allowed=value;if(!allowed&&dialog.open)dialog.close();},
  open(){
   if(!allowed)return;
   if(!dialog.open)dialog.showModal();
   status.textContent='운영 점검을 불러오는 중…';
   void refresh().then(ok=>{if(ok)status.textContent='';});
  }
 };
}
