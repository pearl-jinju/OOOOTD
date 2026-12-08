export class RequestError extends Error {}

export function databaseErrorCode(error) {
 return /^[0-9][0-9A-Z]{4}$/.test(error?.code) ? error.code : 'unknown';
}
