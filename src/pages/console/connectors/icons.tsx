import React from 'react';
import type { ConnectorId } from './model';

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      {children}
    </svg>
  );
}

export function ConnectorIcon({ id }: { id: ConnectorId }) {
  if (id === 'claude' || id === 'claude-code') {
    return (
      <Svg>
        <g stroke="#d97757" strokeWidth="1.7" strokeLinecap="round">
          <path d="M12 3.2v17.6M3.2 12h17.6M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
        </g>
      </Svg>
    );
  }
  if (id === 'chatgpt' || id === 'codex') {
    return (
      <Svg>
        <path
          d="M12 3.4c1.7 0 3.1.9 3.8 2.3 1.6.2 2.9 1.4 3.3 3 .9 1.2.9 2.9 0 4.1-.4 1.6-1.7 2.8-3.3 3-.7 1.4-2.1 2.3-3.8 2.3s-3.1-.9-3.8-2.3c-1.6-.2-2.9-1.4-3.3-3-.9-1.2-.9-2.9 0-4.1.4-1.6 1.7-2.8 3.3-3C8.9 4.3 10.3 3.4 12 3.4Z"
          fill="none"
          stroke="#10a37f"
          strokeWidth="1.5"
        />
        <path d="M9.2 12h5.6M12 9.2v5.6" stroke="#10a37f" strokeWidth="1.5" strokeLinecap="round" />
      </Svg>
    );
  }
  if (id === 'grok') {
    return (
      <Svg>
        <path d="M5 18.5 18.8 5.2M8.2 5.2h10.6v10.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (id === 'cursor') {
    return (
      <Svg>
        <path d="M12 3.4 19.2 7.4v9.2L12 20.6 4.8 16.6V7.4L12 3.4Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M12 3.6V12l7.1 4.1M12 12 4.9 16.1" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </Svg>
    );
  }
  if (id === 'gmail') {
    return (
      <Svg>
        <rect x="3.2" y="6" width="17.6" height="12" rx="2" fill="none" stroke="#ea4335" strokeWidth="1.6" />
        <path d="m4.2 7.2 7.8 6 7.8-6" fill="none" stroke="#ea4335" strokeWidth="1.6" strokeLinejoin="round" />
      </Svg>
    );
  }
  if (id === 'browser') {
    return (
      <Svg>
        <circle cx="12" cy="12" r="8.2" fill="none" stroke="#4285f4" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="3.1" fill="#4285f4" />
        <path d="M12 3.8h7.4" stroke="#ea4335" strokeWidth="1.6" />
        <path d="M19.6 8.2 15.4 16" stroke="#fbbc05" strokeWidth="1.6" />
        <path d="M8.2 19.4 4.4 12.2" stroke="#34a853" strokeWidth="1.6" />
      </Svg>
    );
  }
  if (id === 'notion') {
    return (
      <Svg>
        <rect x="5" y="4" width="14" height="16" rx="1.6" fill="currentColor" />
        <path className="mcp-icon-cutout" d="M9 8.2h2.1l3.8 7.4H17V8.2" fill="none" strokeWidth="1.5" />
      </Svg>
    );
  }
  if (id === 'github') {
    return (
      <Svg>
        <path
          d="M12 3.4a8.6 8.6 0 0 0-2.7 16.8c.4.1.6-.2.6-.4v-1.5c-2.4.5-2.9-1-2.9-1-.4-1-1-1.3-1-1.3-.8-.6.1-.6.1-.6.9.1 1.4.9 1.4.9.8 1.4 2.1 1 2.6.8.1-.6.3-1 .6-1.2-1.9-.2-3.9-1-3.9-4.3 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.3 0 0 .8-.2 2.4.9a8.2 8.2 0 0 1 4.4 0c1.6-1.1 2.4-.9 2.4-.9.5 1.2.2 2.1.1 2.3.6.6.9 1.4.9 2.3 0 3.3-2 4.1-3.9 4.3.3.3.6.8.6 1.6v2.4c0 .2.2.5.6.4A8.6 8.6 0 0 0 12 3.4Z"
          fill="currentColor"
        />
      </Svg>
    );
  }
  if (id === 's3') {
    return (
      <Svg>
        <path d="M4.5 8.2 12 4.6l7.5 3.6v7.6L12 19.4 4.5 15.8V8.2Z" fill="none" stroke="#e47911" strokeWidth="1.6" />
        <path d="M4.7 8.3 12 11.8l7.3-3.5M12 11.8v7.4" fill="none" stroke="#e47911" strokeWidth="1.5" />
      </Svg>
    );
  }
  if (id === 'crawler') {
    return (
      <Svg>
        <circle cx="12" cy="12" r="8" fill="none" stroke="#6b7280" strokeWidth="1.6" />
        <path d="M4.2 12h15.6M12 4c2.4 2.4 3.6 5.1 3.6 8s-1.2 5.6-3.6 8c-2.4-2.4-3.6-5.1-3.6-8S9.6 6.4 12 4Z" fill="none" stroke="#6b7280" strokeWidth="1.5" />
      </Svg>
    );
  }
  if (id === 'gemini') {
    return (
      <Svg>
        <path d="M12 3.2c.6 4.4 3.4 7.2 7.8 7.8-4.4.6-7.2 3.4-7.8 7.8-.6-4.4-3.4-7.2-7.8-7.8 4.4-.6 7.2-3.4 7.8-7.8Z" fill="#8b7cf6" />
      </Svg>
    );
  }
  if (id === 'gdrive') {
    return (
      <Svg>
        <path d="m8.2 4.8 7.6 0 4.4 7.6-3.8 6.6H7.6L3.8 12.4 8.2 4.8Z" fill="none" stroke="#0f9d58" strokeWidth="1.5" />
      </Svg>
    );
  }
  if (id === 'slack') {
    return (
      <Svg>
        <path d="M9.2 4.8a1.8 1.8 0 1 1 0 3.6H7.4a1.8 1.8 0 1 1 0-3.6h1.8Zm0 5.4a1.8 1.8 0 0 1 1.8 1.8v1.8a1.8 1.8 0 1 1-3.6 0V12a1.8 1.8 0 0 1 1.8-1.8Zm5.6-1.8a1.8 1.8 0 1 1 3.6 0v1.8a1.8 1.8 0 1 1-3.6 0V8.4Zm-1.8 5.6a1.8 1.8 0 0 1 1.8-1.8H16.6a1.8 1.8 0 1 1 0 3.6h-1.8A1.8 1.8 0 0 1 13 14Zm-5.6 1.8a1.8 1.8 0 1 1-3.6 0V14a1.8 1.8 0 1 1 3.6 0v1.8Zm1.8-5.6A1.8 1.8 0 0 1 11 12v1.8a1.8 1.8 0 1 1-3.6 0V12A1.8 1.8 0 0 1 9.2 10.2Zm5.6 5.6a1.8 1.8 0 1 1 0 3.6h-1.8a1.8 1.8 0 1 1 0-3.6h1.8Zm0-11a1.8 1.8 0 0 1 1.8 1.8V8.4a1.8 1.8 0 1 1-3.6 0V6.6A1.8 1.8 0 0 1 14.8 4.8Z" fill="#611f69" />
      </Svg>
    );
  }
  return (
    <Svg>
      <rect x="4.5" y="5" width="15" height="14" rx="2" fill="none" stroke="#2563eb" strokeWidth="1.6" />
      <path d="M8 9.5h8M8 12.5h8M8 15.5h5" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  );
}
