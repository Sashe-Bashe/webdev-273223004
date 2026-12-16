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

test('R8 card metadata can break long tokens and grid items can shrink', () => {
  const css = source('style.css');
  const rules = selector => css.split('}').filter(rule => rule.trim().startsWith(selector + ' {')).join(' ');
  assert.match(rules('.card'), /min-width:\s*0\b/);
  assert.match(rules('.card') + rules('body'), /overflow-wrap:\s*anywhere/);
});
