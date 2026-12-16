import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const tokens = Object.fromEntries([...read('web/ui-tokens.css').matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map(m => [m[1], m[2]]));
function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(c => parseInt(c, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return channels.reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
}
const contrast = (a, b) => (Math.max(luminance(tokens[a]), luminance(tokens[b]))+.05) / (Math.min(luminance(tokens[a]), luminance(tokens[b]))+.05);
test('V7 semantic tokens preserve readable contrast', () => {
  for (const surface of ['bg', 'surface', 'surface-raised', 'selected']) for (const role of ['text', 'muted', 'accent']) assert.ok(contrast(role, surface) >= 4.5, role + ' on ' + surface);
  assert.ok(contrast('action-text', 'action') >= 4.5);
  assert.ok(contrast('focus', 'surface') >= 3);
});
test('shared stylesheet imports V7 tokens and avoids literal hex colors', () => {
  const css = read('web/style.css');
  assert.match(css, /^@import "\.\/ui-tokens\.css";/);
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}(?![\w-])/i);
  assert.match(css, /\.weapon-group-family \.entry-icon img:not\(\[hidden\]\)/);
  assert.match(css, /brightness\(1\.5\) contrast\(1\.13\)/);
});
