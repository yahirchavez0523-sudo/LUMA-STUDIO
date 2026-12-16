import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { initTRPC, TRPCError } from '@trpc/server';

import type { SessionUser } from './server/auth/session.ts';
import type { CreateTrpcKoaContextOptions } from './vendor/trpc-koa-adapter.ts';

/** Set by the auth middleware in src/index.ts so the tRPC context can read it. */
export const UserSymbol = Symbol('luma.user');

declare module 'node:http' {
  interface IncomingMessage {
    [UserSymbol]?: SessionUser | undefined;
  }
}

declare module 'koa' {
  interface DefaultState {
    user?: SessionUser | undefined;
  }
}

export function createContext({ req, res, koa }: CreateTrpcKoaContextOptions) {
  const user = (req as IncomingMessage)[UserSymbol];
  return {
    koa,
    req,
    res,
    user,
    /** The stable key for per-user data. Never key by email. */
    userId: user?.id,
    ip: koa.ip,
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;

/** The first Zod issue's sentence, when tRPC rejected an input. */
function inputIssueMessage(error: TRPCError): string | undefined {
  if (error.code !== 'BAD_REQUEST') return undefined;
  const cause = error.cause as { message?: unknown; issues?: unknown } | undefined;
  if (!cause || cause.message !== error.message || !Array.isArray(cause.issues)) return undefined;
  const message = (cause.issues[0] as { message?: unknown } | undefined)?.message;
  return typeof message === 'string' && message.trim() !== '' ? message : undefined;
}

const t = initTRPC.context<Context>().create({
  errorFormatter({ shape, error }) {
    let next = shape;
    const issue = inputIssueMessage(error);
    if (issue) next = { ...next, message: issue };
    // Never show a visitor a database or upstream message, or a stack trace.
    if (next.data.httpStatus >= 500) {
      const ref = randomUUID();
      console.error(`[trpc] internal error ${ref}: ${next.message}`, { code: next.data.code, stack: error.stack });
      next = {
        ...next,
        message: `Something went wrong on our side. If it keeps happening, share reference ${ref}.`,
      };
    }
    const { stack: _stack, ...data } = next.data as typeof next.data & { stack?: string };
    return { ...next, data };
  },
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;

/** Any visitor: browsing and public reads. Procedures still call `requireMember` / `requireStaff` for private data. */
export const publicProcedure = t.procedure;

/** Requires a signed-in user; otherwise UNAUTHORIZED, which the app turns into the sign-in screen. */
export const signedInProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in to continue.' });
  return next({ ctx: { ...ctx, user: ctx.user } });
});
