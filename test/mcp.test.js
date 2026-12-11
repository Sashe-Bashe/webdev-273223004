// The MCP server: the protocol over a real child process, and the project tools called with a
// context, against the same services and the same in-memory database as the API tests.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { callTool, tools } from '../mcp-server/tools.js';
import * as auth from '../src/services/auth.js';
import * as events from '../src/services/events.js';
import { freshDb, fakeModel, makeClubWithEvent, makeUser } from './helpers.js';

let db; let org; let member; let other; let event; let club;
before(async () => {
  db = await freshDb();
  org = await makeUser(db, 'Organiser');
  member = await makeUser(db, 'Member');
  other = await makeUser(db, 'Other');
  ({ club, event } = await makeClubWithEvent(db, org, { capacity: 1, title: 'One seat talk' }));
});
after(() => db.close());

const asUser = async (user) => ({ db, user: await auth.userForToken(db, user.token), modelClient: fakeModel(new Error('offline')) });

test('every project tool has a real description and a schema', () => {
  for (const name of ['upcoming_events', 'my_registrations', 'register', 'cancel_registration', 'suggest_event_details']) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, name);
    assert.ok(tool.description.length >= 20, name);
    assert.equal(tool.inputSchema.type, 'object');
  }
});

test('AC-17 a project tool without a valid token is a tool error and changes nothing', async () => {
  for (const ctx of [{ db, user: null }, { db, user: await auth.userForToken(db, 'not-a-real-token') }]) {
    const res = await callTool('register', { eventId: event.id }, ctx);
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /^Not signed in/);
  }
  assert.equal((await events.get(db, null, event.id)).registered, 0);
});

test('AC-16 the register tool follows the same rules as the API', async () => {
  const ok = await callTool('register', { eventId: event.id }, await asUser(member));
  assert.equal(ok.isError, false);
  assert.match(ok.content[0].text, /You're registered\. #\d+ One seat talk/);
  const full = await callTool('register', { eventId: event.id }, await asUser(other));
  assert.equal(full.isError, true);
  assert.equal(full.content[0].text, 'This event is full.');
  const mine = await callTool('my_registrations', {}, await asUser(member));
  assert.match(mine.content[0].text, /One seat talk/);
  const list = await callTool('upcoming_events', {}, await asUser(other));
  assert.match(list.content[0].text, /One seat talk .* full/);
  const none = await callTool('upcoming_events', { tag: 'music' }, await asUser(other));
  assert.equal(none.content[0].text, 'No upcoming events yet.');
  const cancelled = await callTool('cancel_registration', { eventId: event.id }, await asUser(member));
  assert.match(cancelled.content[0].text, /cancelled/);
  const nothing = await callTool('my_registrations', {}, await asUser(member));
  assert.match(nothing.content[0].text, /not registered for any/);
  const again = await callTool('cancel_registration', { eventId: event.id }, await asUser(member));
  assert.equal(again.isError, true);
});

test('AC-11 an organiser-only tool refuses a member token exactly like the API', async () => {
  const res = await callTool('suggest_event_details', { description: 'A long enough description of a chess night.' }, await asUser(member));
  assert.equal(res.isError, true);
  assert.equal(res.content[0].text, 'Only club organisers can ask for suggestions.');
  const ok = await callTool('suggest_event_details', { description: 'A long enough description of a chess night.' }, await asUser(org));
  assert.match(ok.content[0].text, /^Basic suggestion \(the AI was unavailable: error\)\. Nothing was saved\./);
  const model = await callTool('suggest_event_details', { description: 'A long enough description of a chess night.' }, { ...(await asUser(org)), modelClient: fakeModel({ title: 'Chess Night', tags: ['sports'] }) });
  assert.match(model.content[0].text, /^AI suggestion/);
  assert.ok(club);
});

test('an unexpected failure inside a tool is a tool error, not a crash', async () => {
  const res = await callTool('upcoming_events', {}, { db: { query: async () => { throw new Error('db down'); } }, user: { id: 1 } });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /failed unexpectedly/);
});

test('the lecture tools need no token', async () => {
  assert.match((await callTool('find_lecture', { number: 2 })).content[0].text, /Lecture 2/);
  assert.equal((await callTool('find_lecture', { number: 99 })).isError, true);
  assert.match((await callTool('search_lectures', { keyword: 'MCP' })).content[0].text, /Lecture 2/);
  assert.match((await callTool('search_lectures', { keyword: 'zzzz' })).content[0].text, /No lecture/);
  assert.equal((await callTool('search_lectures', { keyword: 'a' })).isError, true);
});

test('the protocol over stdio: handshake, list, call, and the two kinds of error', async () => {
  const child = spawn(process.execPath, ['mcp-server/server.js'], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, MCP_TOKEN: '' } });
  const lines = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => lines.push(...d.split('\n').filter(Boolean).map((l) => JSON.parse(l))));
  const send = (m) => child.stdin.write(`${JSON.stringify(m)}\n`);
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nope', arguments: {} } });
  send({ jsonrpc: '2.0', id: 4, method: 'nope/nope' });
  send({ jsonrpc: '2.0', id: 5, method: 'ping' });
  child.stdin.write('this is not json\n');
  await new Promise((r) => setTimeout(r, 800));
  child.kill();
  const byId = Object.fromEntries(lines.filter((l) => l.id !== undefined && l.id !== null).map((l) => [l.id, l]));
  assert.equal(byId[1].result.protocolVersion, '2025-11-25');
  assert.equal(byId[2].result.tools.length, 7);
  assert.equal(byId[3].error.code, -32602);
  assert.equal(byId[4].error.code, -32601);
  assert.deepEqual(byId[5].result, {});
  assert.ok(lines.some((l) => l.error?.code === -32700));
  assert.equal(lines.length, 6, 'the notification got no reply');
});
