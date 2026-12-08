import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  answerFromEvidence, cosineSimilarity, createCatalogEvidence, describeQuestion,
  makeEvidencePrompt, rankCatalogEvidence,
} from '../pbl/search.mjs';

const snapshot = JSON.parse(await readFile(new URL('../pbl/catalog-evidence.json', import.meta.url)));
const documents = createCatalogEvidence(snapshot.items);
const rankingVectors = documents.map(record => {
  if (record.id === 4658532) return [1, 0]; // Strong unrelated semantic hit.
  if (record.id === 5574953) return [1, 0.05];
  if (record.id === 3992490) return [1, 0.1];
  if (record.id === 7261903) return [1, 0.2];
  return [0, 1];
});

test('cosine similarity uses directions and handles invalid and zero vectors', () => {
  assert.equal(cosineSimilarity([1, 0], [3, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 5]), 0);
  assert.equal(cosineSimilarity([1, 0], [-1, 0]), -1);
  assert.equal(cosineSimilarity([1, 0], [0, 0]), 0);
  assert.equal(cosineSimilarity([1, 0], [1]), 0);
});

test('explicit and paraphrased waterproof searches keep the highest eligible evidence', () => {
  assert(documents.length >= 15);
  assert.equal(new Set(documents.map(item => item.id)).size, documents.length);
  for (const question of ['비 오는 날 검정 방수 신발', '빗물에 발이 젖지 않는 검은색 신발']) {
    const criteria = describeQuestion(question);
    assert.equal(criteria.waterproof, true);
    const results = rankCatalogEvidence(documents, rankingVectors, [1, 0], criteria);
    assert.deepEqual(results.map(({ record }) => record.id), [5574953, 3992490, 7261903]);
    assert(results.every(({ record }) => record.category === 'shoes' && record.color === 'black' && record.waterMark));
    const answer = answerFromEvidence(question, results, criteria);
    assert.deepEqual(answer.references, [5574953, 3992490, 7261903]);
    const prompt = makeEvidencePrompt(question, results);
    for (const { record } of results) assert(prompt.includes(record.original));
    assert.doesNotMatch(prompt, /허그 퍼 룸슈즈/);
  }
});

test('missing products and unrecorded detailed claims produce an explicit fallback', () => {
  const ipQuestion = '검정 방수 신발 중 IP68 인증을 받은 상품';
  const ipCriteria = describeQuestion(ipQuestion);
  const ipResults = rankCatalogEvidence(documents, rankingVectors, [1, 0], ipCriteria);
  assert.equal(ipResults.length, 3);
  assert.deepEqual(answerFromEvidence(ipQuestion, ipResults, ipCriteria).references, []);
  assert.match(answerFromEvidence(ipQuestion, ipResults, ipCriteria).text, /근거가 없어요/);
  const colorQuestion = '분홍색 방수 신발';
  const colorCriteria = describeQuestion(colorQuestion);
  const colorResults = rankCatalogEvidence(documents, rankingVectors, [1, 0], colorCriteria);
  assert.equal(colorResults.length, 0);
  assert.match(answerFromEvidence(colorQuestion, colorResults, colorCriteria).text, /근거가 없어요/);
});

test('wind-resistant GORE-TEX WINDSTOPPER wording alone is insufficient', () => {
  const [document] = createCatalogEvidence([{
    id: 1, category: 'outer', color: 'black', name: 'GORE-TEX WINDSTOPPER Utility Jacket',
    occasions: ['rainy'], subcategory: '기타 아우터',
  }]);
  assert.equal(document.waterMark, undefined);
  assert.deepEqual(rankCatalogEvidence([document], [[1, 0]], [1, 0], describeQuestion('검정 방수 재킷')), []);
});
