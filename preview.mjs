import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const template = await readFile(new URL('./orders.html', import.meta.url), 'utf8');
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
  if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET' }).end();
  if (req.url !== '/') return res.writeHead(404).end();

  try {
    const value = (await readFile(new URL('./val.txt', import.meta.url), 'utf8')).trim();
    const total = /^(0|[1-9]\d{0,2})$/.test(value) ? value : '—';
    const balanced = total === '42';
    const html = template
      .replaceAll('{{total}}', total)
      .replace('{{status}}', balanced ? '合计一致' : '合计不符')
      .replace('{{state}}', balanced ? 'balanced' : 'mismatch');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  } catch {
    res.writeHead(500).end('Cannot read val.txt');
  }
});

server.listen(0, '127.0.0.1', () => {
  console.log('Local preview: http://127.0.0.1:' + server.address().port + '/');
});
