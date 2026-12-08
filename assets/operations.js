import {connectMemberAdmin} from './member-admin.js?v=member-traffic';
import {connectWeatherVerification} from './weather-verification.js?v=course';
import {fetchAutomationRuns,formatRunTime,renderAutomationReports,runStatus} from './automation-report.js?v=catalog-rollup';
import {attachLaunchMember} from './site-launch.js?v=1';
import {createPresentationTransport} from './presentation-state.js';

export async function memberApiHeaders(auth) {
 if (!auth) return {};
 try {
  const {data} = await auth.getSession();
  if (!data?.user) return {};
  let token = data.session?.token;
  if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) token = (await auth.token()).data?.token;
  return token ? {'X-OOOOTD-Member':token} : {};
 } catch {
  return {};
 }
}

export function connectOperations(auth, apiUrl, presentation, request = createPresentationTransport({apiUrl})) {
 const panel = document.getElementById('operations');
 const open = document.getElementById('operations-open');
 const status = document.getElementById('operations-status');
 const report = document.getElementById('operations-report');
 const accountStatus = document.getElementById('operations-account-status');
 const filter = document.getElementById('operations-member-filter');
 const memberSelect = document.getElementById('operations-member-select');
 const sectionTitle = document.getElementById('operations-section-title');
 const sectionButtons = [...panel.querySelectorAll('[data-operations-section]')];
 const views = [...panel.querySelectorAll('[data-operations-view]')];
 const automation = document.getElementById('operations-automation-reports');
 const sourcePanel = document.getElementById('operations-run-source');
 const memberViews = new Set(['logins','visits','searches','closet']);
 let revision = 0;
 let selectedView = 'overview';
 let reportAvailable = false;
 let canManageRoles = false;
 const manageButton = panel.querySelector('[data-operations-section="members"]');
 const launchPresentation = document.getElementById('presentation-launch');
 const courseOpen = document.getElementById('course-open');
 let courseUi;

 async function authorizedRequest(session,path,method = 'GET',body) {
  const send = token => request(path,{
   method, headers:{Authorization:'Bearer '+token,...(body ? {'Content-Type':'application/json'} : {})},
   body:body ? JSON.stringify(body) : undefined,
  });
  const sessionToken = session.data.session?.token;
  let response;
  if (typeof sessionToken==='string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(sessionToken)) {
   response = await send(sessionToken);
  }
  if (!response || response.status===401) {
   const result = await auth.token();
   const token = result.data?.token;
   if (result.error || !token) {
    if (response?.status === 401) return response;
    throw Error('Session token unavailable');
   }
   if (token!==sessionToken || !response) response=await send(token);
  }
  return response;
 }

 async function operate(path,method,body) {
  const session=await auth.getSession();
  if (session.error) throw Error('Member session unavailable');
  if (!session.data?.user) return Response.json({error:'로그인이 필요합니다.'},{status:401});
  return authorizedRequest(session,path,method,body);
 }
 const setWeatherVerificationAccess = connectWeatherVerification(operate);
 courseOpen.addEventListener('click',async()=>{
  if(!canManageRoles)return;
  try{
   const {connectCourseOperations}=await import('./course-operations.js');
   if(!canManageRoles)return;
   courseUi??=connectCourseOperations(operate);
   courseUi.setAccess(true);
   courseUi.open();
  }catch{
   accountStatus.textContent='?? ?? ??? ?? ????.';
  }
 });
 launchPresentation.addEventListener('click',()=>presentation?.open(false));
 const memberAdmin=connectMemberAdmin(operate,async role => {
  panel.close();
  await refresh();
  accountStatus.textContent=role==='manager' ? '중간 관리자 권한으로 변경됐어요.' : '일반 회원 권한으로 변경됐어요.';
 });

 function setAccess(admin, fullAdmin) {
  open.hidden = !admin;
  canManageRoles = admin && fullAdmin;
  manageButton.hidden = !canManageRoles;
  launchPresentation.hidden = !presentation || !canManageRoles;
  presentation?.setAdmin(canManageRoles ? operate : null);
  setWeatherVerificationAccess(canManageRoles);
  courseOpen.hidden=!canManageRoles;
  courseUi?.setAccess(canManageRoles);
 }

 function showView(section) {
  if (section==='members' && !canManageRoles) section='overview';
  selectedView = section;
  for (const button of sectionButtons) {
   const active = button.dataset.operationsSection === section;
   if (active) {
    button.setAttribute('aria-current','page');
    sectionTitle.textContent = button.textContent;
   } else {
    button.removeAttribute('aria-current');
   }
  }
  for (const view of views) view.hidden = view.dataset.operationsView !== section;
  filter.hidden = !reportAvailable || !memberViews.has(section);
  panel.querySelector('.admin-body').scrollTop = 0;
 }
 for (const button of sectionButtons) {
  button.addEventListener('click',() => {
   showView(button.dataset.operationsSection);
   if (selectedView==='members') memberAdmin.load();
  });
 }

 async function recordSearch(query) {
  const session = await auth.getSession();
  if (session.error) return;
  const user = session.data?.user;
  const sessionToken = session.data?.session?.token;
  const validSessionToken = typeof sessionToken === 'string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(sessionToken);
  const body = JSON.stringify({id:crypto.randomUUID(),type:'search',query});
  const send = token => fetch(apiUrl + '/site/activity', {
   method:'POST', headers:{'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {})},
   body, signal:AbortSignal.timeout(8000),
  });
  if (!user) {
   await send(null);
   return;
  }
  if (validSessionToken && (await send(sessionToken)).status !== 401) return;
  const result = await auth.token();
  if (!result.error && result.data?.token) await send(result.data.token);
 }
 document.getElementById('catalog-search-form').addEventListener('submit', event => {
  event.preventDefault();
  const query = document.getElementById('catalog-search').value.trim();
  if (query) recordSearch(query).catch(() => {});
 });
 void (async () => {
  const {data} = await auth.getSession();
  if (!data?.user) return;
  const token = data.session?.token;
  attachLaunchMember(typeof token==='string' && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)
   ? token : (await auth.token()).data?.token);
 })().catch(() => {});

 function rows(id, records, keys) {
  const body = document.getElementById(id);
  body.replaceChildren();
  for (const record of records) {
   const row = body.insertRow();
   for (const key of keys) row.insertCell().textContent = record[key] ?? '—';
  }
 }

 function openRunSource(run) {
  document.getElementById('operations-run-source-meta').textContent =
   [`실행 #${run.id}`,formatRunTime(run.created_at),runStatus[run.status] ?? run.status].join(' · ');
  document.getElementById('operations-run-source-details').textContent = JSON.stringify(run.details,null,2);
  sourcePanel.hidden = false;
  showView('catalog');
  sourcePanel.focus();
 }

 async function refresh(loadReport = false) {
  const current = ++revision;
  if (!loadReport) {
   open.hidden = true;
   reportAvailable = false;
   canManageRoles = false;
   manageButton.hidden = true;
   launchPresentation.hidden = true;
   courseOpen.hidden = true;
   courseUi?.setAccess(false);
   setWeatherVerificationAccess(false);
   memberAdmin.reset();
   memberSelect.value = '';
   sourcePanel.hidden = true;
   document.getElementById('operations-run-source-details').replaceChildren();
   automation.replaceChildren();
   showView('overview');
  }
  report.hidden = true;
  status.textContent = loadReport ? '운영 데이터를 불러오는 중…' : '';
  accountStatus.textContent = '';
  for (const id of ['operations-traffic','operations-runs','operations-catalog','operations-member-logins','operations-visits','operations-searches','operations-closet-activity']) {
   document.getElementById(id).replaceChildren();
  }
  try {
   const session = await auth.getSession();
   if (current !== revision) return;
   if (!session.data?.user) {
    setAccess(false, false);
    panel.close();
    return;
   }
   const memberId = memberSelect.value;
   const accessPath = loadReport
    ? '/admin/operations' + (memberId ? '?member='+encodeURIComponent(memberId) : '')
    : '/member/activity';
   const response = await authorizedRequest(session,accessPath,loadReport ? 'GET' : 'POST');
   const data = await response.json();
   if (current !== revision) return;
   if (!response.ok) {
    if (response.status === 401 || response.status === 403) setAccess(false, false);
    if (data.code==='member_traffic_blocked') {
     (loadReport ? status : accountStatus).textContent = data.error;
     return;
    }
    if (response.status !== 403 || loadReport) throw Error('Admin request failed');
    return;
   }
   if (!loadReport) {
    setAccess(data.admin === true, data.canManageRoles === true);
    return;
   }
   setAccess(true, data.canManageRoles === true);
   if (selectedView==='members' && !canManageRoles) {
    memberAdmin.reset();
    showView('overview');
   }
   const options = data.members ?? [];
   memberSelect.replaceChildren(new Option('전체 회원과 비회원',''),new Option('비회원','guest'),
    ...options.map(member=>new Option(
     [member.name,member.member,member.id.slice(-6)].filter(Boolean).join(' · '),member.id)));
   memberSelect.value = memberId;
   const memberLogins = data.memberLogins ?? [];
   document.getElementById('operations-member-empty').hidden = memberLogins.length > 0;
   rows('operations-member-logins', memberLogins.map(event => ({
    ...event, created_at: new Date(event.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),
   })), ['created_at','member']);
   for (const [type,keys] of [['visits',['created_at','member']],['searches',['created_at','member','search_term']]]) {
    const events = data[type] ?? [];
    document.getElementById('operations-'+type+'-empty').hidden = events.length > 0;
    rows('operations-'+type, events.map(event=>({
     ...event, created_at:new Date(event.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),
    })), keys);
   }
   const closetActivity = data.closetActivity ?? [];
   document.getElementById('operations-closet-empty').hidden = closetActivity.length > 0;
   const categoryLabels = {outer:'아우터',top:'상의',bottom:'하의',shoes:'신발'};
   rows('operations-closet-activity', closetActivity.map(event=>({
    ...event,
    created_at:new Date(event.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),
    action:event.action==='added'?'추가':'삭제',
    category:categoryLabels[event.category]??event.category,
   })), ['created_at','member','action','category','garment_name']);
   rows('operations-traffic', data.traffic, ['method','route','status','requests','avg_ms','max_ms']);
   rows('operations-runs', data.runs.map(run => ({
    ...run, created_at: new Date(run.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}),
   })), ['created_at','kind','status','collected','retired','count']);
   rows('operations-catalog', data.catalog, ['category','products']);
   document.getElementById('operations-metric-members').textContent = options.filter(member=>!member.id.startsWith('device:')).length.toLocaleString('ko-KR');
   document.getElementById('operations-metric-requests').textContent =
    data.traffic.reduce((total,row)=>total + row.requests,0).toLocaleString('ko-KR');
   document.getElementById('operations-metric-products').textContent =
    data.catalog.reduce((total,row)=>total + row.products,0).toLocaleString('ko-KR');
   reportAvailable = true;
   report.hidden = false;
   status.textContent = '';
   filter.hidden = !memberViews.has(selectedView);
   if (selectedView==='members') memberAdmin.load();
   if (Array.isArray(data.automationReports)) {
    renderAutomationReports(automation,data.automationReports,null,openRunSource);
    void fetchAutomationRuns().then(history => {
     if (current === revision) renderAutomationReports(automation,data.automationReports,history,openRunSource);
    }).catch(() => {});
   }
  } catch {
   if (current !== revision) return;
   if (panel.open) status.textContent = '운영 데이터를 불러오지 못했습니다.';
   else accountStatus.textContent = '계정 권한을 확인하지 못했어요. 내 계정 메뉴를 다시 열어 주세요.';
  }
 }

 document.getElementById('account-menu').addEventListener('click', () => {
  if (!document.getElementById('account-content').hidden && open.hidden) refresh();
 });
 open.addEventListener('click', () => {
  if (!panel.open) panel.showModal();
  refresh(true);
 });
 document.getElementById('operations-refresh').addEventListener('click',() => refresh(true));
 memberSelect.addEventListener('change',() => refresh(true));
 return refresh;
}
