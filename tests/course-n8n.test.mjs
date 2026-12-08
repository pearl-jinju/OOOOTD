import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read=file=>JSON.parse(readFileSync(new URL('../scripts/examples/'+file,import.meta.url),'utf8'));
const workflow=read('ooootd-n8n-operations.json');
const fixture=read('ooootd-course-operations.example.json');
const code=workflow.nodes.find(node=>node.type==='n8n-nodes-base.code');
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const execute=new AsyncFunction('$input','$execution','$getWorkflowStaticData',code.parameters.jsCode);

async function run(snapshot,{state={},mode='test',missing=false,malformed=false}={}){
 const binary=missing?{}:{data:{}};
 const context={helpers:{getBinaryDataBuffer:async()=>Buffer.from(malformed?'!':JSON.stringify(snapshot))}};
 const [item]=await execute.call(context,{first:()=>({binary})},{mode},()=>state);
 return item.json;
}

test('workflow includes manual and scheduled triggers wired to one read-only export, without credentials',()=>{
 assert.equal(workflow.active,false);
 assert.equal(workflow.settings.timezone,'Asia/Seoul');
 assert.equal(workflow.nodes.filter(node=>Object.hasOwn(node,'credentials')).length,0);
 const triggers=workflow.nodes.filter(node=>/Trigger$/.test(node.type));
 assert.equal(triggers.length,2);
 const inputs=triggers.map(trigger=>workflow.connections[trigger.name].main[0][0].node);
 assert.equal(new Set(inputs).size,1);
 const reader=workflow.nodes.find(node=>node.name===inputs[0]);
 assert.equal(reader.parameters.operation,'read');
 assert.equal(workflow.connections[reader.name].main[0][0].node,code.name);
});

test('manual replay exposes the latest status and last report while projecting only safe run fields',async()=>{
 const sample=structuredClone(fixture);
 Object.assign(sample.runs[0],{apiKey:'secret',reason:'an unexpected provider payload'});
 const summary=await run(sample);
 assert.equal(summary.mode,'manual');
 assert.equal(summary.status,'success');
 assert.equal(summary.latest.id,'1003');
 assert.equal(summary.latest.reason,null);
 assert.equal(summary.latestFailure.id,'1002');
 assert.equal(summary.lastReport.succeeded,2);
 assert.equal(summary.signal,'baseline');
 assert.equal(summary.newRecordCount,0);
 assert.doesNotMatch(JSON.stringify(summary),/secret|provider payload/);
});

test('scheduled replay emits a new failure and record once, with no duplicate across replays or older exports',async()=>{
 const state={};
 const options={state,mode:'production'};
 const baseline=await run(fixture,options);
 assert.equal(baseline.signal,'baseline');
 assert.equal(state.lastSeenId,'1003');
 const row={id:'1004',kind:'catalog_cleanup',status:'failed',time:'2026-12-08T01:25:00Z'};
 const updated={...fixture,records:[row,...fixture.records]};
 const changed=await run(updated,options);
 assert.equal(changed.signal,'failed_run');
 assert.equal(changed.newFailure.id,row.id);
 assert.equal(changed.newRecordCount,1);
 assert.equal((await run(updated,options)).signal,'none');
 assert.equal((await run(fixture,options)).signal,'none');
 assert.equal(state.lastSeenId,'1004');
 const added={...row,id:'1005',status:'success'};
 const additional=await run({...updated,records:[added,...updated.records]},options);
 assert.equal(additional.signal,'new_records');
 assert.equal(additional.newRecordCount,1);
});

test('missing and invalid snapshots return a bounded signal without advancing the replay cursor',async()=>{
 const state={lastSeenId:'1003'};
 const options={state,mode:'production'};
 assert.deepEqual(await run(fixture,{...options,missing:true}),{status:'unavailable',signal:'file_unavailable'});
 assert.deepEqual(await run(fixture,{...options,malformed:true}),{status:'unavailable',signal:'invalid_export'});
 assert.deepEqual(await run({},options),{status:'unavailable',signal:'invalid_export'});
 assert.equal(state.lastSeenId,'1003');
});
