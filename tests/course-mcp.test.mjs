import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('stdio MCP negotiates, returns only approved fields, and rejects unsupported inputs',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'ooootd-mcp-'));
 const file=join(folder,'evidence.json');
 const row={id:'29',time:'2026-12-08T00:00:00Z',status:'success',kind:'catalog_refresh',succeeded:5,token:'synthetic-private-field'};
 const report={...row,id:'30',kind:'catalog_daily_report'};
 try{
  await writeFile(file,JSON.stringify({runs:[report,row],records:[row],lastReport:report}));
  const request=(id,method,params)=>({jsonrpc:'2.0',id,method,params});
  const call=(id,name,args)=>request(id,'tools/call',{name,arguments:args});
  const input=[
   request(1,'initialize',{protocolVersion:'2025-11-25'}),
   {jsonrpc:'2.0',method:'notifications/initialized'},
   request(2,'tools/list'),call(3,'get_recent_runs',{limit:1}),
   call(4,'get_records',{runId:'29'}),call(5,'get_last_report',{}),call(6,'get_records',{limit:100}),
  ].map(message=>JSON.stringify(message)).join('\n')+'\n';
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/course-mcp.mjs',import.meta.url)),file],{input,encoding:'utf8',timeout:8000});
  assert.equal(child.status,0,child.stderr);
  const messages=child.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(messages.map(message=>message.id),[1,2,3,4,5,6]);
  assert.equal(messages[0].result.protocolVersion,'2025-11-25');
  assert.deepEqual(messages[1].result.tools.map(tool=>tool.name),['get_recent_runs','get_records','get_last_report']);
  const content=index=>JSON.parse(messages[index].result.content[0].text);
  assert.deepEqual(content(2).map(run=>run.id),['30']);
  assert.deepEqual(content(3).map(run=>run.id),['29']);
  assert.equal(content(4).succeeded,5);
  assert.ok(messages[5].result.isError);
  assert.ok(!child.stdout.includes('synthetic-private-field'));
 }finally{
  await rm(file,{force:true});
  await rmdir(folder);
 }
});