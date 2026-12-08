import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';

const root = new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
const html=await read('index.html');
const section=html.match(/<section class="closet-capture"[\s\S]+?<\/form>\s*<\/section>/)?.[0];
assert(section,'actual registration markup');
const css=html.match(/<style>[\s\S]+?<\/style>/)?.[0];
assert(css,'actual registration styles');
const origin='https://closet-check.test';
const browser=await chromium.launch({headless:true,channel:process.env.OOOOTD_TEST_BROWSER_CHANNEL});
const bootstrap=`
 import {connectClosetPhoto} from '/frontend/closet-photo.mjs';
 import {prepareGarmentPhoto} from '/frontend/photo-analysis.mjs';
 window.pendingClassifications=[];
 window.savedPhotos=[];
 connectClosetPhoto({
  prepare:async file=>{
   const photo=await prepareGarmentPhoto(file);
   return {...photo,classify:()=>new Promise(resolve=>window.pendingClassifications.push(resolve))};
  },
  async save(body){
   if(window.forceFailure)throw Error('테스트 연결 실패');
   const image=body.get('image');
   window.savedPhotos.push({name:body.get('name'),color:body.get('color'),category:body.get('category'),occasion:body.get('occasion'),type:image.type,size:image.size});
   return {id:1};
  },
  onSaved:()=>{},
 });
`;

try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!DOCTYPE html><html lang="ko"><meta name="viewport" content="width=device-width"><meta charset="utf-8">'+css+'<main class="private-panel">'+section+'</main><script type="module" src="/entry.mjs"></script>'});
  if(url.pathname==='/entry.mjs')return route.fulfill({contentType:'text/javascript',body:bootstrap});
  if(/^\/(?:frontend|shared)\/[a-z-]+\.mjs$/.test(url.pathname))return route.fulfill({contentType:'text/javascript',body:await read(url.pathname.slice(1))});
  return route.abort();
 });
 await page.goto(origin+'/');
 const add=page.getByRole('button',{name:'내 옷에 등록',exact:true});
 assert(await add.isDisabled(),'empty selection cannot register');
 assert.equal(await page.locator('#capture-image').getAttribute('capture'),'environment');
 const image=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=340;
  const context=canvas.getContext('2d');
  context.fillStyle='#111';
  context.fillRect(0,0,340,340);
  context.fillStyle='#fff';
  context.fillRect(73,41,194,253);
  return canvas.toDataURL('image/png').split(',')[1];
 });
 const file={mimeType:'image/png',name:'test-photo.png',buffer:Buffer.from(image,'base64')};
 const uploads=page.locator('#upload-image');
 const chooser=page.waitForEvent('filechooser');
 await page.getByRole('button',{name:'사진 선택',exact:true}).click();
 await (await chooser).setFiles(file);
 await page.locator('#photo-preview-image').waitFor({state:'visible'});
 await page.waitForFunction(()=>window.pendingClassifications.length===1);
 assert.equal(await page.locator('#upload-color').inputValue(),'white');
 assert(await add.isDisabled(),'no default category while classification is pending');
 await page.getByText('옷 정보 수정',{exact:true}).click();
 await page.locator('#upload-category').selectOption('top');
 assert(await add.isEnabled(),'manual category works while classifier is still loading');
 await add.click();
 await page.waitForFunction(()=>window.savedPhotos.length===1);
 const [saved]=await page.evaluate(()=>window.savedPhotos);
 assert.deepEqual({name:saved.name,color:saved.color,category:saved.category,type:saved.type},{name:'흰색 상의',color:'white',category:'top',type:'image/jpeg'});
 assert(saved.size>0&&saved.size<5*1024*1024);
 assert(await page.locator('#photo-preview-image').isHidden());

 await uploads.setInputFiles(file);
 await page.waitForFunction(()=>window.pendingClassifications.length===2);
 await page.locator('#upload-name').fill('매일 입는 셔츠');
 await page.evaluate(()=>{
  pendingClassifications[0]({category:'shoes',label:'구두',season:'mild',occasion:'work',reviewFields:[]});
  pendingClassifications[1]({category:'top',label:'셔츠',season:'warm',occasion:'daily',reviewFields:[]});
 });
 await page.waitForFunction(()=>document.querySelector('#upload-category').value==='top');
 assert.equal(await page.locator('#upload-name').inputValue(),'매일 입는 셔츠');
 await page.evaluate(()=>window.forceFailure=true);
 await add.click();
 await page.getByText('테스트 연결 실패',{exact:true}).waitFor({state:'visible'});
 assert.equal(await page.locator('#upload-name').inputValue(),'매일 입는 셔츠');
 assert.equal(await page.evaluate(()=>window.savedPhotos.length),1);
 await page.evaluate(()=>window.forceFailure=false);
 await add.click();
 await page.waitForFunction(()=>window.savedPhotos.length===2);
 assert.equal(await page.evaluate(()=>window.savedPhotos[1].name),'매일 입는 셔츠');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 await page.setViewportSize({width:1280,height:900});
 assert(await page.getByRole('button',{name:'카메라로 찍기',exact:true}).isVisible());
 assert.deepEqual(errors,[]);
 console.log('PASS: mobile picker and local preview, quick category/save, obsolete analysis, retry, and desktop camera entry.');
}finally{
 await browser.close();
}