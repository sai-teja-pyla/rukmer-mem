import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { useNavigate } from 'react-router-dom';
import {
  clearStoredConnectorFlags,
  mcpUrl,
  openApiUrl,
  type AiAppId,
} from '../../services/aiConnectors';
import { engine } from '../../services/engineClient';
import { auth } from '../../firebase';
import {
  ConnectorGrid,
  ConnectorsChrome,
  StatusSummary,
  type CardState,
} from './connectors/ConnectorView';
import {
  ALL_CONNECTORS,
  COMING_SOON,
  MCP_CONNECTORS,
  WORKSPACE_CONNECTORS,
  latestAgent,
  relativeTime,
  type AgentRow,
  type ConnectorDef,
  type ConnectorId,
  type ConnectorStatus,
} from './connectors/model';

function rukmerApi(path: string) {
  const host = window.location.hostname;
  const origin = host === 'localhost' || host === '127.0.0.1' ? 'https://app.rukmer.com' : '';
  return `${origin}${path}`;
}

async function signedToken() {
  if (auth.currentUser) return auth.currentUser.getIdToken();
  const user = await new Promise<User | null>((resolve) => {
    const unsub = onAuthStateChanged(auth, (next) => {
      unsub();
      resolve(next);
    });
    window.setTimeout(() => {
      unsub();
      resolve(auth.currentUser);
    }, 1500);
  });
  if (!user) throw new Error('Sign in to Rukmer first');
  return user.getIdToken();
}

async function rukmerFetch(path: string, init?: RequestInit) {
  const token = await signedToken();
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await fetch(rukmerApi(path), { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || `Request failed (${res.status})`);
  return data;
}

const AI_IDS = new Set<AiAppId>(['claude', 'chatgpt', 'grok', 'gemini']);

type NoteMap = Record<string, { text: string; error?: boolean }>;

function ConnectorAsk({
  open,
  onClose,
  onNote,
}: {
  open: boolean;
  onClose: () => void;
  onNote: (text: string, error?: boolean) => void;
}) {
  const [tool, setTool] = useState('');
  const [useCase, setUseCase] = useState('');
  const known = ALL_CONNECTORS.map((app) => app.name);
  const already = known.find((name) => name.toLowerCase() === tool.trim().toLowerCase());
  if (!open) return null;
  return (
    <div className="mcp-modal-backdrop" onClick={onClose}>
      <div className="mcp-modal" role="dialog" aria-labelledby="request-connector-title" onClick={(e) => e.stopPropagation()}>
        <div className="mcp-modal-head">
          <h2 id="request-connector-title">Request a connector</h2>
          <button type="button" className="mcp-icon-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <input className="mcp-field" value={tool} onChange={(e) => setTool(e.target.value)} placeholder="Which tool?" />
        <textarea className="mcp-field" value={useCase} onChange={(e) => setUseCase(e.target.value)} placeholder="How would you use it?" rows={4} />
        {already ? <p>{already} is already available on this page.</p> : null}
        <div className="mcp-card-actions" style={{ marginTop: 14 }}>
          <button type="button" className="mcp-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="mcp-btn primary"
            onClick={() =>
              engine
                .requestConnector({ tool, useCase })
                .then(() => {
                  onNote('Request saved');
                  setTool('');
                  setUseCase('');
                  onClose();
                })
                .catch((e) => onNote(e.message || 'Could not save the request', true))
            }
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ConnectorsPage() {
  const navigate = useNavigate();
  const liveMcp = mcpUrl();
  const spec = openApiUrl();
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [connected, setConnected] = useState<AiAppId[]>([]);
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [loadError, setLoadError] = useState('');
  const [gmail, setGmail] = useState<{ status?: string; items?: number; lastSync?: string | null; error?: string } | null>(null);
  const [browser, setBrowser] = useState<{ hasKey?: boolean; items?: number; lastSync?: string | null } | null>(null);
  const [imported, setImported] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<NoteMap>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [manageId, setManageId] = useState<ConnectorId | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [pageNote, setPageNote] = useState('');
  const [importValue, setImportValue] = useState('');
  const [gmailSpace, setGmailSpace] = useState(() => localStorage.getItem('rukmer.app.gmail.space') || '');
  const [gmailTeams, setGmailTeams] = useState<{ id: string; name: string }[]>([]);
  const [extensionDetected, setExtensionDetected] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setManageId(null);
      setAskOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('connect') === 'browser' || params.has('gmail') || String(params.get('error') || '').startsWith('google')) {
      navigate(`/agents-mcp?${params.toString()}`, { replace: true });
    }
  }, [navigate]);

  const setNote = (id: string, text: string, error = false) => {
    setNotes((prev) => ({ ...prev, [id]: { text, error } }));
  };

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
    setCopied(id);
    setTimeout(() => setCopied(null), 1400);
  };

  const refresh = async () => {
    clearStoredConnectorFlags();
    try {
      const [appsOut, agentsOut, tagsOut, gmailOut, browserOut, teamsOut] = await Promise.all([
        engine.connectorApps().catch((err: Error) => {
          throw err;
        }),
        engine.agents().catch(() => ({ agents: [] })),
        engine.tags().catch(() => ({ tags: [] })),
        rukmerFetch('/api/connectors/gmail').catch((err: Error) => ({ status: 'error', error: err.message })),
        engine.browserConnector().catch(() => null),
        engine.teams().catch(() => ({ teams: [] })),
      ]);
      setGmailTeams(Array.isArray(teamsOut?.teams) ? teamsOut.teams : []);
      const allowed = AI_IDS;
      const apps = (Array.isArray(appsOut?.apps) ? appsOut.apps : []).filter((id: string): id is AiAppId => allowed.has(id as AiAppId));
      setConnected(apps);
      setAgents(Array.isArray(agentsOut?.agents) ? agentsOut.agents : []);
      setTags((tagsOut?.tags || []).map((row: { tag: string }) => row.tag));
      setGmail(gmailOut);
      setBrowser(browserOut);
      setLoadError('');
    } catch (err: any) {
      setLoadError(err.message || 'Could not load connectors');
    }
  };

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const look = () => setExtensionDetected(document.documentElement.dataset.rukmerExtension === '1');
    look();
    const timer = window.setInterval(look, 800);
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { source?: string; type?: string; ok?: boolean; error?: string };
      if (!data || data.source !== 'rukmer-extension' || data.type !== 'paired') return;
      setNote('browser', data.ok ? 'This browser is connected. Turn on Manual save in the extension to store a page.' : data.error || 'Could not connect this browser', !data.ok);
      if (data.ok) void refresh();
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('message', onMessage);
      window.clearInterval(timer);
    };
  }, []);

  const agentsFor = (def: ConnectorDef) => agents.filter((row) => def.agentKeys.includes(String(row.connector || '')));

  const statusFor = (def: ConnectorDef): ConnectorStatus => {
    if (def.comingSoon) return 'comingSoon';
    if (loadError && def.kind === 'mcp') return 'error';
    if (def.id === 'gmail') {
      if (!gmail) return 'disconnected';
      if (gmail.status === 'error' || gmail.status === 'reconnect_required') return 'error';
      if (gmail.status === 'connected') return 'connected';
      return 'disconnected';
    }
    if (def.id === 'browser') {
      if (browser?.hasKey && extensionDetected && browser.items) return 'connected';
      if (browser?.hasKey && !extensionDetected) return 'error';
      return 'disconnected';
    }
    if (def.kind === 'import') return imported[def.id] ? 'connected' : 'disconnected';
    if (AI_IDS.has(def.id as AiAppId)) return connected.includes(def.id as AiAppId) ? 'connected' : 'disconnected';
    return agentsFor(def).length ? 'connected' : 'disconnected';
  };

  const metaFor = (def: ConnectorDef, status: ConnectorStatus) => {
    if (def.comingSoon) return 'Coming soon';
    if (def.id === 'gmail') {
      if (gmail?.lastSync) return `Last sync: ${relativeTime(gmail.lastSync)} · ${gmail.items || 0} messages in memory`;
      return `${gmail?.items || 0} messages in memory`;
    }
    if (def.id === 'browser') {
      if (browser?.lastSync) return `Last sync: ${relativeTime(browser.lastSync)} · ${browser.items || 0} saved items`;
      return `${browser?.items || 0} saved items`;
    }
    if (def.kind === 'import') return imported[def.id] || 'Not imported yet';
    const latest = latestAgent(agents, def.agentKeys);
    if (latest?.lastUsed) return `Last active: ${relativeTime(latest.lastUsed)}`;
    if (latest?.createdAt) return `Connected: ${relativeTime(latest.createdAt)}`;
    if (status === 'connected') return 'Connected with Rukmer OAuth';
    return 'Copy the MCP URL, paste it in the app, then Allow Rukmer.';
  };

  const cardsFor = (defs: ConnectorDef[]): CardState[] =>
    defs
      .filter((def) => def.name.toLowerCase().includes(q.toLowerCase()) || def.description.toLowerCase().includes(q.toLowerCase()))
      .map((def) => {
        const status = statusFor(def);
        const note = notes[def.id];
        return {
          def,
          status,
          enabled: status === 'connected' || (status === 'error' && !loadError),
          meta: metaFor(def, status),
          note: note?.text,
          noteError: note?.error,
          busy: busyId === def.id,
          secret: def.kind === 'mcp' && !def.comingSoon ? liveMcp : undefined,
          extraSecret: def.id === 'chatgpt' ? { label: 'OpenAPI', value: spec } : undefined,
        };
      });

  const mcpCards = useMemo(() => cardsFor(MCP_CONNECTORS), [q, connected, agents, notes, busyId, loadError, liveMcp, spec]);
  const workspaceCards = useMemo(
    () => cardsFor(WORKSPACE_CONNECTORS),
    [q, gmail, browser, imported, notes, busyId, extensionDetected]
  );
  const soonCards = useMemo(() => cardsFor(COMING_SOON), [q]);
  const summaryStatuses = [...mcpCards, ...workspaceCards].map((card) => card.status);

  const disconnectAi = async (id: string) => {
    if (AI_IDS.has(id as AiAppId) || id === 'browser') {
      const data = await engine.disconnectConnector(id);
      const apps = (Array.isArray(data?.apps) ? data.apps : []).filter((app: string): app is AiAppId => AI_IDS.has(app as AiAppId));
      setConnected(apps);
      return;
    }
    const def = ALL_CONNECTORS.find((row) => row.id === id);
    const rows = def ? agentsFor(def) : [];
    for (const row of rows) await engine.revokeKey(row.id);
    await refresh();
  };

  const connectMcp = async (def: ConnectorDef) => {
    await copy(`${def.id}-secret`, liveMcp);
    if (def.open) window.open(def.open, '_blank', 'noreferrer');
    setNote(def.id, `Copied the MCP URL${def.open ? ` and opened ${def.name}` : ''}. Paste the URL, sign in to Rukmer, and click Allow.`);
    await refresh();
  };

  const connectGmail = async () => {
    localStorage.setItem('rukmer.app.gmail.space', gmailSpace);
    const data = await rukmerFetch(`/api/auth/gmail${gmailSpace ? `?space=${encodeURIComponent(gmailSpace)}` : ''}`);
    if (!data.url) throw new Error('Could not start Gmail');
    window.location.href = data.url;
  };

  const connectBrowser = async () => {
    const pair = await engine.pairBrowser();
    if (!extensionDetected) {
      setNote('browser', 'The Rukmer extension is not detected. Install it from Apps & MCP, then connect again.', true);
      return;
    }
    window.postMessage({ source: 'rukmer-page', type: 'pair', code: pair.code }, window.location.origin);
    setNote('browser', 'Approve the connection in the extension.');
  };

  const onToggle = async (id: string) => {
    const def = ALL_CONNECTORS.find((row) => row.id === id);
    if (!def || def.comingSoon) return;
    const status = statusFor(def);
    setBusyId(id);
    try {
      if (status === 'connected') {
        if (def.id === 'gmail') {
          await rukmerFetch('/api/connectors/gmail/disconnect', { method: 'POST' });
          setNote('gmail', 'Disconnected. Mail already saved stays in memory.');
        } else if (def.kind === 'import') {
          setImported((prev) => {
            const next = { ...prev };
            delete next[def.id];
            return next;
          });
          setNote(def.id, 'Import session cleared. Items already saved stay in memory.');
        } else {
          await disconnectAi(def.id);
          setNote(def.id, 'Disconnected. You can connect again with the MCP URL.');
        }
        await refresh();
        return;
      }
      if (def.kind === 'mcp') await connectMcp(def);
      else if (def.id === 'gmail') await connectGmail();
      else if (def.id === 'browser') await connectBrowser();
      else {
        setManageId(def.id);
        setNote(def.id, 'Paste a token or URL in Manage Access to import.');
      }
    } catch (err: any) {
      setNote(id, err.message || 'Could not update this connector', true);
    } finally {
      setBusyId(null);
    }
  };

  const onTest = async (id: string) => {
    const def = ALL_CONNECTORS.find((row) => row.id === id);
    if (!def || def.comingSoon) return;
    setBusyId(id);
    try {
      if (def.kind === 'mcp') {
        const health = await engine.health();
        if (!health?.ok) throw new Error('Memory engine is not ready');
        const token = await signedToken();
        const res = await fetch('/mcp', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2025-11-25',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'rukmer-console', version: '1.0.0' } },
          }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body?.error) throw new Error(body?.error?.message || body?.error || `MCP test failed (${res.status})`);
        const live = statusFor(def) === 'connected';
        setNote(id, live ? `${def.name} can reach Rukmer memory.` : `MCP is reachable. Finish setup in ${def.name} to mark it connected.`);
      } else if (def.id === 'gmail') {
        const info = await rukmerFetch('/api/connectors/gmail');
        setGmail(info);
        if (info.status === 'connected') setNote('gmail', 'Gmail connection is healthy.');
        else throw new Error(info.error || 'Gmail is not connected');
      } else if (def.id === 'browser') {
        const info = await engine.browserConnector();
        setBrowser(info);
        if (info?.hasKey) setNote('browser', extensionDetected ? 'Chrome connector is reachable.' : 'Browser key exists, but the extension is not detected.', !extensionDetected);
        else throw new Error('Chrome is not connected');
      } else {
        setNote(id, imported[id] ? imported[id] : 'Open Manage Access and import once to test this connector.');
      }
      await refresh();
    } catch (err: any) {
      setNote(id, err.message || 'Connection test failed', true);
    } finally {
      setBusyId(null);
    }
  };

  const manage = ALL_CONNECTORS.find((row) => row.id === manageId) || null;
  const manageAgents = manage ? agentsFor(manage) : [];

  return (
    <ConnectorsChrome
      title="Connectors"
      subtitle="Connect Claude, ChatGPT, Grok, Cursor, and your workspace tools. Rukmer reads these on your behalf. You do not paste provider API keys."
      summary={<StatusSummary statuses={summaryStatuses} />}
      toolbar={
        <div className="mcp-toolbar">
          <input className="mcp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search connectors..." />
          <button type="button" className="mcp-btn" onClick={() => setAskOpen(true)}>
            Request a connector
          </button>
          <a className="mcp-btn" href="/docs#connect">
            How connectors work
          </a>
        </div>
      }
    >
      <ConnectorAsk open={askOpen} onClose={() => setAskOpen(false)} onNote={(text, error) => setPageNote(error ? text : text)} />
      {pageNote ? <p className="mcp-note">{pageNote}</p> : null}
      {loadError ? <p className="mcp-note error">{loadError}</p> : null}

      <p className="mcp-section-label">AI apps and coding agents</p>
      <ConnectorGrid
        cards={mcpCards}
        copied={copied}
        onToggle={(id) => void onToggle(id)}
        onManage={(id) => setManageId(id as ConnectorId)}
        onTest={(id) => void onTest(id)}
        onCopy={(id, value) => void copy(id, value)}
      />

      <p className="mcp-section-label">Workspace tools</p>
      <ConnectorGrid
        cards={workspaceCards}
        copied={copied}
        onToggle={(id) => void onToggle(id)}
        onManage={(id) => setManageId(id as ConnectorId)}
        onTest={(id) => void onTest(id)}
        onCopy={(id, value) => void copy(id, value)}
      />

      <p className="mcp-section-label">Coming Soon to Rukmer</p>
      <ConnectorGrid
        cards={soonCards}
        copied={copied}
        onToggle={() => undefined}
        onManage={() => undefined}
        onTest={() => undefined}
        onCopy={(id, value) => void copy(id, value)}
      />

      {manage ? (
        <div className="mcp-modal-backdrop" onClick={() => setManageId(null)}>
          <div className="mcp-modal" role="dialog" aria-labelledby="manage-access-title" onClick={(e) => e.stopPropagation()}>
            <div className="mcp-modal-head">
              <h2 id="manage-access-title">Manage Access · {manage.name}</h2>
              <button type="button" className="mcp-icon-btn" aria-label="Close" onClick={() => setManageId(null)}>
                ×
              </button>
            </div>
            <p>{manage.description}</p>
            {manage.steps.length ? (
              <ol>
                {manage.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : null}

            {manage.kind === 'mcp' ? (
              <>
                <p style={{ marginTop: 12 }}>MCP URL</p>
                <div className="mcp-secret">
                  <code>{liveMcp}</code>
                  <button type="button" className="mcp-btn" onClick={() => void copy('manage-mcp', liveMcp)}>
                    {copied === 'manage-mcp' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {manage.id === 'chatgpt' ? (
                  <div className="mcp-secret">
                    <code>{spec}</code>
                    <button type="button" className="mcp-btn" onClick={() => void copy('manage-oa', spec)}>
                      {copied === 'manage-oa' ? 'Copied' : 'Copy OpenAPI'}
                    </button>
                  </div>
                ) : null}
                {manage.id === 'claude-code' ? (
                  <div className="mcp-secret">
                    <code>/plugin install rukmer</code>
                    <button type="button" className="mcp-btn" onClick={() => void copy('manage-plugin', '/plugin install rukmer')}>
                      {copied === 'manage-plugin' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ) : null}
                {manage.id === 'codex' ? (
                  <div className="mcp-secret">
                    <code>{`codex mcp add rukmer --url ${liveMcp}`}</code>
                    <button type="button" className="mcp-btn" onClick={() => void copy('manage-codex', `codex mcp add rukmer --url ${liveMcp}`)}>
                      {copied === 'manage-codex' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ) : null}
              </>
            ) : null}

            {manage.id === 'gmail' ? (
              <>
              <label>
                Saving new mail to
                <select className="mcp-field" value={gmailSpace} onChange={(e) => setGmailSpace(e.target.value)}>
                  <option value="">Personal memory</option>
                  {gmailTeams.map((team) => (
                    <option key={team.id} value={`tm_${team.id}`}>
                      {team.name || 'Organization'}
                    </option>
                  ))}
                </select>
              </label>
              {gmail?.status === 'connected' ? (
                <button
                  type="button"
                  className="mcp-btn"
                  style={{ marginTop: 10 }}
                  onClick={async () => {
                    setBusyId('gmail');
                    try {
                      const data = await rukmerFetch('/api/connectors/gmail/sync', {
                        method: 'POST',
                        body: JSON.stringify({ containerTag: gmailSpace || undefined }),
                      });
                      setNote('gmail', `Saved ${data.imported || 0} new message${data.imported === 1 ? '' : 's'}.`);
                      await refresh();
                    } catch (err: any) {
                      setNote('gmail', err.message || 'Could not sync Gmail', true);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  Sync mail
                </button>
              ) : null}
              </>
            ) : null}

            {manage.kind === 'import' ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusyId(manage.id);
                  try {
                    const body =
                      manage.importProvider === 'github' || manage.importProvider === 'notion'
                        ? { provider: manage.importProvider, token: importValue }
                        : { provider: manage.importProvider === 's3' ? 's3' : 'web', url: importValue };
                    const out = await engine.importConnector(body);
                    const text = `Imported ${out.imported} item${out.imported === 1 ? '' : 's'}`;
                    setImported((prev) => ({ ...prev, [manage.id]: text }));
                    setNote(manage.id, text);
                    setImportValue('');
                  } catch (err: any) {
                    setNote(manage.id, err.message || 'Import failed', true);
                  } finally {
                    setBusyId(null);
                  }
                }}
              >
                <label>
                  {manage.importProvider === 'github' || manage.importProvider === 'notion' ? 'Access token, used once and not stored' : 'https URL to import'}
                  <input
                    className="mcp-field"
                    value={importValue}
                    onChange={(e) => setImportValue(e.target.value)}
                    placeholder={manage.importProvider === 'github' || manage.importProvider === 'notion' ? 'Token' : 'https://'}
                  />
                </label>
                <div className="mcp-card-actions" style={{ marginTop: 12 }}>
                  <button type="submit" className="mcp-btn primary" disabled={busyId === manage.id}>
                    Import into memory
                  </button>
                </div>
              </form>
            ) : null}

            {manageAgents.map((row) => (
              <div key={row.id} className="mcp-agent">
                <p>
                  {row.name || row.connector} · {row.readOnly ? 'Read-only' : row.containerTags?.length ? row.containerTags.join(', ') : 'Full access'}
                </p>
                <label className="mcp-check">
                  <input
                    type="checkbox"
                    checked={!!row.readOnly}
                    onChange={() => engine.patchAgent(row.id, { readOnly: !row.readOnly }).then(() => refresh())}
                  />
                  Read only
                </label>
                <label>
                  Default space
                  <select
                    className="mcp-field"
                    value={(row.containerTags || []).length === 1 ? row.containerTags?.[0] : ''}
                    onChange={(event) => engine.patchAgent(row.id, { containerTags: event.target.value ? [event.target.value] : [] }).then(() => refresh())}
                  >
                    <option value="">All spaces I can access</option>
                    {tags.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag.startsWith('u_') ? 'Personal' : tag.startsWith('tm_') ? 'Organization' : tag}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="mcp-btn"
                  style={{ marginTop: 8 }}
                  onClick={() => engine.revokeKey(row.id).then(() => refresh())}
                >
                  Disconnect this key
                </button>
              </div>
            ))}

            <div className="mcp-card-actions" style={{ marginTop: 16 }}>
              {manage.open ? (
                <a className="mcp-btn" href={manage.open} target="_blank" rel="noreferrer">
                  Open {manage.name}
                </a>
              ) : null}
              {statusFor(manage) === 'connected' ? (
                <button type="button" className="mcp-btn" onClick={() => void onToggle(manage.id)}>
                  Disconnect
                </button>
              ) : manage.kind === 'mcp' ? (
                <button type="button" className="mcp-btn primary" onClick={() => void onToggle(manage.id)}>
                  Copy URL and connect
                </button>
              ) : null}
              <button type="button" className="mcp-btn" onClick={() => setManageId(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConnectorsChrome>
  );
}
