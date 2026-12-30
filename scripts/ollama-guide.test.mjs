import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const base = 'https://zhouap88-png.github.io/kite/';
const repo = 'https://github.com/zhouap88-png/kite';
const bytes = name => readFileSync(new URL('../site/' + name, import.meta.url));
const text = name => bytes(name).toString('utf8');

function open(t, file) {
  const dom = new JSDOM(text(file), { url: base + file, runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  return dom.window;
}

for (const [home, lang, guide, other] of [
  ['index.html', 'en', 'ollama.html', 'ollama-zh.html'],
  ['zh.html', 'zh-CN', 'ollama-zh.html', 'ollama.html'],
]) {
  test(home + ' links the native runtime example before and after language changes', t => {
    const win = open(t, home);
    const link = win.document.querySelector('.intro a#ollama-guide');
    assert.ok(link);
    // Older Edge can load the article but ignores logical margins.
    const style = win.document.createElement('style');
    style.textContent = text('style.css').replace(/margin-inline\s*:[^;]*;/g, '');
    win.document.head.append(style);
    const box = win.getComputedStyle(win.document.querySelector('header.shell'));
    assert.deepEqual([box.marginLeft, box.marginRight], ['auto', 'auto']);
    assert.equal(link.href, base + guide);
    assert.match(link.textContent, /Ollama/);
    win.eval(text('demo.js'));
    const toggle = win.document.querySelector('#language');
    toggle.click();
    assert.equal(link.href, base + other);
    toggle.click();
    assert.equal(link.href, base + guide);
  });

  test(guide + ' exposes both native attempts, real captures and a reproducible setup without scripts', t => {
    const doc = open(t, guide).document;
    assert.equal(doc.documentElement.lang, lang);
    assert.equal(doc.querySelector('script, iframe, form, object, embed, [onclick]'), null);
    assert.match(doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /connect-src 'none'/);
    assert.equal(doc.querySelector('#language').href, base + other);
    assert.equal(doc.querySelector('link[rel=canonical]').href, base + guide);
    assert.equal(doc.querySelector('meta[property="og:url"]').content, base + guide);
    assert.equal(doc.querySelector('link[hreflang="' + lang + '"]').href, base + guide);
    const social = doc.querySelector('meta[property="og:image"]').content;
    assert.ok(social.startsWith(base + 'assets/ollama'));
    const card = bytes(social.slice(base.length));
    assert.deepEqual([card.readUInt32BE(16), card.readUInt32BE(20)], [1280, 640]);
    const controls = [...doc.querySelectorAll('input[name="attempt"]')];
    assert.deepEqual(controls.map(el => el.checked), [true, false]);
    for (const control of controls) assert.ok(control.labels[0].textContent.trim());
    for (const [id, from, to, code] of [['guess', 0, 124, 1], ['retry', 124, 42, 0]]) {
      const step = doc.querySelector('#' + id + '-run');
      assert.equal(step.querySelector('del').textContent, String(from));
      assert.equal(step.querySelector('ins').textContent, String(to));
      assert.match(step.textContent, /node check\.mjs/);
      assert.match(step.textContent, new RegExp('exit ' + code));
      const photos = [...step.querySelectorAll('img')];
      assert.equal(photos.length, 2);
      for (const img of photos) {
        assert.ok(img.alt.length > 12);
        assert.ok(img.src.startsWith(base + 'assets/ollama-' + id));
        const png = bytes(img.getAttribute('src'));
        assert.deepEqual([img.width, img.height], [png.readUInt32BE(16), png.readUInt32BE(20)]);
      }
    }
    const urls = [...doc.links].map(a => a.href);
    assert.ok(urls.includes(repo) && urls.includes(repo + '/tree/examples/visual-review'));
    assert.ok(urls.some(u => u.includes('/docs/FAQ.md#')));
    assert.ok(urls.includes(base + (lang === 'en' ? '' : 'zh.html') + '#downloads'));
    for (const a of doc.querySelectorAll('a[href^="#"]')) assert.ok(doc.querySelector(a.hash), a.hash);
    for (const s of ['qwen3:4b', 'Ollama', 'read_file', 'edit_file', 'check.mjs', 'val.txt', 'git clone --depth 1',
      'http://localhost:11434/v1', '.kite/verify.json', '0.4.3']) assert.ok(doc.body.textContent.includes(s), s);
    assert.match(doc.body.textContent, lang === 'en' ? /manual check/i : /手动检查/);
    assert.match(doc.body.textContent, lang === 'en' ? /still in development/i : /仍在开发/);
    assert.match(doc.body.textContent, lang === 'en' ? /two release candidates/i : /两个候选版本/);
  });
}
test('all three project introductions and the discovery file point to the local model example', () => {
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    const copy = readFileSync(new URL('../' + file, import.meta.url), 'utf8').split('<details>')[0];
    const guide = file === 'README.zh-CN.md' ? 'ollama-zh.html' : 'ollama.html';
    assert.ok(copy.includes(base + guide + ')'), file);
    if (file === 'llms.txt') assert.ok(copy.includes(base + 'ollama-zh.html)'));
  }
});
