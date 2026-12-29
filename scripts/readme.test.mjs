import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const repo = 'https://github.com/zhouap88-png/kite';
const replay = 'https://zhouap88-png.github.io/kite/';
const install = 'pnpm --filter @relay-space/eval... install --frozen-lockfile';
const readmes = [
  ['README.md', /personal/i, /unverified/i, /config(?:uration)? error/i, /simulat/i],
  ['README.zh-CN.md', /个人/, /未验证/, /配置错误/, /模拟/],
  ['README.ja.md', /個人/, /未検証/, /設定エラー/, /シミュレート|模擬/],
];

for (const [name, personal, unverified, invalid, simulated] of readmes) {
  test(name + ' offers a replay, the correct download and a minimal local example', () => {
    const text = read(name);
    const top = text.split('\n').slice(0, 24).join('\n');
    const link = name === 'README.zh-CN.md' ? replay + '?lang=zh' : replay;
    for (const target of [link, repo + '/releases/latest', './docs/assets/gate-preview.png']) {
      assert.ok(top.includes(target), 'Missing above the example: ' + target);
    }
    assert.match(top, personal);
    assert.match(top, /Apple Silicon/);
    const path = ['git clone ' + repo + '.git', 'cd kite', install, 'pnpm run demo'].join('\n');
    assert.ok(text.includes(path), 'Keep the four quick-start commands copyable in order');
    for (const target of ['node check.mjs', 'val.txt', '42', '.kite/verify.json', 'Claude Code', 'Codex']) {
      assert.ok(text.includes(target), 'Missing: ' + target);
    }
    assert.match(text, unverified);
    assert.match(text, invalid);
    assert.match(text, simulated);
    assert.ok(text.includes(repo + '/issues'));
    assert.match(text, /\]\(LICENSE\)/);
    assert.match(text, /\]\(COMMERCIAL_LICENSE\.md\)/);
  });
}

test('discovery docs avoid stale scorecards, inactive links and blanket security claims', () => {
  for (const name of [
    ...readmes.map(([file]) => file), 'llms.txt', 'CONTRIBUTING.md', 'COMMERCIAL_LICENSE.md',
    'docs/FAQ.md', 'docs/BUILD_AND_PACKAGE.md', 'docs/CAPABILITIES.md', 'docs/FEATURE_MAP.md',
  ]) {
    const text = read(name);
    const stale = text.match(/\/kite\/discussions\b|xattr\s+-|343\b|360\+|8\/8|tamper[- ]proof|不可伪造/i);
    assert.ok(!stale, name + ' contains ' + stale?.[0]);
  }
});

test('support material distinguishes the demo from CLI verification and Team Hub setup', () => {
  for (const name of ['llms.txt', 'CONTRIBUTING.md', 'docs/FAQ.md', 'docs/BUILD_AND_PACKAGE.md']) {
    assert.ok(read(name).includes('pnpm run demo'), name);
  }
  const faq = read('docs/FAQ.md');
  for (const term of ['COMMERCIAL_LICENSE.md', 'docker compose up -d postgres', 'KITE_DATABASE_URL', 'pnpm server']) {
    assert.ok(faq.includes(term), 'Hub setup missing ' + term);
  }
  const map = read('docs/FEATURE_MAP.md');
  for (const term of ['verificationStatus', 'invalid_config', 'unverified', 'passed', 'failed', 'pnpm run demo']) {
    assert.ok(map.includes(term), 'Architecture map missing ' + term);
  }
});

test('architecture index links stay usable when module names change', () => {
  const map = read('docs/FEATURE_MAP.md');
  const modules = [...map.matchAll(/^### (M-\d+) /gm)];
  assert.ok(modules.length > 0);
  for (const [, id] of modules) {
    const anchor = id.toLowerCase();
    assert.ok(map.includes('](#' + anchor + ')'), 'Index missing ' + id);
    assert.ok(map.includes('<a name="' + anchor + '"></a>'), 'Missing target for ' + id);
  }
});
