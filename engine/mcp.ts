import type { Request, Response } from 'express';
import { MEMORY_TOOLS, runMemoryTool, type ToolAccess } from './tools.js';

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const MCP_DEFAULT_PROTOCOL = '2025-11-25';

export const MCP_INSTRUCTIONS =
  'Rukmer stores a private brain for the signed-in user and any team brains they belong to. searchMemories reads those spaces. addMemory stays private unless scope is team.';

const MCP_TOOLS = MEMORY_TOOLS.map((t) => ({
  name: t.function.name,
  title: t.annotations.title,
  description: t.function.description,
  inputSchema: t.function.parameters,
  annotations: t.annotations,
}));

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export function negotiateProtocol(requested: unknown) {
  const version = String(requested || '').trim();
  if ((MCP_PROTOCOL_VERSIONS as readonly string[]).includes(version)) return version;
  return MCP_DEFAULT_PROTOCOL;
}

function headerValue(req: Request, name: string) {
  const value = req.headers?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

function toolAccess(req: Request): ToolAccess {
  return {
    readOnly: req.memoryUser?.readOnly,
    containerTags: req.memoryUser?.containerTags,
    teamId: req.memoryUser?.teamId,
    orgId: req.memoryUser?.orgId,
  };
}

function parseArguments(raw: unknown) {
  if (raw == null) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      throw Object.assign(new Error('Tool arguments must be a JSON object'), { status: 400 });
    }
  }
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  throw Object.assign(new Error('Tool arguments must be a JSON object'), { status: 400 });
}

function toolText(out: unknown) {
  if (out && typeof out === 'object' && 'skipped' in (out as Record<string, unknown>) && (out as { skipped?: boolean }).skipped) {
    const reason = String((out as { reason?: string }).reason || 'not saved');
    const messages: Record<string, string> = {
      empty: 'Nothing was saved because the memory text was empty.',
      'not-durable': 'Nothing was saved because that text is not a lasting fact, preference, or decision.',
      duplicate: 'That memory is already stored.',
      'no-organization': 'Nothing was saved because no team or organization space is available.',
    };
    return JSON.stringify({ ...(out as object), message: messages[reason] || `Nothing was saved (${reason}).` }, null, 2);
  }
  return JSON.stringify(out, null, 2);
}

async function handleOne(msg: any, uid?: string, access?: ToolAccess) {
  const id = msg?.id;
  const method = String(msg?.method || '');
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return rpcError(id ?? null, -32600, 'Invalid request');
  if (!method) return rpcError(id ?? null, -32600, 'Invalid request');
  if (id === undefined || id === null) return null;

  if (method === 'initialize') {
    const protocolVersion = negotiateProtocol(msg?.params?.protocolVersion);
    return rpcResult(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'rukmer-memory', version: '1.0.0' },
      instructions: MCP_INSTRUCTIONS,
    });
  }
  if (method === 'ping') {
    return rpcResult(id, {});
  }
  if (method === 'notifications/initialized') {
    return rpcResult(id, {});
  }
  if (method === 'tools/list') {
    return rpcResult(id, { tools: MCP_TOOLS });
  }
  if (method === 'tools/call') {
    if (!uid) return rpcError(id, -32001, 'Sign in to Rukmer to use memory tools');
    const name = String(msg?.params?.name || '');
    try {
      const args = parseArguments(msg?.params?.arguments);
      const out = await runMemoryTool(name, args, uid, access);
      return rpcResult(id, {
        content: [{ type: 'text', text: toolText(out) }],
      });
    } catch (e: any) {
      return rpcResult(id, {
        content: [{ type: 'text', text: e.message || 'The memory tool failed. Try again.' }],
        isError: true,
      });
    }
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

export function applyMcpCors(res: Response) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, mcp-session-id, mcp-protocol-version, last-event-id');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, DELETE');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, mcp-session-id, mcp-protocol-version');
  res.setHeader('Access-Control-Max-Age', '86400');
}

export async function handleMcp(req: Request, res: Response) {
  applyMcpCors(res);
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  if (req.method === 'DELETE') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    res.status(405).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: 'This MCP server does not keep a session to delete. Send JSON-RPC with POST /mcp.' },
    });
    return;
  }

  if (req.method === 'GET') {
    const accept = headerValue(req, 'accept').toLowerCase();
    if (!accept.includes('text/event-stream')) {
      res.setHeader('Allow', 'GET, POST, OPTIONS');
      res.status(405).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32000, message: 'This MCP server uses Streamable HTTP. POST JSON-RPC to /mcp, or GET with Accept: text/event-stream.' },
      });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.write(': rukmer-mcp\n\n');
    const keepAlive = setInterval(() => {
      if (res.writableEnded) return;
      res.write(': keepalive\n\n');
    }, 15000);
    const stop = () => {
      clearInterval(keepAlive);
      if (!res.writableEnded) res.end();
    };
    req.on('close', stop);
    res.on('close', () => clearInterval(keepAlive));
    return;
  }

  const requestedHeader = headerValue(req, 'mcp-protocol-version');
  if (requestedHeader && !(MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requestedHeader)) {
    res.status(400).json(rpcError(null, -32600, `Unsupported MCP protocol version: ${requestedHeader}`));
    return;
  }

  const uid = req.memoryUser?.uid;
  const access = toolAccess(req);
  const body = req.body;
  if (body == null || (typeof body !== 'object' && !Array.isArray(body))) {
    res.status(400).json(rpcError(null, -32700, 'Parse error'));
    return;
  }

  if (Array.isArray(body)) {
    const out = [];
    for (const msg of body) {
      const r = await handleOne(msg, uid, access);
      if (r) out.push(r);
    }
    if (!out.length) {
      res.status(202).end();
      return;
    }
    res.json(out);
    return;
  }

  const result = await handleOne(body, uid, access);
  if (!result) {
    res.status(202).end();
    return;
  }
  if (body?.method === 'initialize' && result.result?.protocolVersion) {
    res.setHeader('MCP-Protocol-Version', String(result.result.protocolVersion));
  } else if (requestedHeader) {
    res.setHeader('MCP-Protocol-Version', requestedHeader);
  }
  res.json(result);
}

export const CHATGPT_OPENAPI = {
  openapi: '3.1.0',
  info: {
    title: 'Rukmer Memory',
    version: '1.0.0',
    description: 'Search and save long-term memory for the signed-in user.',
  },
  servers: [{ url: 'https://app.rukmer.com' }],
  paths: {
    '/v4/tools/execute': {
      post: {
        operationId: 'runMemoryTool',
        summary: 'searchMemories, addMemory, or copyMemoryToSpace',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', enum: ['searchMemories', 'addMemory', 'copyMemoryToSpace'] },
                  arguments: { type: 'object' },
                },
                required: ['name', 'arguments'],
              },
            },
          },
        },
        responses: { '200': { description: 'Tool result' } },
      },
    },
  },
};
