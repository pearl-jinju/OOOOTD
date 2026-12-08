import {isPresentationControl, redirectToPresentation, watchPresentation} from '/assets/presentation-state.js';

const select = (id) => document.getElementById(id);
const rules = globalThis.OOOOTD_RULES;
const categoryName = {outer:'아우터',top:'상의',bottom:'하의',shoes:'신발'};
const currency = new Intl.NumberFormat('ko-KR');
const pageSize = 20;
const previewWeather = {temp:14,min:10,max:17,wind:0};
const categoryOrder = ['outer','top','bottom','shoes'];
let catalog = [];
let visibleCount = pageSize;
let outfitIndex = 0;

async function request(path, options) {
  const response = await fetch(path, {cache:'no-store', credentials:'same-origin', signal:AbortSignal.timeout(10000), ...options});
  if (!response.ok) throw Object.assign(new Error('Request failed'), {status:response.status});
  return response.json();
}

function post(path, content = {}) {
  return request(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(content)});
}

function httpsUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function productCard(item, eager = false) {
  const href = httpsUrl(item.sourceUrl);
  const card = document.createElement(href ? 'a' : 'article');
  card.className = 'product';
  if (href) {
    card.href = href;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
  }
  const media = document.createElement('div');
  media.className = 'product-media';
  const imageUrl = httpsUrl(item.image);
  if (imageUrl) {
    const image = document.createElement('img');
    image.src = imageUrl;
    image.alt = '';
    image.loading = eager ? 'eager' : 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), {once:true});
    media.append(image);
  }
  const body = document.createElement('div');
  body.className = 'product-body';
  const category = document.createElement('span');
  category.className = 'product-meta';
  category.textContent = categoryName[item.category] || '상품';
  const name = document.createElement('span');
  name.className = 'product-name';
  name.textContent = item.name || '상품 이름 미등록';
  const price = document.createElement('strong');
  price.className = 'product-price';
  price.textContent = Number.isFinite(item.price) && item.price > 0 ? currency.format(item.price) + '원' : '판매처 가격 확인';
  body.append(category, name, price);
  card.append(media, body);
  return card;
}

function renderCatalog() {
  const search = select('search').value.trim().toLocaleLowerCase('ko-KR');
  const category = select('category').value;
  const results = catalog.filter((item) => (!category || item.category === category)
    && (!search || String(item.name).toLocaleLowerCase('ko-KR').includes(search)));
  select('catalog-items').replaceChildren(...results.slice(0, visibleCount).map((item) => productCard(item)));
  select('catalog-note').textContent = results.length
    ? '총 ' + catalog.length + '개 중 ' + results.length + '개'
    : '조건에 맞는 상품이 없어요.';
  select('more').hidden = results.length <= visibleCount;
}

function renderLookbook() {
  const gender = select('look-audience').value;
  const categories = rules?.outerwearPolicy(previewWeather, 'daily') === 'omit' ? categoryOrder.slice(1) : categoryOrder;
  const eligible = catalog.filter((item) => rules?.genderCompatible
    ? rules.genderCompatible(item, gender)
    : (item.gender === gender || item.gender === 'unisex'));
  const pieces = categories.flatMap((category, index) => {
    const candidates = eligible.filter((item) => item.category === category);
    const matches = candidates.filter((item) => !rules || (rules.appropriate(item, 'daily', gender) && rules.suitableWeatherItem(item, previewWeather)));
    const choices = (matches.length ? matches : candidates).sort((a,b) =>
      (rules?.occasionScore(b,'daily') ?? 0) - (rules?.occasionScore(a,'daily') ?? 0));
    return choices.length ? [choices[(outfitIndex + index) % choices.length]] : [];
  });
  select('look-items').replaceChildren(...pieces.map((item) => productCard(item, true)));
  select('look-note').textContent = pieces.length ? '14°C 예시 · 일상 코디' : '이 스타일의 공개 상품을 준비 중이에요.';
  select('look-next').disabled = pieces.length === 0;
}

async function loadCatalog() {
  select('retry').hidden = true;
  select('catalog-note').textContent = '상품을 불러오는 중이에요.';
  try {
    const {items} = await request('/catalog');
    if (!Array.isArray(items) || !items.length) throw new Error('Missing catalog');
    catalog = items;
    renderLookbook();
    renderCatalog();
  } catch {
    select('catalog-note').textContent = '상품을 불러오지 못했어요.';
    select('look-note').textContent = '룩북을 만들려면 상품을 다시 불러와 주세요.';
    select('retry').hidden = false;
  }
}

for (const id of ['search','category']) select(id).addEventListener(id === 'search' ? 'input' : 'change', () => {
  visibleCount = pageSize;
  if (catalog.length) renderCatalog();
});
select('more').addEventListener('click', () => {
  const firstNewItem = visibleCount;
  visibleCount += pageSize;
  renderCatalog();
  select('catalog-items').children[firstNewItem]?.focus();
});
select('look-audience').addEventListener('change', () => {
  outfitIndex = 0;
  if (catalog.length) renderLookbook();
});
select('look-next').addEventListener('click', () => {
  outfitIndex += 1;
  renderLookbook();
});
select('retry').addEventListener('click', loadCatalog);

let signedIn = false;
let adminStatusKnown = false;
let busy = false;
let presentation;
const note = select('admin-note');
const keyInput = select('admin-key');
const adminPanel = select('admin');

function renderControls() {
  select('admin-login').hidden = signedIn;
  select('admin-controls').hidden = !signedIn;
  select('admin-login').querySelector('button').disabled = busy;
  const live = presentation?.active === true;
  select('live-link').hidden = !live;
  select('audience').hidden = !live;
  select('slide-state').textContent = live ? '발표 중 · ' + (presentation.index + 1) + ' / ' + presentation.total + '장' : '발표 대기';
  for (const button of select('commands').querySelectorAll('button')) {
    const {action} = button.dataset;
    button.disabled = busy
      || (action === 'start' && live)
      || (['prev','next','stop'].includes(action) && !live)
      || (action === 'prev' && presentation.index <= 0)
      || (action === 'next' && presentation.index >= presentation.total - 1);
  }
}

function followLivePresentation() {
  if (presentation?.active && adminStatusKnown && !signedIn && !busy && !isPresentationControl() && location.hash !== '#admin' && !adminPanel.open) {
    redirectToPresentation();
  }
}

function updatePresentation(state) {
  if (state && typeof state.active === 'boolean' && (!presentation || state.revision >= presentation.revision)) {
    presentation = state;
  }
  renderControls();
  followLivePresentation();
}

function setAdmin(result) {
  adminStatusKnown = typeof result.authenticated === 'boolean';
  signedIn = result.authenticated === true;
  note.textContent = '';
  updatePresentation(result.state);
}

select('admin-login').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  renderControls();
  const key = keyInput.value.trim();
  keyInput.value = '';
  try {
    setAdmin(await post('/prototype-admin/login', {key}));
    select('commands').querySelector('button:not(:disabled)')?.focus();
  } catch (error) {
    note.textContent = error.status === 401 ? '관리자 키를 확인해 주세요.'
      : error.status === 429 ? '잠시 후 다시 시도해 주세요.' : '로그인에 실패했어요.';
    keyInput.focus();
  } finally {
    busy = false;
    renderControls();
  }
});

select('commands').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy || !signedIn) return;
  const {action} = button.dataset;
  busy = true;
  note.textContent = '';
  renderControls();
  try {
    if (action === 'logout') {
      setAdmin(await post('/prototype-admin/logout'));
      keyInput.focus();
    } else {
      const result = await post('/prototype-admin/presentation', {action});
      updatePresentation(result.state || result);
    }
  } catch (error) {
    if (error.status === 401) {
      signedIn = false;
      note.textContent = '세션이 만료됐어요. 다시 로그인해 주세요.';
    } else {
      note.textContent = '발표 조작을 적용하지 못했어요. 다시 시도해 주세요.';
    }
  } finally {
    busy = false;
    renderControls();
    if (signedIn && button.disabled) select('commands').querySelector('button:not(:disabled)')?.focus();
    if (!signedIn) keyInput.focus();
  }
});

if (isPresentationControl() || location.hash === '#admin') adminPanel.open = true;
window.addEventListener('hashchange', () => {
  if (location.hash === '#admin') adminPanel.open = true;
  else followLivePresentation();
});
request('/prototype-admin/status').then(setAdmin).catch(() => {
  renderControls();
  note.textContent = '상태를 확인하지 못했어요. 관리자 키로 다시 시도할 수 있어요.';
});
watchPresentation('', updatePresentation);
loadCatalog();
