import { createHash, timingSafeEqual } from 'node:crypto';
import type { ErrorRequestHandler, Express, RequestHandler } from 'express';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './server.ts';

const BEARER_PATTERN = /^Bearer (.+)$/i;
const MIN_API_KEY_LENGTH = 32;

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

function requireApiKey(apiKey: string): RequestHandler {
  // Comparing equal-length digests keeps timingSafeEqual from leaking the key's length.
  const expectedDigest = sha256(apiKey);
  return (req, res, next) => {
    const token = BEARER_PATTERN.exec(req.headers.authorization ?? '')?.[1];
    if (token !== undefined && timingSafeEqual(sha256(token), expectedDigest)) {
      next();
      return;
    }
    res
      .status(401)
      .set('WWW-Authenticate', 'Bearer')
      .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Missing or invalid API key.' }, id: null });
  };
}

// Stateless mode, after the SDK's simpleStatelessStreamableHttp.ts example: a new server and transport per request.
const handleMcpPost: RequestHandler = async (req, res) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error('Error handling MCP request:', error);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  }
};

const rejectMethod: RequestHandler = (_req, res) => {
  res
    .status(405)
    .set('Allow', 'POST')
    .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
};

// express.json() runs before the key check, so its errors must not reach Express's default handler, which sends the stack trace.
const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null });
    return;
  }
  if (error.status >= 400 && error.status < 500) {
    res
      .status(error.status)
      .json({ jsonrpc: '2.0', error: { code: -32000, message: 'Request body could not be read.' }, id: null });
    return;
  }
  console.error('Error handling HTTP request:', error);
  res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
};

export function createHttpApp({ apiKey, host }: { apiKey: string; host: string }): Express {
  const app = createMcpExpressApp({ host });
  app.disable('x-powered-by');
  app.use(requireApiKey(apiKey));
  app.post('/mcp', handleMcpPost);
  app.get('/mcp', rejectMethod);
  app.delete('/mcp', rejectMethod);
  app.use(handleError);
  return app;
}

if (import.meta.main) {
  const apiKey = process.env.MCP_API_KEY;
  // Node trims header values, so a key ending in a space never matches; a leading space is refused too, to keep the key unambiguous.
  if (!apiKey || apiKey !== apiKey.trim() || apiKey.length < MIN_API_KEY_LENGTH) {
    console.error(
      `MCP_API_KEY must be at least ${MIN_API_KEY_LENGTH} characters, with no leading or trailing spaces. Set it to the key clients must send as "Authorization: Bearer <key>".`,
    );
    process.exit(1);
  }
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  createHttpApp({ apiKey, host }).listen(port, host, (error) => {
    if (error) {
      console.error('Failed to start the HTTP server:', error);
      process.exit(1);
    }
    console.log(`School timetable MCP server listening on http://${host}:${port}/mcp`);
  });
}
