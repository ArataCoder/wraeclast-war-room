import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createCastleProxy,
  parseLeagueParam,
  LEAGUE_SLUGS,
} from './lib/proxy-core.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, 'public');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
});

function sendResponse(res, method, statusCode, headers, bodyBuffer) {
  const finalHeaders = {
    'X-Content-Type-Options': 'nosniff',
    ...headers,
    'Content-Length': String(bodyBuffer.byteLength),
  };
  res.writeHead(statusCode, finalHeaders);
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(bodyBuffer);
}

function sendJson(res, method, statusCode, payload, extraHeaders = {}) {
  const buf = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload), 'utf8');
  sendResponse(
    res,
    method,
    statusCode,
    {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
    buf,
  );
}

function hasForbiddenPathChars(rawPath, decodedPath) {
  if (rawPath.includes('\0') || decodedPath.includes('\0')) return true;
  if (rawPath.includes('\\') || decodedPath.includes('\\')) return true;
  if (/%5c/i.test(rawPath) || /%00/i.test(rawPath)) return true;

  const rawSegments = rawPath.split('/');
  const decodedSegments = decodedPath.split('/');
  for (const seg of rawSegments) {
    if (seg === '..' || /^%2e%2e$/i.test(seg) || /^%2e\.$/i.test(seg) || /^\.%2e$/i.test(seg)) {
      return true;
    }
  }
  for (const seg of decodedSegments) {
    if (seg === '..') return true;
  }
  return false;
}

export function createWarRoomServer(options = {}) {
  const publicDir = path.resolve(options.publicDir || DEFAULT_PUBLIC_DIR);
  const proxy = options.proxy || createCastleProxy(options.proxyOptions);

  return http.createServer(async (req, res) => {
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(
        res,
        method,
        405,
        { error: 'Method Not Allowed' },
        { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      );
      return;
    }

    const rawUrl = req.url || '/';
    const qIndex = rawUrl.indexOf('?');
    const rawPathname = qIndex === -1 ? rawUrl : rawUrl.slice(0, qIndex);
    const rawSearch = qIndex === -1 ? '' : rawUrl.slice(qIndex);

    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(rawPathname);
    } catch {
      sendJson(res, method, 400, { error: 'Malformed URI encoding' }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (decodedPathname === '/api/castles') {
      const searchParams = new URLSearchParams(rawSearch);
      const league = parseLeagueParam(searchParams);
      if (!league) {
        sendJson(
          res,
          method,
          400,
          { error: 'Invalid league parameter', allowed: LEAGUE_SLUGS },
          { 'Cache-Control': 'no-store' },
        );
        return;
      }

      const refresh = searchParams.get('refresh') === '1';
      const result = await proxy.getCastles(league, { refresh });
      sendResponse(res, method, result.status, result.headers, Buffer.from(result.body, 'utf8'));
      return;
    }

    if (hasForbiddenPathChars(rawPathname, decodedPathname)) {
      sendJson(res, method, 403, { error: 'Forbidden path' }, { 'Cache-Control': 'no-store' });
      return;
    }

    const normalizedRelPath = decodedPathname === '/' ? 'index.html' : decodedPathname.replace(/^\/+/, '');
    const candidate = path.resolve(publicDir, normalizedRelPath);
    const relativeToPublic = path.relative(publicDir, candidate);

    if (
      relativeToPublic === '' ||
      relativeToPublic.startsWith('..') ||
      path.isAbsolute(relativeToPublic)
    ) {
      sendJson(res, method, 403, { error: 'Forbidden path' }, { 'Cache-Control': 'no-store' });
      return;
    }

    let stat;
    try {
      stat = await fs.stat(candidate);
    } catch {
      sendJson(res, method, 404, { error: 'Not Found' }, { 'Cache-Control': 'no-store' });
      return;
    }

    if (!stat.isFile()) {
      sendJson(res, method, 404, { error: 'Not Found' }, { 'Cache-Control': 'no-store' });
      return;
    }

    try {
      const data = await fs.readFile(candidate);
      const ext = path.extname(candidate).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const cacheControl = ext === '.json' ? 'public, max-age=60' : 'no-cache';
      sendResponse(
        res,
        method,
        200,
        {
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
        },
        data,
      );
    } catch {
      sendJson(res, method, 500, { error: 'Failed to read static asset' }, { 'Cache-Control': 'no-store' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const host = '127.0.0.1';
  const port = Number(process.env.PORT) || 4180;
  const server = createWarRoomServer();
  server.listen(port, host, () => {
    console.log(`Wraeclast War Room listening on http://${host}:${port}`);
  });
}
