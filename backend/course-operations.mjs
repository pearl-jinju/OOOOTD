export const coursePath='/admin/course-operations';
export const monitorPath='/cron/course-monitor';
export const catalogKinds=['catalog_refresh','catalog_expand','catalog_cleanup'];
const reportKind='catalog_daily_report';
const kinds=[...catalogKinds,reportKind];
const validId=value=>typeof value==='string'&&/^[1-9][0-9]{0,17}$/.test(value);
const fields="id::text, kind, status, created_at AS time, CASE WHEN details->>'reason' IN ('daily_report_unavailable','source_runs_failed','no_daily_source_runs') THEN details->>'reason' END AS reason, CASE WHEN jsonb_typeof(details->'succeeded')='number' THEN (details->>'succeeded')::int END AS succeeded, CASE WHEN kind='catalog_daily_report' THEN details->>'reference_at' END AS cutoff";
const accepted=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.trim().length<=max;
const notFound=()=>({status:404,error:'기록을 찾을 수 없어요.'});

export const scanSql = `
 WITH previous AS (
  SELECT coalesce((SELECT checked_at FROM ooootd_check_state WHERE singleton),
                  statement_timestamp()-interval '1 day') AS since
 ), report AS (
  SELECT id, coalesce((details->>'reference_at')::timestamptz,created_at) AS cutoff
   FROM agent_runs WHERE kind='catalog_daily_report' AND status='success'
   ORDER BY coalesce((details->>'reference_at')::timestamptz,created_at) DESC, id DESC LIMIT 1
 ), backlog AS (
  SELECT count(*)::int AS amount,max(id) AS last_run
  FROM agent_runs
  WHERE kind=ANY($1::text[]) AND status IN ('success','failed','no_data') AND created_at<=statement_timestamp() AND created_at>=coalesce((SELECT cutoff FROM report), (SELECT since FROM previous))
 ), inserted AS (
  INSERT INTO ooootd_check_cards(card_key,run_id,category,amount)
  SELECT 'failed:'||id,id,'failed_run',1
   FROM agent_runs CROSS JOIN previous
   WHERE kind=ANY($2::text[]) AND status='failed'
     AND created_at>=since-interval '6 hours' AND created_at<=statement_timestamp()
  UNION ALL SELECT 'backlog:'||coalesce((SELECT id::text FROM report),'first'),last_run,'new_records',amount
   FROM backlog WHERE amount >= $3::int
  ON CONFLICT (card_key) DO NOTHING RETURNING card_key
 ), heartbeat AS (
  INSERT INTO ooootd_check_state (singleton,checked_at) VALUES (true,statement_timestamp())
  ON CONFLICT (singleton) DO UPDATE SET checked_at=greatest(ooootd_check_state.checked_at,excluded.checked_at)
  RETURNING checked_at
 )
 SELECT heartbeat.checked_at, (SELECT count(*)::int FROM inserted) AS new_cards FROM heartbeat
`;
export async function scanOperatingRecords(pool){
 const {rows:[result]}=await pool.query(scanSql,[catalogKinds,kinds,3]);
 return result;
}
export function createCourseOperations(pool){
 async function read(){
  const [runs,report,records,reviews,memos,cards,heartbeat]=await Promise.all([
   pool.query('SELECT '+fields+' FROM agent_runs WHERE kind=ANY($1::text[]) ORDER BY id DESC LIMIT 30',[kinds]),
   pool.query('SELECT '+fields+' FROM agent_runs WHERE kind=$1 AND status=\'success\' ORDER BY coalesce((details->>\'reference_at\')::timestamptz,created_at) DESC,id DESC LIMIT 1',[reportKind]),
   pool.query('SELECT '+fields+' FROM agent_runs WHERE kind=ANY($1::text[]) ORDER BY id DESC LIMIT 50',[catalogKinds]),
   pool.query('SELECT id::text, run_id::text, proposed, actual, proposed=actual AS verified, reviewed_at FROM ooootd_report_reviews ORDER BY id DESC LIMIT 12'),
   pool.query('SELECT run_id::text,fact,unknown,next_check,saved_at FROM ooootd_run_memos ORDER BY saved_at DESC LIMIT 30'),
   pool.query('SELECT card_key,run_id::text,category,amount,opened_at,resolution,closed_at FROM ooootd_check_cards ORDER BY closed_at IS NULL DESC, opened_at DESC LIMIT 40'),
   pool.query("SELECT checked_at,checked_at < now()-interval '2 hours' AS stalled FROM ooootd_check_state WHERE singleton=true"),
  ]);
  return {runs:runs.rows,lastReport:report.rows[0]??null,records:records.rows,
   reviews:reviews.rows,memos:memos.rows,cards:cards.rows,heartbeat:heartbeat.rows[0]??null};
 }
 async function command(input){
  if(input?.action==='scan')return {status:200,result:await scanOperatingRecords(pool)};
  if(input?.action==='close'&&typeof input.key==='string'&&/^(?:failed:[1-9][0-9]{0,17}|backlog:(?:first|[1-9][0-9]{0,17}))$/.test(input.key)&&accepted(input.resolution,300)){
   const {rowCount}=await pool.query('UPDATE ooootd_check_cards SET resolution=$2,closed_at=now() WHERE card_key=$1 AND closed_at IS NULL',[input.key,input.resolution.trim()]);
   return rowCount ? {status:200} : {status:409,error:'이미 닫혔거나 없는 카드예요.'};
  }
  if(input?.action==='memo'&&validId(input.runId)&&accepted(input.fact,400)&&accepted(input.unknown,250)&&accepted(input.nextCheck,250)){
   const {rowCount}=await pool.query(`INSERT INTO ooootd_run_memos(run_id,fact,unknown,next_check)
    SELECT id,$2,$3,$4 FROM agent_runs WHERE id=$1::bigint AND kind=ANY($5::text[])
    ON CONFLICT (run_id) DO UPDATE SET fact=excluded.fact,unknown=excluded.unknown,
    next_check=excluded.next_check,saved_at=now()`,[input.runId,input.fact.trim(),input.unknown.trim(),input.nextCheck.trim(),kinds]);
   return rowCount ? {status:200} : notFound();
  }
  if(input?.action==='review'&&validId(input.runId)&&Number.isInteger(input.proposed)&&input.proposed>=0&&input.proposed<=2147483647){
   const {rows:[result]}=await pool.query(`
    WITH reference AS (
     SELECT id,(details->>'period_start')::timestamptz AS starts,(details->>'reference_at')::timestamptz AS ends
      FROM agent_runs WHERE id=$1::bigint AND kind=$2 AND status='success'
       AND details ? 'period_start' AND details ? 'reference_at'
    )
    INSERT INTO ooootd_report_reviews(run_id,proposed,actual)
     SELECT reference.id,$3::int,(SELECT count(*)::int FROM agent_runs WHERE kind=ANY($4::text[])
       AND status='success' AND created_at>=reference.starts AND created_at<reference.ends)
      FROM reference RETURNING proposed,actual,proposed=actual AS verified
   `,[input.runId,reportKind,input.proposed,catalogKinds]);
   return result ? {status:200,result} : notFound();
  }
  return {status:400,error:'기록과 입력값을 확인해 주세요.'};
 }
 return {read,command};
}
