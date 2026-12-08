import {isPresentationControl} from '../assets/presentation-state.js';

export function connectAccount(auth, onSessionChange) {
 const byId = id => document.getElementById('account-' + id);
 if (!byId('panel')) return;
 const login = byId('login'), guest = byId('guest'), menu = byId('menu'), content = byId('content');
 const signOut = byId('sign-out'), status = byId('status');
 const dialog = byId('login-dialog'), form = byId('form'), email = byId('email'), password = byId('password');
 const submit = byId('submit'), loginStatus = byId('login-status');
 const controlLink = isPresentationControl();
 let submitting = false;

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
 login.addEventListener('click', () => {
  if (!auth) {
   status.textContent = '계정 서비스를 사용할 수 없습니다.';
   return;
  }
  loginStatus.textContent = '';
  if (!dialog.open) dialog.showModal();
 });
 dialog.addEventListener('close', () => { password.value = ''; });

 if (!auth) {
  busy(false);
  return;
 }

 form.addEventListener('submit', async event => {
  if (event.submitter?.value === 'cancel') return;
  event.preventDefault();
  if (submitting || !dialog.open) return;
  submitting = true;
  busy(true);
  submit.disabled = true;
  loginStatus.textContent = '로그인 중입니다.';
  const credentials = {email: email.value.trim(), password: password.value};
  password.value = '';
  try {
   const result = await auth.signIn.email(credentials).catch(error => ({error}));
   const failure = result.error?.error ?? result.error;
   if (failure) {
    loginStatus.textContent = failure.status === 401 || failure.code === 'INVALID_EMAIL_OR_PASSWORD'
     ? '이메일 또는 비밀번호를 확인해 주세요.'
     : '로그인을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    return;
   }
   const session = await auth.getSession();
   const user = session.data?.user;
   if (session.error || !user?.id) throw Error();
   if (dialog.open) dialog.close();
   showUser(user);
   onSessionChange(user);
  } catch {
   loginStatus.textContent = '계정 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  } finally {
   submitting = false;
   submit.disabled = false;
   busy(false);
  }
 });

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
