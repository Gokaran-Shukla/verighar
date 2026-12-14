import { showErrors, toast } from '../app.js';
import { configured, sendOtp, verifyOtp, getSession } from '../lib/api.js';
import { checkMobile, normalizeMobile } from '../lib/validate.js';

const phoneForm = document.querySelector('[data-phone-form]');
const otpForm = document.querySelector('[data-otp-form]');
const resendBtn = otpForm.querySelector('[data-resend]');

/** Only same-site page names are allowed as a return address. */
function nextPage() {
  const next = new URLSearchParams(location.search).get('next') || '';
  return /^[a-z0-9-]+\.html(\?[\w=&%.-]{0,200})?$/.test(next) ? next : 'account.html';
}

let mobile = '';
let cooldown;

function busy(btn, on, label) {
  btn.disabled = on;
  if (label) btn.textContent = label;
}

function startCooldown() {
  let left = 30;
  resendBtn.disabled = true;
  clearInterval(cooldown);
  resendBtn.textContent = `Resend code (${left}s)`;
  cooldown = setInterval(() => {
    left -= 1;
    if (left <= 0) { clearInterval(cooldown); resendBtn.disabled = false; resendBtn.textContent = 'Resend code'; }
    else resendBtn.textContent = `Resend code (${left}s)`;
  }, 1000);
}

if (!configured()) {
  document.querySelector('[data-preview-note]').hidden = false;
  phoneForm.querySelector('[data-send]').disabled = true;
} else if (getSession()) {
  location.replace(nextPage());
}

phoneForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = phoneForm.elements.namedItem('mobile').value;
  const err = checkMobile(value);
  if (!showErrors(phoneForm, err ? { mobile: err } : {})) return;
  const btn = phoneForm.querySelector('[data-send]');
  busy(btn, true, 'Sending…');
  try {
    mobile = normalizeMobile(value);
    await sendOtp(mobile);
    otpForm.querySelector('[data-otp-sent]').textContent = `We sent a code to +91 ${mobile.slice(0, 5)} ${mobile.slice(5)}.`;
    phoneForm.hidden = true;
    otpForm.hidden = false;
    otpForm.elements.namedItem('code').focus();
    startCooldown();
  } catch (error) {
    showErrors(phoneForm, { mobile: error.message });
  } finally {
    busy(btn, false, 'Send code');
  }
});

otpForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = otpForm.elements.namedItem('code').value;
  if (!showErrors(otpForm, /^\d{4,8}$/.test(code.trim()) ? {} : { code: 'Enter the code from the SMS.' })) return;
  const btn = otpForm.querySelector('[data-verify]');
  busy(btn, true, 'Checking…');
  try {
    await verifyOtp(mobile, code);
    toast('Logged in');
    location.replace(nextPage());
  } catch (error) {
    showErrors(otpForm, { code: error.message });
    busy(btn, false, 'Verify and continue');
  }
});

otpForm.querySelector('[data-change]').addEventListener('click', () => {
  otpForm.hidden = true;
  phoneForm.hidden = false;
  phoneForm.elements.namedItem('mobile').focus();
});

resendBtn.addEventListener('click', async () => {
  try {
    await sendOtp(mobile);
    toast('New code sent');
    startCooldown();
  } catch (error) {
    showErrors(otpForm, { code: error.message });
  }
});
