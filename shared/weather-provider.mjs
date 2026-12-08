import {WEATHER_CITIES} from './weather-cities.mjs';

export async function requestForecast(city, weatherFetch, days=2) {
 const {lat,lon} = WEATHER_CITIES[city];
 const params = new URLSearchParams({
  latitude:lat, longitude:lon, current_weather:'true',
  daily:'temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max',
  forecast_days:String(days), timezone:'Asia/Seoul',
 });
 const response = await weatherFetch('https://api.open-meteo.com/v1/forecast?'+params,{signal:AbortSignal.timeout(10000)});
 if (!response.ok) throw Error('Forecast unavailable');
 return response.json();
}
