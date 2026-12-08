import {readFile,stat} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

const catalogKinds=new Set(['catalog_refresh','catalog_expand','catalog_cleanup']);
const kinds=new Set([...catalogKinds,'catalog_daily_report']);
const statuses=new Set(['running','success','failed','skipped','no_data']);
const reasons=new Set(['daily_report_unavailable','source_runs_failed','no_daily_source_runs']);
const validId=value=>typeof value==='string'&&/^[1-9][0-9]{0,17}$/.test(value);
const validTime=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
function run(value,allowedKinds){
 if(!validId(value?.id)||!allowedKinds.has(value.kind)||!statuses.has(value.status)||!validTime(value.time))return null;
 return {id:value.id,kind:value.kind,status:value.status,time:value.time,
  ...(reasons.has(value.reason)?{reason:value.reason}:{}),
  ...(value.kind==='catalog_daily_report'&&validTime(value.cutoff)?{cutoff:value.cutoff}:{}),
  ...(Number.isSafeInteger(value.succeeded)&&value.succeeded>=0?{succeeded:value.succeeded}:{})};
}
export async function readSnapshot(file){
 if(!file)throw Error('관리자 운영 점검에서 내려받은 JSON 파일의 경로를 지정하세요.');
 const info=await stat(file);
 if(!info.isFile()||info.size>1024*1024)throw Error('1 MiB 이하의 실행 기록 내보내기 파일이 필요합니다.');
 const data=JSON.parse(await readFile(file,'utf8'));
 if(!Array.isArray(data?.runs)||!Array.isArray(data.records))throw Error('운영 점검에서 내려받은 실행 기록 형식이 필요합니다.');
 const lastReport=run(data.lastReport,new Set(['catalog_daily_report']));
 return {runs:data.runs.slice(0,30).map(row=>run(row,kinds)).filter(Boolean),
  records:data.records.slice(0,50).map(row=>run(row,catalogKinds)).filter(Boolean),
  lastReport:lastReport?.status==='success'?lastReport:null};
}
const limitSchema={type:'integer',minimum:1,maximum:20,default:10};
const schemas=[
 {name:'get_recent_runs',description:'내보낸 최근 실행의 상태와 시각을 읽습니다.',inputSchema:{type:'object',properties:{limit:limitSchema},additionalProperties:false}},
 {name:'get_records',description:'수집·확장·정리 원본 실행을 읽습니다. runId로 한 건을 찾을 수 있습니다.',inputSchema:{type:'object',properties:{limit:limitSchema,runId:{type:'string',pattern:'^[1-9][0-9]{0,17}$'}},additionalProperties:false}},
 {name:'get_last_report',description:'마지막으로 성공한 일일 수집 보고서의 실행 정보를 읽습니다.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
];
function result(data){return {content:[{type:'text',text:JSON.stringify(data)}]};}
function call(name,args,data){
 if(!args||typeof args!=='object'||Array.isArray(args))throw Error('도구 인자는 객체여야 합니다.');
 const limit=args.limit??10;
 if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('limit은 1~20 사이의 정수여야 합니다.');
 const schema=schemas.find(tool=>tool.name===name);
 if(!schema||Object.keys(args).some(key=>!Object.hasOwn(schema.inputSchema.properties,key)))throw Error('지원하는 도구 이름과 인자를 확인해 주세요.');
 if(args.runId!==undefined&&!validId(args.runId))throw Error('실행 ID 형식이 올바르지 않습니다.');
 if(name==='get_recent_runs')return result(data.runs.slice(0,limit));
 if(name==='get_records')return result(data.records.filter(row=>!args.runId||row.id===args.runId).slice(0,limit));
 return result(data.lastReport);
}
const protocols=new Set(['2025-11-25','2025-06-18','2025-03-26','2024-11-05']);
function dispatch(request,data){
 if(!request||request.jsonrpc!=='2.0'||typeof request.method!=='string')throw Object.assign(Error('Invalid request'),{code:-32600});
 if(request.method==='initialize'){
  const version=request.params?.protocolVersion;
  return {protocolVersion:protocols.has(version)?version:'2025-11-25',capabilities:{tools:{}},
   serverInfo:{name:'ooootd-run-evidence',version:'1.0.0'}};
 }
 if(request.method==='ping')return {};
 if(request.method==='tools/list')return {tools:schemas};
 if(request.method==='tools/call'){
  try{return call(request.params?.name,request.params?.arguments??{},data);}
  catch(error){return {...result({error:error.message}),isError:true};}
 }
 throw Object.assign(Error('Method not found'),{code:-32601});
}
async function serve(file){
 const data=await readSnapshot(file);
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let request, output;
  try{request=JSON.parse(line);}
  catch{output={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
  if(!output){
   if(request?.jsonrpc==='2.0'&&!Object.hasOwn(request,'id'))continue;
   const id=request?.id??null;
   try{output={jsonrpc:'2.0',id,result:dispatch(request,data)};}
   catch(error){output={jsonrpc:'2.0',id,error:{code:error.code??-32603,message:error.message}};}
  }
  process.stdout.write(JSON.stringify(output)+'\n');
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{await serve(process.argv[2]);}
 catch{console.error('OOOOTD MCP를 시작할 수 없습니다. 관리자 운영 점검에서 내보낸 JSON 파일 경로를 확인해 주세요.');process.exitCode=1;}
}