
import test from 'node:test';
import assert from 'node:assert/strict';
import {appropriate} from '../shared/outfits.mjs';
test('reported interview failures are rejected even with misleading formal metadata',()=>{
 const bad=[
  {name:'(U) Navy Tracksuit Top (NAVY/WHITE)',category:'outer',color:'white',subcategory:'슈트/블레이저 재킷'},
  {name:'(M) SHORT SLEEVE SHIRT (TORTORA)',category:'top',color:'black',subcategory:'셔츠/블라우스'},
  {name:'(M) HENLEY SHORT SLEEVE (DEEP BLACK)',category:'top',color:'black'},
  {name:'빈티지 레더 주름 셔링 로퍼',category:'shoes',color:'black'},
  {name:'Paisley Pattern Long Sleeve Dress Shirt',category:'top',color:'white'},
  {name:'하프 집업 트레이닝 셔츠',category:'top',color:'white'},
  {name:'UNKNOWN PRODUCT 01',category:'top',color:'white',subcategory:'셔츠/블라우스'}
 ];
 for(const item of bad)assert.equal(appropriate({...item,occasion:'interview',occasions:['interview']},'interview'),false,item.name);
 for(const occasion of ['work','wedding','meeting'])assert.equal(appropriate(bad[0],occasion),false);
});
test('plain conservative interview clothing remains available',()=>{
 for(const item of [
  {name:'클래식 울 블레이저',category:'outer',color:'navy'},
  {name:'솔리드 긴소매 드레스 셔츠',category:'top',color:'white'},
  {name:'(U) Navy Pinstripe Double Pleat Trousers (NAVY)',category:'bottom',color:'navy'},
  {name:'클래식 가죽 옥스포드 구두',category:'shoes',color:'black'}
 ])assert.equal(appropriate(item,'interview'),true,item.name);
});

test('visual review excludes polos, flared pants and casual tweed from default interview looks',()=>{
 for(const item of [
 {name:'롱 슬리브 피케 폴로 셔츠',category:'top',color:'black'},
 {name:'LONG SLEEVE PIQUE POLO SHIRT',category:'top',color:'black'},
 {name:'세미 부츠컷 슬랙스',category:'bottom',color:'black'},
 {name:'헤링본 트위드 블레이저',category:'outer',color:'grey'},
 {name:'심플 레페토 디자인 옥스포드 구두',category:'shoes',color:'black',unisex:true}
 ])assert.equal(appropriate(item,'interview','men'),false,item.name);
});

test('formal occasions reject resort and short-sleeve shirts even with stale catalog labels',()=>{
  for(const occasion of ['work','interview','wedding','meeting']){
    for(const name of ['(M) SHORT SLEEVE SHIRT (TORTORA)','Paisley Pattern Long Sleeve Dress Shirt','하와이안 반소매 셔츠','Camp Collar Shirt']){
      assert.equal(appropriate({name,category:'top',color:'black',occasion,occasions:[occasion]},occasion),false,name);
    }
    assert.equal(appropriate({name:'Solid Long Sleeve Dress Shirt',category:'top',color:'white'},occasion),true);
  }
  assert.equal(appropriate({name:'(M) SHORT SLEEVE SHIRT (TORTORA)',category:'top'},'daily'),true);
});

test('garment roles exclude base layers even if the title says long sleeve shirt',()=>{
 const items=[
  {name:'긴팔 스판 언더셔츠 BOK-352 (검정)'},
  {name:'Long Sleeve Base Layer Shirt'},
  {name:'클래식 긴팔 셔츠',subcategory:'스포츠 이너웨어'},
  {name:'클래식 긴팔 셔츠',productTags:{layer:['base']}},
 ];
 for (const occasion of ['work','interview','wedding','meeting']) {
  for (const item of items) assert.equal(appropriate({...item,category:'top',color:'black',gender:'men'},occasion),false,item.name);
 }
 assert.equal(appropriate({name:'스판 긴팔 드레스 셔츠',category:'top',color:'white'},'interview'),true);
});

test('parachute and cargo pants cannot pass as formal suit trousers',()=>{
 const items=[
  {name:'우먼즈 브라이트 나일론 파라슈트 팬츠 [다크 그레이]'},
  {name:'패러슈트 슬랙스',subcategory:'수트 팬츠'},
  {name:'Parachute Trousers'},
  {name:'Cargo Suit Trousers'},
 ];
 for(const data of items){
  const item={category:'bottom',gender:'women',color:'grey',occasion:'interview',occasions:['interview'],...data};
  for(const occasion of ['work','interview','wedding','meeting'])assert.equal(appropriate(item,occasion),false,item.name);
  assert.equal(appropriate(item,'daily'),true,item.name);
 }
 assert.equal(appropriate({name:'솔리드 울 슈트 팬츠',category:'bottom',gender:'women',color:'grey'},'interview'),true);
});

test('interview retains standard pencil skirts and slacks but rejects skirt-over-pants styles',()=>{
 const item={category:'bottom',gender:'women',color:'grey',occasion:'interview',occasions:['interview']};
 for(const name of ['우먼즈 플리츠 스커트 레이어드 슬랙스 [미디엄 그레이]','Layered Skirt Slacks','Skirt-over-Pants Slacks']){
  assert.equal(appropriate({...item,name},'interview'),false,name);
  assert.equal(appropriate({...item,name},'daily'),true,name);
 }
 for(const name of ['울 펜슬 스커트 [그레이]','솔리드 스트레이트 슬랙스'])assert.equal(appropriate({...item,name},'interview'),true,name);
});
