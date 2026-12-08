import assert from 'node:assert/strict';
import {access, cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildStaticSite} from '../scripts/build-static.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const temporary = prefix => mkdtemp(join(tmpdir(), prefix));
const readyConfig = {
 apiUrl: 'https://api.example.invalid',
 authUrl: 'https://auth.example.invalid/auth',
 catalogSchedule: {label: 'Weekly', checkedOn: '2026-12-08'},
};
const writeConfig = (root, config) =>
 writeFile(join(root, 'cloud-config.json'), JSON.stringify(config));

test('static deployment includes browser routes and keeps server and transient files private', async context => {
 const fixture = await temporary('ooootd-static-test-');
 context.after(() => rm(fixture, {recursive: true, force: true}));
 for(const entry of ['index.html', 'catalog-fallback.json', 'assets', 'presentation', 'pbl', 'shared']) {
  await cp(join(source, entry), join(fixture, entry), {recursive: true});
 }
 await writeConfig(fixture, readyConfig);

 const heldBack = [
  '.env.test', 'backend-config.json', 'backend/index.mjs', 'db/seed.sql',
  'scripts/setup.mjs', '.build/function.zip', 'assets/.env.local',
  'assets/database-password.js', 'pbl/debug-request.json', 'presentation/media/raw-demo.mp4', 'dist/stale-leak.txt',
 ];
 for(const entry of heldBack) {
  const path = join(fixture, entry);
  await mkdir(join(path, '..'), {recursive: true});
  await writeFile(path, 'fake-value-for-regression-test');
 }

 await buildStaticSite(fixture);
 const output = join(fixture, 'dist');
 for(const entry of [
  'index.html', 'catalog-fallback.json', 'assets/cloud.js', 'assets/otto-wave.webp', 'assets/presentation-public.js',
  'presentation/index.html', 'presentation/media/cover.webp', 'pbl/index.html',
  'presentation/media/site-demo-register.mp4', 'presentation/media/site-demo-recommend.mp4',
  'presentation/media/site-demo-register-poster.jpg', 'presentation/media/site-demo-recommend-poster.jpg',
  'presentation/media/registration-complete.jpg',
  'pbl/search-worker.mjs', 'pbl/catalog-evidence.json', 'pbl/dialogue/index.html',
  'pbl/dialogue/api-evidence.json', 'shared/colors.mjs',
 ]) await access(join(output, entry));
 for(const entry of [...heldBack.slice(0, -1), 'stale-leak.txt', 'shared/outfits.mjs']) {
  await assert.rejects(access(join(output, entry)), {code: 'ENOENT'});
 }
 assert.deepEqual(JSON.parse(await readFile(join(output, 'cloud-config.json'), 'utf8')), readyConfig);

 for(const rejected of [
  {...readyConfig, aiToken: 'fake-value-for-regression-test'},
  {...readyConfig, apiUrl: 'https://fake:fake@api.example.invalid'},
  {...readyConfig, authUrl: 'https://auth.example.invalid/auth?token=fake'},
  {...readyConfig, catalogSchedule: {...readyConfig.catalogSchedule, secret: 'fake'}},
 ]) {
  await writeConfig(fixture, rejected);
  await assert.rejects(buildStaticSite(fixture), /only the public/);
  assert.deepEqual(JSON.parse(await readFile(join(output, 'cloud-config.json'), 'utf8')), readyConfig);
 }
});
