import type { NamedFile, ParsedConversation, ParsedMemory, ParseResult, ParseWarning } from './types.js';
import { asIso, asText, baseName, tryParseJson } from './text.js';

function grokRole(sender: unknown): ParsedConversation['messages'][number]['role'] {
  const value = String(sender || '').toLowerCase();
  if (value === 'human' || value === 'user') return 'user';
  if (value === 'system') return 'system';
  return 'assistant';
}

function unwrapResponse(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (row.response && typeof row.response === 'object') return row.response as Record<string, unknown>;
  return row;
}

function responseText(row: Record<string, unknown>) {
  return asText(row.message || row.text || row.content).trim();
}

function conversationRows(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  const item = raw as Record<string, unknown>;
  if (Array.isArray(item.conversations)) return item.conversations;
  if (item.conversation || Array.isArray(item.responses) || Array.isArray(item.messages)) return [item];
  return [];
}

function looksLikeGrokConversation(row: unknown) {
  if (!row || typeof row !== 'object') return false;
  const item = row as Record<string, any>;
  const conv = item.conversation && typeof item.conversation === 'object' ? item.conversation : item;
  const responses = item.responses || conv.responses || item.messages || conv.messages;
  if (!Array.isArray(responses) || !responses.length) return false;
  const sample = unwrapResponse(responses[0]);
  if (!sample) return false;
  return sample.sender != null || sample.message != null || sample.role != null;
}

function currentResponses(responses: unknown[], leafId?: string) {
  const rows = responses.map(unwrapResponse).filter(Boolean) as Record<string, unknown>[];
  if (!rows.some((row) => row.parent_response_id || row.id || row.response_id)) return rows;
  const byId = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const id = String(row.id || row.response_id || '');
    if (id) byId.set(id, row);
  }
  if (!byId.size) return rows;
  let leaf = leafId && byId.has(leafId) ? leafId : '';
  if (!leaf) {
    const parents = new Set(rows.map((row) => String(row.parent_response_id || '')).filter(Boolean));
    const leaves = [...byId.keys()].filter((id) => !parents.has(id));
    leaf = leaves.sort((a, b) => String(asIso(byId.get(b)?.create_time) || '').localeCompare(String(asIso(byId.get(a)?.create_time) || '')))[0] || '';
  }
  if (!leaf) return rows;
  const branch: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let id = leaf;
  while (id && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    branch.push(byId.get(id)!);
    id = String(byId.get(id)?.parent_response_id || '');
  }
  return branch.reverse();
}

export function parseGrokConversation(raw: unknown, fallbackId: string): ParsedConversation | null {
  if (!looksLikeGrokConversation(raw)) return null;
  const item = raw as Record<string, any>;
  const conv = item.conversation && typeof item.conversation === 'object' ? item.conversation : item;
  const responses = (item.responses || conv.responses || item.messages || conv.messages || []) as unknown[];
  const branch = currentResponses(responses, String(conv.leaf_response_id || item.leaf_response_id || ''));
  const messages = branch
    .map((row) => {
      const text = responseText(row);
      if (!text) return null;
      return {
        role: grokRole(row.sender || row.role),
        text,
        at: asIso(row.create_time) || asIso(row.created_at) || asIso(row.timestamp),
      };
    })
    .filter(Boolean) as ParsedConversation['messages'];
  if (!messages.length) return null;
  return {
    provider: 'grok',
    id: String(conv.id || conv.conversation_id || item.id || fallbackId),
    title: String(conv.title || conv.name || 'Untitled Grok chat').slice(0, 200),
    createdAt: asIso(conv.create_time) || asIso(conv.created_at),
    updatedAt: asIso(conv.update_time) || asIso(conv.updated_at),
    messages,
  };
}

export function isGrokExportFile(name: string) {
  const base = baseName(name);
  return base === 'prod-grok-backend.json' || base.includes('grok');
}

export function parseGrokFiles(files: NamedFile[]): ParseResult {
  const conversations: ParsedConversation[] = [];
  const memories: ParsedMemory[] = [];
  const warnings: ParseWarning[] = [];
  const used: string[] = [];
  for (const file of files) {
    const raw = tryParseJson(file.text || '');
    if (raw == null) {
      if (isGrokExportFile(file.name) || baseName(file.name).endsWith('.json')) {
        if (isGrokExportFile(file.name)) warnings.push({ file: file.name, message: 'Could not read this Grok export file' });
      }
      continue;
    }
    const rows = conversationRows(raw);
    if (!rows.some(looksLikeGrokConversation)) continue;
    used.push(file.name);
    rows.forEach((item, index) => {
      const parsed = parseGrokConversation(item, `${baseName(file.name)}-${index}`);
      if (parsed) conversations.push(parsed);
    });
  }
  return {
    provider: conversations.length ? 'grok' : 'unknown',
    conversations,
    memories,
    warnings,
    files: used,
  };
}
