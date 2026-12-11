// Small DOM helpers. h() builds elements from data and sets text with textContent, never
// innerHTML, so a title like "<script>" shows up as text instead of running.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'class') el.className = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Loading: shown immediately; after 3 s it explains that the free server may be waking up. */
export function loading(label = 'Loading') {
  const box = h('div', { class: 'state', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, `${label}…`));
  const timer = setTimeout(() => box.append(h('p', { class: 'meta' }, 'The server sleeps when nobody uses it and can take up to a minute to wake up.')), 3000);
  box.cancel = () => clearTimeout(timer);
  return box;
}

export const skeletonCards = (n = 3) =>
  h('ul', { class: 'cards', 'aria-hidden': 'true' },
    Array.from({ length: n }, () => h('li', { class: 'card' }, h('div', { class: 'skeleton short' }), h('div', { class: 'skeleton wide' }), h('div', { class: 'skeleton' }))));

export const empty = (title, ...body) => h('div', { class: 'state state-empty' }, h('h2', {}, title), ...body);

export const errorState = (error, retry) =>
  h('div', { class: 'state state-error', role: 'alert' },
    h('h2', {}, 'This could not be loaded'),
    h('p', {}, error.message),
    retry ? h('button', { class: 'btn', type: 'button', onclick: retry }, 'Try again') : null);

export const notice = (kind, text) => h('p', { class: `notice notice-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, text);

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

/** Disable a button and show a spinner while `work` runs. */
export async function busy(button, label, work) {
  const before = [...button.childNodes];
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ` ${label}`);
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.replaceChildren(...before);
  }
}
