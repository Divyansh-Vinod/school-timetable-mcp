import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.ts';

await createServer().connect(new StdioServerTransport());
// stdout carries the protocol, so log to stderr only.
console.error('School timetable MCP server running on stdio');
