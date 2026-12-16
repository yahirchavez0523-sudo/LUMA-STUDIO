import { adminRouter } from './server/adminApi.ts';
import { assistantRouter } from './server/assistant.ts';
import { memberRouter } from './server/memberApi.ts';
import { publicProcedure, router } from './trpc.ts';

export interface AppProfile {
  id: string;
  name: string;
  email: string;
}

export const AppRouter = router({
  /** Who is signed in; null for a visitor. */
  profile: publicProcedure.query(({ ctx }): AppProfile | null =>
    ctx.user ? { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email } : null
  ),

  /** The member app: schedule, bookings, plan, club, profile. */
  member: memberRouter,
  /** The studio assistant (Claude): answers questions, reads the member's own data. */
  assistant: assistantRouter,
  /** The studio panel: admin, reception and instructor tools. */
  admin: adminRouter,
});

export type AppRouterType = typeof AppRouter;
