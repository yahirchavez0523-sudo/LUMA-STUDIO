import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type Koa from 'koa';
import serve from 'koa-static';

import { AppRouter } from './api.ts';
import { createContext } from './trpc.ts';
import { createKoaMiddleware } from './vendor/trpc-koa-adapter.ts';

export function mountTrpc(app: Koa) {
  app.use(
    createKoaMiddleware({
      router: AppRouter,
      createContext,
      prefix: '/trpc',
      // Queries arrive as GET; the client falls back to POST for a large input.
      allowMethodOverride: true,
    })
  );
}

/** Serves the built SPA (production) with long-lived caching for hashed assets. */
export function mountStatic(app: Koa) {
  if (process.env['NODE_ENV'] !== 'production') return;
  const distDir = path.resolve(import.meta.dirname, '..', 'dist');
  if (!existsSync(path.join(distDir, 'index.html'))) {
    console.warn('[static] dist/index.html not found; run `pnpm build` first.');
    return;
  }
  app.use(
    serve(distDir, {
      index: false,
      maxage: 1000 * 60 * 60 * 24 * 365,
      immutable: true,
      setHeaders: (res, filePath) => {
        const rel = path.relative(distDir, filePath);
        // Only content-hashed files are immutable; the shell, manifest and
        // service worker must always revalidate or a deploy never arrives.
        if (!rel.startsWith(`assets${path.sep}`)) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  app.use(async (ctx) => {
    if (ctx.body != null || ctx.status !== 404) return;
    const isApi = ctx.path.startsWith('/api/') || ctx.path.startsWith('/trpc');
    if (!isApi && ['GET', 'HEAD'].includes(ctx.method) && ctx.accepts('html') && !ctx.path.includes('.')) {
      ctx.status = 200;
      ctx.type = 'text/html';
      ctx.set('Cache-Control', 'no-cache');
      ctx.body = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8');
      return;
    }
    ctx.status = 404;
    ctx.type = 'application/json';
    ctx.body = { error: 'Not found' };
  });
}
