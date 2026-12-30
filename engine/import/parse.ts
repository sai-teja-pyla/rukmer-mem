import { parseChatgptFiles, parseChatgptMemoriesPaste, isChatgptConversationFile } from './chatgpt.js';
import { parseClaudeFiles } from './claude.js';
import { parseGrokFiles } from './grok.js';
import { baseName, tryParseJson } from './text.js';
import type { HistoryProvider, NamedFile, ParseResult } from './types.js';
import { extractHistoryFiles } from './zip.js';

function fileText(file: NamedFile) {
  if (typeof file.text === 'string') return file.text;
  if (file.bytes) return file.bytes.toString('utf8');
  return '';
}

export function expandUploads(files: NamedFile[]): NamedFile[] {
  const out: NamedFile[] = [];
  for (const file of files) {
    const name = file.name || 'upload';
    const bytes = file.bytes || (file.text ? Buffer.from(file.text, 'utf8') : Buffer.alloc(0));
    const zipMagic = bytes.length >= 4 && bytes.readUInt32LE(0) === 0x04034b50;
    if (/\.zip$/i.test(name) || zipMagic) {
      try {
        out.push(...extractHistoryFiles(bytes).map((row) => ({ name: row.name, text: row.text })));
      } catch (err) {
        throw err;
      }
      continue;
    }
    out.push({ name, text: fileText(file) });
  }
  return out;
}

export function detectProvider(files: NamedFile[]): HistoryProvider | 'mixed' | 'unknown' {
  const expanded = files;
  let chatgpt = false;
  let claude = false;
  let grok = false;
  for (const file of expanded) {
    const base = baseName(file.name);
    const raw = tryParseJson(file.text || '');
    if (isChatgptConversationFile(file.name) || (raw && JSON.stringify(raw).includes('"mapping"') && JSON.stringify(raw).includes('current_node'))) {
      chatgpt = true;
    }
    if (base === 'memories.json' || base === 'projects.json' || String(file.text || '').includes('chat_messages') || String(file.text || '').includes('conversations_memory')) {
      claude = true;
    }
    if (base === 'prod-grok-backend.json' || (raw && typeof raw === 'object' && Array.isArray((raw as { conversations?: unknown[] }).conversations) && String(file.text || '').includes('"responses"'))) {
      grok = true;
    }
    if (/\.md$/i.test(base) && !chatgpt && !grok) claude = true;
  }
  const hits = [chatgpt, claude, grok].filter(Boolean).length;
  if (hits > 1) return 'mixed';
  if (chatgpt) return 'chatgpt';
  if (claude) return 'claude';
  if (grok) return 'grok';
  return 'unknown';
}

export function parseHistoryFiles(files: NamedFile[], chatgptMemories = ''): ParseResult {
  const expanded = expandUploads(files);
  const chatgpt = parseChatgptFiles(expanded);
  const claude = parseClaudeFiles(expanded);
  const grok = parseGrokFiles(expanded);
  const memories = [...chatgpt.memories, ...claude.memories, ...grok.memories, ...parseChatgptMemoriesPaste(chatgptMemories)];
  const conversations = [...chatgpt.conversations, ...claude.conversations, ...grok.conversations];
  const warnings = [...chatgpt.warnings, ...claude.warnings, ...grok.warnings];
  const used = [...new Set([...chatgpt.files, ...claude.files, ...grok.files])];
  const providers = new Set(conversations.map((row) => row.provider).concat(memories.map((row) => row.provider)));
  const provider = providers.size > 1 ? 'mixed' : providers.size === 1 ? [...providers][0] : detectProvider(expanded);
  if (!conversations.length && !memories.length) {
    warnings.push({ message: 'No ChatGPT, Claude, or Grok conversations or memories were found in those files.' });
  }
  return { provider, conversations, memories, warnings, files: used.length ? used : expanded.map((file) => file.name) };
}
