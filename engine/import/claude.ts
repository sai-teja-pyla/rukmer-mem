import type { NamedFile, ParsedConversation, ParsedMemory, ParseResult, ParseWarning } from './types.js';
import { asIso, asText, baseName, splitMemoryLines, tryParseJson } from './text.js';

function conversationList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object' && Array.isArray((raw as { conversations?: unknown[] }).conversations)) {
    return (raw as { conversations: unknown[] }).conversations;
  }
  return [];
}

function looksLikeClaudeConversation(row: unknown) {
  if (!row || typeof row !== 'object') return false;
  const item = row as Record<string, unknown>;
  return Array.isArray(item.chat_messages) || (Array.isArray(item.messages) && (item.uuid || item.name));
}

function claudeRole(sender: unknown): ParsedConversation['messages'][number]['role'] {
  const value = String(sender || '').toLowerCase();
  if (value === 'human' || value === 'user') return 'user';
  if (value === 'assistant') return 'assistant';
  if (value === 'system') return 'system';
  return 'assistant';
}

function claudeMessageText(message: Record<string, unknown>) {
  const blocks = Array.isArray(message.content) ? message.content : [];
  const fromBlocks = blocks
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const row = block as Record<string, unknown>;
      if (row.type && row.type !== 'text') return '';
      return typeof row.text === 'string' ? row.text : '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
  if (fromBlocks) return fromBlocks;
  return asText(message.text).trim();
}

export function parseClaudeConversation(raw: unknown, fallbackId: string): ParsedConversation | null {
  if (!looksLikeClaudeConversation(raw)) return null;
  const row = raw as Record<string, any>;
  const list = Array.isArray(row.chat_messages) ? row.chat_messages : Array.isArray(row.messages) ? row.messages : [];
  const messages = list
    .map((message: unknown) => {
      if (!message || typeof message !== 'object') return null;
      const item = message as Record<string, unknown>;
      const text = claudeMessageText(item);
      if (!text) return null;
      return {
        role: claudeRole(item.sender || item.role),
        text,
        at: asIso(item.created_at) || asIso(item.updated_at),
      };
    })
    .filter(Boolean) as ParsedConversation['messages'];
  if (!messages.length) return null;
  return {
    provider: 'claude',
    id: String(row.uuid || row.id || fallbackId),
    title: String(row.name || row.title || 'Untitled Claude chat').slice(0, 200),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
    messages,
  };
}

function memoriesFromObject(raw: unknown): ParsedMemory[] {
  const memories: ParsedMemory[] = [];
  const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  for (const row of rows) {
    if (typeof row === 'string') {
      memories.push(...splitMemoryLines(row).map((text) => ({ provider: 'claude' as const, text, source: 'memory' as const, title: 'Claude memory' })));
      continue;
    }
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    if (typeof item.conversations_memory === 'string') {
      memories.push(
        ...splitMemoryLines(item.conversations_memory).map((text) => ({
          provider: 'claude' as const,
          text,
          source: 'memory' as const,
          title: 'Claude memory',
        }))
      );
    }
    if (item.project_memories && typeof item.project_memories === 'object' && !Array.isArray(item.project_memories)) {
      for (const [projectId, value] of Object.entries(item.project_memories as Record<string, unknown>)) {
        const text = asText(value).trim();
        if (!text) continue;
        memories.push(
          ...splitMemoryLines(text).map((line) => ({
            provider: 'claude' as const,
            text: line,
            source: 'memory' as const,
            title: 'Claude project memory',
            projectId,
          }))
        );
      }
    }
    if (Array.isArray(item.memory_files)) {
      for (const file of item.memory_files) {
        const text = asText((file as { content?: unknown })?.content || file).trim();
        if (!text) continue;
        memories.push(
          ...splitMemoryLines(text).map((line) => ({
            provider: 'claude' as const,
            text: line,
            source: 'memory' as const,
            title: String((file as { path?: string })?.path || 'Claude memory file'),
            at: asIso((file as { updated_at?: unknown })?.updated_at),
          }))
        );
      }
    }
    const legacy = asText(item.memory || item.content || item.text).trim();
    if (legacy && !item.conversations_memory && !item.project_memories) {
      memories.push(
        ...splitMemoryLines(legacy).map((text) => ({
          provider: 'claude' as const,
          text,
          source: 'memory' as const,
          title: 'Claude memory',
          at: asIso(item.updated_at) || asIso(item.created_at),
        }))
      );
    }
  }
  return memories;
}

function markdownMemories(file: NamedFile): ParsedMemory[] {
  const text = String(file.text || '').trim();
  if (!text) return [];
  return splitMemoryLines(text.replace(/^#+\s+/gm, '')).map((line) => ({
    provider: 'claude' as const,
    text: line,
    source: 'memory' as const,
    title: baseName(file.name),
  }));
}

export function isClaudeMemoryMarkdown(name: string) {
  const base = baseName(name);
  return base.endsWith('.md') && !base.startsWith('readme');
}

export function parseClaudeFiles(files: NamedFile[]): ParseResult {
  const conversations: ParsedConversation[] = [];
  const memories: ParsedMemory[] = [];
  const warnings: ParseWarning[] = [];
  const used: string[] = [];
  for (const file of files) {
    const base = baseName(file.name);
    if (base === 'conversations.json' || (base.endsWith('.json') && String(file.text || '').includes('chat_messages'))) {
      const raw = tryParseJson(file.text || '');
      if (raw == null) {
        warnings.push({ file: file.name, message: 'Could not read this Claude conversations file' });
        continue;
      }
      const list = conversationList(raw);
      if (!list.some(looksLikeClaudeConversation)) continue;
      used.push(file.name);
      list.forEach((item, index) => {
        const parsed = parseClaudeConversation(item, `${base}-${index}`);
        if (parsed) conversations.push(parsed);
      });
      continue;
    }
    if (base === 'memories.json') {
      const raw = tryParseJson(file.text || '');
      if (raw == null) {
        warnings.push({ file: file.name, message: 'Could not read Claude memories.json' });
        continue;
      }
      used.push(file.name);
      memories.push(...memoriesFromObject(raw));
      continue;
    }
    if (isClaudeMemoryMarkdown(file.name)) {
      used.push(file.name);
      memories.push(...markdownMemories(file));
    }
  }
  return {
    provider: conversations.length || memories.length ? 'claude' : 'unknown',
    conversations,
    memories,
    warnings,
    files: used,
  };
}
