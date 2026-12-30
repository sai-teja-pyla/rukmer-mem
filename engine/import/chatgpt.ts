import type { NamedFile, ParsedConversation, ParsedMemory, ParseResult, ParseWarning } from './types.js';
import { asIso, asText, baseName, splitMemoryLines, tryParseJson } from './text.js';

export function isChatgptConversationFile(name: string) {
  const base = baseName(name);
  if (base === 'conversations.json') return true;
  return /^conversations-\d+\.json$/.test(base);
}

function looksLikeChatgptConversation(row: unknown) {
  if (!row || typeof row !== 'object') return false;
  const item = row as Record<string, unknown>;
  return !!item.mapping && typeof item.mapping === 'object';
}

function conversationList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray((raw as { conversations?: unknown[] }).conversations)) {
    return (raw as { conversations: unknown[] }).conversations;
  }
  return [];
}

function messageText(message: unknown) {
  if (!message || typeof message !== 'object') return '';
  const row = message as Record<string, unknown>;
  const content = row.content;
  if (typeof content === 'string') return content.trim();
  if (content && typeof content === 'object') {
    const body = content as Record<string, unknown>;
    if (Array.isArray(body.parts)) {
      return body.parts
        .map((part) => (typeof part === 'string' ? part : asText(part)))
        .filter(Boolean)
        .join('\n')
        .trim();
    }
    if (typeof body.text === 'string') return body.text.trim();
  }
  return asText(row.content).trim();
}

function roleOf(message: unknown): ParsedConversation['messages'][number]['role'] {
  const role = String((message as { author?: { role?: string } } | undefined)?.author?.role || '').toLowerCase();
  if (role === 'user' || role === 'assistant' || role === 'system' || role === 'tool') return role;
  return 'assistant';
}

function walkCurrentBranch(mapping: Record<string, any>, currentNode: unknown) {
  const nodes: any[] = [];
  const seen = new Set<string>();
  let id = typeof currentNode === 'string' ? currentNode : '';
  if (!id) {
    const parents = new Set(
      Object.values(mapping)
        .map((node) => (node && typeof node === 'object' ? String((node as { parent?: string }).parent || '') : ''))
        .filter(Boolean)
    );
    const leaves = Object.keys(mapping).filter((key) => !parents.has(key));
    id = leaves.sort((a, b) => {
      const ta = Number(mapping[a]?.message?.create_time || 0);
      const tb = Number(mapping[b]?.message?.create_time || 0);
      return tb - ta;
    })[0] || '';
  }
  while (id && mapping[id] && !seen.has(id)) {
    seen.add(id);
    nodes.push(mapping[id]);
    const parent = mapping[id]?.parent;
    id = typeof parent === 'string' ? parent : '';
  }
  return nodes.reverse();
}

export function parseChatgptConversation(raw: unknown, fallbackId: string): ParsedConversation | null {
  if (!looksLikeChatgptConversation(raw)) return null;
  const row = raw as Record<string, any>;
  const mapping = row.mapping as Record<string, any>;
  const branch = walkCurrentBranch(mapping, row.current_node);
  const messages = branch
    .map((node) => {
      const message = node?.message;
      const text = messageText(message);
      if (!text) return null;
      return {
        role: roleOf(message),
        text,
        at: asIso(message?.create_time) || asIso(node?.create_time),
      };
    })
    .filter(Boolean) as ParsedConversation['messages'];
  if (!messages.length) return null;
  return {
    provider: 'chatgpt',
    id: String(row.conversation_id || row.id || fallbackId),
    title: String(row.title || 'Untitled ChatGPT chat').slice(0, 200),
    createdAt: asIso(row.create_time),
    updatedAt: asIso(row.update_time),
    messages,
  };
}

export function parseChatgptMemoriesPaste(text: string): ParsedMemory[] {
  return splitMemoryLines(text).map((line) => ({
    provider: 'chatgpt' as const,
    text: line,
    source: 'paste' as const,
    title: 'ChatGPT saved memory',
  }));
}

export function parseChatgptFiles(files: NamedFile[]): ParseResult {
  const conversations: ParsedConversation[] = [];
  const warnings: ParseWarning[] = [];
  const used: string[] = [];
  const ordered = [...files].sort((a, b) => baseName(a.name).localeCompare(baseName(b.name)));
  for (const file of ordered) {
    if (!isChatgptConversationFile(file.name)) continue;
    const raw = tryParseJson(file.text || '');
    if (raw == null) {
      warnings.push({ file: file.name, message: 'Could not read this ChatGPT conversations file' });
      continue;
    }
    const list = conversationList(raw);
    if (!list.length && !Array.isArray(raw)) {
      warnings.push({ file: file.name, message: 'No ChatGPT conversations were found in this file' });
      continue;
    }
    used.push(file.name);
    list.forEach((item, index) => {
      const parsed = parseChatgptConversation(item, `${baseName(file.name)}-${index}`);
      if (parsed) conversations.push(parsed);
    });
  }
  return { provider: conversations.length ? 'chatgpt' : 'unknown', conversations, memories: [], warnings, files: used };
}
