/** The assistant against a fake Claude API: tool use, scoping, validation and limits. */
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { after, before, describe, it } from 'node:test';

const PORT = 3113;
const FAKE = 3114;
const APP = `http://localhost:${PORT}`;
let server: ChildProcess;
let fake: Server;
let log = '';
const seen: { headers: Record<string, unknown>; body: any }[] = [];

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(APP + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: APP, ...headers }, body: JSON.stringify(body) });
const ask = (text: string, headers: Record<string, string> = {}) => post('/trpc/assistant.ask', { messages: [{ role: 'user', text }] }, headers);

before(async () => {
  // Fake Claude: asks for a tool when the visitor mentions one, then echoes the tool result.
  fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw);
      seen.push({ headers: req.headers, body });
      const last = body.messages[body.messages.length - 1];
      res.setHeader('content-type', 'application/json');
      if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result') {
        const r = last.content[0];
        res.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: `${r.is_error ? 'ERR' : 'OK'}:${r.content}` }] }));
        return;
      }
      const text = String(last.content);
      const tool = text.includes('mybookings') ? 'my_bookings' : text.includes('myplan') ? 'my_plan' : text.includes('prices') ? 'plans_and_prices' : text.includes('hours') ? 'studio_info' : null;
      if (tool) res.end(JSON.stringify({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'tu_1', name: tool, input: {} }] }));
      else if (text.includes('refuse')) res.end(JSON.stringify({ stop_reason: 'refusal', content: [] }));
      else res.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hola!' }] }));
    });
  }).listen(FAKE);

  server = spawn('node', ['--import', 'tsx', 'src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), APP_URL: APP, NODE_ENV: 'development', ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_BASE_URL: `http://localhost:${FAKE}`, ASSISTANT_DAILY_LIMIT: '1000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout!.on('data', (d: Buffer) => (log += d));
  server.stderr!.on('data', (d: Buffer) => (log += d));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${APP}/healthz`)).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start:\n' + log);
});

after(() => {
  server.kill();
  fake.close();
});

const reply = async (r: Response) => ((await r.json()) as { result?: { data: { reply: string } }; error?: { message: string } });

describe('assistant', () => {
  it('is enabled when a key is configured', async () => {
    const j = (await (await fetch(`${APP}/trpc/assistant.status`)).json()) as { result: { data: { enabled: boolean } } };
    assert.equal(j.result.data.enabled, true);
  });

  it('calls Claude with the key, a system prompt and read-only tools that take no user id', async () => {
    seen.length = 0;
    const r = await reply(await ask('hello'));
    assert.equal(r.result?.data.reply, 'Hola!');
    const s = seen[0]!;
    assert.equal(s.headers['x-api-key'], 'sk-ant-test');
    assert.equal(s.headers['anthropic-version'], '2023-06-01');
    assert.match(s.body.system, /NOT signed in/);
    assert.match(s.body.system, /cannot book, cancel, pay/);
    const names = s.body.tools.map((t: any) => t.name).sort();
    assert.deepEqual(names, ['class_schedule', 'my_bookings', 'my_plan', 'plans_and_prices', 'studio_info']);
    for (const t of s.body.tools) assert.deepEqual(Object.keys(t.input_schema.properties).filter((k) => /user|member|email|id$/i.test(k)), [], `${t.name} must not accept an identity`);
  });

  it('runs a public tool and feeds the result back', async () => {
    const r = await reply(await ask('what are the prices'));
    assert.match(r.result!.data.reply, /^OK:\[/, 'plans list as JSON');
    const r2 = await reply(await ask('opening hours please'));
    assert.match(r2.result!.data.reply, /^OK:\{"info":/);
  });

  it('a visitor cannot read personal data through the assistant', async () => {
    const r = await reply(await ask('show myplan'));
    assert.match(r.result!.data.reply, /^ERR:The visitor is not signed in/);
    const b = await reply(await ask('show mybookings'));
    assert.match(b.result!.data.reply, /^ERR:The visitor is not signed in/);
  });

  it('a signed-in member reads only their own data, and the model is told who they are', async () => {
    const email = `ia${Date.now()}@example.com`;
    await post('/api/auth/register', { email, name: 'Lucia Prueba', password: 'correct horse battery' });
    const links = [...log.matchAll(/(http:\/\/localhost:\d+\/api\/auth\/verify\?token=[\w-]+)/g)];
    const v = await fetch(links.at(-1)![1]!, { redirect: 'manual' });
    const cookie = v.headers.get('set-cookie')!.split(';')[0]!;
    seen.length = 0;
    const plan = await reply(await ask('show myplan', { cookie }));
    assert.match(plan.result!.data.reply, /^OK:/, 'own plan is readable when signed in');
    assert.match(seen[0]!.body.system, /signed in as Lucia Prueba/);
    const bookings = await reply(await ask('show mybookings', { cookie }));
    assert.match(bookings.result!.data.reply, /^OK:\{"upcoming":\[\]/, 'a new member has no bookings of anyone else');
  });

  it('handles a refusal gracefully', async () => {
    const r = await reply(await ask('please refuse'));
    assert.match(r.result!.data.reply, /no puedo ayudar/i);
  });

  it('validates input: too long, empty and last turn from the assistant', async () => {
    assert.equal((await ask('x'.repeat(1001))).status, 400);
    assert.equal((await post('/trpc/assistant.ask', { messages: [] })).status, 400);
    assert.equal((await post('/trpc/assistant.ask', { messages: [{ role: 'assistant', text: 'hi' }] })).status, 400);
  });

  it('refuses requests from other origins (CSRF)', async () => {
    assert.equal((await ask('hello', { Origin: 'https://evil.example' })).status, 403);
  });

  it('rate limits anonymous visitors per IP', async () => {
    let limited = 0;
    for (let i = 0; i < 12; i++) if ((await ask('hello')).status === 429) limited++;
    assert.ok(limited >= 1, 'a visitor is cut off after a few questions');
  });
});
