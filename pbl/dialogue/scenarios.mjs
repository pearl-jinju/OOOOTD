import {answerChatFaq,CHAT_FAQ} from '../../assets/chat-faq.js';

export const CONVERSATION_KEY='ooootd_pbl_dialogue_v1';
export const FOLLOWUP='방금 물어본 메뉴는 어디 있어?';

export function makeTurn(question,history,at){
 const faq=question===FOLLOWUP?
  [...history].reverse().filter(turn=>turn.role==='user').map(turn=>answerChatFaq(turn.text)).find(Boolean):
  answerChatFaq(question);
 const menu=faq?.target?.[0];
 const answer=question===FOLLOWUP?
  !faq?'먼저 예시 질문을 골라주세요.':menu?'방금 질문과 관련된 메뉴는 '+menu+'예요.':faq.answer:
  faq?.answer;
 if(!answer||!CHAT_FAQ.some(entry=>entry.question===question)&&question!==FOLLOWUP)return null;
 return {
  chat:[{at,role:'user',text:question},{at,role:'assistant',text:answer}],
  usage:{at,action:question===FOLLOWUP?'recent_context':'faq_answer'}
 };
}

export function loadConversation(storage){
 try{
  const saved=JSON.parse(storage.getItem(CONVERSATION_KEY));
  if(Array.isArray(saved?.chat)&&Array.isArray(saved?.usage))return saved;
 }catch{}
 return {chat:[],usage:[]};
}

export function saveTurn(storage,turn){
 if(!turn)return false;
 const previous=loadConversation(storage);
 const next={chat:[...previous.chat,...turn.chat].slice(-40),usage:[...previous.usage,turn.usage].slice(-20)};
 try{storage.setItem(CONVERSATION_KEY,JSON.stringify(next));return true}catch{return false}
}
