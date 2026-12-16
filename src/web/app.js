// The browser app: a hash router and one function per screen.
// Every screen renders its four states: loading, empty, error and success.
import { bindSkip } from './skip.js';
import { api } from './api.js';
import { busy, empty, errorState, h, loading, notice, skeletonCards, toast, when } from './ui.js';

const main = document.getElementById('main');
bindSkip(document.querySelector('.skip'), main);
const nav = document.getElementById('nav');
let me = null; // the signed-in user, or null
let tags = [];

const go = (hash) => { location.hash = hash; };

// Each navigation gets a fresh container. A screen takes its own show() when it starts, so a
// slow screen that finishes after you have moved on draws into a detached box, not over the new one.
let container = main;
const view = () => { const mine = container; return (...nodes) => mine.replaceChildren(...nodes); };

function title(text) {
  document.title = `${text} · Campus Events`;
}

async function loadMe() {
  try {
    me = (await api('/me')).user;
  } catch {
    me = null;
  }
}

function renderNav(route) {
  const link = (href, text) => h('a', { href, 'aria-current': route === href.slice(2).split('/')[0] ? 'page' : false }, text);
  nav.replaceChildren(...[
    link('#/events', 'Events'),
    me ? link('#/my', 'My events') : null,
    me ? link('#/clubs', 'Clubs') : null,
    me ? link('#/organise', 'Organise') : null,
    me ? link('#/account', me.name.split(' ')[0]) : link('#/signin', 'Sign in'),
  ].filter(Boolean));
}

// ---------- Events (the list screen) ----------
async function eventsScreen(params) {
  const show = view();
  title('Upcoming events');
  const tag = params.get('tag') ?? '';
  const results = h('div', { 'aria-live': 'polite' }, skeletonCards());
  const filter = h('select', { id: 'tag', onchange: (e) => go(e.target.value ? `#/events?tag=${e.target.value}` : '#/events') },
    h('option', { value: '' }, 'All tags'), tags.map((t) => h('option', { value: t, selected: t === tag }, t)));
  show(
    h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, 'Upcoming events'), h('p', { class: 'lede' }, 'Talks, hikes, hackathons and jam sessions from the student clubs of TU Sofia.')),
      h('label', { class: 'filters' }, 'Filter by tag', filter)),
    results,
  );
  try {
    const { events } = await api(`/events${tag ? `?tag=${tag}` : ''}`);
    if (!events.length) {
      results.replaceChildren(empty(tag ? `No upcoming ${tag} events` : 'No upcoming events yet',
        h('p', {}, me ? 'Organisers publish events from the Organise page.' : 'Check back soon, or sign in to create a club and publish one.'),
        h('a', { class: 'btn', href: me ? '#/organise' : '#/signin' }, me ? 'Organise an event' : 'Sign in')));
      return;
    }
    results.replaceChildren(h('ul', { class: 'cards' }, events.map(eventCard)));
  } catch (error) {
    results.replaceChildren(errorState(error, () => eventsScreen(params)));
  }
}

function eventCard(e) {
  return h('li', { class: 'card' },
    h('p', { class: 'date' }, when(e.startsAt)),
    h('h2', {}, h('a', { class: 'stretch', href: `#/events/${e.id}` }, e.title)),
    h('p', { class: 'meta' }, `${e.clubName} · ${e.location}`),
    h('ul', { class: 'tags', 'aria-label': 'Tags' }, e.tags.map((t) => h('li', { class: 'tag' }, t))),
    h('p', { class: `places${e.full ? ' full' : ''}` }, e.full ? 'Full' : `${e.placesLeft} of ${e.capacity} places left`),
  );
}

// ---------- Event detail ----------
async function eventScreen(id) {
  const show = view();
  const box = loading('Loading the event');
  show(box);
  let e;
  try {
    e = (await api(`/events/${id}`)).event;
  } catch (error) {
    box.cancel();
    return show(errorState(error, () => eventScreen(id)), h('p', { class: 'back' }, h('a', { href: '#/events' }, 'Back to all events')));
  }
  box.cancel();
  title(e.title);
  const status = h('div', { 'aria-live': 'polite' });
  const started = new Date(e.startsAt) <= new Date();

  const action = () => {
    if (!me) return h('a', { class: 'btn btn-primary', href: '#/signin' }, 'Sign in to register');
    if (e.registeredByMe) {
      return h('button', { class: 'btn btn-danger', type: 'button', onclick: (ev) => busy(ev.currentTarget, 'Cancelling', async () => {
        try {
          await api(`/events/${e.id}/registrations/me`, { method: 'DELETE' });
          toast('Your registration is cancelled.');
          eventScreen(id);
        } catch (error) { status.replaceChildren(notice('error', error.message)); }
      }) }, 'Cancel my registration');
    }
    if (started) return notice('info', 'This event has already started.');
    if (e.full) return notice('info', 'This event is full.');
    return h('button', { class: 'btn btn-primary', type: 'button', onclick: (ev) => busy(ev.currentTarget, 'Registering', async () => {
      try {
        await api(`/events/${e.id}/registrations`, { method: 'POST' });
        toast("You're registered.");
        eventScreen(id);
      } catch (error) { status.replaceChildren(notice('error', error.message)); }
    }) }, 'Register');
  };

  show(h('article', { class: 'panel medium' },
    h('p', { class: 'date' }, when(e.startsAt)),
    h('h1', {}, e.title),
    h('p', { class: 'meta' }, `${e.clubName} · ${e.location}`),
    h('ul', { class: 'tags', 'aria-label': 'Tags' }, e.tags.map((t) => h('li', { class: 'tag' }, t))),
    e.description ? h('p', {}, e.description) : null,
    h('p', { class: `places${e.full ? ' full' : ''}` }, e.full ? `Full · ${e.capacity} places` : `${e.placesLeft} of ${e.capacity} places left`),
    e.registeredByMe ? notice('success', "You're registered for this event.") : null,
    h('div', { class: 'row' }, action(), e.canManage ? h('a', { class: 'btn', href: `#/organise/${e.id}/edit` }, 'Edit event') : null),
    status,
    e.canManage ? attendeeTable(e.attendees) : null,
  ), h('p', { class: 'back' }, h('a', { href: '#/events' }, 'Back to all events')));
}

function attendeeTable(list) {
  return h('section', { 'aria-labelledby': 'att' },
    h('h2', { id: 'att' }, `Who is coming (${list.length})`),
    list.length
      ? h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Email'), h('th', {}, 'Registered'))),
        h('tbody', {}, list.map((a) => h('tr', {}, h('td', {}, a.name), h('td', {}, a.email), h('td', {}, when(a.registeredAt)))))))
      : h('p', { class: 'meta' }, 'Nobody has registered yet.'));
}

// ---------- My events ----------
async function myScreen() {
  const show = view();
  title('My events');
  const results = h('div', { 'aria-live': 'polite' }, skeletonCards(2));
  show(h('div', { class: 'page-head' }, h('h1', {}, 'My events')), results);
  try {
    const { events } = await api('/me/registrations');
    if (!events.length) {
      return results.replaceChildren(empty("You haven't registered for anything yet",
        h('p', {}, 'Find something on the events page and press Register.'), h('a', { class: 'btn btn-primary', href: '#/events' }, 'Browse events')));
    }
    results.replaceChildren(h('ul', { class: 'cards' }, events.map(eventCard)));
  } catch (error) {
    results.replaceChildren(errorState(error, myScreen));
  }
}

// ---------- Clubs ----------
async function clubsScreen() {
  const show = view();
  title('Clubs');
  const results = h('div', { 'aria-live': 'polite' }, skeletonCards(3));
  const status = h('div', { 'aria-live': 'polite' });
  const name = h('input', { id: 'club-name', name: 'name', required: true, minlength: 3, maxlength: 60, autocomplete: 'off' });
  const description = h('textarea', { id: 'club-desc', name: 'description', maxlength: 500 });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Create club');
  const form = h('form', { onsubmit: (ev) => {
    ev.preventDefault();
    busy(submit, 'Creating', async () => {
      try {
        const { club } = await api('/clubs', { method: 'POST', body: { name: name.value, description: description.value } });
        toast(`${club.name} is created. You are its organiser.`);
        clubsScreen();
      } catch (error) { status.replaceChildren(notice('error', error.message)); }
    });
  } }, h('label', { for: 'club-name' }, 'Club name', name), h('label', { for: 'club-desc' }, 'What the club is about', h('span', { class: 'hint' }, 'Optional, up to 500 characters'), description), status, h('div', {}, submit));

  show(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Clubs'), h('p', { class: 'lede' }, 'Join a club to follow it, or start your own and publish its events.'))),
    results, h('section', { class: 'panel medium', 'aria-labelledby': 'new-club' }, h('h2', { id: 'new-club' }, 'Start a club'), form));
  try {
    const { clubs } = await api('/clubs');
    if (!clubs.length) return results.replaceChildren(empty('No clubs yet', h('p', {}, 'Be the first: start a club below.')));
    results.replaceChildren(h('ul', { class: 'cards' }, clubs.map((c) => h('li', { class: 'card' },
      h('h2', {}, c.name),
      h('p', { class: 'meta' }, `${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}${c.myRole ? ` · you are ${c.myRole === 'organiser' ? 'an organiser' : 'a member'}` : ''}`),
      c.description ? h('p', {}, c.description) : null,
      h('div', { class: 'row' }, c.myRole
        ? h('button', { class: 'btn', type: 'button', onclick: (ev) => busy(ev.currentTarget, 'Leaving', async () => {
          try { await api(`/clubs/${c.id}/members/me`, { method: 'DELETE' }); toast(`You left ${c.name}.`); clubsScreen(); } catch (error) { toast(error.message); }
        }) }, 'Leave')
        : h('button', { class: 'btn btn-primary', type: 'button', onclick: (ev) => busy(ev.currentTarget, 'Joining', async () => {
          try { await api(`/clubs/${c.id}/members`, { method: 'POST' }); toast(`You joined ${c.name}.`); clubsScreen(); } catch (error) { toast(error.message); }
        }) }, 'Join'),
      c.myRole === 'organiser' ? h('a', { class: 'btn', href: `#/organise/new?club=${c.id}` }, 'New event') : null)))));
  } catch (error) {
    results.replaceChildren(errorState(error, clubsScreen));
  }
}

// ---------- Organise: list of my clubs' events ----------
async function organiseScreen() {
  const show = view();
  title('Organise');
  const results = h('div', { 'aria-live': 'polite' }, skeletonCards(2));
  show(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Organise'), h('p', { class: 'lede' }, 'Events of the clubs you organise.')),
    h('a', { class: 'btn btn-primary', href: '#/organise/new' }, 'New event')), results);
  try {
    const { events } = await api('/events/managed');
    if (!events.length) {
      return results.replaceChildren(empty('No events to manage',
        h('p', {}, 'Start a club on the Clubs page, then publish its first event here.'), h('a', { class: 'btn', href: '#/clubs' }, 'Go to clubs')));
    }
    results.replaceChildren(h('ul', { class: 'cards' }, events.map((e) => {
      const card = eventCard(e);
      card.append(h('div', { class: 'row' }, h('a', { class: 'btn', href: `#/organise/${e.id}/edit` }, 'Edit')));
      return card;
    })));
  } catch (error) {
    results.replaceChildren(errorState(error, organiseScreen));
  }
}

// ---------- Organise: create or edit one event, with the model suggestion ----------
const localInput = (iso) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

async function eventFormScreen(id, params) {
  const show = view();
  const box = loading('Loading the form');
  show(box);
  let clubs; let event = null;
  try {
    clubs = (await api('/clubs')).clubs.filter((c) => c.myRole === 'organiser');
    if (id) event = (await api(`/events/${id}`)).event;
  } catch (error) {
    box.cancel();
    return show(errorState(error, () => eventFormScreen(id, params)));
  }
  box.cancel();
  title(event ? `Edit ${event.title}` : 'New event');
  if (!event && !clubs.length) {
    return show(empty('You do not organise a club yet', h('p', {}, 'Only club organisers can publish events. Start a club first.'), h('a', { class: 'btn btn-primary', href: '#/clubs' }, 'Start a club')));
  }

  const field = (id2, label, input, hint) => h('label', { for: id2 }, label, hint ? h('span', { class: 'hint' }, hint) : null, input);
  const club = h('select', { id: 'f-club', disabled: Boolean(event) }, clubs.map((c) => h('option', { value: c.id, selected: String(c.id) === (params.get('club') ?? String(event?.clubId)) }, c.name)));
  const description = h('textarea', { id: 'f-desc', maxlength: 2000 }, event?.description ?? '');
  const titleIn = h('input', { id: 'f-title', required: true, minlength: 3, maxlength: 80, value: event?.title ?? '' });
  const location = h('input', { id: 'f-loc', required: true, minlength: 2, maxlength: 120, value: event?.location ?? '' });
  const startsAt = h('input', { id: 'f-start', type: 'datetime-local', required: true, value: event ? localInput(event.startsAt) : '' });
  const capacity = h('input', { id: 'f-cap', type: 'number', min: 1, max: 1000, required: true, value: event?.capacity ?? 20 });
  const tagBoxes = tags.map((t) => h('label', { class: 'chip' }, h('input', { type: 'checkbox', value: t, checked: event?.tags.includes(t) }), h('span', {}, t)));
  const status = h('div', { 'aria-live': 'polite' });
  const suggestion = h('div', { 'aria-live': 'polite' });

  const suggestBtn = h('button', { class: 'btn', type: 'button', onclick: () => busy(suggestBtn, 'Thinking', async () => {
    suggestion.replaceChildren(notice('info', 'Asking the AI for a title and tags. This can take a few seconds.'));
    try {
      const { suggestion: s } = await api('/suggestions/event-details', { method: 'POST', body: { description: description.value } });
      const apply = h('button', { class: 'btn btn-primary', type: 'button', onclick: () => {
        titleIn.value = s.title;
        for (const box2 of tagBoxes) box2.querySelector('input').checked = s.tags.includes(box2.querySelector('input').value);
        suggestion.replaceChildren(notice('success', 'Suggestion copied into the form. Check it, then save.'));
        titleIn.focus();
      } }, 'Use this suggestion');
      suggestion.replaceChildren(h('div', { class: 'suggestion' },
        h('span', { class: 'badge' }, s.source === 'model' ? 'AI suggestion, not saved' : 'Basic suggestion, not saved'),
        s.source === 'fallback' ? h('p', { class: 'meta' }, 'The AI suggestion is unavailable right now, so this is a basic suggestion made from keywords.') : null,
        h('p', {}, h('strong', {}, 'Title: '), s.title),
        h('p', {}, h('strong', {}, 'Tags: '), s.tags.join(', ')),
        h('div', { class: 'row' }, apply, h('button', { class: 'btn', type: 'button', onclick: () => suggestion.replaceChildren() }, 'Dismiss'))));
    } catch (error) {
      suggestion.replaceChildren(notice('error', `${error.message} You can still fill in the title and tags yourself.`));
    }
  }) }, 'Suggest title and tags');

  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, event ? 'Save changes' : 'Create event');
  const form = h('form', { onsubmit: (ev) => {
    ev.preventDefault();
    const body = {
      title: titleIn.value, description: description.value, location: location.value,
      startsAt: startsAt.value ? new Date(startsAt.value).toISOString() : '', capacity: Number(capacity.value),
      tags: tagBoxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value),
    };
    busy(save, 'Saving', async () => {
      try {
        const saved = event
          ? (await api(`/events/${event.id}`, { method: 'PATCH', body })).event
          : (await api(`/clubs/${club.value}/events`, { method: 'POST', body })).event;
        toast(event ? 'Changes saved.' : 'Event published.');
        go(`#/events/${saved.id}`);
      } catch (error) { status.replaceChildren(notice('error', error.message)); }
    });
  } },
  field('f-club', 'Club', club),
  field('f-desc', 'Description', description, 'Write a few sentences, then let the AI suggest a title and tags. Only this text is sent to the AI.'),
  h('div', {}, suggestBtn), suggestion,
  field('f-title', 'Title', titleIn),
  h('div', { class: 'grid-2' }, field('f-loc', 'Place', location), field('f-start', 'Starts', startsAt)),
  field('f-cap', 'Capacity', capacity, 'How many people can come (1 to 1000)'),
  h('fieldset', {}, h('legend', {}, 'Tags (up to 4)'), h('div', { class: 'chips' }, tagBoxes)),
  status,
  h('div', { class: 'row' }, save, event ? h('button', { class: 'btn btn-danger', type: 'button', onclick: (ev) => busy(ev.currentTarget, 'Deleting', async () => {
    try { await api(`/events/${event.id}`, { method: 'DELETE' }); toast('Event deleted.'); go('#/organise'); } catch (error) { status.replaceChildren(notice('error', error.message)); }
  }) }, 'Delete event') : null));

  show(h('section', { class: 'panel medium' }, h('h1', {}, event ? 'Edit event' : 'New event'), form));
}

// ---------- Sign in / create account ----------
async function signinScreen(params) {
  const show = view();
  title('Sign in');
  if (me) return go('#/events');
  let mode = params.get('mode') === 'register' ? 'register' : 'signin';
  const status = h('div', { 'aria-live': 'polite' }, params.get('error') ? notice('error', params.get('error')) : null);
  const providers = await api('/auth/providers').catch(() => ({ google: false }));

  const render = () => {
    const email = h('input', { id: 's-email', type: 'email', autocomplete: 'email', required: true });
    const name = h('input', { id: 's-name', autocomplete: 'name', required: true, minlength: 2, maxlength: 60 });
    const password = h('input', { id: 's-pass', type: 'password', autocomplete: mode === 'register' ? 'new-password' : 'current-password', required: true, minlength: mode === 'register' ? 8 : 1 });
    const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, mode === 'register' ? 'Create account' : 'Sign in');
    const form = h('form', { onsubmit: (ev) => {
      ev.preventDefault();
      busy(submit, mode === 'register' ? 'Creating account' : 'Signing in', async () => {
        try {
          const body = { email: email.value, password: password.value, ...(mode === 'register' ? { name: name.value } : {}) };
          me = (await api(mode === 'register' ? '/auth/register' : '/auth/login', { method: 'POST', body })).user;
          toast(`Welcome, ${me.name.split(' ')[0]}.`);
          go('#/events');
        } catch (error) { status.replaceChildren(notice('error', error.message)); password.focus(); }
      });
    } },
    mode === 'register' ? h('label', { for: 's-name' }, 'Your name', name) : null,
    h('label', { for: 's-email' }, 'Email', email),
    h('label', { for: 's-pass' }, 'Password', mode === 'register' ? h('span', { class: 'hint' }, 'At least 8 characters') : null, password),
    status, submit);

    show(h('section', { class: 'panel narrow' },
      h('h1', {}, mode === 'register' ? 'Create your account' : 'Sign in'),
      h('p', { class: 'lede' }, 'Book a place at student club events.'),
      providers.google ? h('a', { class: 'btn btn-block', href: '/api/auth/google' }, 'Continue with Google') : h('p', { class: 'meta' }, 'Google sign-in is not set up on this server.'),
      h('p', { class: 'divider' }, 'or with email'),
      form,
      h('div', { class: 'switch meta' }, h('span', {}, mode === 'register' ? 'Already have an account?' : 'New here?'),
        h('button', { class: 'btn', type: 'button', onclick: () => { mode = mode === 'register' ? 'signin' : 'register'; status.replaceChildren(); render(); } },
          mode === 'register' ? 'Sign in' : 'Create an account'))));
  };
  render();
}

// ---------- Account ----------
function accountScreen() {
  const show = view();
  title('Account');
  const tokenBox = h('div', { 'aria-live': 'polite' });
  const make = h('button', { class: 'btn', type: 'button', onclick: () => busy(make, 'Creating', async () => {
    try {
      const { token } = await api('/me/mcp-token', { method: 'POST' });
      tokenBox.replaceChildren(notice('success', 'Copy this token now: it is shown only once. Put it in MCP_TOKEN.'), h('code', { class: 'token' }, token));
    } catch (error) { tokenBox.replaceChildren(notice('error', error.message)); }
  }) }, 'Create an MCP token');
  const out = h('button', { class: 'btn btn-danger', type: 'button', onclick: () => busy(out, 'Signing out', async () => {
    try { await api('/auth/logout', { method: 'POST' }); me = null; toast('You are signed out.'); go('#/signin'); } catch (error) { toast(error.message); }
  }) }, 'Sign out');
  show(h('section', { class: 'panel medium' },
    h('h1', {}, me.name), h('p', { class: 'meta' }, me.email),
    h('div', { class: 'row' }, out),
    h('div', { class: 'panel-section' },
      h('h2', {}, 'MCP token'),
      h('p', {}, 'An agent connected to the Campus Events MCP server acts as you, with exactly your permissions.'),
      make, tokenBox)));
}

// ---------- Router ----------
async function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  const top = parts[0] || 'events';
  renderNav(top);
  container = h('div');
  main.replaceChildren(container);
  const show = view();
  const needsUser = ['my', 'clubs', 'organise', 'account'].includes(top);
  if (needsUser && !me) return go('#/signin');
  if (top === 'events' && parts[1]) await eventScreen(parts[1]);
  else if (top === 'events') await eventsScreen(params);
  else if (top === 'my') await myScreen();
  else if (top === 'clubs') await clubsScreen();
  else if (top === 'organise' && parts[1] === 'new') await eventFormScreen(null, params);
  else if (top === 'organise' && parts[2] === 'edit') await eventFormScreen(parts[1], params);
  else if (top === 'organise') await organiseScreen();
  else if (top === 'account') accountScreen();
  else if (top === 'signin') await signinScreen(params);
  else show(empty('Page not found', h('a', { class: 'btn', href: '#/events' }, 'Go to events')));
  main.focus({ preventScroll: true });
}

window.addEventListener('hashchange', route);
main.replaceChildren(loading('Starting'));
await Promise.all([loadMe(), api('/tags').then((d) => { tags = d.tags; }).catch(() => { tags = []; })]);
route();
