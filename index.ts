import Koa from 'koa';

import { mountApi } from './api-routes.ts';
import { config } from './server/config.ts';
import { userFromRequest } from './server/auth/session.ts';
import { noStoreApi, originCheck, securityHeaders } from './server/security.ts';
import { mountStatic, mountTrpc } from './routes.ts';
import { UserSymbol } from './trpc.ts';

const app = new Koa();
// Behind a load balancer: take the client IP from the proxy's own hop only
// (rightmost entry), so a client cannot forge X-Forwarded-For to dodge limits.
app.proxy = true;
app.maxIpsCount = Number(process.env['TRUSTED_PROXY_HOPS'] ?? 1);

app.use(async (ctx, next) => {
  if (ctx.path === '/healthz') {
    ctx.status = 200;
    ctx.body = 'ok';
    return;
  }
  await next();
});

app.use(securityHeaders());
app.use(noStoreApi());
app.use(originCheck());

// Resolve the signed-in user once per request; tRPC reads it off the raw request.
app.use(async (ctx, next) => {
  if (ctx.path.startsWith('/trpc') || ctx.path.startsWith('/api/')) {
    const user = await userFromRequest(ctx);
    ctx.state.user = user;
    ctx.req[UserSymbol] = user;
  }
  await next();
});

mountTrpc(app);
mountApi(app);
mountStatic(app);

const server = app.listen(config.port, () => {
  console.log(`Luma listening on :${config.port} (${config.isProd ? 'production' : 'development'})`);
});
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;

// Containers get SIGTERM on deploys: finish in-flight requests, then exit.
process.once('SIGTERM', () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
});
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
