// Run node scripts/render-chinese.mjs after editing the shared HTML or download links.
// The existing Pages build publishes static files. Bots and no-JS readers get a translated page too.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const source = new URL('../site/index.html', import.meta.url);

export function renderChinese() {
  const dom = new JSDOM(readFileSync(source, 'utf8').replaceAll('\r\n', '\n'));
  const doc = dom.window.document;
  doc.documentElement.lang = 'zh-CN';
  const chinese = doc.querySelector('link[hreflang="zh-CN"]').href;
  doc.querySelector('link[rel="canonical"]').href = chinese;
  for (const node of doc.querySelectorAll('[data-zh]')) {
    if (node.childElementCount) throw Error('Only mark text nodes for translation.');
    node.dataset.en = node.textContent;
    node.textContent = node.dataset.zh;
  }
  for (const node of doc.querySelectorAll('meta[data-zh-content]')) {
    node.dataset.enContent = node.content;
    node.content = node.dataset.zhContent;
  }
  doc.querySelector('#ollama-guide').setAttribute('href', './ollama-zh.html');
  const toggle = doc.querySelector('#language');
  toggle.lang = 'en';
  toggle.setAttribute('href', './');
  doc.querySelector('.brand').setAttribute('href', './zh.html');
  doc.querySelector('.switch').setAttribute('aria-label', '切换交接记录');
  doc.querySelector('footer nav').setAttribute('aria-label', '项目');
  const result = dom.serialize().replace('<html ', '\n<!-- Generated from index.html by node scripts/render-chinese.mjs -->\n<html ');
  dom.window.close();
  return result.trimEnd() + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('zh.html', source), renderChinese());
}
