export type PlayThread = { id: string; title: string; updatedAt: string; messages: { role?: string; text?: string }[] };

export function emptyPlayThread(): PlayThread {
  return { id: `chat_${Date.now()}`, title: 'New chat', updatedAt: new Date().toISOString(), messages: [] };
}

export function threadHasText(thread: PlayThread) {
  return thread.messages.some((message) => String(message.text || '').trim());
}

/** Opening /playground with no thread query starts a new chat and keeps non-empty threads in History. */
export function openPlaygroundSession(saved: PlayThread[], threadQuery = '') {
  const history = saved.filter(threadHasText);
  const requested = threadQuery ? saved.find((thread) => thread.id === threadQuery) : undefined;
  if (requested) return { active: requested, history };
  return { active: emptyPlayThread(), history };
}

/** One open. The active id and the thread list come from the same session. */
export function playgroundThreads(saved: PlayThread[], threadQuery = '') {
  const opened = openPlaygroundSession(saved, threadQuery);
  const threads = [opened.active, ...opened.history.filter((thread) => thread.id !== opened.active.id)];
  return { threads, threadId: opened.active.id };
}

/** The thread the screen is showing. A stale id falls back to that thread instead of writing nowhere. */
export function visibleThreadId(threads: { id: string }[], threadId: string) {
  if (threadId && threads.some((thread) => thread.id === threadId)) return threadId;
  return threads[0]?.id || threadId;
}

export function appendPlaygroundTurn<T extends PlayThread>(threads: T[], threadId: string, update: (thread: T) => T) {
  const id = visibleThreadId(threads, threadId);
  if (!threads.some((thread) => thread.id === id)) {
    const created = emptyPlayThread() as T;
    const thread = { ...created, id: id || created.id };
    return { threadId: thread.id, threads: [update(thread), ...threads] };
  }
  return {
    threadId: id,
    threads: threads.map((thread) => (thread.id === id ? update(thread) : thread)),
  };
}
