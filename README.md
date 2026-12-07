# School Timetable MCP server

An MCP (Model Context Protocol) server that lets Claude answer questions about a made-up school's timetable, such as "Which teachers are free in period 3 on Tuesday?"

![Claude Code answering timetable questions through the server's tools](docs/demo.gif)

All data is made up: six classes (6A, 6B, 7A, 7B, 8A, 8B), ten teachers, and six periods a day from Monday to Friday, in [`data/school.json`](data/school.json).

## Tools

| Tool | Inputs | Example prompt |
|---|---|---|
| `list_classes` | none | "Which classes are in the school?" |
| `get_timetable` | `classId` (such as `8B`; case and spaces are ignored), `day` (`monday` to `friday`) | "Show 8B's Friday timetable." |
| `find_free_teachers` | `day` (`monday` to `friday`), `period` (1 to 6) | "Which teachers are free in period 3 on Tuesday?" |

Every tool is read-only. Each one returns structured content that matches its output schema, plus the same JSON as text for clients that ignore structured content.

Bad input comes back as a tool error that lists the valid values, so Claude can correct itself:

```
Unknown class "9Z". Valid classes: 6A, 6B, 7A, 7B, 8A, 8B.
```

## Run it locally (stdio)

Requires Node.js 22.18 or later.

```bash
npm install
npm run build
```

Try the tools in the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector --cli node dist/stdio.js --method tools/list
npx @modelcontextprotocol/inspector --cli node dist/stdio.js --method tools/call --tool-name get_timetable --tool-arg classId=8B day=friday
npx @modelcontextprotocol/inspector node dist/stdio.js   # web UI
```

The Inspector (2.18.0) declares Node `^22.23.4 || ^24.22.1 || >=26.12.1`, so on Node versions outside that range, such as 24.14, `npx` may print an engine warning for it.

Connect it to Claude Code, using the absolute path to your clone:

```bash
claude mcp add school-timetable -- node /absolute/path/to/school-timetable-mcp/dist/stdio.js
```

Or to Claude Desktop, in `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "school-timetable": {
      "command": "node",
      "args": ["/absolute/path/to/school-timetable-mcp/dist/stdio.js"]
    }
  }
}
```

If Node comes from nvm (Node Version Manager), Claude Desktop may fail to start the server with `spawn node ENOENT`, because it doesn't load your shell's setup. Set `"command"` to the full path that `which node` prints, such as `/Users/you/.nvm/versions/node/v24.14.0/bin/node`.

## Run it remotely (HTTP)

The HTTP endpoint is a stateless Streamable HTTP endpoint at `POST /mcp`: each request gets a fresh server and transport, so it scales horizontally with no session store. With a valid key, `GET` and `DELETE` on `/mcp` answer 405.

Every request must send `Authorization: Bearer <key>`, where the key matches the `MCP_API_KEY` environment variable. A missing or wrong key gets `401` with `WWW-Authenticate: Bearer`. The body is read before the key is checked, so a malformed body gets a JSON-RPC parse error (`400`) and a body over 100 KB gets `413`, with or without a key. The server compares the key in constant time and refuses to start unless `MCP_API_KEY` is at least 32 characters with no leading or trailing spaces.

```bash
export MCP_API_KEY=$(openssl rand -hex 32)
npm run start:http
```

| Variable | Default | Meaning |
|---|---|---|
| `MCP_API_KEY` | none (required) | The key clients send as a Bearer token |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Interface to bind. On `127.0.0.1` or `localhost` the server rejects requests whose `Host` header isn't local (DNS rebinding protection, from the MCP SDK) |

Connect Claude Code to it:

```bash
claude mcp add --transport http school-timetable http://127.0.0.1:3000/mcp --header "Authorization: Bearer $MCP_API_KEY"
```

Or call it from the Inspector:

```bash
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:3000/mcp --header "Authorization: Bearer $MCP_API_KEY" --method tools/list
```

To serve it on the internet, put it behind HTTPS, since the key travels in a header. Under the default `HOST`, a reverse proxy on the same machine that forwards the public `Host` header (such as nginx's `proxy_set_header Host $host`) gets `403` from the Host check. Have the proxy send `Host: localhost`, which keeps the check. Setting `HOST` to a non-loopback address also works, but it turns the Host check off and serves plain HTTP on that interface, so firewall the port to the proxy.

## Tests

```bash
npm test            # Node's built-in test runner, straight on the .ts files
npm run typecheck
```

The tests cover the data rules (no teacher booked twice in one slot), each query function, each tool through an in-memory MCP client, and the HTTP endpoint through the SDK's HTTP client, including the API key check.

## Adapt it to your own API

The MCP layer is thin, so swapping the data source is a small change:

1. Replace `src/school.ts` and `src/timetable.ts` with calls to your API or database. Keep them plain functions that know nothing about MCP, so you can test them on their own.
2. In `src/server.ts`, register one tool per question your users ask, with a zod input schema (what Claude may send) and an output schema (what it gets back). Return expected failures, such as "not found", as tool errors that tell Claude the valid options.
3. Keep `src/stdio.ts` for desktop use and `src/http.ts` for a hosted server; swap the API key check for your own auth if you need per-user access.

```
data/school.json   made-up classes, teachers and timetable
src/school.ts      data types and loader
src/timetable.ts   pure query functions
src/server.ts      the MCP server and its three tools
src/stdio.ts       stdio entry point
src/http.ts        HTTP entry point with the API key check
test/              tests for each layer
```

Built with the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) 1.32.2.

## License

[MIT](LICENSE)
