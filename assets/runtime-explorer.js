const flows = {
  outfit: [
    ['브라우저','지역과 용도 선택','날짜, 지역, 용도와 내 옷을 사용할 범위를 고릅니다.','index.html'],
    ['Neon Functions','데이터 요청 처리','서버가 공개 상품과 날씨 요청을 처리하고 내 옷장 요청의 소유자를 확인합니다.','GET /catalog · GET /weather · GET /closet'],
    ['데이터 조회','Open-Meteo·PostgreSQL','날씨는 Open-Meteo에서, 카탈로그와 옷장 정보는 PostgreSQL에서 가져옵니다.','backend/app.mjs'],
    ['룩북','브라우저에서 조합','받아온 목록을 기온과 용도에 맞게 추려 룩북을 구성합니다.','shared/outfits.mjs · index.html'],
  ],
  closet: [
    ['카메라·사진 선택','옷 사진과 이름 입력','휴대폰 카메라로 찍거나 사진을 선택하고 옷 이름을 적습니다.','index.html'],
    ['브라우저','분류 후보 확인','사진을 분석해 색상과 의류 분류 후보를 제안하고 수정할 수 있게 합니다.','frontend/photo-analysis.mjs'],
    ['Neon Functions','세션 검증과 저장','등록할 때 서버가 세션을 검증하고 사용자별 옷장에 항목을 저장합니다.','POST /closet'],
    ['Neon 저장소','사진과 옷 정보 보관','옷 정보와 비공개 사진을 저장하고 소유권을 확인한 요청에 사진 링크를 제공합니다.','PostgreSQL · Object Storage'],
  ],
  chat: [
    ['브라우저','말하거나 직접 입력','코디 조건을 입력합니다. 말하기로 받은 전사 결과는 보낼 때까지 편집할 수 있어요.','AI 코디 채팅'],
    ['Neon Functions','세션과 입력 확인','서버가 세션과 요청을 검사한 뒤 조건 해석이나 음성 전사를 처리합니다.','POST /chat/interpret · POST /chat/transcribe'],
    ['Gemini','조건 해석·음성 전사','날짜·용도·제외할 품목을 읽거나 음성을 글로 바꿉니다. 텍스트 해석에는 규칙 기반 대체 경로가 있어요.','backend/app.mjs'],
    ['룩북','코디 조건 반영','확인된 조건을 브라우저의 추천 코드에 전달해 조합이나 상품 검색 조건을 갱신합니다.','index.html'],
  ],
  catalog: [
    ['Neon 예약','매주 월요일 오전 9시 설정','주간 수집의 설정 시각입니다. 이 화면의 재생 버튼은 처리 순서를 보여줍니다.','weekly-catalog · 한국시간'],
    ['수집기','무신사 공개 상품 조회','최신·인기 목록에서 상품을 모으고 분류와 추천 후보 수를 확인합니다.','POST /cron/catalog · backend/catalog.mjs'],
    ['PostgreSQL','검증한 상품 반영','검증을 통과한 상품을 반영하고 확인된 품절을 처리합니다. 실패하면 직전 정상 목록을 유지합니다.','catalog_items · agent_runs'],
    ['추천의상 탭','공개 목록 표시','브라우저에서 공개 목록을 받아 이름, 분류, 코디 용도, 가격으로 검색합니다.','GET /catalog'],
  ],
};

const root = document.querySelector('.runtime-explorer');
const modes = root.querySelector('.runtime-modes');
const nodes = [...root.querySelectorAll('.runtime-route li')];
const details = root.querySelector('.runtime-details');
const buttons = [...modes.querySelectorAll('button')];
const previous = root.querySelector('#runtime-prev');
const next = root.querySelector('#runtime-next');
const playButton = root.querySelector('#runtime-play');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let flow = 'outfit', index = 0, timer;

function render(announce = false) {
  const steps = flows[flow];
  nodes.forEach((node, i) => {
    node.firstElementChild.textContent = steps[i][0];
    node.lastElementChild.textContent = steps[i][1];
    if (i === index) node.setAttribute('aria-current','step');
    else node.removeAttribute('aria-current');
  });
  const [name, title, text, source] = steps[index];
  root.querySelector('.runtime-step-title').textContent = title;
  root.querySelector('.runtime-step-text').textContent = text;
  root.querySelector('.runtime-step-source').textContent = source;
  root.querySelector('#runtime-progress').textContent = (index + 1) + ' / ' + steps.length;
  previous.disabled = index === 0;
  next.disabled = index === steps.length - 1;
  playButton.textContent = timer ? '일시정지' : index === steps.length - 1 ? '다시 재생' : '재생';
  if (announce) root.querySelector('.runtime-announcement').textContent = (index + 1) + '단계 ' + name + '. ' + title;
}
function stop() {
  window.clearInterval(timer);
  timer = undefined;
}
function start() {
  stop();
  if (index === flows[flow].length - 1) index = 0;
  timer = window.setInterval(() => {
    index++;
    if (index === flows[flow].length - 1) stop();
    render();
  }, 2600);
  render();
}
function selectFlow(button) {
  observer?.disconnect();
  stop();
  flow = button.dataset.flow;
  index = 0;
  buttons.forEach(option => option.setAttribute('aria-pressed', String(option === button)));
  if (!motion.matches) start();
  render(true);
}
function step(delta) {
  observer?.disconnect();
  stop();
  index = Math.max(0, Math.min(flows[flow].length - 1, index + delta));
  render(true);
}

let observer;
buttons.forEach(button => button.addEventListener('click', () => selectFlow(button)));
previous.addEventListener('click', () => step(-1));
next.addEventListener('click', () => step(1));
playButton.addEventListener('click', () => {
  observer?.disconnect();
  if (timer) { stop(); render(true); }
  else start();
});
motion.addEventListener('change', () => {
  if (motion.matches && timer) { stop(); render(); }
});
window.addEventListener('pagehide', () => { stop(); render(); });
modes.hidden = false;
details.hidden = false;
render();
if ('IntersectionObserver' in window) {
  observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    if (!motion.matches) start();
  }, {threshold: 0.25});
  observer.observe(modes);
}
