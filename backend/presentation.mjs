import {randomUUID} from 'node:crypto';
import {PRESENTATION_SLIDE_COUNT as slideCount} from '../shared/presentation-config.mjs';

export const presentationStatePath='/presentation/state';
export const presentationControlPath='/admin/presentation';
export {slideCount};
export const presentationActions=new Set(['start','step','stop']);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const lifetime="interval '2 hours'";
const columns="run_id::text AS id, active AND expires_at>now() AS active, slide_index AS index, revision, slide_total AS total";
const inactive={id:null,active:false,index:0,revision:0,total:slideCount};
const snapshot=row=>row?{...row,index:Math.min(row.index,row.total-1)}:inactive;

export function createPresentationService(pool){
 let cached,reading;
 function cache(state){
  if(!cached||state.revision>=cached.state.revision)cached={state,at:Date.now()};
  return cached.state;
 }
 async function read(){
  if(cached&&Date.now()-cached.at<500)return cached.state;
  if(reading)return reading;
  reading=pool.query('SELECT '+columns+' FROM ooootd_presentation_live WHERE singleton=true')
   .then(({rows:[row]})=>cache(snapshot(row))).finally(()=>{reading=undefined;});
  return reading;
 }
 async function command(input){
  if(!presentationActions.has(input?.action))return {status:400,error:'invalid_presentation_action'};
  if(input.action==='start'){
   const result=await pool.query(
    'INSERT INTO ooootd_presentation_live AS live (singleton,run_id,active,slide_index,revision,expires_at,slide_total) '+
    'VALUES (true,$1::uuid,true,0,1,now()+'+lifetime+',$2::int) '+
    'ON CONFLICT (singleton) DO UPDATE SET '+
    'run_id=CASE WHEN live.active AND live.expires_at>now() THEN live.run_id ELSE excluded.run_id END, '+
    'slide_index=CASE WHEN live.active AND live.expires_at>now() THEN LEAST(live.slide_total-1,live.slide_index) ELSE 0 END, '+
    'slide_total=CASE WHEN live.active AND live.expires_at>now() THEN live.slide_total ELSE excluded.slide_total END, '+
    'revision=live.revision+1, active=true, expires_at=excluded.expires_at RETURNING '+columns,
    [randomUUID(),slideCount]
   );
   return {status:200,state:cache(snapshot(result.rows[0]))};
  }
  if(typeof input.id!=='string'||!uuid.test(input.id))return {status:400,error:'invalid_presentation_id'};
  const stop=input.action==='stop';
  if(!stop&&input.direction!==1&&input.direction!==-1)return {status:400,error:'invalid_presentation_direction'};
  const sql=stop
   ? 'UPDATE ooootd_presentation_live SET active=false,revision=revision+1'
   : 'UPDATE ooootd_presentation_live SET slide_index=GREATEST(0,LEAST(slide_total-1,LEAST(slide_total-1,slide_index)+$2::int)),revision=revision+1,expires_at=now()+'+lifetime;
  const {rows:[row]} = await pool.query(sql+' WHERE singleton=true AND run_id=$1::uuid AND active AND expires_at>now() RETURNING '+columns,
   stop?[input.id]:[input.id,input.direction]);
  if(!row)return {status:409,error:'presentation_changed'};
  return {status:200,state:cache(snapshot(row))};
 }
 return {read,command};
}
