const roles = {member:'일반 회원',manager:'중간 관리자',admin:'관리자'};

export function connectMemberAdmin(request, onAccessLost) {
 const byId = id => document.getElementById('admin-'+id);
 const form = byId('members-search');
 const query = byId('members-query');
 const members = byId('members-rows');
 const history = byId('role-history');
 const trafficHistory = byId('traffic-history');
 const status = byId('members-status');
 const previous = byId('members-prev');
 const next = byId('members-next');
 let revision = 0;
 let offset = 0;

 async function save(member, role, button) {
  const before = revision;
  role.disabled = button.disabled = true;
  try {
   const response = await request('/admin/members','POST',{memberId:member.id,role:role.value});
   const data = await response.json();
   if (!data.accessRetained && response.ok) {
    onAccessLost(data.role);
    return;
   }
   if (before !== revision) return;
   if (!response.ok) {
    status.textContent = data.error === 'last_admin'
     ? '마지막 관리자의 권한은 해제할 수 없어요.' : '권한을 저장하지 못했어요.';
    return;
   }
   await load('권한을 저장했어요.');
  } catch {
   if (before === revision) status.textContent = '권한을 저장하지 못했어요.';
  } finally {
   role.disabled = false;
   button.disabled = role.value === member.role;
  }
 }

 async function unblock(member, button) {
  const before = revision;
  button.disabled = true;
  status.textContent = '차단을 해제하는 중…';
  try {
   const response = await request('/admin/members','POST',{memberId:member.id,action:'unblock_traffic'});
   if (before !== revision) return;
   if (!response.ok) throw Error();
   await load('계정 차단을 해제했어요.');
  } catch {
   if (before === revision) status.textContent = '차단을 해제하지 못했어요.';
  } finally {
   button.disabled = false;
  }
 }

 function addMember(member) {
  const tr = members.insertRow();
  tr.insertCell().textContent = member.name || '이름 없음';
  tr.insertCell().textContent = member.email + ' · ' + member.id.slice(-6);
  const role = document.createElement('select');
  role.className = 'city-select';
  role.setAttribute('aria-label',(member.name||member.email) + ' 권한');
  for (const [value,label] of Object.entries(roles)) role.add(new Option(label,value));
  role.value = member.role;
  tr.insertCell().append(role);
  const button = document.createElement('button');
  button.className = 'admin-button';
  button.type = 'button';
  button.textContent = '저장';
  button.disabled = true;
  role.addEventListener('change',()=>{button.disabled=role.value===member.role;});
  button.addEventListener('click',()=>save(member,role,button));
  tr.insertCell().textContent = member.blocked_at ? '차단됨 · ' + member.blocked_requests + '회 요청' : '이용 가능';
  const actions = tr.insertCell();
  actions.append(button);
  if (member.blocked_at) {
   const release = document.createElement('button');
   release.className = 'admin-button';
   release.type = 'button';
   release.textContent = '차단 해제';
   release.addEventListener('click',()=>unblock(member,release));
   actions.append(' ',release);
  }
 }

 async function load(message = '') {
  const current = ++revision;
  members.replaceChildren();
  history.replaceChildren();
  trafficHistory.replaceChildren();
  previous.disabled = next.disabled = true;
  status.textContent = '회원 목록을 불러오는 중…';
  try {
   const params = new URLSearchParams({q:query.value.trim(),offset});
   const response = await request('/admin/members?'+params);
   const data = await response.json();
   if (current !== revision) return;
   if (!response.ok) throw Error();
   for (const member of data.members) addMember(member);
   for (const event of data.history) {
    const tr = history.insertRow();
    const date = new Date(event.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
    for (const value of [date,event.actor,event.member,roles[event.role]]) tr.insertCell().textContent=value;
   }
   for (const event of data.trafficHistory ?? []) {
    const tr = trafficHistory.insertRow();
    const date = new Date(event.created_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
    const decision = event.action==='blocked' ? '차단' : '해제';
    for (const value of [date,event.member,decision,event.request_count,event.actor]) tr.insertCell().textContent=value;
   }
   previous.disabled = offset===0;
   next.disabled = !data.hasMore;
   status.textContent = message || (data.members.length ? '' : '검색 조건에 맞는 회원이 없어요.');
  } catch {
   if (current === revision) status.textContent = '회원 목록을 불러오지 못했어요.';
  }
 }

 form.addEventListener('submit',event=>{event.preventDefault();offset=0;load();});
 previous.addEventListener('click',()=>{offset=Math.max(0,offset-20);load();});
 next.addEventListener('click',()=>{offset+=20;load();});

 return {load,reset() {
  revision++;
  offset=0;
  query.value='';
  status.textContent='';
  previous.disabled=next.disabled=true;
  members.replaceChildren();
  history.replaceChildren();
  trafficHistory.replaceChildren();
 }};
}
