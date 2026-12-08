import test from 'node:test';
import assert from 'node:assert/strict';
import {appropriate, outerwearPolicy, runningWeather, runningWeatherBonus,
 suitableWeatherItem, wetRunningShoeGrip} from '../shared/outfits.mjs';
import {hasBaseLayerRole, PRODUCT_TAG_VERSION} from '../shared/product-tags.mjs';

const item = (category, name, fields={}) => ({category,name,season:'mild',...fields});
const dry = {temp:24,code:0};
const wet = {temp:24,code:61};
const coldRain = {temp:8,code:61};
const eligible = (garment, weather) =>
 appropriate(garment,'running') && suitableWeatherItem(garment,weather,'running');

test('running excludes underwear even with stale tags or a private wardrobe item',()=>{
 const stale = {productTagVersion:PRODUCT_TAG_VERSION,productTags:{feature:['stretch']}};
 const garments = [
  item('top','민소매 러닝(메리야스)',stale),
  item('top','순면 런닝 민소매',{isOwned:true}),
  item('top','민소매 탑',{isOwned:true,subcategory:'이너웨어'}),
  item('top','드라이 핏 스포츠 브라',{isOwned:true}),
  item('top','롱 슬리브 컴프레션',{productTags:{layer:['base']}}),
 ];
 for(const garment of garments){
  assert.equal(hasBaseLayerRole(garment),true,garment.name);
  assert.equal(appropriate(garment,'running'),false,garment.name);
  assert.equal(eligible(garment,dry),false,garment.name);
  assert.equal(eligible(garment,wet),false,garment.name);
 }
});

test('a genuine running singlet suits a warm dry run only',()=>{
 const singlet=item('top','러닝 싱글렛 민소매');
 assert.equal(hasBaseLayerRole(singlet),false);
 assert.equal(eligible(singlet,{...dry,temp:22}),true);
 assert.equal(eligible(singlet,{...dry,temp:21}),false);
 assert.equal(eligible(singlet,wet),false);
 assert.equal(eligible(item('top','면 100% 민소매 탑'),dry),false);
 assert.equal(outerwearPolicy(dry,'running'),'omit');
 assert.equal(outerwearPolicy(wet,'running'),'optional');
});

test('an 8°C rainy run uses a long-sleeve athletic top, long bottoms and a water-protective shell',()=>{
 assert.equal(outerwearPolicy(coldRain,'running'),'required');
 assert.equal(eligible(item('top','러닝 긴소매 기능성 티셔츠'),coldRain),true);
 assert.equal(eligible(item('top','러닝 기능성 반소매 티셔츠'),coldRain),false);
 assert.equal(eligible(item('top','면 100% 러닝 긴소매 티셔츠'),coldRain),false);
 assert.equal(eligible(item('bottom','트레이닝 레깅스'),coldRain),true);
 for(const name of ['러닝 쇼츠','아디제로 NYC 러닝 쇼트 레깅스','트레이닝 5부 레깅스','Mountain Cheerleader Fleece Pants 트레이닝','Soft Relaxed Knit Jogger Pants']){
  assert.equal(eligible(item('bottom',name),coldRain),false,name);
 }
 assert.equal(eligible(item('outer','경량 러닝 방수 바람막이 재킷'),coldRain),true);
 for(const name of ['경량 러닝 바람막이 재킷','러닝 GORE-TEX INFINIUM 재킷',
  '경량 러닝 재킷 (방수 기능 없음)','경량 러닝 재킷 non-waterproof','러닝 재킷 (발수 기능 없음)','러닝 재킷 non-water-repellent']){
  assert.equal(eligible(item('outer',name),coldRain),false,name);
 }
});

test('only selected forecast precipitation probability can turn a dry code into a wet running forecast',()=>{
 assert.equal(runningWeather({...dry,rain:95}),'dry');
 assert.equal(runningWeather({...dry,forecast:true,rain:59}),'dry');
 assert.equal(runningWeather({...dry,forecast:true,rain:60}),'wet');
 assert.equal(runningWeather({...wet,forecast:true,rain:0}),'wet');
 assert.equal(runningWeather({...wet,isFallback:true}),'dry');
});

test('wet-surface grip and waterproof evidence improve wet running shoe rankings separately',()=>{
 const plain=item('shoes','도로 러닝화');
 const grip=item('shoes','젖은 노면 접지 러닝화');
 const waterproof=item('shoes','GORE-TEX GTX 러닝화');
 const both=item('shoes','GORE-TEX GTX 러닝화 (wet grip)');
 const windproof=item('shoes','GORE-TEX INFINIUM 러닝화');
 const score=garment=>runningWeatherBonus(garment,wet,'running');
 assert.equal(wetRunningShoeGrip(grip),true);
 assert.equal(wetRunningShoeGrip(waterproof),false);
 assert.equal(wetRunningShoeGrip(item('outer','wet grip')),false);
 assert(score(grip)>score(plain));
 assert(score(waterproof)>score(plain));
 assert(score(both)>Math.max(score(grip),score(waterproof)));
 assert.equal(score(windproof),score(plain));
 assert.equal(runningWeatherBonus(both,dry,'running'),0);
 assert.equal(runningWeatherBonus(both,wet,'daily'),0);
});

test('snow, freezing rain, heavy showers and thunder pause outdoor running recommendations',()=>{
 const shirt=item('top','러닝 긴소매 기능성 티셔츠');
 for(const code of [66,71,82,95,99]){
  const weather={temp:8,code};
  assert.equal(runningWeather(weather),'indoor',String(code));
  assert.equal(eligible(shirt,weather),false,String(code));
  assert.equal(suitableWeatherItem(shirt,weather,'daily'),true,String(code));
 }
});