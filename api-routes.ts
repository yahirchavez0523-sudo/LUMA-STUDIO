import Router from '@koa/router';
import type Koa from 'koa';

import { authRouter } from './server/auth/routes.ts';
import { userFromRequest } from './server/auth/session.ts';
import { paymentRouter } from './server/payments/routes.ts';
import { staffRole } from './server/identity.ts';
import { PHOTO_KEY_RE, MAX_PHOTO_BYTES, loadPhoto, savePhoto, sniffImage } from './server/storage.ts';
import { readRawBody } from './api-body.ts';
import { audit } from './server/audit.ts';
import { hit } from './server/rateLimit.ts';

/** Raw (non-tRPC) routes: auth, payment webhooks, photo upload and serving. */
export function mountApi(app: Koa) {
  const api = new Router();

  // Admin photo upload: the browser sends the file bytes; the server checks
  // the role, the real file type and the size, then stores it.
  api.post('/api/admin/photo', async (ctx) => {
    const user = await userFromRequest(ctx);
    const role = await staffRole({ user });
    if (!user || role !== 'admin') {
      ctx.status = user ? 403 : 401;
      ctx.body = { error: 'Only studio administrators can upload photos.' };
      return;
    }
    if (!hit(`photo:${user.id}`, 60, 3_600_000).ok) {
      ctx.status = 429;
      ctx.body = { error: 'Too many uploads. Try again later.' };
      return;
    }
    const buf = await readRawBody(ctx, MAX_PHOTO_BYTES);
    const type = sniffImage(buf);
    if (!type) {
      ctx.status = 415;
      ctx.body = { error: 'Choose a JPEG, PNG or WebP image.' };
      return;
    }
    const key = await savePhoto(buf, type);
    await audit(user.email, 'photo.upload', key, { bytes: buf.length }, ctx.ip);
    ctx.body = { key, photoUrl: `/media/${key}` };
  });

  // Studio photos are public: unguessable keys, served by us with strict headers.
  api.get('/media/{*key}', async (ctx) => {
    const raw = ctx.params['key'];
    const key = Array.isArray(raw) ? raw.join('/') : String(raw ?? '');
    const file = PHOTO_KEY_RE.test(key) ? await loadPhoto(key) : null;
    if (!file) {
      ctx.status = 404;
      ctx.body = '';
      return;
    }
    ctx.type = file.type;
    ctx.set('Cache-Control', 'public, max-age=31536000, immutable');
    ctx.set('Content-Security-Policy', "default-src 'none'; sandbox");
    ctx.body = file.body;
  });

  app.use(authRouter().routes());
  app.use(paymentRouter().routes());
  app.use(api.routes());

  // Unknown /api paths: JSON 404 (never the SPA shell).
  app.use(async (ctx, next) => {
    if (ctx.path.startsWith('/api/') && ctx.status === 404 && ctx.body == null) {
      ctx.status = 404;
      ctx.type = 'application/json';
      ctx.body = { error: 'Not found' };
      return;
    }
    await next();
  });
}
