process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const WebSocket = require('ws');
const { createApp } = require('../src/app');
const { signToken } = require('../src/utils/token');
const { attachSignaling } = require('../src/realtime/signaling');

function makeDb() {
  return {
    async query(sql, params = []) {
      if (/^\s*SELECT 1/.test(sql)) return { rows: [{ ok: 1 }] };
      if (/SELECT token_version FROM users/.test(sql)) return { rows: [{ token_version: 0 }] };
      if (/UPDATE users SET last_seen_at/.test(sql)) return { rows: [] };
      if (/INSERT INTO calls/.test(sql)) return { rows: [{ id: 'call-1' }] };
      if (/UPDATE calls/.test(sql)) return { rows: [] };
      return { rows: [] };
    },
  };
}

async function withServer(run) {
  const db = makeDb();
  const app = createApp({ db });
  const server = app.listen(0);
  attachSignaling(server, { db });
  await once(server, 'listening');
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`, port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function waitMsg(ws, type, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout waiting ' + type)), timeoutMs);
    ws.on('message', function on(data) {
      const msg = JSON.parse(String(data));
      if (!type || msg.type === type) {
        clearTimeout(timer);
        ws.off('message', on);
        resolve(msg);
      }
    });
  });
}

test('WS refuse une connexion sans token', async () => {
  await withServer(async (_base, port) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const msg = await waitMsg(ws, 'error');
    assert.equal(msg.type, 'error');
    ws.close();
  });
});

test('WS accepte un token valide et relaie un appel', async () => {
  await withServer(async (_base, port) => {
    const caller = { id: '11111111-1111-4111-8111-111111111111', role: 'driver', phone: '1' };
    const callee = { id: '22222222-2222-4222-8222-222222222222', role: 'mechanic', phone: '2' };
    const tCaller = signToken(caller);
    const tCallee = signToken(callee);

    const wsCallee = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(tCallee)}`);
    await waitMsg(wsCallee, 'connected');

    const wsCaller = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(tCaller)}`);
    await waitMsg(wsCaller, 'connected');

    const received = waitMsg(wsCallee, 'call:initiate');
    wsCaller.send(JSON.stringify({ type: 'call:initiate', to: callee.id, name: 'Caller' }));
    const msg = await received;
    assert.equal(msg.type, 'call:initiate');
    assert.equal(msg.from, caller.id);

    wsCaller.close();
    wsCallee.close();
  });
});


test('WS répond à presence', async () => {
  await withServer(async (_base, port) => {
    const caller = { id: '11111111-1111-4111-8111-111111111111', role: 'driver', phone: '1' };
    const tCaller = signToken(caller);
    const wsCaller = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(tCaller)}`);
    await waitMsg(wsCaller, 'connected');
    const got = waitMsg(wsCaller, 'presence');
    wsCaller.send(JSON.stringify({ type: 'presence', to: '22222222-2222-4222-8222-222222222222' }));
    const msg = await got;
    assert.equal(msg.type, 'presence');
    assert.equal(msg.online, false);
    wsCaller.close();
  });
});
