// The model feature, tested with a fake client: no network, no key, no quota, same answer every run.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, fakeModel, makeClubWithEvent, makeUser } from './helpers.js';
import { suggest, fallback, validate } from '../src/services/suggest.js';
import { ModelError, geminiClient } from '../src/model/gemini.js';
import { TAGS } from '../src/services/tags.js';

let db; let organiser; let member;
before(async () => {
  db = await freshDb();
  organiser = await makeUser(db, 'Organiser');
  await makeClubWithEvent(db, organiser);
  member = await makeUser(db, 'Member');
});
after(() => db.close());

const DESCRIPTION = 'Friday night chess tournament for beginners in room 1407. Bring a friend!';

test('AC-13 a valid model answer becomes a suggestion and saves nothing', async () => {
  const model = fakeModel({ title: 'Beginners Chess Tournament', tags: ['Sports', 'social'] });
  const eventsBefore = (await db.one('SELECT count(*)::int AS n FROM events')).n;
  const s = await suggest(db, organiser, { description: DESCRIPTION }, { client: model });
  assert.deepEqual(s, { title: 'Beginners Chess Tournament', tags: ['sports', 'social'], source: 'model', reason: null });
  assert.equal((await db.one('SELECT count(*)::int AS n FROM events')).n, eventsBefore);
  assert.match(model.prompts[0], /<description>\nFriday night chess/);
  assert.match(model.prompts[0], new RegExp(TAGS.join(', ')));
  const logged = await db.one('SELECT source, reason, input_chars FROM model_calls ORDER BY id DESC LIMIT 1');
  assert.deepEqual(logged, { source: 'model', reason: null, input_chars: DESCRIPTION.length });
});

for (const [reason, error] of [
  ['no_key', new ModelError('no_key', 'No key')],
  ['timeout', new ModelError('timeout', 'Too slow')],
  ['rate_limited', new ModelError('rate_limited', '429')],
  ['error', new Error('socket hang up')],
]) {
  test(`AC-14 when the model fails (${reason}) the fallback answers`, async () => {
    const s = await suggest(db, organiser, { description: DESCRIPTION }, { client: fakeModel(error) });
    assert.equal(s.source, 'fallback');
    assert.equal(s.reason, reason);
    assert.equal(s.title, 'Friday night chess tournament for beginners in room 1407');
    assert.deepEqual(s.tags, ['sports']);
  });
}

for (const [label, answer] of [
  ['a tag not on the list', { title: 'Chess', tags: ['chess'] }],
  ['an empty title', { title: '  ', tags: ['sports'] }],
  ['a title over 80 characters', { title: 'x'.repeat(81), tags: ['sports'] }],
  ['no tags', { title: 'Chess night', tags: [] }],
  ['too many tags', { title: 'Chess night', tags: ['sports', 'social', 'tech', 'music', 'career'] }],
  ['not an object', null],
  ['invalid JSON', new ModelError('invalid', 'not JSON')],
]) {
  test(`AC-15 model output with ${label} is replaced by the fallback`, async () => {
    const s = await suggest(db, organiser, { description: DESCRIPTION }, { client: fakeModel(answer) });
    assert.equal(s.source, 'fallback');
    assert.equal(s.reason, 'invalid');
  });
}

test('only organisers may ask, and the description is checked', async () => {
  await assert.rejects(suggest(db, member, { description: DESCRIPTION }, { client: fakeModel({}) }), (e) => e.status === 403);
  await assert.rejects(suggest(db, null, { description: DESCRIPTION }), (e) => e.status === 401);
  await assert.rejects(suggest(db, organiser, { description: 'short' }, { client: fakeModel({}) }), /at least a sentence/);
  await assert.rejects(suggest(db, organiser, { description: 'x'.repeat(2001) }, { client: fakeModel({}) }), /under 2000/);
  await assert.rejects(suggest(db, organiser, {}, { client: fakeModel({}) }), /at least a sentence/);
});

test('the fallback is deterministic and only uses the fixed tags', () => {
  assert.deepEqual(fallback('Hiking trip to Vitosha with a volunteer cleanup. Meet at 8.'), { title: 'Hiking trip to Vitosha with a volunteer cleanup', tags: ['volunteering', 'outdoors'] });
  assert.deepEqual(fallback('zz'), { title: 'Club event', tags: ['social'] });
  const long = fallback(`${'word '.repeat(30)}end`);
  assert.ok(long.title.length <= 80 && long.title.endsWith('...'));
  assert.deepEqual(validate({ title: ' Ok title ', tags: ['tech', 'TECH'] }), { title: 'Ok title', tags: ['tech'] });
});

// The real client, with fetch replaced: what it sends, and how it names each failure.
const response = (status, body) => async () => ({ status, ok: status < 300, json: async () => body });

test('AC-14 the Gemini client: no key, timeout, 429, 500 and unreachable become named failures', async () => {
  await assert.rejects(geminiClient({ apiKey: '' }).generateJson('x'), (e) => e.reason === 'no_key');
  const timeout = async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; };
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: timeout }).generateJson('x'), (e) => e.reason === 'timeout');
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: async () => { throw new Error('ECONNRESET'); } }).generateJson('x'), (e) => e.reason === 'error');
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: response(429, {}) }).generateJson('x'), (e) => e.reason === 'rate_limited');
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: response(500, {}) }).generateJson('x'), (e) => e.reason === 'error');
});

test('AC-15 the Gemini client parses JSON text and refuses anything else', async () => {
  const sent = [];
  const ok = async (url, init) => { sent.push({ url, init }); return { status: 200, ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"title":"A",' }, { text: '"tags":["tech"]}' }] } }] }) }; };
  const client = geminiClient({ apiKey: 'secret-key', model: 'gemini-test', fetchImpl: ok });
  assert.deepEqual(await client.generateJson('hello'), { title: 'A', tags: ['tech'] });
  assert.match(sent[0].url, /gemini-test:generateContent$/);
  assert.ok(!sent[0].url.includes('secret-key'), 'the key is a header, not in the URL');
  assert.equal(sent[0].init.headers['x-goog-api-key'], 'secret-key');
  assert.ok(sent[0].init.signal, 'every call has a timeout signal');
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: response(200, { candidates: [] }) }).generateJson('x'), (e) => e.reason === 'invalid');
  await assert.rejects(geminiClient({ apiKey: 'k', fetchImpl: response(200, { candidates: [{ content: { parts: [{}] } }] }) }).generateJson('x'), (e) => e.reason === 'invalid');
});
