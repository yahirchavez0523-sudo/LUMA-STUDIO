/**
 * End-to-end checks for auth, CSRF, headers and payment webhooks. Needs a
 * migrated Postgres: DATABASE_URL=postgres://... pnpm test
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { type ChildProcess, spawn } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';

const PORT = 3111;
const RUN = Date.now();
const APP = `http://localhost:${PORT}`;
const STRIPE_SECRET = 'whsec_test_secret';
const db = new pg.Pool({ connectionString: process.env['DATABASE_URL'] });
let server: ChildProcess;
let log = '';

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(APP + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: APP, ...headers },
    body: JSON.stringify(body),
    redirect: 'manual',
  });

const sign = (raw: string, secret = STRIPE_SECRET, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;

let evtN = 0;
const stripeEvent = (paymentId: number, amountCents: number, type = 'checkout.session.completed', pi = `pi_${paymentId}_a`) => {
  const raw = JSON.stringify({
    id: `evt_test_${Date.now()}_${evtN++}`,
    type,
    data: { object: { id: `cs_${paymentId}`, client_reference_id: String(paymentId), payment_status: 'paid', amount_total: amountCents, currency: 'mxn', payment_intent: pi } },
  });
  return raw;
};

async function fixturePayment(userKey: string, amount: number) {
  const m = await db.query<{ id: number }>(
    `INSERT INTO members (user_key, email, name) VALUES ($1, $2, 'Test') ON CONFLICT (user_key) DO UPDATE SET name = 'Test' RETURNING id`,
    [userKey, `${userKey}@example.com`]
  );
  const mp = await db.query<{ id: number }>(
    `INSERT INTO member_plans (member_id, name, kind, credits_total, status) VALUES ($1, 'Pack 5', 'pack', 5, 'pending_payment') RETURNING id`,
    [m.rows[0]!.id]
  );
  const p = await db.query<{ id: number }>(
    `INSERT INTO payments (member_id, member_plan_id, method, amount_mxn, base_mxn) VALUES ($1, $2, 'stripe', $3, $3) RETURNING id`,
    [m.rows[0]!.id, mp.rows[0]!.id, amount]
  );
  return { paymentId: p.rows[0]!.id, memberPlanId: mp.rows[0]!.id };
}

const status = async (paymentId: number, memberPlanId: number) => ({
  pay: (await db.query<{ status: string }>('SELECT status FROM payments WHERE id=$1', [paymentId])).rows[0]!.status,
  plan: (await db.query<{ status: string }>('SELECT status FROM member_plans WHERE id=$1', [memberPlanId])).rows[0]!.status,
});

before(async () => {
  server = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), APP_URL: APP, NODE_ENV: 'development', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: STRIPE_SECRET, ADMIN_EMAILS: 'boss@example.com' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout!.on('data', (d: Buffer) => (log += d.toString()));
  server.stderr!.on('data', (d: Buffer) => (log += d.toString()));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${APP}/healthz`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start:\n' + log);
});

after(async () => {
  server.kill();
  await db.end();
});

describe('security headers and CSRF', () => {
  it('sends a strict CSP and hardening headers', async () => {
    const r = await fetch(`${APP}/api/auth/providers`);
    assert.match(r.headers.get('content-security-policy')!, /default-src 'self'/);
    assert.match(r.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
  it('blocks state-changing requests from another origin', async () => {
    const r = await post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });
  it('blocks requests with no origin or referer', async () => {
    const r = await fetch(`${APP}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403);
  });
});

describe('accounts', () => {
  const email = `ana${Date.now()}@example.com`;
  const password = 'correct horse battery';
  let cookie = '';

  it('rejects a weak password', async () => {
    const r = await post('/api/auth/register', { email, name: 'Ana', password: 'short' });
    assert.equal(r.status, 400);
  });
  it('registers, and refuses sign-in until the email is confirmed', async () => {
    assert.equal((await post('/api/auth/register', { email, name: 'Ana', password })).status, 200);
    const r = await post('/api/auth/login', { email, password });
    assert.equal(r.status, 403);
  });
  it('registering an existing email gives the same answer (no account enumeration)', async () => {
    const r = await post('/api/auth/register', { email, name: 'Ana', password });
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { ok: boolean }).ok, true);
  });
  it('the emailed link confirms the account and signs in with a hardened cookie', async () => {
    const link = /(http:\/\/localhost:\d+\/api\/auth\/verify\?token=[\w-]+)/.exec(log)?.[1];
    assert.ok(link, 'verification link in mail log');
    const r = await fetch(link, { redirect: 'manual' });
    assert.equal(r.status, 302);
    const set = r.headers.get('set-cookie')!;
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Lax/);
    cookie = set.split(';')[0]!;
    const again = await fetch(link, { redirect: 'manual' });
    assert.match(again.headers.get('location')!, /signin-error/, 'a token works once');
  });
  it('the session identifies the user', async () => {
    const r = await fetch(`${APP}/trpc/profile`, { headers: { cookie } });
    const j = (await r.json()) as { result: { data: { email: string } } };
    assert.equal(j.result.data.email, email);
  });
  it('wrong passwords are generic, then lock the account', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await post('/api/auth/login', { email, password: 'wrong-password-' + i });
      assert.equal(r.status, 401);
      assert.equal(((await r.json()) as { error: string }).error, 'Incorrect email or password.');
    }
    const locked = await post('/api/auth/login', { email, password });
    assert.equal(locked.status, 429, 'even the right password is refused while locked');
  });
  it('an unknown email gets the same answer as a wrong password', async () => {
    const r = await post('/api/auth/login', { email: 'nobody@example.com', password: 'whatever-long' });
    assert.equal(r.status, 401);
  });
});

describe('authorization', () => {
  it('visitors cannot use the admin API', async () => {
    const r = await fetch(`${APP}/trpc/admin.members`);
    assert.notEqual(r.status, 200);
  });
  it('visitors cannot upload photos', async () => {
    const r = await fetch(`${APP}/api/admin/photo`, { method: 'POST', headers: { Origin: APP, 'Content-Type': 'image/png' }, body: Buffer.from([0x89, 0x50]) });
    assert.equal(r.status, 401);
  });
  it('photo keys cannot traverse paths', async () => {
    const r = await fetch(`${APP}/media/..%2F..%2Fetc%2Fpasswd`);
    assert.equal(r.status, 404);
  });
});

describe('Stripe webhook', () => {
  it('rejects a bad signature, an old timestamp and a missing header', async () => {
    const raw = stripeEvent(1, 100);
    const h = (sig?: string) => ({ 'Content-Type': 'application/json', ...(sig ? { 'Stripe-Signature': sig } : {}) });
    assert.equal((await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: h(sign(raw, 'whsec_wrong')), body: raw })).status, 400);
    assert.equal((await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: h(sign(raw, STRIPE_SECRET, 1_000_000)), body: raw })).status, 400);
    assert.equal((await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: h(), body: raw })).status, 400);
  });
  it('a body altered after signing is rejected', async () => {
    const raw = stripeEvent(1, 100);
    const r = await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(raw) }, body: raw.replace('"100"', '"1"').replace('100', '1') });
    assert.equal(r.status, 400);
  });
  it('a paid amount that differs from the price never activates the plan', async () => {
    const f = await fixturePayment(`u_amount_${RUN}`, 1500);
    const raw = stripeEvent(f.paymentId, 100); // pays $1.00 for a $1,500 plan
    const r = await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(raw), 'Content-Type': 'application/json' }, body: raw });
    assert.equal(r.status, 500, 'asks Stripe to retry / alerts');
    assert.deepEqual(await status(f.paymentId, f.memberPlanId), { pay: 'pending', plan: 'pending_payment' });
    const audit = await db.query(`SELECT 1 FROM audit_log WHERE action = 'payment.amount_mismatch' AND target = $1`, [String(f.paymentId)]);
    assert.equal(audit.rowCount, 1);
  });
  it('the right amount activates the plan once; a replay changes nothing', async () => {
    const f = await fixturePayment(`u_ok_${RUN}`, 1500);
    const raw = stripeEvent(f.paymentId, 150000);
    const send = () => fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(raw), 'Content-Type': 'application/json' }, body: raw });
    assert.equal((await send()).status, 200);
    assert.deepEqual(await status(f.paymentId, f.memberPlanId), { pay: 'confirmed', plan: 'active' });
    const replay = await send();
    assert.equal(replay.status, 200);
    assert.equal(((await replay.json()) as { duplicate?: boolean }).duplicate, true);
    const notes = await db.query(`SELECT 1 FROM notifications n JOIN members m ON m.id = n.member_id WHERE m.user_key = $1 AND n.kind = 'plan_active'`, [`u_ok_${RUN}`]);
    assert.equal(notes.rowCount, 1, 'one notification, not two');
  });
  it('a second charge for an already paid order is flagged for refund', async () => {
    const f = await fixturePayment(`u_dup_${RUN}`, 900);
    const a = stripeEvent(f.paymentId, 90000);
    await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(a) }, body: a });
    const b = stripeEvent(f.paymentId, 90000, 'checkout.session.completed', `pi_${f.paymentId}_b`);
    const r = await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(b) }, body: b });
    assert.equal(r.status, 200);
    const audit = await db.query(`SELECT 1 FROM audit_log WHERE action = 'payment.duplicate_charge' AND target = $1`, [String(f.paymentId)]);
    assert.equal(audit.rowCount, 1);
  });
  it('an expired checkout frees the pending plan', async () => {
    const f = await fixturePayment(`u_exp_${RUN}`, 700);
    await db.query(`UPDATE payments SET provider_ref = $2 WHERE id = $1`, [f.paymentId, `cs_${f.paymentId}`]);
    const raw = stripeEvent(f.paymentId, 70000, 'checkout.session.expired');
    const r = await fetch(`${APP}/api/webhooks/stripe`, { method: 'POST', headers: { 'Stripe-Signature': sign(raw) }, body: raw });
    assert.equal(r.status, 200);
    assert.deepEqual(await status(f.paymentId, f.memberPlanId), { pay: 'rejected', plan: 'cancelled' });
  });
});

describe('Mercado Pago and PayPal webhooks', () => {
  it('are closed when not configured', async () => {
    assert.equal((await post('/api/webhooks/mercadopago', {}, { Origin: '' })).status, 400);
    assert.equal((await post('/api/webhooks/paypal', {}, { Origin: '' })).status, 400);
  });
});
