import { CLOTHING_COLORS } from '../shared/colors.mjs';

const categories = {
  outer: '아우터', top: '상의', bottom: '하의', shoes: '신발',
};
const purposes = {
  rainy: ['비 오는 날', /비\s*오는|비\s*맞|비를\s*맞|빗물|장마|우천|rainy/i],
  interview: ['면접', /면접|job interview/i],
  work: ['출근·격식', /출근|격식|정장|오피스|office|formal/i],
  wedding: ['결혼식 하객', /결혼식|하객|wedding/i],
  running: ['러닝', /러닝|런닝|달리기|뜀박질|running|jogging/i],
  hiking: ['등산·트레킹', /등산|트[래레]킹|하이킹|산행|hiking|trekking/i],
  beach: ['바다·휴양지', /해변|바닷가|휴양지|beach/i],
  home: ['실내', /실내|집에서|홈웨어|indoor/i],
};
const categoryAliases = {
  outer: /아우터|외투|겉옷|코트|바람막이|[자재]킷|자켓|점퍼|패딩|[가카]디건|블레이저|jacket|blazer|windbreaker/i,
  top: /상의|셔츠|블라우스|니트|스웨터|맨투맨|shirt|blouse|sweater/i,
  bottom: /하의|바지|팬츠|슬랙스|트라우저|스커트|치마|레깅스|pants|trouser|skirt/i,
  shoes: /신발|운동화|스니커즈?|구두|부츠|장화|로퍼|더비|샌들|슬리퍼|실내화|트레킹화|러닝화|등산화|footwear|shoes?|boots?|sneakers?|loafers?|sandals?|slippers?/i,
};
const colorAliases = {
  black: /검정|검[은다]|까만|까맣|블랙|black/i,
  white: /흰색|하얀|하양|화이트|\bwhite\b/i,
  grey: /회색|그레이|\bgr[ae]y\b/i,
  navy: /네이비|남색|\bnavy\b/i,
  blue: /파랑|파란|블루|\bblue\b/i,
  sky: /하늘색|스카이\s*블루|\bsky\s*blue\b/i,
  beige: /베이지|\bbeige\b/i,
  khaki: /카키|올리브|\bkhaki\b|\bolive\b/i,
  brown: /갈색|브라운|\bbrown\b/i,
  green: /초록|녹색|그린|\bgreen\b/i,
  pink: /분홍|핑크|\bpink\b/i,
  yellow: /노랑|노란|옐로우|\byellow\b/i,
  red: /빨강|빨간|레드|\bred\b/i,
};
const productTypes = [
  ['티셔츠', /티\s*셔츠|t[\s-]?shirts?|\btees?\b/i],
  ['블레이저', /블레이저|\bblazers?\b/i],
  ['바람막이', /바람막이|윈드브레이커|windbreaker/i],
  ['로퍼', /로퍼|\bloafers?\b/i],
  ['부츠', /부츠|장화|\bboots?\b/i],
  ['샌들', /샌들|\bsandals?\b/i],
  ['슬리퍼', /슬리퍼|실내화|\bslippers?\b/i],
  ['슬랙스', /슬랙스|트라우저|\bslacks?\b|\btrousers?\b/i],
];
const waterproofWording = /방수|워터\s*프루프|\bwaterproof\b|고어[\s-]*텍스|\bgore[\s-]*tex\b/i;
const waterproofQuestion = /(?:빗물|비|물|발).{0,18}(?:젖지\s*않|안\s*젖|막아|스며들지\s*않)|(?:안\s*젖는|젖지\s*않는).{0,12}(?:발|신발|옷)|keep.{0,24}dry/i;
const waterProtectionException = /windstopper|인피니엄|infinium|고어텍스와\s*유사|방수\s*아님/i;
const unspecifiedDetail = /재고|가격|예산|얼마|할인|사이즈|치수|굽\s*높이|중량|무게|소재|혼용률|착화감|미끄럼|보증|자외선|세탁|배송|방수\s*(?:등급|보장|수치)|\bip[x\d]\d*\b|\d\s*만\s*(?:원|이하|미만)|\d[\d,]*\s*원|\bstock\b|\bprice\b|\bsize\b/i;
const multipleOrExcluded = /빼고|제외|말고|않은\s*색|중에서가\s*아닌/;
const missingAnswer = '찾아온 자료에서는 질문의 조건을 확인할 근거가 없어요.';

function matchingKeys(patterns, sentence) {
  return Object.keys(patterns).filter(key => patterns[key].test(sentence));
}

export function createCatalogEvidence(items) {
  return items.map(item => {
    const color = CLOTHING_COLORS[item.color]?.[0];
    const nameAndCategory = [item.name, item.subcategory].filter(Boolean).join(' ');
    const waterMark = !waterProtectionException.test(nameAndCategory)
      ? nameAndCategory.match(waterproofWording)?.[0] : undefined;
    const occasionNames = (item.occasions || []).map(id => purposes[id]?.[0]).filter(Boolean);
    const fields = [
      '상품명 ' + item.name,
      '분류 ' + [categories[item.category], item.subcategory].filter(Boolean).join(' / '),
      color && '색상 ' + color,
      occasionNames.length && 'OOOOTD 용도 분류 ' + occasionNames.join(', '),
      waterMark && '상품명·분류 표기 ' + waterMark,
    ];
    return {
      ...item,
      waterMark,
      nameAndCategory,
      url: 'https://www.musinsa.com/products/' + item.id,
      original: fields.filter(Boolean).join(' · '),
    };
  });
}

export function describeQuestion(question) {
  const text = question.normalize('NFKC');
  const colorText = text.replace(/스카이\s*블루|\bsky\s*blue\b/gi, '하늘색');
  const category = matchingKeys(categoryAliases, text);
  const color = matchingKeys(colorAliases, colorText);
  const occasion = Object.keys(purposes).filter(key => purposes[key][1].test(text));
  const types = productTypes.filter(([, pattern]) => pattern.test(text));
  const waterproof = waterproofWording.test(text) || waterproofQuestion.test(text);

  return {
    category,
    color,
    occasion,
    types,
    waterproof,
    uncertain: unspecifiedDetail.test(text) || multipleOrExcluded.test(text)
      || category.length > 1 || color.length > 1 || types.length > 1,
  };
}

export function cosineSimilarity(left, right) {
  if (!left.length || left.length !== right.length) return 0;
  let dot = 0, leftSquares = 0, rightSquares = 0;
  for (let i = 0; i < left.length; i += 1) {
    dot += left[i] * right[i];
    leftSquares += left[i] * left[i];
    rightSquares += right[i] * right[i];
  }
  const magnitude = Math.sqrt(leftSquares * rightSquares);
  return magnitude > 0 && Number.isFinite(magnitude) && Number.isFinite(dot)
    ? Math.max(-1, Math.min(1, dot / magnitude)) : 0;
}

export function rankCatalogEvidence(documents, vectors, questionVector, conditions) {
  return documents.map((record, index) => ({
    record,
    score: cosineSimilarity(questionVector, vectors[index]),
  })).filter(({ record }) => (
    (!conditions.category.length || conditions.category.includes(record.category))
    && (!conditions.color.length || conditions.color.includes(record.color))
    && conditions.occasion.every(key => record.occasions?.includes(key))
    && (!conditions.types.length || conditions.types.some(([, rule]) => rule.test(record.nameAndCategory)))
    && (!conditions.waterproof || Boolean(record.waterMark))
  )).sort((left, right) => right.score - left.score || left.record.id - right.record.id).slice(0, 3);
}

export function answerFromEvidence(question, results, conditions) {
  const hasCondition = conditions.category.length || conditions.color.length
    || conditions.occasion.length || conditions.types.length || conditions.waterproof;
  const query = question.normalize('NFKC').toLowerCase().trim();
  const namedProduct = results.find(({ record }) => query.includes(record.name.toLowerCase()));
  if (!results.length || conditions.uncertain || (!hasCondition && !namedProduct)) {
    return { text: missingAnswer, references: [] };
  }

  const facts = [
    ...conditions.category.map(key => categories[key]),
    ...conditions.color.map(key => CLOTHING_COLORS[key][0]),
    ...conditions.occasion.map(key => '용도 분류 ' + purposes[key][0]),
    ...conditions.types.map(([label]) => label),
    conditions.waterproof && '방수 관련 표기',
  ].filter(Boolean);
  return {
    text: facts.length
      ? '공개 상품 기록에서 ' + facts.join(' · ') + ' 조건을 확인할 수 있어요.'
      : '공개 상품 기록에서 질문에 나온 상품을 찾았어요.',
    references: facts.length ? results.map(({ record }) => record.id) : [namedProduct.record.id],
  };
}

export function makeEvidencePrompt(question, results) {
  const sources = results.map(({ record, score }, index) =>
    '[' + (index + 1) + '] ' + record.original + '\n' + record.url + ' · 코사인 유사도 ' + score.toFixed(3));
  return [
    '아래 자료만 근거로 답과 이유를 쓰고 근거 번호를 표시해 줘. 자료에서 확인할 수 없으면 근거가 없다고 답해 줘.',
    '질문\n' + question,
    '찾아온 자료\n' + (sources.join('\n\n') || '없음'),
  ].join('\n\n');
}
