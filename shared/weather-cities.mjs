export const WEATHER_CITIES = Object.freeze({
 Seoul:{name:'서울',lat:37.5665,lon:126.978},
 Busan:{name:'부산',lat:35.1796,lon:129.0756},
 Incheon:{name:'인천',lat:37.4563,lon:126.7052},
 Daegu:{name:'대구',lat:35.8714,lon:128.6014},
 Daejeon:{name:'대전',lat:36.3504,lon:127.3845},
 Gwangju:{name:'광주',lat:35.1595,lon:126.8526},
 Ulsan:{name:'울산',lat:35.5384,lon:129.3114},
 Sejong:{name:'세종',lat:36.4801,lon:127.289},
 Suwon:{name:'수원',lat:37.2636,lon:127.0286},
 Chuncheon:{name:'춘천',lat:37.8813,lon:127.7298},
 Gangneung:{name:'강릉',lat:37.7519,lon:128.8761},
 Cheongju:{name:'청주',lat:36.6424,lon:127.489},
 Jeonju:{name:'전주',lat:35.8242,lon:127.148},
 Suncheon:{name:'순천',lat:34.9506,lon:127.4872},
 Pohang:{name:'포항',lat:36.019,lon:129.3435},
 Changwon:{name:'창원',lat:35.228,lon:128.6811},
 Jinju:{name:'진주',lat:35.18,lon:128.1076},
 Jeju:{name:'제주',lat:33.4996,lon:126.5312}
});
const radians=angle=>angle*Math.PI/180;
export function closestWeatherCity(latitude,longitude){
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||
    Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
 let closest=null, shortest=Infinity;
 for(const [id,city] of Object.entries(WEATHER_CITIES)){
  const distance=Math.sin(radians(city.lat-latitude)/2)**2+
   Math.cos(radians(latitude))*Math.cos(radians(city.lat))*Math.sin(radians(city.lon-longitude)/2)**2;
  if(distance<shortest){closest=id;shortest=distance;}
 }
 return closest;
}
