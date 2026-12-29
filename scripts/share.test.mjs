import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const base = 'https://zhouap88-png.github.io/kite/';
function open(t, suffix, run = true) {
  const dom = new JSDOM(read(suffix.startsWith('zh.html') ? 'site/zh.html' : 'site/index.html'), {
    url: base + suffix, runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const window = dom.window;
  if (run) window.eval(read('site/demo.js'));
  return { window, find: selector => window.document.querySelector(selector) };
}

test('link previews and readers without JavaScript see Chinese text, downloads and outcomes', t => {
  const { find, window } = open(t, 'zh.html', false);
  assert.equal(window.document.documentElement.lang, 'zh-CN');
  assert.match(window.document.title, /测试.*Claude Code.*Codex/);
  assert.match(find('meta[name=description]').content, /交接/);
  assert.match(find('h1').textContent, /AI 说改好了，测试跑过吗/);
  assert.match(find('#replay').textContent, /交接已暂停/);
  assert.match(find('noscript').textContent, /exit 0.*评审/);
  assert.match(find('#downloads').textContent, /未签名/);
  assert.match(find('.quick-options').textContent, /核对源码/);
  assert.equal(find('#language').href, base);
  assert.equal(find('#language').textContent, 'English');
  assert.equal(find('link[rel=canonical]').href, base + 'zh.html');
  const meta = k => find('meta[property="og:' + k + '"]').content;
  assert.equal(meta('url'), base + 'zh.html');
  assert.equal(meta('locale'), 'zh_CN');
  assert.match(meta('title'), /测试/);
  assert.match(meta('description'), /Claude Code.*Codex/);
  assert.match(meta('image:alt'), /命令|检查/);
  assert.equal(meta('image'), base + 'assets/social-preview-zh.png');
  const image = readFileSync(new URL('../site/assets/social-preview-zh.png', import.meta.url));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1280, 640]);
  assert.ok(image.length < 300000);
  const source = open(t, '', false);
  assert.equal(source.find('#language').href, base + 'zh.html');
  assert.ok(read('llms.txt').includes(base + 'zh.html#checks)\n- [Browser replay]'));
  for (const page of [find, source.find]) {
    assert.equal(page('link[hreflang=zh-CN]').href, base + 'zh.html');
    assert.equal(page('link[hreflang=en]').href, base);
  }
});

test('static Chinese page is up to date and shares all assets, commands and release URLs', async t => {
  const { renderChinese } = await import('./render-chinese.mjs');
  assert.equal(read('site/zh.html').replaceAll('\r\n', '\n'), renderChinese(), 'Run node scripts/render-chinese.mjs');
  const zh = open(t, 'zh.html', false);
  const en = open(t, '', false);
  for (const selector of ['#commands', '#check-output']) {
    assert.equal(zh.find(selector).textContent, en.find(selector).textContent);
  }
  const sources = w => [...w.document.querySelectorAll('script[src], link[rel=stylesheet], img, a[href*="releases/"]')].map(el => el.src || el.href);
  assert.deepEqual(sources(zh.window), sources(en.window));
  const sitemap = new JSDOM(read('site/sitemap.xml'), {contentType:'text/xml'});
  t.after(() => sitemap.window.close());
  assert.deepEqual([...sitemap.window.document.querySelectorAll('loc')].map(el => el.textContent), [base, base+'zh.html']);
});

test('a language change keeps the selected result, local drafts, unrelated parameters and hash', async t => {
  for (const suffix of ['zh.html?source=demo#checks', '?lang=zh&source=demo#checks']) {
    const { find, window } = open(t, suffix);
    assert.equal(find('html').lang, 'zh-CN');
    find('#advance').click();
    find('#check-input').value = 'node ./my-local-file';
    find('#check-input').dispatchEvent(new window.Event('input'));
    find('#language').click();
    assert.equal(window.location.href, base + '?source=demo#checks');
    assert.equal(find('html').lang, 'en');
    assert.match(find('h1').textContent, /Did the tests/);
    assert.equal(find('#check-copy span').textContent, 'Copy JSON');
    assert.equal(find('#copy span').textContent, 'Copy commands');
    assert.equal(find('#exit').textContent, 'exit 0');
    assert.equal(find('#language').href, base + 'zh.html');
    assert.match(window.document.title, /Test Claude/);
    find('#language').click();
    assert.equal(window.location.href, base + 'zh.html?source=demo#checks');
    assert.match(find('#check-output').textContent, /my-local-file/);
    assert.equal(find('#exit').textContent, 'exit 0');
    assert.equal(find('#language').href, base);
  }
});

test('sharing copies only the canonical language and selected check, never user commands or query values', async t => {
  const { find, window } = open(t, 'zh.html?private=untouched#checks');
  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async value => { copied.push(value); } } });
  find('#check-input').value = 'my-private-local-command';
  find('#check-input').dispatchEvent(new window.Event('input'));
  assert.deepEqual(copied, []);
  find('#share').click();
  await new Promise(setImmediate);
  assert.deepEqual(copied, [base + 'zh.html']);
  assert.match(find('#share').textContent, /已复制/);
  find('#advance').click();
  assert.match(find('#share').textContent, /复制回放链接/);
  find('#share').click();
  await new Promise(setImmediate);
  find('#language').click();
  find('#share').click();
  await new Promise(setImmediate);
  assert.deepEqual(copied, [base + 'zh.html', base + 'zh.html#after', base + '#after']);
  for (const link of copied.slice(1)) {
    const { find: shared } = open(t, link.slice(base.length));
    assert.equal(shared('#value').textContent, '42');
    assert.equal(shared('#exit').textContent, 'exit 0');
    assert.doesNotMatch(shared('#check-output').textContent, /private/);
    shared('#advance').click();
    assert.equal(shared('#exit').textContent, 'exit 1');
  }
});

test('a denied clipboard leaves a selectable public URL and changing state hides it', async t => {
  const { find, window } = open(t, '?lang=zh&other=skip');
  find('#share').click();
  await new Promise(setImmediate);
  assert.equal(find('#share-url').hidden, false);
  assert.equal(window.getSelection().toString(), base + 'zh.html');
  find('#advance').click();
  assert.equal(find('#share-url').hidden, true);
});

test('desktop practice uses the same five-file branch across languages and without scripts', t => {
  const practice = 'https://github.com/zhouap88-png/kite/tree/examples/first-handoff';
  for (const entry of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    assert.ok(read(entry).includes(practice), entry);
  }
  for (const [file, lang] of [['', /practice/i], ['zh.html', /练习/]]) {
    const { find } = open(t, file, false);
    const link = find('#downloads a[href="' + practice + '"]');
    assert.ok(link, file);
    assert.match(link.textContent, lang);
  }
});
