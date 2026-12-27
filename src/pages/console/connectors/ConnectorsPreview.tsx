import React, { useEffect, useMemo, useState } from 'react';
import { ConnectorGrid, ConnectorsChrome, StatusSummary, type CardState } from './ConnectorView';
import { COMING_SOON, MCP_CONNECTORS, WORKSPACE_CONNECTORS, type ConnectorDef, type ConnectorStatus } from './model';
import { ConnectedAgentsView, type ConnectedAgentRow } from '../ConnectedAgents';

const SAMPLE_AGENTS: ConnectedAgentRow[] = [
  {
    id: 'browser-1',
    name: 'Browser Chrome',
    connector: 'browser',
    group: 'personal',
    createdAt: '2026-11-16T00:00:00.000Z',
    lastUsed: '2026-11-16T00:00:00.000Z',
    readOnly: false,
    containerTags: [],
  },
  {
    id: 'grok-1',
    name: 'OAuth grok',
    connector: 'grok',
    group: 'chat',
    createdAt: '2026-11-16T00:00:00.000Z',
    lastUsed: '2026-12-16T00:00:00.000Z',
    readOnly: false,
    containerTags: [],
  },
  {
    id: 'chatgpt-1',
    name: 'OAuth chatgpt',
    connector: 'chatgpt',
    group: 'chat',
    createdAt: '2026-11-16T00:00:00.000Z',
    lastUsed: '2026-11-16T00:00:00.000Z',
    readOnly: false,
    containerTags: ['tm_team_0d9da0a70d3c230f27', 'u_YY1bkhepTBaPJ99tp7DmMuRBQ0y2', 'org_rukmer'],
  },
];

const SAMPLE_MCP = 'https://app.rukmer.com/mcp';
const SAMPLE_OPENAPI = 'https://app.rukmer.com/v4/openai.json';

const SAMPLE: Record<string, { status: ConnectorStatus; meta: string; note?: string }> = {
  claude: { status: 'connected', meta: 'Last active: 2h ago' },
  chatgpt: { status: 'connected', meta: 'Last active: 45m ago' },
  grok: { status: 'error', meta: 'Last active: 15m ago', note: 'OAuth expired. Reconnect Grok to continue.' },
  cursor: { status: 'connected', meta: 'Last active: 6h ago' },
  'claude-code': { status: 'disconnected', meta: 'Copy the MCP URL, paste it in the app, then Allow Rukmer.' },
  codex: { status: 'disconnected', meta: 'Copy the MCP URL, paste it in the app, then Allow Rukmer.' },
  gmail: { status: 'connected', meta: 'Last sync: 1h ago · 18 messages in memory' },
  browser: { status: 'disconnected', meta: '0 saved items' },
  notion: { status: 'disconnected', meta: 'Not imported yet' },
  github: { status: 'disconnected', meta: 'Not imported yet' },
  s3: { status: 'disconnected', meta: 'Not imported yet' },
  crawler: { status: 'disconnected', meta: 'Not imported yet' },
};

function cardsFor(defs: ConnectorDef[]): CardState[] {
  return defs.map((def) => {
    const sample = SAMPLE[def.id] || { status: def.comingSoon ? 'comingSoon' : 'disconnected', meta: def.comingSoon ? 'Coming soon' : '' };
    return {
      def,
      status: sample.status,
      enabled: sample.status === 'connected' || sample.status === 'error',
      meta: sample.meta,
      note: sample.note,
      noteError: sample.status === 'error',
      secret: def.kind === 'mcp' && !def.comingSoon ? SAMPLE_MCP : undefined,
      extraSecret: def.id === 'chatgpt' ? { label: 'OpenAPI', value: SAMPLE_OPENAPI } : undefined,
    };
  });
}

export default function ConnectorsPreview() {
  const [copied, setCopied] = useState<string | null>(null);
  const [manage, setManage] = useState<string | null>(null);
  const [agents, setAgents] = useState(SAMPLE_AGENTS);
  const light = new URLSearchParams(window.location.search).get('theme') === 'light';
  const mcpCards = useMemo(() => cardsFor(MCP_CONNECTORS), []);
  const workspaceCards = useMemo(() => cardsFor(WORKSPACE_CONNECTORS), []);
  const soonCards = useMemo(() => cardsFor(COMING_SOON), []);
  const summary = [...mcpCards, ...workspaceCards].map((card) => card.status);
  const open = [...MCP_CONNECTORS, ...WORKSPACE_CONNECTORS].find((row) => row.id === manage);

  useEffect(() => {
    const previous = document.body.style.backgroundColor;
    document.body.style.backgroundColor = light ? '#f4f5f7' : '#0f0f11';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setManage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.backgroundColor = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [light]);

  const copy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      /* ignore */
    }
    setCopied(id);
    window.setTimeout(() => setCopied(null), 1200);
  };

  return (
    <div className={light ? 'theme-light' : ''} style={{ minHeight: '100dvh', height: '100dvh', background: light ? '#f4f5f7' : '#0f0f11' }}>
      <ConnectorsChrome
        title="Connectors"
        subtitle="Connect Claude, ChatGPT, Grok, Cursor, and your workspace tools. Rukmer reads these on your behalf. You do not paste provider API keys."
        summary={<StatusSummary statuses={summary} />}
        toolbar={
          <div className="mcp-toolbar">
            <input className="mcp-search" placeholder="Search connectors..." readOnly />
            <button type="button" className="mcp-btn">
              Request a connector
            </button>
          </div>
        }
      >
        <p className="mcp-section-label">AI apps and coding agents</p>
        <ConnectorGrid
          cards={mcpCards}
          copied={copied}
          onToggle={() => undefined}
          onManage={setManage}
          onTest={() => undefined}
          onCopy={(id, value) => void copy(id, value)}
        />
        <p className="mcp-section-label">Workspace tools</p>
        <ConnectorGrid
          cards={workspaceCards}
          copied={copied}
          onToggle={() => undefined}
          onManage={setManage}
          onTest={() => undefined}
          onCopy={(id, value) => void copy(id, value)}
        />
        <p className="mcp-section-label">Connected agents</p>
        <ConnectedAgentsView
          rows={agents}
          tags={['u_YY1bkhepTBaPJ99tp7DmMuRBQ0y2', 'tm_team_0d9da0a70d3c230f27', 'org_rukmer']}
          teams={[{ id: 'team_0d9da0a70d3c230f27', name: 'Rukmer', tag: 'tm_team_0d9da0a70d3c230f27' }]}
          homeTag="u_YY1bkhepTBaPJ99tp7DmMuRBQ0y2"
          onPatch={(id, body) =>
            setAgents((rows) =>
              rows.map((row) =>
                row.id === id
                  ? {
                      ...row,
                      readOnly: body.readOnly ?? row.readOnly,
                      containerTags: body.containerTags ?? row.containerTags,
                    }
                  : row
              )
            )
          }
          onDisconnect={(id) => setAgents((rows) => rows.filter((row) => row.id !== id))}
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
        {open ? (
          <div className="mcp-modal-backdrop" onClick={() => setManage(null)}>
            <div className="mcp-modal" role="dialog" aria-labelledby="preview-manage-title" onClick={(e) => e.stopPropagation()}>
              <div className="mcp-modal-head">
                <h2 id="preview-manage-title">Manage Access · {open.name}</h2>
                <button type="button" className="mcp-icon-btn" aria-label="Close" onClick={() => setManage(null)}>
                  ×
                </button>
              </div>
              <p>{open.description}</p>
              <ol>
                {open.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {open.kind === 'mcp' ? (
                <>
                  <p style={{ marginTop: 12 }}>MCP URL</p>
                  <div className="mcp-secret">
                    <code>{SAMPLE_MCP}</code>
                    <button type="button" className="mcp-btn" onClick={() => void copy('preview-mcp', SAMPLE_MCP)}>
                      {copied === 'preview-mcp' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </>
              ) : null}
              <div className="mcp-agent">
                <p>Claude · Full access</p>
                <label className="mcp-check">
                  <input type="checkbox" readOnly />
                  Read only
                </label>
                <label>
                  Default space
                  <select className="mcp-field" defaultValue="">
                    <option value="">All spaces I can access</option>
                    <option value="personal">Personal</option>
                  </select>
                </label>
              </div>
              <div className="mcp-card-actions" style={{ marginTop: 16 }}>
                <button type="button" className="mcp-btn" onClick={() => setManage(null)}>
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </ConnectorsChrome>
    </div>
  );
}
