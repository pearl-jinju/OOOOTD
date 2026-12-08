import {createPresentationTransport,watchPresentation,returnFromPresentation} from './presentation-state.js?v=recovery';

const config=await fetch('/cloud-config.json').then(response=>response.json()).catch(()=>null);
if(config?.apiUrl){
 const fromHome=new URLSearchParams(location.search).get('live')==='1';
 let revision=-1;
 watchPresentation(createPresentationTransport(config),state=>{
  if(state.revision<revision)return;
  revision=state.revision;
  if(fromHome&&!state.active){returnFromPresentation();return;}
  window.dispatchEvent(new CustomEvent('ooootd-presentation-state',{detail:state}));
 });
}
