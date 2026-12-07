import { login, signup } from '../api.js';
import { setSession } from '../session.js';
import { clear, renderAlert, renderNav } from '../ui.js';

const navContainer = document.getElementById('site-nav');
const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const authStatus = document.getElementById('auth-status');

renderNav(navContainer, '/login.html');

const params = new URLSearchParams(window.location.search);
const nextUrl = params.get('next');

function switchTab(mode) {
  clear(authStatus);
  const isLogin = mode === 'login';
  tabLogin.classList.toggle('active', isLogin);
  tabSignup.classList.toggle('active', !isLogin);
  tabLogin.setAttribute('aria-selected', String(isLogin));
  tabSignup.setAttribute('aria-selected', String(!isLogin));
  loginForm.classList.toggle('hidden', !isLogin);
  signupForm.classList.toggle('hidden', isLogin);
}

tabLogin.addEventListener('click', () => switchTab('login'));
tabSignup.addEventListener('click', () => switchTab('signup'));

function redirectAfterAuth(user) {
  if (nextUrl && nextUrl.startsWith('/') && !nextUrl.startsWith('//')) {
    window.location.href = nextUrl;
    return;
  }
  if (user.role === 'organizer') {
    window.location.href = '/organizer.html';
  } else if (user.role === 'staff') {
    window.location.href = '/checkin.html';
  } else {
    window.location.href = '/index.html';
  }
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clear(authStatus);
  const submitBtn = document.getElementById('login-submit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Logging in...';

  try {
    const formData = new FormData(loginForm);
    const result = await login({
      email: formData.get('email').toString().trim(),
      password: formData.get('password').toString(),
    });
    setSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Log in';
    renderAlert(authStatus, err.message, 'error');
  }
});

signupForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clear(authStatus);
  const submitBtn = document.getElementById('signup-submit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating account...';

  try {
    const formData = new FormData(signupForm);
    const result = await signup({
      email: formData.get('email').toString().trim(),
      password: formData.get('password').toString(),
      role: formData.get('role').toString(),
    });
    setSession(result);
    redirectAfterAuth(result.user);
  } catch (err) {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create account';
    renderAlert(authStatus, err.message, 'error');
  }
});
