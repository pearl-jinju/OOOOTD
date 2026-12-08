// Open-Meteo provides up to 16 dates including today.
export const MAX_FORECAST_DAY_OFFSET = 15;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function forecastDayOffset(day) {
 if (day === 'today') return 0;
 if (day === 'tomorrow') return 1;
 if (typeof day !== 'string' || !/^[0-9]{1,2}$/.test(day)) return null;
 const offset = Number(day);
 return offset >= 2 && offset <= MAX_FORECAST_DAY_OFFSET && String(offset) === day ? offset : null;
}

export function forecastSeoulDate(offset = 0, timestamp = Date.now()) {
 return new Date(timestamp + KST_OFFSET_MS + offset * DAY_MS).toISOString().slice(0, 10);
}
