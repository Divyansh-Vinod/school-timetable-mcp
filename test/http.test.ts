import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHttpApp } from '../src/http.ts';

const API_KEY = 'test-key-123';
let httpServer: Server;
let mcpUrl: URL;

before(async () => {
  httpServer = createHttpApp({ apiKey: API_KEY, host: '127.0.0.1' }).listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  mcpUrl = new URL(`http://127.0.0.1:${(httpServer.address() as AddressInfo).port}/mcp`);
});

after(() => {
  httpServer.closeAllConnections();
  httpServer.close();
});

const initializeRequest = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw-fetch', version: '1.0.0' } },
};

function postBody(body: string, headers: Record<string, string>): Promise<Response> {
  return fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body,
  });
}

function postInitialize(headers: Record<string, string>): Promise<Response> {
  return postBody(JSON.stringify(initializeRequest), headers);
}

test('an SDK client with the right key lists the three tools', async () => {
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: { headers: { Authorization: `Bearer ${API_KEY}` } },
  });
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ['find_free_teachers', 'get_timetable', 'list_classes']);
  await client.close();
});

test('the right key gets 200, with the auth scheme in any case', async () => {
  for (const scheme of ['Bearer', 'bearer']) {
    const response = await postInitialize({ Authorization: `${scheme} ${API_KEY}` });
    assert.equal(response.status, 200, scheme);
    assert.equal(response.headers.get('x-powered-by'), null, scheme);
    await response.body?.cancel();
  }
});

const unauthorizedBody = { jsonrpc: '2.0', error: { code: -32000, message: 'Missing or invalid API key.' }, id: null };

test('a missing, malformed or wrong key gets 401 with WWW-Authenticate: Bearer', async () => {
  const cases: Record<string, Record<string, string>> = {
    missing: {},
    'no scheme': { Authorization: API_KEY },
    'wrong scheme': { Authorization: `Token Bearer ${API_KEY}` },
    'wrong key': { Authorization: 'Bearer wrong-key' },
    'key prefix': { Authorization: `Bearer ${API_KEY.slice(0, -1)}` },
  };
  for (const [name, headers] of Object.entries(cases)) {
    const response = await postInitialize(headers);
    assert.equal(response.status, 401, name);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer', name);
    assert.deepEqual(await response.json(), unauthorizedBody, name);
  }
});

test('a foreign Host header gets 403 even with the right key', async () => {
  // fetch cannot override Host, so this uses node:http directly.
  const hostRequest = request(mcpUrl, {
    method: 'POST',
    headers: { Host: 'evil.example', Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
  });
  hostRequest.end(JSON.stringify(initializeRequest));
  const [response] = await once(hostRequest, 'response');
  response.resume();
  assert.equal(response.statusCode, 403);
});

test('GET and DELETE on /mcp without a key get 401', async () => {
  for (const method of ['GET', 'DELETE']) {
    const response = await fetch(mcpUrl, { method });
    assert.equal(response.status, 401, method);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer', method);
    assert.deepEqual(await response.json(), unauthorizedBody, method);
  }
});

test('GET and DELETE on /mcp with the right key get 405', async () => {
  for (const method of ['GET', 'DELETE']) {
    const response = await fetch(mcpUrl, { method, headers: { Authorization: `Bearer ${API_KEY}` } });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    assert.deepEqual(
      await response.json(),
      { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null },
      method,
    );
  }
});

test('malformed JSON gets a JSON-RPC parse error, with or without a key, and logs nothing', async (t) => {
  const consoleError = t.mock.method(console, 'error', () => {});
  const cases: Record<string, Record<string, string>> = {
    'no key': {},
    'right key': { Authorization: `Bearer ${API_KEY}` },
  };
  for (const [name, headers] of Object.entries(cases)) {
    const response = await postBody('{bad', headers);
    assert.equal(response.status, 400, name);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/, name);
    assert.deepEqual(
      await response.json(),
      { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null },
      name,
    );
  }
  assert.equal(consoleError.mock.callCount(), 0);
});

test('a body over 100 KB gets 413 with a JSON-RPC error and logs nothing', async (t) => {
  const consoleError = t.mock.method(console, 'error', () => {});
  const response = await postBody(JSON.stringify({ padding: 'a'.repeat(200_000) }), {});
  assert.equal(response.status, 413);
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  assert.deepEqual(await response.json(), {
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Request body could not be read.' },
    id: null,
  });
  assert.equal(consoleError.mock.callCount(), 0);
});

test('an unsupported body charset gets 415 with a JSON-RPC error', async () => {
  const response = await postBody('{}', { 'Content-Type': 'application/json; charset=iso-8859-1' });
  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), {
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Request body could not be read.' },
    id: null,
  });
});

const HTTP_ENTRY_PATH = fileURLToPath(new URL('../src/http.ts', import.meta.url));

test('the HTTP entry point refuses to start without an MCP_API_KEY of at least 32 characters', () => {
  const { MCP_API_KEY: _omitted, ...envWithoutKey } = process.env;
  const cases: Record<string, Record<string, string>> = {
    unset: {},
    '31 characters': { MCP_API_KEY: 'k'.repeat(31) },
    'spaces only': { MCP_API_KEY: ' '.repeat(40) },
    'trailing space': { MCP_API_KEY: `${'k'.repeat(32)} ` },
    'leading space': { MCP_API_KEY: ` ${'k'.repeat(32)}` },
  };
  for (const [name, keyEnv] of Object.entries(cases)) {
    const result = spawnSync(process.execPath, [HTTP_ENTRY_PATH], {
      env: { ...envWithoutKey, ...keyEnv, PORT: '0' },
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.status, 1, name);
    assert.match(result.stderr, /MCP_API_KEY must be at least 32 characters/, name);
  }
});

test('the HTTP entry point starts with a 32-character MCP_API_KEY, on 127.0.0.1 when HOST is empty', { timeout: 10_000 }, async (t) => {
  const child = spawn(process.execPath, [HTTP_ENTRY_PATH], {
    env: { ...process.env, MCP_API_KEY: 'k'.repeat(32), HOST: '', PORT: '0' },
  });
  t.after(() => child.kill());
  const [output] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
  assert.match(String(output), /listening on http:\/\/127\.0\.0\.1:/);
});
