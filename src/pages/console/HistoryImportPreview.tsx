import React from 'react';
import { useParams } from 'react-router-dom';
import { HistoryImport } from './HistoryImport';

const candidates = [
  {
    id: 'c1',
    text: 'I live in Austin and I prefer oat milk lattes.',
    selected: true,
    destination: 'personal' as const,
    provenance: { provider: 'chatgpt', conversationTitle: 'Coffee and keys', at: '2026-01-01T00:00:00.000Z' },
  },
  {
    id: 'c2',
    text: 'The user lives in Boston.',
    selected: true,
    destination: 'personal' as const,
    provenance: { provider: 'claude', conversationTitle: 'Claude memory', at: '2026-03-01T10:00:00.000Z' },
  },
  {
    id: 'c3',
    text: 'Please remember that my SSN is [REDACTED:ssn] and my api_key=[REDACTED:api_key]',
    selected: true,
    destination: 'personal' as const,
    provenance: { provider: 'chatgpt', conversationTitle: 'Coffee and keys', at: '2026-01-01T00:00:05.000Z' },
  },
];

const report = {
  generatedAt: '2026-12-29T00:00:00.000Z',
  counts: { critical: 2, high: 1, medium: 1, low: 0, total: 4 },
  findings: [
    {
      id: 'r1',
      severity: 'critical' as const,
      category: 'ssn',
      summary: 'A government ID number shared with ChatGPT',
      masked: '07••••20',
      provider: 'chatgpt',
      conversationTitle: 'Coffee and keys',
      at: '2026-01-01T00:00:05.000Z',
      nextStep: 'Delete this government ID from the AI and watch for misuse. Delete this memory in ChatGPT.',
    },
    {
      id: 'r2',
      severity: 'critical' as const,
      category: 'api_key',
      summary: 'An API key shared with ChatGPT',
      masked: 'sk••••34',
      provider: 'chatgpt',
      conversationTitle: 'Coffee and keys',
      at: '2026-01-01T00:00:05.000Z',
      nextStep: 'Rotate this key and delete the chat or memory that contains it.',
    },
    {
      id: 'r3',
      severity: 'high' as const,
      category: 'health',
      summary: 'Health information shared with Claude',
      masked: 'diagnosed with ••••',
      provider: 'claude',
      conversationTitle: 'Clinic notes',
      at: '2026-03-01T10:00:01.000Z',
      nextStep: 'Delete this health information from the AI.',
    },
  ],
  byProvider: [
    { provider: 'chatgpt', findings: 2, contradictions: 1, critical: 2, high: 0, medium: 1, low: 0 },
    { provider: 'claude', findings: 1, contradictions: 0, critical: 0, high: 1, medium: 0, low: 0 },
  ],
  contradictions: [
    {
      id: 'r4',
      severity: 'medium' as const,
      category: 'contradiction',
      summary: 'Conflicting lives in memories: "Austin" vs "Boston"',
      masked: 'Austin → Boston',
      provider: 'claude',
      conversationTitle: 'Claude memory',
      at: '2026-03-01T10:00:00.000Z',
      nextStep: 'Confirm the current value, then delete the stale memory in ChatGPT so the older one is not still acted on.',
    },
  ],
};

export default function HistoryImportPreview() {
  const { step } = useParams();
  const view = step === 'review' || step === 'risk' ? step : 'import';
  return (
    <div className="min-h-screen bg-[#0f0f11] text-zinc-100 p-3 sm:p-5 overflow-x-hidden">
      <div className="max-w-[1100px] mx-auto">
        <h1 className="text-[22px] font-semibold tracking-tight mb-4">Import</h1>
        <HistoryImport homeTag="u_preview" preview={{ step: view, candidates, report }} />
      </div>
    </div>
  );
}
