import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const repo = 'https://github.com/zhouap88-png/kite';

function page(t, query = '', javascript = true) {
  const dom = new JSDOM(read('site/index.html'), {
    url: 'https://zhouap88-png.github.io/kite/' + query,
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  if (javascript) window.eval(read('site/demo.js'));
  const find = (selector) => {
    const element = window.document.querySelector(selector);
    assert.ok(element, 'Missing element ' + selector);
    return element;
  };
  return { window, find };
}

test('a visitor without JavaScript can read the outcome, get the source, and run a local check', (t) => {
  const { find, window } = page(t, '', false);
  assert.match(find('h1').textContent, /tests/i);
  assert.match(find('#replay').textContent, /replay/i);
  assert.match(find('#replay').textContent, /node check\.mjs/);
  assert.match(find('#replay').textContent, /exit 1/i);
  assert.match(find('#replay').textContent, /exit 0/i);
  assert.equal(find('#commands').textContent.trim(), [
    'git clone https://github.com/zhouap88-png/kite.git',
    'cd kite',
    'pnpm --filter "@relay-space/eval..." install --frozen-lockfile',
    'pnpm run demo',
  ].join('\n'));
  const links = [...window.document.links].map((link) => link.href);
  for (const url of [repo, repo + '/releases/latest', repo + '/blob/main/LICENSE']) assert.ok(links.includes(url));
  for (const link of window.document.querySelectorAll('a[href^="#"]')) find(link.hash);
  for (const el of window.document.querySelectorAll('script[src], link[rel="stylesheet"], img')) {
    const src = el.getAttribute('src') ?? el.getAttribute('href');
    assert.match(src, /^\.\//);
    assert.ok(read('site/' + src).length);
  }
});

test('a recorded failure can be inspected, fixed, and replayed without running code in the page', (t) => {
  const { find } = page(t);
  const check = (state, value, code, outcome) => {
    assert.equal(find('[data-attempt="' + state + '"]').getAttribute('aria-pressed'), 'true');
    assert.equal(find('#value').textContent, value);
    assert.equal(find('#exit').textContent, 'exit ' + code);
    assert.match(find('#outcome').textContent, outcome);
  };
  check('before', '0', '1', /blocked/i);
  find('#advance').click();
  check('after', '42', '0', /passed|verified|ready for review/i);
  assert.match(find('#result').textContent, /1 .*record/i);
  find('[data-attempt="before"]').click();
  check('before', '0', '1', /blocked/i);
  find('[data-attempt="after"]').click();
  find('#advance').click();
  check('before', '0', '1', /blocked/i);
  assert.doesNotMatch(read('site/demo.js'), /\beval\(|new Function\(|fetch\(|sendBeacon|localStorage|XMLHttpRequest/);
});

test('Chinese links and language switching preserve the selected evidence', (t) => {
  const { find, window } = page(t, '?lang=zh');
  assert.equal(window.document.documentElement.lang, 'zh-CN');
  assert.match(find('h1').textContent, /测试/);
  assert.match(find('#outcome').textContent, /拦截|阻止|暂停/);
  find('#advance').click();
  assert.match(find('#outcome').textContent, /通过|评审/);
  find('#language').click();
  assert.equal(window.document.documentElement.lang, 'en');
  assert.equal(find('#exit').textContent, 'exit 0');
  assert.match(find('#outcome').textContent, /passed|verified|ready for review/i);
  assert.match(find('#advance').textContent, /replay|start over/i);
  assert.equal(find('#commands').textContent.split('\n').length, 4);
});

test('copy includes all commands and permission denial leaves them selectable', async (t) => {
  const { find, window } = page(t);
  let copied;
  const clipboard = { writeText: async (text) => { copied = text; } };
  Object.defineProperty(window.navigator, 'clipboard', { value: clipboard });
  find('#copy').click();
  // The stub and the page run in separate realms. Drain both microtask queues.
  await new Promise(setImmediate);
  assert.equal(copied, find('#commands').textContent);
  assert.match(find('#copy').textContent, /copied/i);
  clipboard.writeText = async () => { throw new Error('Clipboard unavailable'); };
  find('#copy').click();
  await new Promise(setImmediate);
  assert.equal(window.getSelection().toString(), copied);
  assert.match(find('#copy').textContent, /selected|⌘|ctrl/i);
});

test('the replay points to its fixture and communicates the active language and source', (t) => {
  const { find, window } = page(t);
  const ids = [...window.document.querySelectorAll('[id]')].map((node) => node.id);
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(find('.source').href, repo + '/blob/main/packages/eval/src/tasks.ts');
  assert.match(find('.switch').getAttribute('aria-label'), /attempt/i);
  find('#language').click();
  assert.match(find('.switch').getAttribute('aria-label'), /交接/);
  assert.equal(window.location.href, 'https://zhouap88-png.github.io/kite/zh.html');
});

test('repository and social previews are real, lightweight PNGs with legible source dimensions', () => {
  for (const name of ['gate-preview', 'gate-preview-zh', 'social-preview']) {
    const png = readFileSync(new URL('../docs/assets/' + name + '.png', import.meta.url));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    assert.ok(png.length < 1_000_000 && png.length > 10_000);
    if (name === 'social-preview') assert.deepEqual([width, height], [1280, 640]);
    else assert.ok(width >= 1440 && height >= 540 && width > height);
  }
  assert.match(read('site/index.html'), /og:image[^>]*\/docs\/assets\/social-preview\.png/);
});

test('shared replay links describe both desktop platforms and the pictured check', (t) => {
  const { find } = page(t, '', false);
  const meta = (name) => find('meta[property="' + name + '"]').content;
  assert.equal(meta('og:image:width'), '1280');
  assert.equal(meta('og:image:height'), '640');
  for (const word of ['Windows', 'Mac', 'exit 0']) assert.ok(meta('og:image:alt').includes(word));
  assert.match(meta('og:description'), /Claude Code.*Codex/);
});

test('the kite at the top right stays in the replay frame when the aspect ratio changes', (t) => {
  const { find } = page(t);
  assert.equal(find('.wind').getAttribute('preserveAspectRatio'), 'xMaxYMin slice');
});

test('project instructions match the allowed build-to-review transition in both languages', (t) => {
  const { find } = page(t);
  assert.match(find('.guide').textContent, /development to review/);
  assert.doesNotMatch(find('.guide').textContent, /or completion/);
  find('#language').click();
  assert.match(find('.guide').textContent, /从开发转交评审/);
  assert.doesNotMatch(find('.guide').textContent, /标记完成/);
});

test('the desktop download section identifies both architectures in each language', (t) => {
  const { find } = page(t);
  assert.equal(find('.actions a.secondary').hash, '#downloads');
  for (const language of ['en', 'zh']) {
    const section = find('#downloads');
    assert.match(section.textContent, /Apple Silicon/);
    assert.match(section.textContent, /Windows x64/);
    assert.match(section.textContent, language === 'en' ? /unsigned/i : /未签名/);
    assert.ok(section.querySelector('a[href$=".dmg"]'));
    assert.ok(section.querySelector('a[href$="-setup.exe"]'));
    assert.ok(section.querySelector('a[href$="-win-amd64.zip"]'));
    assert.ok(section.querySelector('a[href$="SHA256SUMS.txt"]'));
    find('#language').click();
  }
});

test('search titles name the coding tools and language links keep a stable URL', (t) => {
  const { find, window } = page(t, '?lang=zh&source=test');
  const base = 'https://zhouap88-png.github.io/kite/';
  for (const [lang, url] of [['zh-CN', base + 'zh.html'], ['en', base]]) {
    assert.equal(window.document.documentElement.lang, lang);
    assert.match(window.document.title, /Claude Code.*Codex/);
    assert.match(window.document.title, lang === 'en' ? /test/i : /测试/);
    assert.equal(find('link[rel="canonical"]').href, url);
    assert.equal(find('link[hreflang="' + lang + '"]').href, url);
    find('#language').click();
  }
});

test('the check builder keeps a readable example without JavaScript and accepts no URL commands', (t) => {
  const expected = { commands: ['pnpm typecheck', 'pnpm test'], timeoutMs: 120000 };
  const basic = page(t, '', false);
  assert.deepEqual(JSON.parse(basic.find('#check-output').textContent), expected);
  const { find } = page(t, '?commands=echo%20injected&stack=ignored#checks');
  assert.deepEqual(JSON.parse(find('#check-output').textContent), expected);
  assert.equal(find('a[href="#checks"]').hash, '#checks');
  assert.match(find('#checks').textContent, /trusted|trust/i);
  assert.match(find('meta[http-equiv="Content-Security-Policy"]').content, /connect-src 'none'/);
  for (const name of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    assert.ok(read(name).includes('https://zhouap88-png.github.io/kite/' +
      (name === 'README.zh-CN.md' ? 'zh.html' : '') + '#checks'), name);
  }
});

test('presets, custom edits and the per-command timeout survive switching languages', (t) => {
  const { find, window } = page(t, '?lang=zh#checks');
  const stack = find('#check-stack'), input = find('#check-input'), limit = find('#check-limit');
  const config = () => JSON.parse(find('#check-output').textContent);
  for (const control of [stack, input, limit]) assert.ok(control.labels.length);
  const change = (control, value, event = 'change') => {
    control.value = value;
    control.dispatchEvent(new window.Event(event, { bubbles: true }));
  };
  for (const [name, cmd] of Object.entries({
    npm: 'npm test', python: 'python -m pytest -q', go: 'go test ./...', rust: 'cargo test', dotnet: 'dotnet test',
  })) {
    change(stack, name);
    assert.deepEqual(config().commands, [cmd]);
  }
  change(limit, '300000');
  const text = 'node "检查 & 校验.mjs" <x-example>\\path';
  change(input, '  ' + text + ' \n\n npm test\r\n', 'input');
  assert.deepEqual(config(), { commands: [text, 'npm test'], timeoutMs: 300000 });
  assert.equal(find('#check-output').querySelector('x-example'), null);
  assert.match(find('#check-note').textContent, /未执行|尚未运行/);
  find('#language').click();
  assert.match(find('#check-note').textContent, /not run|nothing has run/i);
  assert.deepEqual(config().commands, [text, 'npm test']);
  assert.equal(window.location.hash, '#checks');
  assert.equal(window.location.search, '');
  assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
  change(stack, 'go');
  change(stack, 'dotnet');
  assert.deepEqual(config(), { commands: [text, 'npm test'], timeoutMs: 300000 });
});

test('invalid edits clear the previous JSON, block both exports and recover on valid input', (t) => {
  const { find, window } = page(t);
  const input = find('#check-input');
  const edit = (value) => {
    input.value = value;
    input.dispatchEvent(new window.Event('input'));
  };
  for (const bad of ['   \n  ', 'npm test\0extra']) {
    edit(bad);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(find('#check-output').textContent, '');
    for (const action of ['#check-copy', '#check-save']) assert.equal(find(action).disabled, true);
    assert.ok(find('#check-note').textContent.trim());
  }
  edit('node --test');
  assert.equal(find('#check-save').disabled, false);
  assert.equal(find('#check-copy').disabled, false);
  assert.deepEqual(JSON.parse(find('#check-output').textContent).commands, ['node --test']);
});

test('copy and download export the preview as UTF-8 JSON with a final newline', async (t) => {
  const { find, window } = page(t);
  const input = find('#check-input');
  input.value = 'node "校验.mjs"';
  input.dispatchEvent(new window.Event('input'));
  const preview = find('#check-output').textContent;
  let copied, blob, filename;
  const clipboard = { writeText: async (text) => { copied = text; } };
  Object.defineProperty(window.navigator, 'clipboard', { value: clipboard });
  find('#check-copy').click();
  await new Promise(setImmediate);
  assert.equal(copied.trimEnd(), preview.trimEnd());
  clipboard.writeText = async () => { throw new Error('Permission denied'); };
  find('#check-copy').click();
  await new Promise(setImmediate);
  assert.equal(window.getSelection().toString().trimEnd(), preview.trimEnd());
  window.URL.createObjectURL = (data) => { blob = data; return 'blob:fixture'; };
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  find('#check-save').click();
  assert.equal(filename, 'verify.json');
  assert.match(blob.type, /^application\/json/);
  const reader = new window.FileReader();
  const result = new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
  });
  reader.readAsText(blob);
  assert.equal(await result, preview.trimEnd() + '\n');
});
