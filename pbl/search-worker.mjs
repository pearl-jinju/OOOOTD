import { answerFromEvidence, createCatalogEvidence, describeQuestion, makeEvidencePrompt, rankCatalogEvidence } from './search.mjs';
import { embedPassages, embedQuestion, getEncoder } from './embedding.mjs';

let indexRequest;
async function loadIndex(encoder) {
  const response = await fetch(new URL('./catalog-evidence.json', import.meta.url));
  if (!response.ok) throw new Error('Public evidence not available');
  const { items, collectedOn } = await response.json();
  const documents = createCatalogEvidence(items);
  const vectors = await embedPassages(encoder, documents, (ready, count) => {
    self.postMessage({ kind: 'indexProgress', ready, count });
  });
  return { documents, vectors, collectedOn };
}

self.addEventListener('message', async ({ data: question }) => {
  try {
    const encoder = await getEncoder();
    indexRequest ??= loadIndex(encoder).catch(error => {
      indexRequest = undefined;
      throw error;
    });
    const { documents, vectors, collectedOn } = await indexRequest;
    const questionVector = await embedQuestion(encoder, question);
    const conditions = describeQuestion(question);
    const results = rankCatalogEvidence(documents, vectors, questionVector, conditions);
    const answer = answerFromEvidence(question, results, conditions);
    const prompt = makeEvidencePrompt(question, results);
    self.postMessage({
      kind: 'result',
      answer,
      prompt,
      results,
      count: documents.length,
      collectedOn,
    });
  } catch {
    self.postMessage({ kind: 'error' });
  }
});
