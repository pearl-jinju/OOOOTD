export const gatewayCatalogReason=Symbol('gateway catalog reason');
const fallbackChatModel='gpt-5-mini';

const preferredGatewayModels=[
 'gemini-3-1-flash-lite','gemini-3-5-flash-lite','gemini-3-flash',
 'gemini-3-6-flash','gemini-3-7-flash','gemini-3-8-flash','gemini-3-5-flash'
];
const gatewayModelId=model=>typeof model==='string'&&/^gemini-\d+(?:[.-]\d+)?-flash(?:-lite)?$/.test(model)
 ?model.replaceAll('.','-'):null;
const modelId=value=>typeof value==='string'&&/^[a-z0-9][a-z0-9.-]{1,96}$/.test(value)?value.replace(/^databricks-/,''):null;

export function createGatewayChatRequest({env=process.env,fetchImpl=fetch}={}){
 const token=env.NEON_AI_GATEWAY_TOKEN;
 if(!token||!env.NEON_AI_GATEWAY_BASE_URL)return null;
 let base;
 try{base=new URL(env.NEON_AI_GATEWAY_BASE_URL)}catch{return null}
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)return null;

 const headers={Authorization:'Bearer '+token};
 const preferred=gatewayModelId(env.GEMINI_MODEL);
 const configured=modelId(env.OOOOTD_GATEWAY_CHAT_MODEL);
 let selection=null,expires=0;
 return async (body,timeout=8000)=>{
  const duration=Math.floor(timeout);
  if(!Number.isFinite(duration)||duration<1)throw new DOMException('AI Gateway request timed out','TimeoutError');
  const deadline=performance.now()+duration;
  function options(limit=duration){
   const remaining=Math.ceil(deadline-performance.now());
   if(remaining<=0)throw new DOMException('AI Gateway request timed out','TimeoutError');
   return {headers,redirect:'error',signal:AbortSignal.timeout(Math.min(remaining,limit))};
  }
  if(Date.now()>=expires){
   const catalog=await fetchImpl(base.origin+'/v1/models',options(1800));
   if(catalog.ok){
    const {data}=await catalog.json();
    if(!Array.isArray(data)){
     selection={status:502,reason:'invalid_catalog'};
    }else{
     const enabled=new Set(data.filter(entry=>entry?.enabled===true).map(entry=>modelId(entry.id)).filter(Boolean));
     const nativeModel=[preferred,...preferredGatewayModels].find(id=>enabled.has(id));
     const alternate=[configured,fallbackChatModel].find(model=>enabled.has(model));
     selection={model:alternate??nativeModel,compatible:Boolean(alternate),status:503,reason:enabled.size?'no_approved_models':'no_enabled_models'};
    }
   }else{
    selection={status:catalog.status};
    void catalog.body?.cancel().catch(()=>{});
   }
   expires=Date.now()+(selection.model?300000:15000);
  }
  if(!selection.model){
   const unavailable=new Response(null,{status:selection.status});
   unavailable[gatewayCatalogReason]=selection.reason;
   return unavailable;
  }
  const requestOptions=options();
  const path=selection.compatible?'/v1/chat/completions':'/gemini/v1beta/models/'+selection.model+':generateContent';
  const payload=selection.compatible?{
   model:selection.model,
   messages:[
    {role:'system',content:body.systemInstruction.parts[0].text},
    {role:'user',content:body.contents[0].parts[0].text}
   ],
   max_tokens:body.generationConfig.maxOutputTokens,
   stream:false
  }:body;
  return fetchImpl(base.origin+path,{
   ...requestOptions,
   method:'POST',
   headers:{...headers,'Content-Type':'application/json'},
   body:JSON.stringify(payload)
  });
 };
}
