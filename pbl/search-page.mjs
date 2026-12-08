const form = document.getElementById('catalog-question');
const question = document.getElementById('question');
const submit = form.querySelector('button');
const preview = document.getElementById('result-preview');
const title = document.getElementById('search-question');
const status = document.getElementById('search-status');
const results = document.getElementById('search-results');
const answerPanel = document.getElementById('answer-panel');
const answerText = document.getElementById('search-answer');
const answerReferences = document.getElementById('answer-references');
const promptPanel = document.getElementById('prompt-panel');
const promptField = document.getElementById('evidence-prompt');
const copyStatus = document.getElementById('copy-status');
let worker;
let modelReady = false;

function showError() {
  status.textContent = '검색 모델을 준비하지 못했어요. 연결을 확인한 뒤 다시 검색해 주세요.';
  submit.disabled = false;
}

function renderResult(data) {
  const { answer, count, collectedOn, prompt, results: ranked } = data;
  const numberById = new Map(ranked.map(({ record }, index) => [record.id, index + 1]));
  modelReady = true;
  status.textContent = '공개 기록 ' + count + '건 · ' + collectedOn + ' · '
    + (ranked.length ? '상위 ' + ranked.length + '건' : '조건에 맞는 기록 없음');
  answerText.textContent = answer.text;
  answerReferences.replaceChildren();
  answerReferences.hidden = !answer.references.length;
  if (answer.references.length) answerReferences.append('답변 근거 ');
  for (const id of answer.references) {
    const link = document.createElement('a');
    link.href = '#evidence-' + id;
    link.textContent = '[' + numberById.get(id) + ']';
    answerReferences.append(link);
  }
  answerPanel.hidden = false;
  for (const { record, score } of ranked) {
    const row = document.createElement('li');
    const heading = document.createElement('div');
    const name = document.createElement('a');
    const points = document.createElement('strong');
    const original = document.createElement('p');
    row.id = 'evidence-' + record.id;
    heading.className = 'result-heading';
    name.textContent = '[' + numberById.get(record.id) + '] ' + record.name;
    name.href = record.url;
    name.target = '_blank';
    name.rel = 'noopener noreferrer';
    points.textContent = '유사도 ' + score.toFixed(3);
    original.textContent = record.original;
    heading.append(name, points);
    row.append(heading, original);
    results.append(row);
  }
  promptField.value = prompt;
  promptPanel.hidden = false;
  submit.disabled = false;
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./search-worker.mjs', import.meta.url), { type: 'module' });
  worker.addEventListener('message', ({ data }) => {
    if (data.kind === 'indexProgress') {
      status.textContent = '공개 상품 기록을 비교할 준비를 하고 있어요. ' + data.ready + ' / ' + data.count;
    }
    if (data.kind === 'result') renderResult(data);
    if (data.kind === 'error') showError();
  });
  worker.addEventListener('error', () => {
    worker.terminate();
    worker = undefined;
    modelReady = false;
    showError();
  });
  return worker;
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const query = question.value.trim();
  if (!query || submit.disabled) return;
  submit.disabled = true;
  preview.hidden = false;
  title.textContent = query;
  status.textContent = modelReady ? '질문과 가까운 상품을 찾고 있어요.' : '첫 검색을 위해 모델을 불러오는 중이에요.';
  results.replaceChildren();
  answerPanel.hidden = true;
  promptPanel.hidden = true;
  promptPanel.open = false;
  copyStatus.textContent = '';
  try {
    getWorker().postMessage(query);
  } catch {
    showError();
  }
});

document.getElementById('copy-prompt').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(promptField.value);
    copyStatus.textContent = '복사했어요.';
  } catch {
    promptField.focus();
    promptField.select();
    copyStatus.textContent = '선택한 문장을 직접 복사해 주세요.';
  }
});
