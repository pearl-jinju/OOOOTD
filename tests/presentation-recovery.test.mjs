import assert from 'node:assert/strict';
import test from 'node:test';
import {createPresentationTransport} from '../assets/presentation-state.js';

const apiUrl = 'https://primary.example';
const presentationRecoveryApiUrl = 'https://recovery.example/original-site-api';
const config = {apiUrl, presentationRecoveryApiUrl};
const state = '/presentation/state';
const control = '/admin/presentation';
const activity = '/member/activity';
const reports = '/admin/operations';
const blocked = () => Response.json({code: 'functions_free_tier_allowance_exhausted'}, {status: 402});

test('recovery verifies the same JWT and accepts only the presentation routes', async () => {
 const calls = [];
 const send = async (url, options) => {
  calls.push([url, options.method, options.headers?.Authorization]);
  if (url.startsWith(apiUrl)) return blocked();
  return Response.json({admin: true, canManageRoles: true});
 };
 const request = createPresentationTransport(config, send);
 const options = {method: 'POST', headers: {Authorization: 'Bearer test.session.jwt'}};
 assert.equal((await request(activity, options)).status, 200);
 assert.equal((await request(control, options)).status, 200);
 assert.equal((await request(reports)).status, 402);
 assert.deepEqual(calls, [
  [apiUrl + activity, 'POST', 'Bearer test.session.jwt'],
  [presentationRecoveryApiUrl + activity, 'POST', 'Bearer test.session.jwt'],
  [presentationRecoveryApiUrl + control, 'POST', 'Bearer test.session.jwt'],
  [apiUrl + reports, undefined, undefined],
 ]);
});

test('permission failures and unrelated payment responses stay on primary', async () => {
 for (const status of [401, 403, 402]) {
  const calls = [];
  const request = createPresentationTransport(config, async url => {
   calls.push(url);
   return Response.json({code: 'not_a_functions_quota'}, {status});
  });
  assert.equal((await request(control, {method: 'POST'})).status, status);
  assert.deepEqual(calls, [apiUrl + control]);
 }
});

test('ambiguous control failures are never replayed and recovered state switches back', async () => {
 const calls = [];
 let primaryUp = false;
 const request = createPresentationTransport(config, async url => {
  calls.push(url);
  if (url.startsWith(apiUrl) && !primaryUp) throw new TypeError('Failed to fetch');
  return Response.json({active: true, revision: 2, index: 0});
 });
 await assert.rejects(request(control, {method: 'POST'}), TypeError);
 assert.equal((await request(state)).status, 200);
 assert.equal((await request(control, {method: 'POST'})).status, 200);
 primaryUp = true;
 assert.equal((await request(state)).status, 200);
 assert.equal((await request(control, {method: 'POST'})).status, 200);
 assert.deepEqual(calls, [
  apiUrl + control,
  apiUrl + state,
  presentationRecoveryApiUrl + state,
  presentationRecoveryApiUrl + control,
  apiUrl + state,
  apiUrl + control,
 ]);
});

test('a recognized quota response can replay a control request exactly once', async () => {
 const calls = [];
 const request = createPresentationTransport(config, async url => {
  calls.push(url);
  return url.startsWith(apiUrl) ? blocked() : Response.json({active: true});
 });
 assert.equal((await request(control, {method: 'POST'})).status, 200);
 assert.deepEqual(calls, [apiUrl + control, presentationRecoveryApiUrl + control]);
});
