const preferredGatewayModels=[
 'gemini-3-1-flash-lite','gemini-3-5-flash-lite','gemini-3-flash',
 'gemini-3-6-flash','gemini-3-7-flash','gemini-3-8-flash','gemini-3-5-flash'
];
const gatewayModelId=model=>typeof model==='string'&&/^gemini-\d+(?:[.-]\d+)?-flash(?:-lite)?$/.test(model)
 ?model.replaceAll('.','-'):null;

export function createGatewayChatRequest({env=process.env,fetchImpl=fetch}={}){
 const token=env.NEON_AI_GATEWAY_TOKEN;
 if(!token||!env.NEON_AI_GATEWAY_BASE_URL)return null;
 let base;
 try{base=new URL(env.NEON_AI_GATEWAY_BASE_URL)}catch{return null}
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)return null;

 const headers={Authorization:'Bearer '+token};
 const preferred=gatewayModelId(env.GEMINI_MODEL);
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
    const enabled=new Set(Array.isArray(data)?data.filter(entry=>entry?.enabled===true).map(entry=>entry.id):[]);
    const model=[preferred,...preferredGatewayModels].find(id=>enabled.has(id));
    selection={model,status:503};
   }else{
    selection={status:catalog.status};
    void catalog.body?.cancel().catch(()=>{});
   }
   expires=Date.now()+(selection.model?300000:15000);
  }
  if(!selection.model)return new Response(null,{status:selection.status});
  const requestOptions=options();
  return fetchImpl(base.origin+'/gemini/v1beta/models/'+selection.model+':generateContent',{
   ...requestOptions,
   method:'POST',
   headers:{...headers,'Content-Type':'application/json'},
   body:JSON.stringify(body)
  });
 };
}
