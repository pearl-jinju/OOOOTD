import {isPresentationControl,presentationControlUrl} from '../assets/presentation-state.js';

export function connectAccount(auth, onSessionChange) {
 const byId = id => document.getElementById('account-' + id);
 if (!byId('panel')) return;
 const login = byId('login'), guest = byId('guest'), menu = byId('menu'), content = byId('content');
 const signOut = byId('sign-out'), status = byId('status');
 const controlLink = isPresentationControl();

 function setMenuOpen(open) {
  content.hidden = !open;
  menu.setAttribute('aria-expanded', String(open));
 }

 function showUser(user) {
  login.hidden = Boolean(user) && !controlLink;
  if (guest) guest.hidden = Boolean(user);
  menu.hidden = !user;
  signOut.hidden = !user;
  setMenuOpen(false);
  status.textContent = '';
 }

 function busy(value) {
  login.disabled = value;
  signOut.disabled = value;
 }

 menu.addEventListener('click', () => setMenuOpen(content.hidden));

 login.addEventListener('click', async () => {
  if (!auth) {
   status.textContent = '계정 서비스를 사용할 수 없습니다.';
   return;
  }
  busy(true);
  status.textContent = 'Google 로그인으로 이동 중입니다.';
  try {
   const callbackURL = location.origin + (controlLink ? presentationControlUrl : '/');
   const result = await auth.signIn.social({provider: 'google', callbackURL});
   if (result.error) throw Error();
  } catch {
   status.textContent = 'Google 로그인에 실패했습니다. 다시 시도해 주세요.';
  } finally {
   busy(false);
  }
 });

 if (!auth) {
  busy(false);
  return;
 }

 signOut.addEventListener('click', async () => {
  busy(true);
  try {
   const result = await auth.signOut();
   if (result.error) throw Error();
  } catch {
   status.textContent = '로그아웃에 실패했습니다. 다시 시도해 주세요.';
   return;
  } finally {
   busy(false);
  }
  showUser(null);
  login.focus();
  onSessionChange(null);
 });

 busy(true);
 auth.getSession().then(result => {
  if (result.error) throw Error();
  const user = result.data?.user;
  showUser(user);
  onSessionChange(user??null);
 }).catch(() => {
  status.textContent = '로그인 상태를 불러오지 못했습니다.';
 }).finally(() => busy(false));
}
