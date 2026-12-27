import React, { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { EmptyState } from '../../components/console/ui';
import { engine } from '../../services/engineClient';
import { spaceLabel, type SpaceRef } from '../../services/spaceLabel';
import './connectors/connectors.css';

export type ConnectedAgentRow = {
  id: string;
  name?: string;
  connector?: string;
  group?: string;
  createdAt?: string;
  lastUsed?: string;
  readOnly?: boolean;
  containerTags?: string[];
};

const GROUPS: [string, string][] = [
  ['coding', 'Coding agents'],
  ['personal', 'Personal agents'],
  ['chat', 'Chat apps'],
];

function formatDay(value?: string) {
  if (!value) return '—';
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return '—';
  return at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function deviceLabel(connector?: string) {
  const raw = String(connector || 'agent');
  if (raw === 'claude-code') return 'Claude Code';
  if (raw === 'chatgpt') return 'ChatGPT';
  return raw.replace(/(^|[-_])(\w)/g, (_, sep, ch) => `${sep ? ' ' : ''}${ch.toUpperCase()}`);
}

export function ConnectedAgentsView({
  rows,
  tags,
  teams,
  homeTag,
  onPatch,
  onDisconnect,
}: {
  rows: ConnectedAgentRow[] | null;
  tags: string[];
  teams: SpaceRef[];
  homeTag?: string;
  onPatch: (id: string, body: { readOnly?: boolean; containerTags?: string[] }) => void;
  onDisconnect: (id: string) => void;
}) {
  if (!rows) return <p className="mcp-connected-empty">Loading agents…</p>;
  if (!rows.length) {
    return (
      <EmptyState
        icon={<Bot size={18} />}
        title="No agents connected yet"
        body="Agents appear here with their key, device, and access."
      />
    );
  }

  return (
    <div className="mcp-connected">
      {GROUPS.map(([group, label]) => {
        const items = rows.filter((row) => (row.group || 'personal') === group);
        if (!items.length) return null;
        return (
          <section key={group} className="mcp-connected-group">
            <p className="mcp-section-label">{label}</p>
            <div className="mcp-connected-grid">
              {items.map((row) => {
                const spaces = row.containerTags || [];
                const selected = spaces.length === 1 ? spaces[0] : '';
                return (
                  <article key={row.id} className="mcp-card mcp-agent-card">
                    <div className="mcp-card-top">
                      <div className="mcp-card-id">
                        <div>
                          <h2>{row.name || deviceLabel(row.connector)}</h2>
                          <p className="mcp-card-sub">
                            <span>{deviceLabel(row.connector)}</span>
                          </p>
                        </div>
                      </div>
                      <span className="mcp-device-badge">{row.connector || 'agent'}</span>
                    </div>
                    <div className="mcp-chip-row">
                      <span className={`mcp-chip${row.readOnly ? ' is-warn' : ' is-ok'}`}>{row.readOnly ? 'Read-only' : 'Full access'}</span>
                      {spaces.length ? (
                        spaces.map((tag) => (
                          <span key={tag} className="mcp-chip" title={tag}>
                            {spaceLabel(tag, { homeTag, teams }).label}
                          </span>
                        ))
                      ) : (
                        <span className="mcp-chip">All spaces</span>
                      )}
                    </div>
                    <p className="mcp-card-meta">
                      Created {formatDay(row.createdAt)} · Last used {formatDay(row.lastUsed)}
                    </p>
                    <hr className="mcp-card-rule" />
                    <div className="mcp-agent-controls">
                      <label className="mcp-switch-row">
                        <button
                          type="button"
                          className="mcp-toggle"
                          role="switch"
                          aria-checked={!!row.readOnly}
                          aria-label={`Read only for ${row.name || row.connector || 'agent'}`}
                          onClick={() => onPatch(row.id, { readOnly: !row.readOnly })}
                        >
                          <span />
                        </button>
                        Read only
                      </label>
                      <button type="button" className="mcp-btn" onClick={() => onPatch(row.id, { containerTags: [] })}>
                        All tags I can access
                      </button>
                      <button type="button" className="mcp-btn mcp-btn-danger" onClick={() => onDisconnect(row.id)}>
                        Disconnect
                      </button>
                    </div>
                    <label className="mcp-space-label">
                      Default space
                      <select
                        className="mcp-field mcp-space-select"
                        value={selected}
                        onChange={(event) => onPatch(row.id, { containerTags: event.target.value ? [event.target.value] : [] })}
                      >
                        <option value="">All spaces I can access</option>
                        {tags.map((tag) => (
                          <option key={tag} value={tag}>
                            {spaceLabel(tag, { homeTag, teams }).label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export default function ConnectedAgents({ homeTag }: { homeTag?: string }) {
  const [rows, setRows] = useState<ConnectedAgentRow[] | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [teams, setTeams] = useState<SpaceRef[]>([]);

  const load = () =>
    engine
      .agents()
      .then((out) => setRows(out.agents || []))
      .catch(() => setRows([]));

  useEffect(() => {
    load();
    engine
      .tags()
      .then((out) => setTags((out.tags || []).map((row: { tag: string }) => row.tag)))
      .catch(() => setTags([]));
    engine
      .teams()
      .then((out) =>
        setTeams(
          (out.teams || []).map((team: { id?: string; name?: string; tag?: string }) => ({
            id: team.id,
            name: team.name,
            tag: team.tag || (team.id ? `tm_${team.id}` : undefined),
          }))
        )
      )
      .catch(() => setTeams([]));
  }, []);

  return (
    <ConnectedAgentsView
      rows={rows}
      tags={tags}
      teams={teams}
      homeTag={homeTag}
      onPatch={(id, body) => {
        void engine.patchAgent(id, body).then(load);
      }}
      onDisconnect={(id) => {
        void engine.revokeKey(id).then(load);
      }}
    />
  );
}
