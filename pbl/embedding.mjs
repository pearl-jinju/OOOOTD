const modelId = 'exp-models/dragonkue-KoEn-E5-Tiny-ONNX';
const revision = '5cf599a';
const runtime = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
const batchSize = 8;

let encoderRequest;
async function createEncoder() {
  const { env, pipeline } = await import(runtime);
  env.allowLocalModels = false;
  env.backends.onnx.wasm.numThreads = 1;
  return pipeline('feature-extraction', modelId, {
    device: 'wasm',
    dtype: 'fp32',
    model_file_name: 'model_qint8_arm64',
    revision,
  });
}

export function getEncoder() {
  encoderRequest ??= createEncoder().catch(error => {
    encoderRequest = undefined;
    throw error;
  });
  return encoderRequest;
}

export async function embedPassages(encoder, documents, onProgress) {
  const vectors = [];
  for (let start = 0; start < documents.length; start += batchSize) {
    const passages = documents.slice(start, start + batchSize).map(({ original }) => 'passage: ' + original);
    const output = await encoder(passages, { pooling: 'mean', normalize: true });
    vectors.push(...output.tolist());
    onProgress?.(vectors.length, documents.length);
  }
  return vectors;
}

export async function embedQuestion(encoder, question) {
  const output = await encoder(['query: ' + question], { pooling: 'mean', normalize: true });
  return output.tolist()[0];
}
