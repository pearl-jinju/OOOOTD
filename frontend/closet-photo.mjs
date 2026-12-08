import {CLOTHING_COLORS} from '../shared/colors.mjs';
import {prepareGarmentPhoto} from './photo-analysis.mjs';

const fields=['category','color','season','occasion'];
const labels={category:'종류',color:'색상',season:'계절',occasion:'용도'};

export function connectClosetPhoto({save,onSaved,prepare=prepareGarmentPhoto}){
 const byId=id=>document.getElementById(id);
 const form=byId('upload-form');
 const capture=byId('capture-image'),gallery=byId('upload-image');
 const take=byId('take-photo'),choose=byId('choose-photo');
 const photo=byId('photo-preview');
 const preview=byId('photo-preview-image');
 const details=byId('photo-details');
 const info=byId('photo-info');
 const status=byId('photo-analysis');
 const selectedStatus=byId('selected-photo');
 const name=byId('upload-name');
 const submit=byId('upload-submit');
 const select=Object.fromEntries(fields.map(key=>[key,byId('upload-'+key)]));
 const edited=new Set();
 let revision=0,prepared=null,previewUrl,phase='empty',prediction=null,review=[],saving=false;

 function setPreview(file){
  if(previewUrl)URL.revokeObjectURL(previewUrl);
  previewUrl=file?URL.createObjectURL(file):null;
  if(previewUrl)preview.src=previewUrl;
  else preview.removeAttribute('src');
  photo.hidden=!previewUrl;
 }

 const selection=field=>select[field].selectedOptions[0]?.textContent||'';
 function suggestedName(){
  if(!select.category.value||!select.color.value)return '';
  const color=CLOTHING_COLORS[select.color.value][0];
  const garment=prediction?.category===select.category.value?prediction.label:selection('category');
  return color+' '+garment;
 }

 function render(){
  info.hidden=phase==='empty';
  take.querySelector('span').textContent=prepared?'다시 찍기':'카메라로 찍기';
  choose.querySelector('span').textContent=prepared?'사진 바꾸기':'사진 선택';
  name.placeholder=suggestedName()||'이름은 자동으로 채워져요';
  submit.disabled=!prepared||!select.category.value||!select.color.value||saving;
  submit.textContent=saving?'등록하는 중…':'내 옷에 등록';
  take.disabled=choose.disabled=saving;
  const summary=byId('photo-tags');
  summary.replaceChildren(...fields.flatMap(field=>{
   if(!select[field].value)return [];
   const tag=document.createElement('li');
   tag.textContent=selection(field);
   return [tag];
  }));
  summary.hidden=!summary.childElementCount;
 }

 function clear(){
  revision++;
  setPreview(null);
  prepared=prediction=null;
  phase='empty';
  review=[];
  saving=false;
  edited.clear();
  details.open=false;
  details.hidden=true;
  status.textContent='';
  selectedStatus.textContent='사진을 찍거나 한 장을 골라 주세요.';
  render();
 }

 function showReview(){
  const needs=review.filter(field=>!edited.has(field));
  status.textContent=needs.length?'확인할 항목 · '+needs.map(field=>labels[field]).join(', '):'사진 속 옷을 분류했어요.';
 }

 async function selectPhoto(file){
  const active=++revision;
  const current=()=>revision===active;
  prepared=prediction=null;
  edited.clear();
  review=[];
  setPreview(null);
  phase='preparing';
  for(const field of fields)select[field].selectedIndex=0;
  details.open=false;
  details.hidden=true;
  selectedStatus.textContent='사진을 여는 중이에요.';
  status.textContent='';
  render();
  try{
   const result=await prepare(file);
   if(!current())return;
   prepared=result.file;
   setPreview(prepared);
   phase='analyzing';
   select.color.value=result.color;
   details.hidden=false;
   selectedStatus.textContent='';
   status.textContent='종류를 자동으로 찾는 중이에요. 이미 알고 있으면 아래에서 바로 골라도 돼요.';
   render();
   const classified=await result.classify().catch(()=>null);
   if(!current())return;
   prediction=classified;
   phase='ready';
   if(prediction){
    if(!edited.has('category')){
     select.category.value=prediction.category;
     for(const field of ['season','occasion']){
      if(!edited.has(field))select[field].value=prediction[field];
     }
    }
    review=prediction.reviewFields;
    if(!saving)showReview();
    if(!details.open&&review.some(field=>!edited.has(field)))details.open=true;
   }else if(!saving){
    details.open=true;
    status.textContent='옷의 종류를 확실히 찾지 못했어요. 종류만 골라 등록해 주세요.';
    if(result.colorNeedsReview&&!edited.has('color')){
     status.textContent='종류를 골라 주세요. 사진에서 읽은 색도 확인할 수 있어요.';
    }
   }
   render();
  }catch{
   if(!current())return;
   phase='empty';
   selectedStatus.textContent='사진을 열 수 없어요. 다시 찍거나 JPG·PNG·WebP 사진을 골라 주세요.';
   render();
  }
 }

 take.addEventListener('click',()=>capture.click());
 choose.addEventListener('click',()=>gallery.click());
 for(const input of [capture,gallery]){
  input.addEventListener('change',()=>{
   const file=input.files[0];
   input.value='';
   if(file&&!saving)void selectPhoto(file);
  });
 }

 for(const field of fields){
  select[field].addEventListener('change',()=>{
   edited.add(field);
   if(phase==='ready'&&prediction)showReview();
   render();
  });
 }

 form.addEventListener('reset',clear);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  const requestRevision=revision;
  const current=()=>revision===requestRevision;
  const data=new FormData(form);
  data.set('name',name.value.trim()||suggestedName());
  data.set('image',prepared);
  saving=true;
  status.textContent='개인 옷장에 사진을 등록하는 중이에요.';
  render();
  let saved;
  try{
   saved=await save(data);
  }catch(error){
   if(current()){
    status.textContent=error.message||'등록을 완료하지 못했어요. 다시 시도해 주세요.';
    saving=false;
    render();
   }
   return;
  }
  if(!current())return;
  form.reset();
  selectedStatus.textContent='등록했어요. 이어서 다른 옷을 찍을 수 있어요.';
  take.focus({preventScroll:true});
  onSaved(saved);
 });

 clear();
}
