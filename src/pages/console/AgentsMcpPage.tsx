import React, { useEffect, useState } from 'react';
import { engine } from '../../services/engineClient';
import { Link } from 'react-router-dom';
import { Bot, Copy, Check } from 'lucide-react';
import { PageHeader, DocLink, Panel, EmptyState, TableHead, PrimaryButton, Toggle } from '../../components/console/ui';
import { mcpUrl as liveMcpUrl } from '../../services/aiConnectors';
import { routerExampleModel } from '../../../engine/models';

const ROUTER_EXAMPLE = {
  gemini: routerExampleModel('gemini'),
  openai: routerExampleModel('openai'),
  anthropic: routerExampleModel('anthropic'),
  grok: routerExampleModel('grok'),
};
import { BrowserAppCard, GmailAppCard } from './AppConnections';

function ConnectedAgents() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const load = () => engine.agents().then((out) => setRows(out.agents || [])).catch(() => setRows([]));
  useEffect(() => {
    load();
    engine.tags().then((out) => setTags((out.tags || []).map((row: { tag: string }) => row.tag))).catch(() => setTags([]));
  }, []);
  if (!rows) return <p className="px-4 py-6 text-[13px] text-zinc-500">Loading agents…</p>;
  if (!rows.length) {
    return (
      <EmptyState
        icon={<Bot size={18} />}
        title="No agents connected yet"
        body="Agents appear here with their key, device, and access."
      />
    );
  }
  const groups = [
    ['coding', 'Coding agents'],
    ['personal', 'Personal agents'],
    ['chat', 'Chat apps'],
  ];
  return (
    <div>
      {groups.map(([group, label]) => {
        const items = rows.filter((row) => row.group === group);
        if (!items.length) return null;
        return (
          <div key={group}>
            <p className="px-4 pt-3 text-[11px] uppercase tracking-wide text-zinc-500">{label}</p>
            {items.map((row) => (
              <div key={row.id} className="px-4 py-2 text-[12.5px] text-zinc-300 border-t border-white/[0.05]">
                <div className="grid grid-cols-5 gap-2">
                  <span>{row.name || row.connector}</span>
                  <span>{row.readOnly ? 'Read-only' : row.containerTags?.length ? row.containerTags.join(', ') : 'Full'}</span>
                  <span>{row.connector}</span>
                  <span>{row.createdAt ? new Date(row.createdAt).toLocaleDateString() : '—'}</span>
                  <span>{row.lastUsed ? new Date(row.lastUsed).toLocaleDateString() : '—'}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] text-zinc-400">
                  <label className="inline-flex items-center gap-1">
                    <input type="checkbox" checked={!!row.readOnly} onChange={() => engine.patchAgent(row.id, { readOnly: !row.readOnly }).then(load)} />
                    Read only
                  </label>
                  <button type="button" className="underline" onClick={() => engine.patchAgent(row.id, { containerTags: [] }).then(load)}>All tags I can access</button>
                  <button type="button" className="text-red-300" onClick={() => engine.revokeKey(row.id).then(load)}>Disconnect</button>
                </div>
                <label className="mt-2 block text-[12px] text-zinc-400">
                  Default space
                  <select
                    className="mt-1 h-9 w-full rounded-md bg-[#0c0c0e] border border-white/[0.08] px-2 text-zinc-200"
                    value={(row.containerTags || []).length === 1 ? row.containerTags[0] : ''}
                    onChange={(event) => engine.patchAgent(row.id, { containerTags: event.target.value ? [event.target.value] : [] }).then(load)}
                  >
                    <option value="">All spaces I can access</option>
                    {tags.map((tag) => (
                      <option key={tag} value={tag}>{tag.startsWith('u_') ? 'Personal' : tag.startsWith('tm_') ? 'Organization' : tag}</option>
                    ))}
                  </select>
                </label>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

type AgentId = 'claude' | 'cursor' | 'codex';

const AGENTS: {
  id: AgentId;
  name: string;
  docs: string;
  docsHref: string;
  steps: { title: string; hint?: string; cmd: string }[];
}[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    docs: 'Claude Code docs',
    docsHref: 'https://code.claude.com/docs/en/plugins',
    steps: [
      { title: '1. Add the marketplace', cmd: '/plugin marketplace add rukmer/rukmer-memory' },
      {
        title: '2. Install',
        hint: 'Restart Claude Code and it opens your browser to sign in.',
        cmd: '/plugin install rukmer',
      },
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    docs: 'Cursor docs',
    docsHref: 'https://cursor.com/docs/context/mcp',
    steps: [
      { title: '1. Paste the MCP URL', hint: 'Cursor opens your browser. Allow Rukmer. An API key is only a fallback.', cmd: '' },
      { title: '2. Allow in the browser', hint: 'Pick read-only or tags if you want a narrower key.', cmd: 'Allow' },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    docs: 'Codex docs',
    docsHref: 'https://developers.openai.com/codex/mcp',
    steps: [
      { title: '1. Add the MCP server', cmd: '' },
      { title: '2. Sign in', hint: 'Restart Codex and approve Rukmer in the browser.', cmd: 'codex' },
    ],
  },
];

function AgentMark({ id }: { id: AgentId }) {
  if (id === 'claude') {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
        <g stroke="currentColor" strokeWidth="1.35" strokeLinecap="round">
          <path d="M8 1.6v12.8M1.6 8h12.8M3.4 3.4l9.2 9.2M12.6 3.4 3.4 12.6" />
        </g>
      </svg>
    );
  }
  if (id === 'cursor') {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
        <path d="M8 2.1 13.2 5v6L8 13.9 2.8 11V5L8 2.1Z" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
        <path d="M8 2.2V8.1L13.1 11M8 8.1 2.9 11" fill="none" stroke="currentColor" strokeWidth="1.15" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
      <path d="M6.1 4.2 2.8 8l3.3 3.8M9.9 4.2 13.2 8 9.9 11.8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function AgentsMcpPage() {
  const [includeKey, setIncludeKey] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [editor, setEditor] = useState<AgentId>('claude');

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore */
    }
    setCopied(id);
    setTimeout(() => setCopied(null), 1200);
  };

  const mcpUrl = liveMcpUrl();
  const pluginCmd = mcpUrl;
  const cli = 'Cursor Settings → MCP → ' + mcpUrl;
  const agent = AGENTS.find((item) => item.id === editor) || AGENTS[0];
  const steps = agent.steps.map((step) => ({
    ...step,
    cmd: step.cmd || (agent.id === 'cursor' ? mcpUrl : `codex mcp add rukmer --url ${mcpUrl}`),
  }));

  return (
    <div className="max-w-[1100px] mx-auto pb-8">
      <PageHeader
        title="Apps & MCP"
        subtitle={
          <>
            Gmail, the browser extension, and coding agents share this page. Each app saves into the space you pick.{' '}
            <DocLink section="agents">How agents connect ↗</DocLink>
          </>
        }
      />
      <p className="text-[14px] font-medium text-zinc-200 mb-2">Apps</p>
      <GmailAppCard />
      <p className="text-[14px] font-medium text-zinc-200 mb-2">Browser</p>
      <BrowserAppCard />

      <Panel className="mb-6 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
        <div>
          <p className="text-[13.5px] text-zinc-200">Using Claude, ChatGPT, or Grok as a person?</p>
          <p className="text-[12.5px] text-zinc-500">Connect those apps with MCP. Gemini is coming soon. No provider API keys, and they still cannot export old chats.</p>
        </div>
        <Link to="/connectors" className="h-8 px-3 rounded-lg bg-[#2563eb] text-[13px] text-white inline-flex items-center">
          Open Connectors
        </Link>
      </Panel>

      <p className="text-[14px] font-medium text-zinc-200 mb-2">Connected</p>
      <Panel className="mb-8">
        <TableHead cols={['AGENT', 'ACCESS', 'DEVICE', 'CREATED', 'LAST ACTIVE']} />
        <ConnectedAgents />
      </Panel>

      <p className="text-[14px] font-medium text-zinc-200">In your agents</p>
      <p className="text-[13px] text-zinc-500 mb-3">Rukmer as a plugin: your agents and the CLI share this workspace’s memory.</p>

      <Panel className="mb-3 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/[0.06]">
          <p className="text-[13.5px] text-zinc-100">Connect an agent</p>
          <a href={agent.docsHref} target="_blank" rel="noreferrer" className="text-[12.5px] text-zinc-500 hover:text-zinc-300 shrink-0">
            {agent.docs}
          </a>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5 border-b border-white/[0.06]">
          <div>
            <p className="text-[13.5px] text-zinc-100">MCP URL</p>
            <p className="text-[12.5px] text-zinc-500">Paste this in Cursor, Claude Code, or Codex. Or run <span className="text-zinc-300">npx rukmer setup</span> in the project.</p>
          </div>
          <button
            type="button"
            onClick={() => copy('npx', pluginCmd)}
            className="h-8 max-w-full px-3 rounded-lg border border-white/[0.08] bg-[#111113] text-[12.5px] font-mono text-zinc-200 truncate"
          >
            {copied === 'npx' ? 'Copied' : pluginCmd}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 px-4 py-3 border-b border-white/[0.06]">
          {AGENTS.map((item) => {
            const on = editor === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setEditor(item.id)}
                className={`h-9 pl-2.5 pr-3.5 rounded-full border inline-flex items-center gap-2 text-[13.5px] ${
                  on
                    ? 'border-[#2563eb] bg-[#1e4b8c]/55 text-[#dbeafe]'
                    : 'border-white/[0.1] bg-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <AgentMark id={item.id} />
                {item.name}
              </button>
            );
          })}
        </div>
        {steps.map((step) => (
          <div key={step.title} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3.5 border-b border-white/[0.06] last:border-b-0">
            <div className="min-w-0">
              <p className="text-[13.5px] text-zinc-100">{step.title}</p>
              {step.hint ? <p className="text-[12.5px] text-zinc-500">{step.hint}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => copy(step.title, step.cmd)}
              className="h-8 max-w-full sm:max-w-[420px] px-3 rounded-lg border border-white/[0.08] bg-[#111113] text-[12.5px] font-mono text-zinc-200 truncate text-left"
            >
              {copied === step.title ? 'Copied' : step.cmd}
            </button>
          </div>
        ))}
      </Panel>

      <Panel className="mb-3 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/[0.06]">
          <p className="text-[13.5px] text-zinc-100">Connect over MCP</p>
          <span className="text-[12.5px] text-zinc-500">MCP setup</span>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13.5px] text-zinc-100">Add this URL to your MCP client</p>
            <p className="text-[12.5px] text-zinc-500">Signs in through your browser. No API key needed.</p>
          </div>
          <button
            type="button"
            onClick={() => copy('mcp', mcpUrl)}
            className="h-8 max-w-full sm:max-w-[420px] px-3 rounded-lg border border-white/[0.08] bg-[#111113] text-[12px] font-mono text-zinc-200 truncate"
          >
            {copied === 'mcp' ? 'Copied' : mcpUrl}
          </button>
        </div>
      </Panel>

      <Panel className="mb-3 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-white/[0.06]">
          <p className="text-[13.5px] text-zinc-100">Rukmer CLI</p>
          <span className="text-[12.5px] text-zinc-500">CLI</span>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13.5px] text-zinc-100">Cursor</p>
            <p className="text-[12.5px] text-zinc-500">Add the URL under Settings, then MCP. Cursor opens the browser to sign in.</p>
          </div>
          <button
            type="button"
            onClick={() => copy('cli', cli)}
            className="h-8 max-w-full sm:max-w-[420px] px-3 rounded-lg border border-white/[0.08] bg-[#111113] text-[12px] font-mono text-zinc-200 truncate"
          >
            {copied === 'cli' ? 'Copied' : cli}
          </button>
        </div>
      </Panel>

      <p className="text-[14px] font-medium text-zinc-200 mt-6">How data is processed</p>
      <p className="text-[13px] text-zinc-500 mb-3">
        Rukmer stores memory. Gemini, GPT, Claude, and Grok only see a retrieved prompt. They do not keep your graph.
      </p>
      <Panel className="mb-3 p-4 space-y-2 text-[13px] text-zinc-400">
        <p>
          <span className="text-zinc-200">Stored:</span> chunks with embeddings, BM25 index, and durable facts
          (prefers, works_at, lives_in) scoped by containerTag.
        </p>
        <p>
          <span className="text-zinc-200">Not stored as memory:</span> provider account history, model weights, or
          throwaway chat questions.
        </p>
        <p>
          <span className="text-zinc-200">Flow:</span> ingest → extract facts → hybrid retrieve → inject into the
          system prompt → generate with the chosen model → commit new durable facts.
        </p>
        <p className="font-mono text-[12px] text-zinc-500">GET /v4/protocol</p>
      </Panel>

      <p className="text-[14px] font-medium text-zinc-200 mt-6">Memory router</p>
      <p className="text-[13px] text-zinc-500 mb-3">
        For products you build: one OpenAI-style URL. Everyday chat in Claude / ChatGPT / Gemini / Grok should use the MCP connector, not these keys.
      </p>
      <Panel className="mb-3 p-4">
        <pre className="text-[11px] leading-relaxed text-zinc-400 font-mono whitespace-pre-wrap break-all overflow-x-auto">{`# One URL — change model + key
curl https://app.rukmer.com/v1/chat/completions \\
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN" \\
  -H "x-container-tag: u_<your-uid>" \\
  -H "x-rukmer-memory: on" \\
  -H "Content-Type: application/json" \\
  -H "x-gemini-key: $GEMINI_API_KEY" \\
  -d '{"model":"${ROUTER_EXAMPLE.gemini}","messages":[{"role":"user","content":"What do you know about me?"}]}'

# GPT:    x-openai-key + model ${ROUTER_EXAMPLE.openai}
# Claude: x-anthropic-key + model ${ROUTER_EXAMPLE.anthropic}
# Grok:   x-grok-key + model ${ROUTER_EXAMPLE.grok}
# Cursor / OpenAI SDK: baseURL https://app.rukmer.com/v1

GET  /v1/models
GET  /v4/tools
POST /v4/tools/execute  {"name":"searchMemories","arguments":{"query":"...","containerTag":"u_<your-uid>"}}
POST /v4/inject         {"query":"...","containerTag":"u_<your-uid>"}`}</pre>
      </Panel>

      <p className="text-[14px] font-medium text-zinc-200 mt-6">In your product</p>
      <p className="text-[13px] text-zinc-500 mb-3">Rukmer as infrastructure: give your own app memory with the SDK.</p>
      <Panel>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13.5px] text-zinc-200">Build with Rukmer</p>
            <p className="text-[12px] text-zinc-500">Paste the setup prompt into your coding agent.</p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <span className="text-[12px] text-zinc-500 inline-flex items-center gap-2">
              Include an API key <Toggle on={includeKey} onClick={() => setIncludeKey((v) => !v)} />
            </span>
            <PrimaryButton
              onClick={() =>
                copy(
                  'setup',
                  `# Onboard this project to Rukmer Memory\nUse ${mcpUrl}${includeKey ? '\nInclude an API key from /api-keys' : ''}`
                )
              }
            >
              {copied === 'setup' ? 'Copied' : 'Copy setup prompt'}
            </PrimaryButton>
          </div>
        </div>
      </Panel>
    </div>
  );
}
