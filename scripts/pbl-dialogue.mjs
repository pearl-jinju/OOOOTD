import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {CHAT_FAQ} from '../assets/chat-faq.js';
import {FOLLOWUP,makeTurn} from '../pbl/dialogue/scenarios.mjs';

const [action,path]=process.argv.slice(2);
if(!['seed','show'].includes(action)||!path)throw new Error('Usage: node scripts/pbl-dialogue.mjs seed|show /path/to/pbl-dialogue.sqlite');
const db=new DatabaseSync(resolve(path),{readOnly:action==='show'});
try{
 if(action==='seed'){
  db.exec(`
   CREATE TABLE IF NOT EXISTS chat(at TEXT NOT NULL,role TEXT NOT NULL,text TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS usage(at TEXT NOT NULL,action TEXT NOT NULL);
  `);
  const chat=db.prepare('INSERT INTO chat(at,role,text) VALUES (?,?,?)');
  const usage=db.prepare('INSERT INTO usage(at,action) VALUES (?,?)');
  const first=makeTurn(CHAT_FAQ[0].question,[],new Date().toISOString());
  const second=makeTurn(FOLLOWUP,first.chat,new Date().toISOString());
  db.exec('BEGIN');
  try{
   for(const turn of [first,second]){
    for(const row of turn.chat)chat.run(row.at,row.role,row.text);
    usage.run(turn.usage.at,turn.usage.action);
   }
   db.exec('COMMIT');
  }catch(error){
   db.exec('ROLLBACK');
   throw error;
  }
 }
 for(const table of ['chat','usage'])console.log(table,db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all());
}finally{db.close()}
