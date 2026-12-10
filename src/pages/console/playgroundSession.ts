import { titleAfterSend } from '../../services/threadTitle';

export type PlayMessage = {
  role?: string;
  text?: string;
  content?: string;
  error?: boolean;
  citations?: { id: string; text: string; title?: string; source?: string; score?: number }[];
};

export type PlayThread = { id: string; title: string; updatedAt: string; spaceName?: string; messages: PlayMessage[] };

export type PlayScope = 'all' | 'private' | 'team';

export function storedMemoryScope(value: string | null | undefined): PlayScope {
  return value === 'team' || value === 'all' ? value : 'private';
}

/** Composer and history must name the selected space, not the personal tag left behind. */
export function composerSpaceName(scope: PlayScope, tag = '', tagLabel = '') {
  if (scope === 'all') return 'all spaces';
  const shared = scope === 'team' || tag.startsWith('tm_') || tag.startsWith('org_');
  if (shared) {
    if (tagLabel && tagLabel !== 'Personal' && tagLabel !== 'Team' && tagLabel !== tag) return tagLabel;
    return 'Organization';
  }
  return tagLabel || 'Personal';
}

export function emptyPlayThread(): PlayThread {
  return { id: `chat_${Date.now()}`, title: 'New chat', updatedAt: new Date().toISOString(), messages: [] };
}

export function threadHasText(thread: PlayThread) {
  return thread.messages.some((message) => String(message.text || message.content || '').trim());
}

/** Opening /playground with no thread query starts a new chat and keeps non-empty threads in History. */
export function openPlaygroundSession(saved: PlayThread[], threadQuery = '') {
  const history = saved.filter(threadHasText);
  const requested = threadQuery ? saved.find((thread) => thread.id === threadQuery) : undefined;
  if (requested) return { active: requested, history };
  return { active: emptyPlayThread(), history };
}

/** One session object so the active id and the thread list cannot diverge. */
export function createPlaygroundState<T extends PlayThread>(saved: T[], threadQuery = '') {
  const opened = openPlaygroundSession(saved, threadQuery);
  const active = opened.active as T;
  const rest = opened.history.filter((thread) => thread.id !== active.id) as T[];
  return { threads: [active, ...rest], threadId: active.id };
}

export function appendPlayMessage<T extends PlayThread>(
  threads: T[],
  threadId: string,
  message: PlayMessage & { role: 'user' | 'assistant'; text: string }
): { threads: T[]; threadId: string } {
  const text = String(message.text || '');
  let id = String(threadId || '');
  let list = threads.slice();
  if (!id || !list.some((thread) => thread.id === id)) {
    const created = { ...emptyPlayThread(), ...(id ? { id } : {}) } as T;
    id = created.id;
    list = [created, ...list];
  }
  const next = list.map((thread) => {
    if (thread.id !== id) return thread;
    const messages = [...(thread.messages || []), { ...message, role: message.role, text }];
    const title =
      message.role === 'user'
        ? titleAfterSend({ title: thread.title, messages: (thread.messages || []).map((row) => ({ role: String(row.role || '') })) }, text)
        : thread.title;
    return { ...thread, title, updatedAt: new Date().toISOString(), messages };
  });
  return { threads: next, threadId: id };
}

export function chatView<T extends PlayThread>(threads: T[], threadId: string) {
  const thread = threads.find((item) => item.id === threadId) || threads[0];
  const messages = (thread?.messages || []).filter((message) => String(message.text || message.content || '').trim());
  return { empty: messages.length === 0, messages, history: threads.filter(threadHasText) };
}

/** Assistant text from a JSON chat completion. Content may be a string or a list of parts. */
export function assistantText(out: { answer?: unknown; choices?: { message?: { content?: unknown } }[] } | null | undefined) {
  if (typeof out?.answer === 'string' && out.answer.trim()) return out.answer.trim();
  const content = out?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : String((part as { text?: string })?.text || '')))
      .join('')
      .trim();
  }
  return '';
}
