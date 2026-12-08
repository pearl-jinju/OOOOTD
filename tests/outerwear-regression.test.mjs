import test from 'node:test';
import assert from 'node:assert/strict';
import {appropriate,suitableWeatherItem,tagsFor} from '../shared/outfits.mjs';

test('the reported padded shirt jacket cannot fill the outerwear slot',()=>{
 const reported={id:7750182,name:'패딩 안감 코듀로이 셔츠형 자켓 D/그레이 (AM0GOJP45237)',category:'outer',gender:'men',color:'grey',subcategory:'슈트/블레이저 재킷'};
 assert.deepEqual(tagsFor(reported),[]);
 for(const name of ['Oxford Shirt','Corduroy Shacket','Padded Shirt Jacket','코듀로이 오버셔츠']){
  assert.equal(appropriate({...reported,name},'daily'),false,name);
 }
 assert.equal(appropriate({...reported,category:'top',name:'Oxford Shirt'},'daily'),true);
});

test('real outerwear and explicitly registered personal layers are still eligible',()=>{
 for(const name of ['코듀로이 트러커 재킷','데님 트러커 재킷','클래식 울 코트','Linen Blazer','Fleece Jacket']){
  assert.equal(appropriate({name,category:'outer'},'daily'),true,name);
 }
 assert.equal(appropriate({name:'My Overshirt',category:'outer',isOwned:true},'daily'),true);
});

test('mild-weather everyday looks exclude bare sleeveless tops and keep warm-weather options',()=>{
 for(const name of ['에어쿨 항균 슬리브리스 (화이트)','캐미솔 탑','Cotton Tank Top']){
  const top={category:'top',name,season:'hot',occasion:'daily',occasions:['daily']};
  for(const occasion of ['daily','library','shopping']){
   assert.equal(suitableWeatherItem(top,{temp:18},occasion),false,name);
   assert.equal(suitableWeatherItem(top,{temp:19},occasion),false,name);
   assert.equal(suitableWeatherItem(top,{temp:20},occasion),true,name);
  }
  assert.equal(suitableWeatherItem(top,{temp:27},'beach'),true,name);
 }
 assert.equal(suitableWeatherItem({category:'top',name:'코튼 반팔 티셔츠'},{temp:18},'daily'),true);
 assert.equal(suitableWeatherItem({category:'top',name:'일반 긴팔 티셔츠'},{temp:18},'daily'),true);
});
