import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAT_FAQ,answerChatFaq} from '../assets/chat-faq.js';
import {createFavoriteApproval} from '../assets/favorite-approval.js';
import {outfitFavoriteKey,readFavorites,saveLookbookItems,updateFavorites} from '../assets/favorites.js';
import {FOLLOWUP,loadConversation,makeTurn,saveTurn} from '../pbl/dialogue/scenarios.mjs';

function browserStorage(){
 let writes=0;
 const data=new Map();
 return {
  getItem:key=>data.get(key)??null,
  setItem:(key,value)=>{writes++;data.set(key,value)},
  writes:()=>writes
 };
}
const at='2026-12-08T01:00:00.000Z';
const outfit={
 type:'outfit',title:'울산 · 출근',
 items:[{id:1,owned:false,category:'top'},{id:2,owned:false,category:'bottom'},{id:3,owned:false,category:'shoes'}]
};
const key=outfitFavoriteKey(outfit.items,null);

test('FAQ supplies four curated pieces of site guidance without shadowing a shopping or save command',()=>{
 for(const entry of CHAT_FAQ)assert.equal(answerChatFaq(entry.question)?.id,entry.id);
 for(const prompt of ['지금 코디 찜해 줘','검정 로퍼 찜해 줘','3만~5만 원 사이 검정 로퍼 찾아줘']){
  assert.equal(answerChatFaq(prompt),null);
 }
});

test('teaching demo persists chat and usage separately inside the saved example and restores recent context',()=>{
 const storage=browserStorage();
 const first=makeTurn(CHAT_FAQ[0].question,[],at);
 assert.equal(saveTurn(storage,first),true);
 const {chat,usage}=loadConversation(storage);
 assert.deepEqual(chat,first.chat);
 assert.deepEqual(usage,[{at,action:'faq_answer'}]);
 const followup=makeTurn(FOLLOWUP,chat,at);
 assert.match(followup.chat[1].text,/내 옷장/);
 assert.equal(saveTurn(storage,followup),true);
 const reread=loadConversation(storage);
 assert.deepEqual(reread.usage.map(entry=>entry.action),['faq_answer','recent_context']);
 assert.deepEqual(reread.chat.map(turn=>turn.role),['user','assistant','user','assistant']);
 assert.equal(makeTurn('일반 사용자 입력',chat,at),null);
 assert.equal(saveTurn(storage,null),false);
 assert.equal(storage.writes(),2);
});

test('outfit preview and cancel write zero times, approving writes once, and duplicates cannot toggle it',()=>{
 const storage=browserStorage();
 const candidate={action:'outfit',key};
 const prepare=()=>candidate;
 const commit=()=>updateFavorites(storage,readFavorites(storage),outfit,{addOnly:true});
 const abandoned=createFavoriteApproval(candidate,prepare,commit);
 assert.equal(storage.writes(),0);
 assert.equal(abandoned.cancel(),true);
 assert.equal(abandoned.approve().status,'closed');
 assert.equal(storage.writes(),0);
 const approved=createFavoriteApproval(candidate,prepare,commit);
 assert.equal(approved.approve().status,'applied');
 assert.equal(approved.approve().status,'closed');
 assert.equal(createFavoriteApproval(candidate,prepare,commit).approve().result.alreadySaved,true);
 assert.equal(storage.writes(),1);
 assert.equal(readFavorites(storage)[0].key,key);
});

test('removal and batch confirmation cannot mutate the new lookbook or save twice',()=>{
 const storage=browserStorage();
 updateFavorites(storage,[],outfit,{addOnly:true});
 const removal={action:'remove',key};
 const prepare=()=>removal;
 const remove=()=>updateFavorites(storage,readFavorites(storage),key);
 const cancelled=createFavoriteApproval(removal,prepare,remove);
 assert.equal(cancelled.cancel(),true);
 assert.equal(storage.writes(),1);
 assert.equal(createFavoriteApproval(removal,prepare,remove).approve().result.removed,true);
 assert.equal(createFavoriteApproval(removal,prepare,remove).approve().result.unchanged,true);
 assert.equal(storage.writes(),2);

 const selection={action:'lookbookItems',key:'three-visible'};
 const commit=()=>saveLookbookItems(storage,readFavorites(storage),outfit.items,null);
 const outdated=createFavoriteApproval(selection,()=>({...selection,key:'one-visible'}),commit);
 assert.equal(outdated.approve().status,'changed');
 assert.equal(storage.writes(),2);
 assert.equal(createFavoriteApproval(selection,()=>selection,commit).approve().result.added,3);
 assert.equal(createFavoriteApproval(selection,()=>selection,commit).approve().result.added,0);
 assert.equal(storage.writes(),3);
});
