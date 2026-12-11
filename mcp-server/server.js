// Campus Events MCP server: hand-written, no SDK, stdio transport.
//
// The host starts this program, writes one JSON-RPC 2.0 message per line to stdin and
// reads one reply per line from stdout. That makes stdout sacred: the only thing ever
// printed there is a protocol message. Every log line goes to stderr (console.error).
//
// Protocol revision 2025-11-25: initialize -> notifications/initialized -> tools/list
// -> tools/call. Two kinds of failure, and they are not the same thing:
//   - a protocol error (unknown method -32601, unknown tool / bad params -32602) is a
//     JSON-RPC `error` object: the request itself was wrong.
//   - a tool error (the tool ran and could not do it: full event, not your event) is a
//     normal `result` with `isError: true`, so the model can read it and react.
import { createInterface } from 'node:readline';
import { tools, callTool } from './tools.js';

const PROTOCOL_VERSION = '2025-11-25';

const send = (message) => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

export async function handle(message) {
  const { id, method, params } = message ?? {};
  const isNotification = id === undefined || id === null;

  switch (method) {
    case 'initialize':
      return reply(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'campus-events', version: '1.0.0' },
        instructions: 'Tools for the Campus Events app: course lectures plus the club events, registrations and the event-details suggestion of the signed-in user.',
      });

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return undefined; // notifications never get a reply

    case 'ping':
      return reply(id, {});

    case 'tools/list':
      return reply(id, {
        tools: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });

    case 'tools/call': {
      const name = params?.name;
      if (!tools.some((t) => t.name === name)) return fail(id, -32602, `Unknown tool: ${name}`);
      const result = await callTool(name, params?.arguments ?? {});
      return reply(id, result);
    }

    default:
      if (isNotification) return undefined;
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', async (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return fail(null, -32700, 'Parse error: each line must be one JSON object');
  }
  try {
    await handle(message);
  } catch (error) {
    console.error('[mcp] unexpected failure:', error);
    if (message?.id !== undefined) fail(message.id, -32603, 'Internal error');
  }
});
lines.on('close', () => process.exit(0));
console.error('[mcp] campus-events server ready on stdio');
