import React, { useState } from 'react';

export type TranscriptCitation = { id: string; text: string; title?: string; source?: string; score?: number };
export type TranscriptMessage = {
  role?: string;
  text?: string;
  citations?: TranscriptCitation[];
  error?: boolean;
};

function SparkIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2.2l1.55 6.4 6.45.15-5.15 4.05 1.85 6.3L12 15.9 7.3 19.1l1.85-6.3L4 8.75l6.45-.15L12 2.2z"
        fill="#3b82f6"
      />
    </svg>
  );
}

function MessageBody({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 480;
  const shown = long && !open ? `${text.slice(0, 480)}…` : text;
  return (
    <>
      <div className="[overflow-wrap:anywhere] break-words">{shown}</div>
      {long ? (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-1 text-[12px] text-[#93c5fd] hover:underline">
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </>
  );
}

function MemoriesUsed({ citations }: { citations?: TranscriptCitation[] }) {
  const [open, setOpen] = useState(false);
  const rows = citations || [];
  return (
    <div className="mt-2 border-t border-white/[0.06] pt-1.5">
      <button type="button" onClick={() => setOpen((v) => !v)} className="text-[12px] text-zinc-400 hover:text-zinc-200">
        Memories used ({rows.length})
      </button>
      {open ? (
        rows.length ? (
          <div className="mt-2 space-y-2">
            {rows.map((row) => (
              <div key={row.id} className="text-[12px] text-zinc-400">
                <p className="[overflow-wrap:anywhere] break-words text-zinc-300">{row.text}</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {row.source || 'memory'}
                  {typeof row.score === 'number' ? ` · ${row.score}` : ''}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-[12px] text-zinc-500">No memories were injected.</p>
        )
      ) : null}
    </div>
  );
}

export const ChatTranscript = React.memo(function ChatTranscript({ messages, busy }: { messages: TranscriptMessage[]; busy?: boolean }) {
  if (!messages.length) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
        <div className="h-11 w-11 rounded-xl bg-[#1d4ed8]/20 border border-[#3b82f6]/30 flex items-center justify-center mb-4">
          <SparkIcon />
        </div>
        <p className="text-[16px] font-medium text-zinc-100">See what Rukmer can do</p>
      </div>
    );
  }
  return (
    <div className="py-4 space-y-4">
      {messages.map((m, i) => (
        <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
          <div
            role={m.error ? 'alert' : undefined}
            className={`max-w-[92%] sm:max-w-[80%] min-w-0 rounded-xl px-3.5 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] break-words ${
              m.error
                ? 'bg-red-500/10 border border-red-400/30 text-red-100'
                : m.role === 'user'
                  ? 'bg-[#1d4ed8] text-white'
                  : 'bg-white/[0.04] border border-white/[0.06] text-zinc-100'
            }`}
          >
            {m.error ? <p className="text-[11px] tracking-wide text-red-300/80 mb-1">Error</p> : null}
            <MessageBody text={String(m.text || '')} />
            {m.role === 'assistant' && !m.error ? <MemoriesUsed citations={m.citations} /> : null}
          </div>
        </div>
      ))}
      {busy ? (
        <div className="flex justify-start">
          <div className="rounded-xl px-3.5 py-2 text-[13.5px] text-zinc-400 bg-white/[0.04] border border-white/[0.06]">
            Waiting for a reply…
          </div>
        </div>
      ) : null}
    </div>
  );
});
