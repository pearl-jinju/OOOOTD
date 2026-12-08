import {spawnSync} from 'node:child_process';
import {copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const publicDirectories = ['assets', 'pbl', 'presentation'];
const publicEntries = ['index.html', 'shared/colors.mjs'];
const publicDataAndMedia = new Set([
 'pbl/catalog-evidence.json', 'pbl/dialogue/api-evidence.json',
 'presentation/media/site-demo-register.mp4', 'presentation/media/site-demo-recommend.mp4',
]);
const publicExtension = /\.(css|html|js|mjs|png|webp|jpg|jpeg|gif|svg|ico|woff2?)$/i;
const privateName = /(?:^|[._-])(?:secret|credential|private|password)s?(?:[._-]|$)/i;

function matchesKeys(value, keys) {
 return Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length
  && keys.every(key => Object.hasOwn(value, key)));
}

function publicHttpsUrl(value) {
 if(typeof value !== 'string') return false;
 try {
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
 } catch {
  return false;
 }
}

async function readPublicConfig(root) {
 let config;
 try {
  const file = join(root, 'cloud-config.json');
  if(!(await lstat(file)).isFile()) throw Error();
  config = JSON.parse(await readFile(file, 'utf8'));
 } catch {
  throw Error('cloud-config.json must be a readable JSON file.');
 }
 if(!matchesKeys(config, ['apiUrl', 'authUrl', 'catalogSchedule'])
  || !publicHttpsUrl(config.apiUrl) || !publicHttpsUrl(config.authUrl)
  || !matchesKeys(config.catalogSchedule, ['label', 'checkedOn'])
  || typeof config.catalogSchedule.label !== 'string'
  || typeof config.catalogSchedule.checkedOn !== 'string') {
  throw Error('cloud-config.json may contain only the public API, authentication and schedule settings.');
 }
 return config;
}

async function copyPublicFile(root, output, entry) {
 const source = join(root, entry);
 if(!(await lstat(source)).isFile()) throw Error('A required public asset must be a regular file.');
 const target = join(output, entry);
 await mkdir(dirname(target), {recursive: true});
 await copyFile(source, target);
}

async function copyPublicDirectory(root, output, entry) {
 const source = join(root, entry);
 if(!(await lstat(source)).isDirectory()) throw Error('A required public asset directory is missing.');
 for(const child of await readdir(source, {withFileTypes: true})) {
  if(child.name.startsWith('.') || privateName.test(child.name)) continue;
  const childEntry = entry + '/' + child.name;
  if(child.isDirectory()) await copyPublicDirectory(root, output, childEntry);
  else if(publicExtension.test(child.name) || publicDataAndMedia.has(childEntry)) {
   await copyPublicFile(root, output, childEntry);
  }
 }
}

export async function buildStaticSite(sourceRoot) {
 const root = resolve(sourceRoot);
 const config = await readPublicConfig(root);
 const destination = resolve(root, 'dist');
 if(dirname(destination) !== root) throw Error('Invalid static output directory.');
 const staging = await mkdtemp(join(root, '.static-output-'));
 try {
  for(const entry of publicEntries) await copyPublicFile(root, staging, entry);
  for(const entry of publicDirectories) await copyPublicDirectory(root, staging, entry);
  await writeFile(join(staging, 'cloud-config.json'), JSON.stringify(config) + '\n');
  await rm(destination, {recursive: true, force: true});
  await rename(staging, destination);
 } finally {
  await rm(staging, {recursive: true, force: true});
 }
}

if(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const root = fileURLToPath(new URL('../', import.meta.url));
 if (process.env.OOOOTD_PRESENTATION_DATABASE_URL) {
  const buildEnvironment = {...process.env};
  delete buildEnvironment.OOOOTD_PRESENTATION_DATABASE_URL;
  const install = spawnSync('npm', ['ci', '--omit=dev', '--ignore-scripts'], {
   cwd: root, env: buildEnvironment, stdio: 'inherit', shell: process.platform === 'win32',
  });
  if (install.status !== 0) throw Error('Presentation dependencies could not be installed.');
 }
 await buildStaticSite(root);
 console.log('Built allowlisted public site in dist.');
}
