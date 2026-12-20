// Minimal dependency-free static file server for e2e tests. Usage: node scripts/serve-static.cjs <dir> <port>
const http = require('http');
const fs = require('fs');
const path = require('path');
const [root, port] = [path.resolve(process.argv[2]), Number(process.argv[3] || 5055)];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.snap': 'application/octet-stream' };
http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  let file = path.join(root, urlPath);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory() && fs.existsSync(path.join(file, 'index.html'))) file = path.join(file, 'index.html');
  const missing = !fs.existsSync(file) || fs.statSync(file).isDirectory();
  // Like GitHub Pages: a missing file with an extension is a 404; anything else falls back to the app.
  if (missing && path.extname(urlPath)) { res.writeHead(404); return res.end(); }
  if (missing) file = path.join(root, 'index.html');
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}`));
