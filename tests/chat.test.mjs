import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatHandler,interpretLocally,validateChatIntent} from '../backend/chat.mjs';
import {MAX_FORECAST_DAY_OFFSET} from '../shared/forecast-days.mjs';

const reply=(data,status=200)=>({data,status});
const interpret=(message,context)=>new Request('https://test.invalid/chat/interpret',{
 method:'POST',body:JSON.stringify({message,context})
});

test('Korean fallback returns only new, supported conditions',()=>{
 assert.deepEqual(interpretLocally('내일 서울에서 면접 코디 추천해줘'),{
  day:'tomorrow',city:'Seoul',occasion:'interview',action:'recommend'
 });
 assert.deepEqual(interpretLocally('검정색 바지는 빼고 조금 더 편하게'),{
  avoidColor:'black',avoidCategory:'bottom',style:'comfortable',action:'recommend'
 });
 assert.deepEqual(interpretLocally('비 오는 날 신을 신발이 없는데 5만 원 안에서 찾아줘'),{
  occasion:'rainy',budget:50000,category:'shoes',action:'shop'
 });
 assert.equal(interpretLocally('내 옷만 써서 출근룩 추천해줘').mode,'owned');
});

test('Korean relative dates keep the requested city, occasion and API date bounds',()=>{
 const expected={action:'recommend',dayOffset:7,city:'Daegu',occasion:'shopping'};
 for(const message of ['7일뒤 대구 나들이','7 일 후에 대구 나들이','일주일 뒤 대구 나들이']){
  assert.deepEqual(interpretLocally(message),expected);
 }
 assert.deepEqual(interpretLocally('모레 면접 코디'),{dayOffset:2,occasion:'interview',action:'recommend'});
 assert.equal(interpretLocally('0일 뒤 대구 나들이').day,'today');
 assert.equal(interpretLocally('1일 후 대구 나들이').day,'tomorrow');
 assert.equal(interpretLocally(MAX_FORECAST_DAY_OFFSET+'일 뒤 대구 나들이').dayOffset,MAX_FORECAST_DAY_OFFSET);
 for(const offset of [-1,1.5,MAX_FORECAST_DAY_OFFSET+1]){
  const intent=interpretLocally(offset+'일 뒤 대구 나들이');
  assert.equal(intent.action,'clarify');
  assert.match(intent.reply,new RegExp(MAX_FORECAST_DAY_OFFSET+'일 뒤'));
 }
 assert.deepEqual(validateChatIntent({day:'tomorrow',dayOffset:7}),{dayOffset:7});
 assert.deepEqual(validateChatIntent({day:'today',dayOffset:1}),{day:'tomorrow'});
 assert.deepEqual(validateChatIntent({day:'today',dayOffset:'7'}),{day:'today'});
 assert.deepEqual(validateChatIntent({dayOffset:MAX_FORECAST_DAY_OFFSET+1}),{});
});

test('an explicit relative forecast keeps its date, city and occasion if Gemini misreads it',async()=>{
 const message='7일뒤 대구 나들이';
 const path='/chat/interpret';
 const intent={action:'recommend',dayOffset:7,city:'Daegu',occasion:'shopping'};
 const modelIntents=[
  {action:'recommend',day:'tomorrow',city:'Seoul',occasion:'date'},
  {action:'clarify',reply:'날짜를 다시 알려 주세요.'},
 ];
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test'},
  fetchImpl:async (url,options)=>{
   const payload=JSON.parse(options.body);
   assert.equal(payload.generationConfig.responseJsonSchema.properties.dayOffset.type,'integer');
   const text=JSON.stringify(modelIntents.shift());
   return Response.json({candidates:[{content:{parts:[{text}]}}]});
  }
 });
 const outOfRange=await run(interpret((MAX_FORECAST_DAY_OFFSET+1)+'일 뒤 대구 나들이'),path,'user',reply);
 assert.equal(outOfRange.data.intent.action,'clarify');
 assert.equal(modelIntents.length,2);
 for(const source of ['gemini','local']){
  const result=await run(interpret(message,{day:'today',city:'Seoul',occasion:'date'}),path,'user',reply);
  assert.deepEqual(result,{status:200,data:{intent,source}});
 }
 assert.deepEqual((await createChatHandler({env:{}})(interpret(message),path,'user',reply)).data,{intent,source:'local'});
});

test('Gemini receives only validated context and cannot supply IDs, links or new tools',async()=>{
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test-flash'},
  fetchImpl:async (url,options)=>{
   assert.match(url,/gemini-test-flash:generateContent$/);
   assert.equal(options.headers['x-goog-api-key'],'test');
   const payload=JSON.parse(options.body);
   assert.equal(payload.generationConfig.responseJsonSchema.additionalProperties,false);
   assert.deepEqual(JSON.parse(payload.contents[0].parts[0].text).context,{city:'Seoul'});
   return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({
    action:'recommend',occasion:'interview',id:42,include:'https://example.invalid',price:1
   })}]}}]});
  }
 });
 const result=await run(interpret('면접룩',{city:'Seoul',id:42,action:'help'}),'/chat/interpret','user',reply);
 assert.deepEqual(result,{status:200,data:{intent:{action:'recommend',occasion:'interview'},source:'gemini'}});
 assert.deepEqual(validateChatIntent({action:'fetch',budget:'50000',avoidCategory:'shoes'}),{});
});

test('provider failure falls back and limits requests independently of speech',async()=>{
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test',GEMINI_MODEL:'gemini-test-flash'},
  fetchImpl:async()=>new Response('unavailable',{status:429})
 });
 for(let attempt=0;attempt<12;attempt++){
  const result=await run(interpret('내 옷만 써서 출근룩 추천해줘'),'/chat/interpret','user',reply);
  assert.equal(result.data.source,'local');
  assert.equal(result.data.intent.mode,'owned');
 }
 assert.equal((await run(interpret('출근룩'),'/chat/interpret','user',reply)).status,429);
 assert.equal((await run(new Request('https://test.invalid'),'/chat/transcribe','user',reply)).status,415);
});

function audioRequest(type='audio/webm;codecs=opus'){
 const form=new FormData();
 form.set('audio',new Blob(['clip'],{type}),'sample');
 return new Request('https://test.invalid/chat/transcribe',{method:'POST',body:form});
}

test('Google Gemini receives inline WebM or Safari MP4 with one key and returns editable Korean text',async()=>{
 const formats=[];
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test'},
  fetchImpl:async (url,options)=>{
   assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent');
   assert.equal(options.headers['x-goog-api-key'],'test');
   const payload=JSON.parse(options.body);
   assert.equal(payload.generationConfig.responseJsonSchema.required[0],'text');
   const {inlineData}=payload.contents[0].parts[0];
   assert.equal(inlineData.data,'Y2xpcA==');
   formats.push(inlineData.mimeType);
   return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({text:' 내일 서울 면접 '})}]}}]});
  }
 });
 for(const type of ['audio/webm;codecs=opus','audio/mp4']){
  const result=await run(audioRequest(type),'/chat/transcribe','user',reply);
  assert.deepEqual(result,{status:200,data:{text:'내일 서울 면접'}});
 }
 assert.deepEqual(formats,['audio/webm','audio/m4a']);
 const oversize=new Request('https://test.invalid/chat/transcribe',{
  method:'POST',headers:{'content-type':'multipart/form-data; boundary=abc','content-length':'3000000'},body:'clip'
 });
 assert.equal((await run(oversize,'/chat/transcribe','user',reply)).status,413);
});

test('missing key, empty audio transcription and Google quota failures retain text fallback',async()=>{
 const path='/chat/transcribe',user='user';
 const disabled=createChatHandler({env:{}});
 assert.equal((await disabled(audioRequest(),path,user,reply)).status,503);
 const noSpeech=createChatHandler({
  env:{GEMINI_API_KEY:'test'},
  fetchImpl:async()=>Response.json({candidates:[{content:{parts:[{text:'{"text":""}'}]}}]})
 });
 assert.equal((await noSpeech(audioRequest(),path,user,reply)).status,422);
 const quota=createChatHandler({
  env:{GEMINI_API_KEY:'test'},fetchImpl:async()=>new Response(null,{status:429})
 });
 assert.equal((await quota(audioRequest(),path,user,reply)).status,429);
});

test('Gemini can answer naturally with bounded dialogue and grounded lookbook context',async()=>{
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test'},
  fetchImpl:async (url,options)=>{
   const payload=JSON.parse(options.body);
   const {history,current,context}=JSON.parse(payload.contents[0].parts[0].text);
   assert.deepEqual(history.map(turn=>turn.text),['면접 코디','검정 하의는 빼고','이 조합이 나왔어요.']);
   assert.equal(current,'내일 · 서울 · 면접 · 12°C');
   assert.deepEqual(context,{occasion:'interview'});
   return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({
    action:'respond',reply:'내일 서울은 12°C라 겉옷을 포함한 조합이 나왔어요.'
   })}]}}]});
  }
 });
 const request=new Request('https://test.invalid/chat/interpret',{method:'POST',body:JSON.stringify({
  message:'왜 이걸 골랐어?',context:{occasion:'interview',reply:'hidden',favoriteQuery:'ignored'},
  lookbook:'내일 · 서울 · 면접 · 12°C',
  history:[{role:'user',text:'오래된 내용'}, {role:'system',text:'unsupported'}, {role:'user',text:'면접 코디'},
   {role:'user',text:'검정 하의는 빼고'},{role:'assistant',text:'이 조합이 나왔어요.'}]
 })});
 const result=await run(request,'/chat/interpret','user',reply);
 assert.deepEqual(result,{status:200,data:{source:'gemini',intent:{action:'respond',reply:'내일 서울은 12°C라 겉옷을 포함한 조합이 나왔어요.'}}});
 assert.deepEqual(validateChatIntent({action:'respond',reply:'https://example.invalid',favoriteTarget:'outfit'}),{action:'respond'});
 assert.deepEqual(validateChatIntent({action:'favorite',favoriteTarget:'product',favoriteQuery:'검정 로퍼'}),{
  action:'favorite',favoriteTarget:'product',favoriteQuery:'검정 로퍼'
 });
});

test('specific garment replacement accepts natural category, color, type, budget and follow-up',()=>{
 assert.deepEqual(interpretLocally('상의바꿔줘'),{action:'replace',category:'top'});
 assert.deepEqual(interpretLocally('신발 바꿔줘'),{action:'replace',category:'shoes'});
 assert.deepEqual(interpretLocally('흰색 상의로 교체해 줘'),{action:'replace',category:'top',preferColor:'white'});
 assert.deepEqual(interpretLocally('신발을 5만 원 이하 로퍼로 바꿔줘'),{action:'replace',category:'shoes',include:'로퍼',budget:50000});
 assert.deepEqual(interpretLocally('그거 말고 다른 걸로','shoes'),{action:'replace',category:'shoes'});
 assert.deepEqual(interpretLocally('상의하고 신발 바꿔 줘'),{action:'replace',edits:[{category:'top'},{category:'shoes'}]});
});

test('each requested garment keeps its own style and color, including optional outer actions',()=>{
 assert.deepEqual(interpretLocally('상의는 밝게, 신발은 편하게'),{action:'replace',edits:[
  {category:'top',tone:'light'},{category:'shoes',style:'comfortable'}
 ]});
 assert.deepEqual(interpretLocally('상의는 흰색으로 신발은 편하게'),{action:'replace',edits:[
  {category:'top',preferColor:'white'},{category:'shoes',style:'comfortable'}
 ]});
 assert.deepEqual(interpretLocally('위에 좀 환하게, 발은 편한 거'),{action:'replace',edits:[
  {category:'top',tone:'light'},{category:'shoes',style:'comfortable'}
 ]});
 assert.deepEqual(interpretLocally('상의 바까줘'),{action:'replace',category:'top'});
 assert.deepEqual(interpretLocally('겉옷만 빼 줘'),{action:'replace',category:'outer',operation:'remove'});
 assert.deepEqual(interpretLocally('아우터 추가해 줘'),{action:'replace',category:'outer',operation:'add'});
 assert.deepEqual(validateChatIntent({action:'replace',edits:[{category:'top',tone:'light',id:10},{category:'shoes',style:'comfortable'}]}),
  {action:'replace',edits:[{category:'top',tone:'light'},{category:'shoes',style:'comfortable'}]});
});

test('Korean price tiers are separate from exact limits and total budgets',()=>{
 assert.deepEqual(interpretLocally('가격 5만원대 이하의 물품으로 맞춰줘'),{action:'recommend',budget:59999,budgetScope:'item'});
 assert.deepEqual(interpretLocally('가격 5만원 이하의 상품으로 맞춰줘'),{action:'recommend',budget:50000,budgetScope:'item'});
 assert.deepEqual(interpretLocally('전체 오만 원 이하로 코디해 줘'),{action:'recommend',budget:50000,budgetScope:'outfit'});
 assert.deepEqual(interpretLocally('50,000원 미만 운동화 찾아줘'),{action:'shop',budget:49999,category:'shoes',searchQuery:'운동화'});
});
test('explicit price bounds are enforced even when Gemini returns a different scope or rounded limit',async()=>{
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test'},
  fetchImpl:async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({
   action:'shop',budget:50000,budgetScope:'outfit'
  })}]}}]})
 });
 const result=await run(interpret('가격 5만원대 이하의 물품으로 맞춰줘'),'/chat/interpret','user',reply);
 assert.deepEqual(result,{status:200,data:{intent:{action:'recommend',budget:59999,budgetScope:'item'},source:'gemini'}});
});

test('catalog search recognizes a user-entered ceiling without a garment category',()=>{
 assert.deepEqual(interpretLocally('7만 원 이하 상품 검색해 줘'),{action:'shop',budget:70000,budgetScope:'item'});
 assert.deepEqual(interpretLocally('42000 이하로 검색해줘'),{action:'shop',budget:42000});
 assert.deepEqual(interpretLocally('3만 5천 원 안으로 로퍼 찾아줘'),{
  action:'shop',budget:35000,category:'shoes',searchQuery:'로퍼'
 });
});

test('price search handles lower bounds, exclusive bounds, ranges, price bands and exact prices',()=>{
 assert.deepEqual(interpretLocally('3만 원 이상 상품 검색해 줘'),{action:'shop',minBudget:30000,budgetScope:'item'});
 assert.deepEqual(interpretLocally('3만원 초과 5만원 미만 상품 찾아줘'),{action:'shop',minBudget:30001,budget:49999,budgetScope:'item'});
 assert.deepEqual(interpretLocally('3만~5만 원 사이 상품 검색해 줘'),{action:'shop',minBudget:30000,budget:50000,budgetScope:'item'});
 assert.deepEqual(interpretLocally('3~5만원 상품 검색해 줘'),{action:'shop',minBudget:30000,budget:50000});
 assert.deepEqual(interpretLocally('5만 원대 상품 검색해 줘'),{action:'shop',minBudget:50000,budget:59999});
 assert.deepEqual(interpretLocally('딱 4만 원인 상품 검색해 줘'),{action:'shop',minBudget:40000,budget:40000});
 assert.deepEqual(interpretLocally('3만원보다 비싼 상의 검색'),{action:'shop',minBudget:30001,category:'top'});
 assert.equal(interpretLocally('7만원부터 3만원까지 상품 찾아줘').action,'clarify');
});

test('contextual fallback distinguishes a targeted edit, a keep instruction and advice',async()=>{
 const run=createChatHandler({env:{}});
 const lookbookItems=[{category:'top',color:'navy'},{category:'bottom',color:'grey'},{category:'shoes',color:'white'}];
 const send=(message,context={})=>run(new Request('https://test.invalid/chat/interpret',{
  method:'POST',body:JSON.stringify({message,lookbookItems,...context})
 }),'/chat/interpret','synthetic',reply).then(result=>result.data.intent);
 assert.deepEqual(await send('신발은 유지하고 바지는 좀 수수하게'),{
  action:'replace',category:'bottom',style:'understated',keepCategories:['shoes']
 });
 assert.deepEqual(await send('신발은 놔두고 차림새를 조금 얌전하게'),{
  action:'replace',style:'understated',keepCategories:['shoes']
 });
 assert.deepEqual(await send('신발은 유지하고 상의는 사진에서 너무 도드라지지 않는 쪽으로'),{
  action:'replace',category:'top',style:'understated',keepCategories:['shoes']
 });
 assert.deepEqual(await send('신발은 두고 싶어. 상의는 장식이 좀 과해 보여'),{
  action:'replace',category:'top',style:'understated',keepCategories:['shoes']
 });
 assert.equal((await send('지금 신은 신발로 오래 걸어도 편할까?')).action,'respond');
 assert.equal((await send('그거 다른 걸로',{focusedCategories:['top','bottom']})).action,'clarify');
 assert.deepEqual(await send('그거 다른 걸로',{focusedCategories:['shoes']}),{action:'replace',category:'shoes'});
});

test('local advice describes only known lookbook details and does not change the outfit',async()=>{
 const run=createChatHandler({env:{}});
 const request=(message,options={})=>new Request('https://test.invalid/chat/interpret',{
  method:'POST',body:JSON.stringify({message,context:{occasion:'interview'},lookbookItems:[
   {category:'top',color:'navy',name:'private-fixture'},{category:'shoes',color:'black'}
  ],...options})
 });
 const ask=async(message,options)=>run(request(message,options),'/chat/interpret','synthetic',reply).then(result=>result.data);
 const why=await ask('왜 이걸 골랐어?');
 assert.equal(why.source,'local');
 assert.equal(why.intent.action,'respond');
 assert.match(why.intent.reply,/면접.*상의 네이비.*신발 검정/);
 assert.doesNotMatch(why.intent.reply,/private-fixture/);
 const rain=await ask('비 오는데 지금 신발 괜찮을까?');
 assert.equal(rain.intent.action,'respond');
 assert.match(rain.intent.reply,/방수.*확인할 수 없어요/);
 const walking=await ask('지금 신발로 오래 걸어도 편할까?');
 assert.match(walking.intent.reply,/발볼.*쿠션/);
 assert.match((await ask('면접 치고 너무 튀는 건 아닐까?')).intent.reply,/무늬와 장식/);
 assert.equal((await ask('왜 그걸 추천했어?',{lookbookItems:[]})).intent.action,'clarify');
});

test('Gemini authorization and unavailable gateway keep contextual advice and suppress repeat calls',async()=>{
 const calls=[];
 const run=createChatHandler({
  clock:()=>150000,
  env:{GEMINI_API_KEY:'fixture',NEON_AI_GATEWAY_TOKEN:'fixture',NEON_AI_GATEWAY_BASE_URL:'https://gateway.test'},
  fetchImpl:async url=>{
   calls.push(url);
   if(url.includes('googleapis.com'))return new Response('provider body', {status:401});
   assert.equal(url,'https://gateway.test/v1/models');
   return new Response('provider body',{status:503});
  }
 });
 for(let n=0;n<2;n++){
  const request=new Request('https://test.invalid/chat/interpret',{
   method:'POST',body:JSON.stringify({message:'비 오는데 이 신발 괜찮을까?',lookbookItems:[{category:'shoes',color:'grey'}]})
  });
  const result=await run(request,'/chat/interpret','synthetic',reply);
  assert.equal(result.status,200);
  assert.equal(result.data.source,'local');
  assert.equal(result.data.intent.action,'respond');
  assert.match(result.data.intent.reply,/접지력/);
 }
 assert.equal(calls.length,2);
});

test('a short answer can complete a previous clarification without replaying an unrelated action',async()=>{
 const run=createChatHandler({env:{}});
 const request=values=>run(new Request('https://test.invalid/chat/interpret',{
  method:'POST',body:JSON.stringify({lookbookItems:[{category:'top',color:'navy'},{category:'bottom',color:'grey'}],...values})
 }),'/chat/interpret','synthetic',reply).then(result=>result.data.intent);
 const earlier=await request({message:'그건 다른 걸로',focusedCategories:['top','bottom']});
 assert.equal(earlier.action,'clarify');
 assert.deepEqual(await request({message:'하의',history:[{role:'user',text:'그건 다른 걸로'},{role:'assistant',text:earlier.reply}]}),{
  action:'replace',category:'bottom'
 });
});

test('Gemini sees category/color only, a compact schema and eligible focus',async()=>{
 const run=createChatHandler({env:{GEMINI_API_KEY:'synthetic'},fetchImpl:async(_,options)=>{
  const sent=JSON.parse(options.body);
  const data=JSON.parse(sent.contents[0].parts[0].text);
  const schema=sent.generationConfig.responseJsonSchema;
  assert.equal(schema.properties.city.enum,undefined);
  assert.equal(schema.properties.edits.maxItems,undefined);
  assert.deepEqual(data.items,[{category:'top',color:'navy'},{category:'shoes',color:'black'}]);
  assert.deepEqual(data.focusedCategories,['top']);
  const proposed={action:'replace',style:'understated',keepCategories:['shoes']};
  return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(proposed)}]}}]});
 }});
 const request=new Request('https://test.invalid/chat/interpret',{method:'POST',body:JSON.stringify({
  message:'차림새를 차분한 쪽으로 조정해 줘',
  lookbookItems:[{category:'top',color:'navy',name:'private-fixture',id:41},{category:'shoes',color:'black'}],
  focusedCategories:['top','bottom','top']
 })});
 assert.deepEqual((await run(request,'/chat/interpret','synthetic',reply)).data,{source:'gemini',intent:{
  action:'replace',style:'understated',keepCategories:['shoes']
 }});
});


test('keeps healthy direct Gemini first and validates the explicitly configured gateway model on failover',async()=>{
 const calls=[];
 let directStatus=200;
 const run=createChatHandler({
  env:{GEMINI_API_KEY:'test',NEON_AI_GATEWAY_TOKEN:'test',NEON_AI_GATEWAY_BASE_URL:'https://gateway.test',OOOOTD_GATEWAY_CHAT_MODEL:'qwen3-next-80b-a3b-instruct'},
  fetchImpl:async(url,options)=>{
   calls.push(url);
   if(url.includes('googleapis.com')){
    if(directStatus===401)return new Response(null,{status:401});
    return Response.json({candidates:[{content:{parts:[{text:'{"action":"recommend","occasion":"interview"}'}]}}]});
   }
   if(url.endsWith('/v1/models'))return Response.json({data:[
    {id:'gpt-5-mini',enabled:true},
    {id:'gemini-3-1-flash-lite',enabled:true},
    {id:'qwen3-next-80b-a3b-instruct',enabled:true}
   ]});
   assert.equal(url,'https://gateway.test/v1/chat/completions');
   assert.equal(JSON.parse(options.body).model,'qwen3-next-80b-a3b-instruct');
   return Response.json({choices:[{message:{content:[
    {type:'reasoning',summary:['private reason']},
    {type:'text',text:'{"action":"recommend",'},
    {type:'text',text:'"occasion":"interview","id":7,"include":"https://unsafe.invalid"}'}
   ]}}]});
  }
 });
 const ask=()=>run(interpret('면접 코디'),'/chat/interpret','synthetic',reply);
 assert.equal((await ask()).data.source,'gemini');
 assert.equal(calls.length,1);
 directStatus=401;
 assert.deepEqual((await ask()).data,{source:'gateway',intent:{action:'recommend',occasion:'interview'}});
 assert.equal(calls.length,4);
});
