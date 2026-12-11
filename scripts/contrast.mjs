// Text contrast of the design tokens, by the WCAG 2.1 formula (relative luminance, (L1+0.05)/(L2+0.05)).
//   node scripts/contrast.mjs
// Reads src/web/tokens.css, so the numbers in docs/UI.md come from the real tokens.
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/web/tokens.css', import.meta.url), 'utf8');
const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
const vars = (block) => Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const PAIRS = [
  ['text', 'bg'], ['text', 'surface'], ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-2'],
  ['accent-strong', 'surface'], ['accent-strong', 'bg'], ['on-accent', 'accent'], ['danger', 'surface'],
  ['danger', 'danger-bg'], ['success', 'success-bg'], ['text', 'surface-2'],
];
let failed = 0;
for (const [name, block] of [['light', light], ['dark', { ...vars(light), ...vars(dark) }]]) {
  const v = typeof block === 'string' ? vars(block) : block;
  for (const [fg, bg] of PAIRS) {
    const r = ratio(v[fg], v[bg]);
    if (r < 4.5) failed += 1;
    console.log(`${name.padEnd(5)} ${fg.padEnd(13)} on ${bg.padEnd(10)} ${r.toFixed(2)}:1 ${r >= 4.5 ? 'ok' : 'FAIL'}`);
  }
}
process.exit(failed ? 1 : 0);
