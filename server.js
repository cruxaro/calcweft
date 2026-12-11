import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT ?? '8077');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT must be an integer from 1024 to 65535.');

const assets = new Map();
for (const name of ['index.html', 'styles.css', 'app.js', 'address.js', 'files.js', 'formula.js', 'sample.js', 'workbook.js']) {
  const body = await readFile(new URL('./public/' + name, import.meta.url));
  const type = name === 'index.html' ? 'text/html' : name === 'styles.css' ? 'text/css' : 'text/javascript';
  assets.set('/' + name, { body, type: type + '; charset=utf-8' });
}
assets.set('/', assets.get('/index.html'));
const policy = "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
createServer((request, response) => {
  response.setHeader('Content-Security-Policy', policy);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cache-Control', 'no-store');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const asset = assets.get(request.url.split('?')[0]);
  if (!asset) {
    response.writeHead(404).end('File not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.body.length });
  response.end(request.method === 'HEAD' ? undefined : asset.body);
}).listen(port, '127.0.0.1', () => console.log('Calcweft is available at http://127.0.0.1:' + port));
