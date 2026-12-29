import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const hash = data => createHash('sha256').update(data).digest('hex');

test('both pages pin the five release files to the published SHA256SUMS.txt', t => {
  const version = JSON.parse(read('packages/desktop/package.json')).version;
  const prefix = 'https://github.com/zhouap88-png/kite/releases/download/v' + version + '/';
  for (const page of ['index.html', 'zh.html']) {
    const { window: w } = new JSDOM(read('site/' + page));
    t.after(() => w.close());
    const doc = w.document;
    const files = [...doc.querySelectorAll('a[data-sha256]')].sort((a, b) => a.href < b.href ? -1 : 1);
    assert.equal(files.length, 5);
    assert.deepEqual(files.map(a => Number(a.dataset.bytes)), [106436290, 110361458, 121028313, 93939519, 19617]);
    const lines = files.map(a => {
      assert.ok(a.href.startsWith(prefix));
      return a.dataset.sha256 + '  ' + a.href.slice(prefix.length) + '\n';
    });
    // GitHub's digest of the v0.4.2 checksum file. Update together with the release links.
    assert.equal(hash(lines.join('')), '5a0202aa880e95f50429943de2776b84d788ada9b1b327deb31b3ed60a7ee709');
    assert.ok(doc.querySelector('a[href="' + prefix + 'SHA256SUMS.txt"]'));
    assert.equal(doc.getElementById('integrity').hidden, true);
    assert.match(doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /connect-src 'none'/);
  }
});

function open(t, page = 'index.html', subtle = webcrypto.subtle) {
  const { window: w } = new JSDOM(read('site/' + page), {
    url: 'https://zhouap88-png.github.io/kite/' + page + '?file=ignored#downloads',
    runScripts: 'outside-only',
  });
  t.after(() => w.close());
  const get = id => w.document.getElementById(id);
  const anchor = w.document.querySelector('a[href$="/kite-check.mjs"]');
  // Exercise Web Crypto against a tiny real byte sequence. No release downloads in CI.
  anchor.dataset.sha256 = hash('abc');
  anchor.dataset.bytes = '3';
  Object.defineProperty(w.crypto, 'subtle', { value: subtle });
  w.eval(read('site/demo.js'));
  const input = get('integrity-file');
  assert.equal(input?.type, 'file');
  assert.equal(get('integrity').hidden, false);
  const result = get('integrity-result');
  assert.equal(result.getAttribute('role'), 'status');
  const choose = (content, attrs) => {
    const file = {
      name: 'kite-check.mjs', size: 3,
      arrayBuffer: async () => new TextEncoder().encode(content).buffer,
      ...attrs,
    };
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new w.Event('change'));
  };
  const done = async state => {
    for (let i = 0; i < 100 && result.dataset.state === 'reading'; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.equal(result.dataset.state, state, result.textContent);
  };
  return { w, get, choose, done, result };
}

test('the locally computed digest must match, even with the right filename and byte count', async t => {
  const { w, get, choose, done, result } = open(t);
  let opened = 0;
  get('integrity-file').click = () => opened++;
  get('integrity-pick').click();
  assert.equal(opened, 1);
  choose('abc');
  await done('match');
  assert.match(result.textContent, /SHA-256 matches/);
  assert.match(result.textContent, /kite-check\.mjs/);
  get('integrity-pick').click();
  assert.equal(result.textContent, '');
  choose('abc');
  await done('match');
  get('language').click();
  assert.match(result.textContent, /SHA-256 一致/);
  assert.match(get('integrity').textContent, /不上传/);
  choose('abd');
  await done('mismatch');
  assert.match(result.textContent, /请勿打开/);
  assert.doesNotMatch(result.textContent, /SHA-256 一致/);
  assert.equal(w.localStorage.length + w.sessionStorage.length, 0);
  assert.doesNotMatch(get('share-url').textContent, /kite-check|\.mjs|abc/);
});

test('only declared downloads at the published size are read, including numbered copies', async t => {
  const { choose, done, result } = open(t, 'zh.html');
  let reads = 0;
  const arrayBuffer = async () => { reads++; return new Uint8Array(3).buffer; };
  for (const name of ['personal.mjs', 'kite-check.mjs.exe', 'Kite-0.0.1-arm64.dmg', 'constructor']) {
    choose('', { name, arrayBuffer });
    await done('unknown');
    assert.ok(!result.textContent.includes(name));
  }
  choose('', { size: 1_000_000_000, arrayBuffer });
  await done('mismatch');
  assert.equal(reads, 0);
  choose('abc', { name: 'kite-check (2).mjs' });
  await done('match');
  assert.match(result.textContent, /SHA-256 一致/);
});

test('an unreadable file or unavailable browser digest cannot produce a match', async t => {
  const a = open(t);
  a.choose('abc');
  await a.done('match');
  a.choose('', { arrayBuffer: async () => { throw new Error('private/path'); } });
  await a.done('error');
  assert.doesNotMatch(a.result.textContent, /private|matches/);
  const b = open(t, 'zh.html', null);
  b.choose('abc');
  await b.done('error');
  assert.match(b.result.textContent, /手动/);
});

test('a delayed earlier read cannot turn a later failure into a pass', async t => {
  const { choose, done, result, get } = open(t);
  let resolve;
  const pending = new Promise(r => { resolve = r; });
  choose('', { arrayBuffer: () => pending });
  assert.equal(result.dataset.state, 'reading');
  get('language').click();
  choose('', { size: 0 });
  await done('mismatch');
  resolve(new TextEncoder().encode('abc').buffer);
  await nextTurn();
  await nextTurn();
  await done('mismatch');
  assert.match(result.textContent, /请勿打开/);
});

test('the rest of the page still works with a cached document without the checker', t => {
  const { window: w } = new JSDOM(read('site/index.html'), {
    url: 'https://zhouap88-png.github.io/kite/', runScripts: 'outside-only',
  });
  t.after(() => w.close());
  w.document.getElementById('integrity').remove();
  w.eval(read('site/demo.js'));
  w.document.getElementById('advance').click();
  assert.equal(w.document.getElementById('exit').textContent, 'exit 0');
  w.document.getElementById('language').click();
  assert.equal(w.document.documentElement.lang, 'zh-CN');
});
