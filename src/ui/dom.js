export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function banner(text, cls = '', sub = '', ms = 900) {
  const host = $('#banner');
  host.innerHTML = `<div class="banner-txt ${cls}">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  clearTimeout(banner._t);
  banner._t = setTimeout(() => { host.innerHTML = ''; }, ms);
}

export function flash(color = 'rgba(255,74,92,.35)') {
  const el = document.createElement('div');
  el.className = 'flash';
  el.style.background = `radial-gradient(circle, ${color}, transparent 70%)`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 520);
}

export function shake(big = false) {
  const el = document.querySelector('.board-wrap') || document.body;
  el.classList.remove('shake', 'shake-big');
  void el.offsetWidth;
  el.classList.add(big ? 'shake-big' : 'shake');
}

export function confetti(n = 120) {
  const colors = ['#e8c26a', '#ffe39a', '#3da5ff', '#ff7b2e', '#5ee3d0', '#b26cff'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = `${2 + Math.random() * 2.5}s`;
    c.style.animationDelay = `${Math.random() * 0.8}s`;
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 5500);
  }
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}

export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(`empireloop.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`empireloop.${k}`, JSON.stringify(v)); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(`empireloop.${k}`); } catch { /* ignore */ } },
};
