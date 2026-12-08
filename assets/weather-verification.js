
const decisions = {
 allowed:'허용', permission_denied:'권한 차단', authentication_required:'로그인 필요',
 authorization_unavailable:'권한 확인 실패', invalid_city:'지역 오류', provider_failed:'제공자 실패',
};

export function connectWeatherVerification(operate) {
 const dashboard = document.querySelector('[data-operations-view="overview"]');
 if (!dashboard) return () => {};
 const panel = document.createElement('section');
 panel.className = 'admin-flow';
 panel.setAttribute('aria-labelledby','weather-provider-heading');
 const title = document.createElement('h4');
 title.id = 'weather-provider-heading';
 title.textContent = '날씨 제공자 연결 확인';
 const guide = document.createElement('p');
 guide.textContent = '현재 선택한 지역의 날씨를 Open-Meteo에 한 번 요청하고 권한 판정과 실행 ID를 표시합니다.';
 const button = document.createElement('button');
 button.className = 'admin-button';
 button.type = 'button';
 button.textContent = '실제 제공자 확인';
 const status = document.createElement('p');
 status.setAttribute('role','status');
 panel.append(title,guide,button,status);
 panel.hidden = true;
 dashboard.append(panel);

 let generation = 0;
 button.addEventListener('click',async () => {
  const current = ++generation;
  const run = crypto.randomUUID();
  const city = document.getElementById('city-select').value;
  button.disabled = true;
  status.textContent = '확인 중 · 실행 ID ' + run;
  try {
   const params = new URLSearchParams({run,city});
   const response = await operate('/weather/verification?'+params,'POST');
   const {audit} = await response.json();
   if (current !== generation) return;
   if (!audit || audit.runId !== run) throw Error('Weather verification unavailable');
   const time = new Date(audit.time).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
   const alias = {admin:'관리자',member:'회원',guest:'게스트',anonymous:'비로그인'}[audit.accountAlias] ?? '확인 불가';
   status.textContent = '실행 ID ' + audit.runId + ' · ' + time + ' · ' + alias +
    ' · 날씨 제공자 확인 · ' + (decisions[audit.decision] ?? '확인 불가') +
    ' · 호출 ' + audit.providerCalls + '회';
  } catch {
   if (current === generation) status.textContent = '확인 결과를 받지 못했어요. · 실행 ID ' + run;
  } finally {
   if (current === generation) button.disabled = false;
  }
 });

 return function setAccess(allowed) {
  panel.hidden = !allowed;
  if (!allowed) {
   generation++;
   button.disabled = false;
   status.textContent = '';
  }
 };
}
