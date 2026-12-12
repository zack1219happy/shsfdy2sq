const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'text/javascript',
  '.css':  'text/css',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
  '.json': 'application/json',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.webp': 'image/webp',
  '.ico':  'image/x-icon',
  '.txt':  'text/plain; charset=utf-8',
};

const HOST = '127.0.0.1';

function within(root, file) {
  const relative = path.relative(root, file);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

function createServer(staticDir, serveResource) {
  const root = fs.realpathSync(staticDir);
  // The packaged static export is immutable for the lifetime of this process.
  const cached = new Map();
  const pending = new Map();
  const MAX_BYTES = 32 * 1024 * 1024;
  let cachedBytes = 0;
  function serveStatic(res, method, entry) {
    res.writeHead(200, {
      'Content-Type': entry.mime,
      'Content-Length': entry.data.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });
    res.end(method === 'HEAD' ? undefined : entry.data);
  }

  return http.createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return reply(405, 'Method Not Allowed');
    }
    let pathname;
    try {
      pathname = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      return reply(400, 'Bad Request');
    }
    if (!pathname.startsWith('/') || pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').includes('..')) {
      return reply(403, 'Forbidden');
    }
    if (pathname === '/shsfdy2sq' || pathname.startsWith('/shsfdy2sq/')) {
      pathname = pathname.slice('/shsfdy2sq'.length) || '/';
    }
    if (serveResource) {
      try { if (await serveResource(req, res, pathname)) return; }
      catch { if (!res.headersSent) reply(500, 'Internal Server Error'); else res.destroy(); return; }
    }
    async function resolveFile(candidate) {
      if (!within(root, candidate)) return null;
      let real = await fs.promises.realpath(candidate);
      if (!within(root, real)) return null;
      if ((await fs.promises.stat(real)).isDirectory()) {
        real = await fs.promises.realpath(path.join(real, 'index.html'));
      }
      if (!within(root, real) || !(await fs.promises.stat(real)).isFile()) return null;
      return real;
    }
    try {
      const key = pathname;
      if (cached.has(key)) return serveStatic(res, req.method, cached.get(key));
      if (pending.has(key)) {
        const entry = await pending.get(key);
        if (entry) return serveStatic(res, req.method, entry);
      }
      let status = 200;
      let file;
      try {
        file = await resolveFile(path.resolve(root, '.' + pathname));
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      }
      if (!file) {
        status = 404;
        try { file = await resolveFile(path.join(root, '404.html')); }
        catch (error) {
          if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
        }
        if (!file) return reply(404, 'Not Found');
      }
      // Coalesce concurrent reads once the real path has passed containment checks.
      let task = pending.get(key);
      if (!task && status === 200) {
        task = fs.promises.readFile(file).then(data => {
          const entry = {data, mime: MIME_TYPES[path.extname(file)] || 'application/octet-stream'};
          if (cachedBytes + data.length <= MAX_BYTES && cached.size < 4096) {cached.set(key,entry);cachedBytes+=data.length;}
          return entry;
        });
        pending.set(key,task);
        try { return serveStatic(res,req.method,await task); }
        finally { pending.delete(key); }
      }
      if (task) return serveStatic(res,req.method,await task);
      const data = await fs.promises.readFile(file);
      res.writeHead(status, {
        'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch {
      reply(500, 'Internal Server Error');
    }
  });
}

async function listen(server, startPort, maxAttempts = 10) {
  for (let port = startPort; port < startPort + maxAttempts; port++) {
    try {
      await new Promise((resolve, reject) => {
        const onError = error => { server.off('listening', onListening); reject(error); };
        const onListening = () => { server.off('error', onError); resolve(); };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, HOST);
      });
      return server.address().port;
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
    }
  }
  throw new Error('无法找到可用端口');
}

module.exports = { createServer, listen, HOST };
