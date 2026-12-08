export function createFavoriteApproval(preview, prepare, commit){
 let pending=true;
 return {
  cancel(){
   if(!pending)return false;
   pending=false;
   return true;
  },
  approve(){
   if(!pending)return {status:'closed'};
   pending=false;
   const latest=prepare(preview.action);
   if(latest.error||latest.key!==preview.key)return {status:'changed'};
   const result=commit(preview.action);
   return {status:result.error?'error':'applied',result};
  }
 };
}
