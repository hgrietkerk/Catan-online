import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Serveert de gebouwde web-app. Bestanden onder `/assets/` hebben een hash in
 * hun naam en mogen lang gecachet worden; `index.html` nooit. Onbekende paden
 * zonder extensie krijgen `index.html` (zodat links als `/?kamer=ABCDE` werken).
 */
export function createStaticHandler(
  rootDir: string,
  /** Past `index.html` per verzoek aan (bijv. het linkvoorbeeld van een uitnodiging). */
  renderIndex?: (req: IncomingMessage, html: string) => string,
) {
  const root = resolve(rootDir);
  const indexFile = join(root, 'index.html');
  const available = existsSync(indexFile);

  return function serveStatic(req: IncomingMessage, res: ServerResponse): boolean {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    if (!available) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('De web-app is nog niet gebouwd. Draai "npm run build" of gebruik "npm run dev".\n');
      return true;
    }

    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      return false;
    }
    if (pathname.includes('\0')) return false;

    const candidate = resolve(join(root, normalize(pathname)));
    if (candidate !== root && !candidate.startsWith(root + sep)) return false; // buiten de map

    let file = candidate;
    let isFile = false;
    try {
      isFile = statSync(file).isFile();
    } catch {
      isFile = false;
    }
    if (!isFile) {
      if (extname(pathname)) return false; // ontbrekend bestand → 404
      file = indexFile;
    }

    const isAsset = file.startsWith(join(root, 'assets') + sep);
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cache-control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    if (file === indexFile && renderIndex) {
      res.end(renderIndex(req, readFileSync(indexFile, 'utf8')));
      return true;
    }
    createReadStream(file).pipe(res);
    return true;
  };
}
