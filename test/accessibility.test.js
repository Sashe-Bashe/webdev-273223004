import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = name => readFileSync(new URL('../src/web/' + name, import.meta.url), 'utf8');

test('R7 skip activation focuses main and cancels hash navigation', async () => {
  assert.match(source('index.html'), /<main id="main" tabindex="-1"/);
  const { bindSkip } = await import('../src/web/skip.js');
  const link = new EventTarget();
  let focused = false;
  bindSkip(link, { focus() { focused = true; } });
  assert.equal(link.dispatchEvent(new Event('click', { cancelable: true })), false);
  assert.ok(focused);
  assert.match(source('app.js'), /bindSkip\(/);
});
