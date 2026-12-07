import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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

function postInitialize(headers: Record<string, string>): Promise<Response> {
  return fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(initializeRequest),
  });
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
    await response.body?.cancel();
  }
});

test('a missing, malformed or wrong key gets 401 with WWW-Authenticate: Bearer', async () => {
  const cases: Record<string, Record<string, string>> = {
    missing: {},
    'no scheme': { Authorization: API_KEY },
    'wrong key': { Authorization: 'Bearer wrong-key' },
    'key prefix': { Authorization: `Bearer ${API_KEY.slice(0, -1)}` },
  };
  for (const [name, headers] of Object.entries(cases)) {
    const response = await postInitialize(headers);
    assert.equal(response.status, 401, name);
    assert.equal(response.headers.get('www-authenticate'), 'Bearer', name);
    await response.body?.cancel();
  }
});

test('GET and DELETE on /mcp get 405', async () => {
  for (const method of ['GET', 'DELETE']) {
    const response = await fetch(mcpUrl, { method, headers: { Authorization: `Bearer ${API_KEY}` } });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST', method);
    await response.body?.cancel();
  }
});

test('the HTTP entry point refuses to start without MCP_API_KEY', () => {
  const { MCP_API_KEY: _omitted, ...envWithoutKey } = process.env;
  const result = spawnSync(process.execPath, [new URL('../src/http.ts', import.meta.url).pathname], {
    env: { ...envWithoutKey, PORT: '0' },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MCP_API_KEY/);
});
