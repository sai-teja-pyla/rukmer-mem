import React, { useEffect, useMemo, useState } from 'react';
import { Panel, PrimaryButton, GhostButton } from '../../components/console/ui';
import { engine } from '../../services/engineClient';

const MAX_BYTES = 1024 * 1024 * 1024;
const SMALL_JSON = 8 * 1024 * 1024;

type Candidate = {
  id: string;
  text: string;
  selected: boolean;
  destination: 'personal' | 'organization';
  provenance?: { provider?: string; conversationTitle?: string; conversationId?: string; at?: string; kind?: string };
};

type Finding = {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  summary: string;
  masked: string;
  provider: string;
  conversationTitle?: string;
  at?: string;
  nextStep: string;
};

type Report = {
  generatedAt?: string;
  counts?: { critical: number; high: number; medium: number; low: number; total: number };
  findings?: Finding[];
  contradictions?: Finding[];
  byProvider?: { provider: string; findings: number; contradictions: number; critical: number; high: number; medium: number; low: number }[];
};

const PROVIDERS = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    href: 'https://chatgpt.com/#settings/DataControls',
    steps: [
      'Open Settings → Data controls → Export data. The email link can take up to 7 days and expires in 24 hours.',
      'Upload the ZIP. It contains conversations.json or conversations-000.json, conversations-001.json, and so on.',
      'Saved memories are not in the export. Copy them from Settings → Personalization → Memory → Manage and paste them below.',
    ],
  },
  {
    id: 'claude',
    name: 'Claude',
    href: 'https://claude.ai/settings/data-privacy-controls',
    steps: [
      'Open Settings → Privacy → Export data. Team and Enterprise users need admin permission.',
      'Upload the ZIP with conversations.json, memories.json, and projects.json.',
      'You can also upload the separate Settings → Export memory ZIP of Markdown files.',
    ],
  },
  {
    id: 'grok',
    name: 'Grok',
    href: 'https://accounts.x.ai/data',
    steps: [
      'On grok.com open Settings → Data Controls, then download from accounts.x.ai/data.',
      'Upload the ZIP of JSON. Conversations live in prod-grok-backend.json.',
      'Grok chats inside the X app are not included in this export.',
    ],
  },
] as const;

function providerName(id?: string) {
  if (id === 'chatgpt') return 'ChatGPT';
  if (id === 'claude') return 'Claude';
  if (id === 'grok') return 'Grok';
  if (id === 'existing') return 'Heed';
  return id || 'Import';
}

function when(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString();
}

function severityClass(severity: string) {
  if (severity === 'critical') return 'text-red-300';
  if (severity === 'high') return 'text-amber-200';
  if (severity === 'medium') return 'text-blue-200';
  return 'text-zinc-400';
}

export function HistoryImport({
  homeTag,
  preview,
}: {
  homeTag: string;
  preview?: { step?: 'import' | 'review' | 'risk'; candidates?: Candidate[]; report?: Report; warnings?: string[] };
}) {
  const [chatgptMemories, setChatgptMemories] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [savedNote, setSavedNote] = useState('');
  const [step, setStep] = useState<'import' | 'review' | 'risk'>(preview?.step || 'import');

  useEffect(() => {
    if (preview) {
      if (preview.candidates) setCandidates(preview.candidates);
      if (preview.report) setReport(preview.report);
      if (preview.warnings) setWarnings(preview.warnings);
      if (preview.step) setStep(preview.step);
      return;
    }
    void engine
      .historyRisk()
      .then((data) => {
        if (data?.report) setReport(data.report);
      })
      .catch(() => undefined);
    if (window.location.hash === '#risk') setStep('risk');
  }, [preview]);

  const grouped = useMemo(() => {
    const groups = new Map<string, Candidate[]>();
    for (const row of candidates) {
      const key = `${providerName(row.provenance?.provider)} · ${row.provenance?.conversationTitle || 'Memory'}`;
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    return [...groups.entries()];
  }, [candidates]);

  const onFiles = async (list: FileList | null) => {
    if (!list?.length || busy) return;
    setBusy(true);
    setError('');
    setSavedNote('');
    try {
      const files = Array.from(list);
      if (files.some((file) => file.size > MAX_BYTES)) {
        throw new Error('This file is larger than 1 GB. Export a smaller archive or upload the JSON files directly.');
      }
      let data: any;
      if (files.length === 1 && (/\.zip$/i.test(files[0].name) || files[0].size > SMALL_JSON)) {
        data = await engine.historyUpload(files[0], chatgptMemories);
      } else {
        const payload: { name: string; text?: string; zipBase64?: string }[] = [];
        for (const file of files) {
          if (file.size > MAX_BYTES) throw new Error('This file is larger than 1 GB. Export a smaller archive or upload the JSON files directly.');
          if (/\.zip$/i.test(file.name) || file.size > SMALL_JSON) {
            data = await engine.historyUpload(file, chatgptMemories);
            break;
          }
          payload.push({ name: file.name, text: await file.text() });
        }
        if (!data) data = await engine.historyParse({ files: payload, chatgptMemories });
      }
      setSessionId(data.id);
      setCandidates(data.candidates || []);
      setWarnings((data.warnings || []).map((row: { message?: string }) => row.message || '').filter(Boolean));
      setReport(data.report || null);
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that export');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!sessionId || busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await engine.historyConfirm({ sessionId, candidates });
      setSavedNote(`Saved ${data.saved || 0} memories. Personal items stay private.`);
      setReport(data.report || report);
      setSessionId('');
      setCandidates([]);
      setStep('risk');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save those memories');
    } finally {
      setBusy(false);
    }
  };

  const cancelReview = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (sessionId) await engine.historyCancel(sessionId);
      setSessionId('');
      setCandidates([]);
      setWarnings([]);
      setSavedNote('');
      const latest = await engine.historyRisk().catch(() => null);
      setReport(latest?.report || null);
      setStep('import');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel that import');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 mb-3 min-w-0" id="history-import">
      <Panel className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-medium text-zinc-100">Bring your AI history</p>
            <p className="text-[13px] text-zinc-400 mt-1 leading-relaxed">
              Import ChatGPT, Claude, or Grok in one step, review what Heed extracted, then see where those chats put you at risk.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setStep('import')}>Import</GhostButton>
            <GhostButton onClick={() => setStep('review')} disabled={!candidates.length}>
              Review
            </GhostButton>
            <GhostButton onClick={() => setStep('risk')} disabled={!report}>
              Risk report
            </GhostButton>
          </div>
        </div>
      </Panel>

      {step === 'import' ? (
        <>
          <div className="grid md:grid-cols-3 gap-3">
            {PROVIDERS.map((provider) => (
              <Panel key={provider.id} className="p-4 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[14px] font-medium text-zinc-100">{provider.name}</p>
                  <a href={provider.href} target="_blank" rel="noreferrer" className="text-[12.5px] text-[#60a5fa] shrink-0">
                    Export ↗
                  </a>
                </div>
                <ol className="mt-3 space-y-2 text-[12.5px] text-zinc-400 leading-relaxed list-decimal pl-4">
                  {provider.steps.map((stepText) => (
                    <li key={stepText}>{stepText}</li>
                  ))}
                </ol>
              </Panel>
            ))}
          </div>

          <Panel className="p-4">
            <p className="text-[13px] text-zinc-300 mb-2">Upload a ZIP or JSON / Markdown files</p>
            <label className="block rounded-xl border border-dashed border-white/[0.12] bg-[#0c0c0e] px-4 py-8 text-center cursor-pointer hover:border-white/[0.2]">
              <input
                type="file"
                multiple
                accept=".zip,.json,.md,.txt,application/zip,application/json,text/markdown,text/plain"
                className="hidden"
                onChange={(e) => void onFiles(e.target.files)}
              />
              <p className="text-[14px] text-zinc-200">{busy ? 'Reading export…' : 'Drop an export here or click to browse'}</p>
              <p className="text-[12px] text-zinc-500 mt-2">Heed detects ChatGPT, Claude, or Grok from the file structure. Files over 1 GB are rejected.</p>
            </label>
            <label className="block mt-4">
              <span className="text-[13px] text-zinc-300">ChatGPT saved memories</span>
              <textarea
                value={chatgptMemories}
                onChange={(e) => setChatgptMemories(e.target.value.slice(0, 50000))}
                rows={4}
                placeholder="Paste the list from ChatGPT Settings → Personalization → Memory → Manage"
                className="mt-2 w-full px-3 py-2 rounded-lg border border-white/[0.08] bg-[#0c0c0e] text-base sm:text-[13px] outline-none resize-y"
              />
            </label>
            {chatgptMemories.trim() ? (
              <div className="mt-3">
                <PrimaryButton
                  disabled={busy}
                  onClick={() =>
                    void (async () => {
                      setBusy(true);
                      setError('');
                      try {
                        const data = await engine.historyParse({ files: [], chatgptMemories });
                        setSessionId(data.id);
                        setCandidates(data.candidates || []);
                        setWarnings((data.warnings || []).map((row: { message?: string }) => row.message || '').filter(Boolean));
                        setReport(data.report || null);
                        setStep('review');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Could not read those memories');
                      } finally {
                        setBusy(false);
                      }
                    })()
                  }
                >
                  Review pasted memories
                </PrimaryButton>
              </div>
            ) : null}
          </Panel>
        </>
      ) : null}

      {step === 'review' ? (
        <Panel className="p-4">
          <p className="text-[14px] font-medium text-zinc-100">Review before save</p>
          <p className="text-[12.5px] text-zinc-500 mt-1">Nothing from this upload is saved as memory until you confirm. Secrets stay masked. Cancel discards the pending review. Personal stays private to you{homeTag ? '' : ''}.</p>
          {warnings.length ? (
            <div className="mt-3 space-y-1">
              {warnings.map((warning) => (
                <p key={warning} className="text-[12.5px] text-amber-200">
                  {warning}
                </p>
              ))}
            </div>
          ) : null}
          <div className="mt-4 space-y-4">
            {grouped.map(([label, rows]) => (
              <div key={label} className="min-w-0">
                <p className="text-[12px] tracking-[0.08em] text-zinc-500 mb-2 break-words">{label}</p>
                <div className="space-y-2">
                  {rows.map((row) => (
                    <div key={row.id} className="rounded-lg border border-white/[0.06] bg-[#0c0c0e] p-3 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <label className="inline-flex items-center gap-2 text-[12.5px] text-zinc-300">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              setCandidates((cur) => cur.map((item) => (item.id === row.id ? { ...item, selected: e.target.checked } : item)))
                            }
                          />
                          Keep
                        </label>
                        <select
                          value={row.destination}
                          onChange={(e) =>
                            setCandidates((cur) =>
                              cur.map((item) =>
                                item.id === row.id ? { ...item, destination: e.target.value === 'organization' ? 'organization' : 'personal' } : item
                              )
                            )
                          }
                          className="h-9 px-2 rounded-lg border border-white/[0.08] bg-[#111113] text-base sm:text-[12.5px] text-zinc-300"
                        >
                          <option value="personal">Personal</option>
                          <option value="organization">Organization</option>
                        </select>
                        {row.provenance?.at ? <span className="text-[11px] text-zinc-500">{when(row.provenance.at)}</span> : null}
                      </div>
                      <textarea
                        value={row.text}
                        onChange={(e) => setCandidates((cur) => cur.map((item) => (item.id === row.id ? { ...item, text: e.target.value } : item)))}
                        rows={3}
                        className="w-full px-3 py-2 rounded-lg border border-white/[0.08] bg-[#111113] text-base sm:text-[13px] text-zinc-200 outline-none resize-y"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {!candidates.length ? <p className="mt-3 text-[13px] text-zinc-500">No durable memories were extracted from that export.</p> : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton disabled={!candidates.some((row) => row.selected) || busy} onClick={() => void confirm()}>
              {busy ? 'Saving…' : 'Confirm and save'}
            </PrimaryButton>
            <GhostButton onClick={() => setStep('risk')} disabled={!report}>
              See risk report
            </GhostButton>
            <GhostButton onClick={() => void cancelReview()} disabled={busy}>
              Cancel
            </GhostButton>
          </div>
        </Panel>
      ) : null}

      {step === 'risk' ? <RiskReportView report={report} savedNote={savedNote} /> : null}

      {error ? (
        <p className="text-[12.5px] text-red-300" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RiskReportView({ report, savedNote }: { report: Report | null; savedNote: string }) {
  if (!report) {
    return (
      <Panel className="p-4">
        <p className="text-[14px] text-zinc-200">No risk report yet</p>
        <p className="text-[12.5px] text-zinc-500 mt-1">Import ChatGPT, Claude, or Grok history to see what those AIs already hold.</p>
      </Panel>
    );
  }
  const counts = report.counts || { critical: 0, high: 0, medium: 0, low: 0, total: 0 };
  const rows = [...(report.findings || []), ...(report.contradictions || [])];
  return (
    <Panel className="p-4" >
      <div id="risk">
        <p className="text-[14px] font-medium text-zinc-100">Risk report</p>
        <p className="text-[12.5px] text-zinc-500 mt-1">Secrets stay masked. Heed does not store the raw values.</p>
        {savedNote ? <p className="text-[12.5px] text-emerald-300 mt-2">{savedNote}</p> : null}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
          {(['critical', 'high', 'medium', 'low'] as const).map((key) => (
            <div key={key} className="rounded-lg border border-white/[0.06] bg-[#0c0c0e] px-3 py-2">
              <p className="text-[11px] tracking-[0.12em] text-zinc-500 uppercase">{key}</p>
              <p className={`text-[20px] mt-1 ${severityClass(key)}`}>{counts[key] || 0}</p>
            </div>
          ))}
        </div>
        {(report.byProvider || []).length ? (
          <div className="mt-4 space-y-2">
            <p className="text-[12px] tracking-[0.08em] text-zinc-500">By provider</p>
            {(report.byProvider || []).map((row) => (
              <p key={row.provider} className="text-[12.5px] text-zinc-300">
                {providerName(row.provider)} · {row.findings} sensitive · {row.contradictions} conflicting
              </p>
            ))}
          </div>
        ) : null}
        <div className="mt-4 space-y-2">
          {rows.length === 0 ? <p className="text-[13px] text-zinc-500">No sensitive items or contradictions were found.</p> : null}
          {rows.map((row) => (
            <div key={row.id} className="rounded-lg border border-white/[0.06] bg-[#0c0c0e] p-3 min-w-0">
              <p className={`text-[12px] uppercase tracking-[0.08em] ${severityClass(row.severity)}`}>{row.severity}</p>
              <p className="text-[13.5px] text-zinc-100 mt-1 break-words">{row.summary}</p>
              <p className="text-[12.5px] text-zinc-400 mt-1 break-words">
                {providerName(row.provider)}
                {row.conversationTitle ? ` · ${row.conversationTitle}` : ''}
                {row.at ? ` · ${when(row.at)}` : ''}
              </p>
              <p className="text-[12.5px] font-mono text-zinc-300 mt-1 break-all">{row.masked}</p>
              <p className="text-[12.5px] text-[#93c5fd] mt-2 break-words">Next step: {row.nextStep}</p>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}
