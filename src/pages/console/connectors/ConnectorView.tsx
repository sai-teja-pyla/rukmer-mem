import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Eye, EyeOff, RefreshCw, Settings } from 'lucide-react';
import { ConnectorIcon } from './icons';
import {
  countStatuses,
  maskSecret,
  statusLabel,
  type ConnectorDef,
  type ConnectorStatus,
} from './model';
import './connectors.css';

export type CardState = {
  def: ConnectorDef;
  status: ConnectorStatus;
  enabled: boolean;
  meta: string;
  note?: string;
  noteError?: boolean;
  busy?: boolean;
  secret?: string;
  extraSecret?: { label: string; value: string };
};

function StatusPill({ status }: { status: ConnectorStatus }) {
  return (
    <span className={`mcp-pill ${status}`}>
      <i />
      {statusLabel(status)}
    </span>
  );
}

function SecretField({
  value,
  copied,
  onCopy,
}: {
  value: string;
  copied: boolean;
  onCopy: () => void;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="mcp-secret">
      <code title={shown ? value : undefined}>{shown ? value : maskSecret(value)}</code>
      <button type="button" className="mcp-icon-btn" aria-label={shown ? 'Hide value' : 'Show value'} onClick={() => setShown((v) => !v)}>
        {shown ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
      <button type="button" className="mcp-icon-btn" aria-label={copied ? 'Copied' : 'Copy'} onClick={onCopy}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}

export function StatusSummary({ statuses }: { statuses: ConnectorStatus[] }) {
  const counts = countStatuses(statuses);
  const total = Math.max(1, counts.connected + counts.error + counts.disconnected);
  return (
    <div className="mcp-status-card" aria-label="Connection summary">
      <div className="mcp-status-counts">
        <span style={{ color: '#2f9e57' }}>
          <i style={{ background: '#2f9e57' }} />
          {counts.connected} Connected
        </span>
        <span style={{ color: '#d64545' }}>
          <i style={{ background: '#d64545' }} />
          {counts.error} Error
        </span>
        <span style={{ color: '#c4843a' }}>
          <i style={{ background: '#e0a15a' }} />
          {counts.disconnected} Not Connected
        </span>
      </div>
      <div className="mcp-status-bar" aria-hidden>
        <b style={{ width: `${(counts.connected / total) * 100}%`, background: '#34c36a' }} />
        <b style={{ width: `${(counts.error / total) * 100}%`, background: '#e35d5d' }} />
        <b style={{ width: `${(counts.disconnected / total) * 100}%`, background: '#e0a15a' }} />
      </div>
    </div>
  );
}

export function ConnectorCard({
  card,
  copied,
  onToggle,
  onManage,
  onTest,
  onCopy,
}: {
  card: CardState;
  copied: string | null;
  onToggle: () => void;
  onManage: () => void;
  onTest: () => void;
  onCopy: (id: string, value: string) => void;
}) {
  const soon = card.status === 'comingSoon' || !!card.def.comingSoon;
  return (
    <article className={`mcp-card${soon ? ' is-soon' : ''}`}>
      <div className="mcp-card-top">
        <div className="mcp-card-id">
          <div className="mcp-icon">
            <ConnectorIcon id={card.def.id} />
          </div>
          <div className="min-w-0">
            <h2>{card.def.name}</h2>
            {card.def.href && !soon ? (
              <a className="mcp-card-sub" href={card.def.href} target="_blank" rel="noreferrer">
                <span>{card.def.subtitle}</span>
                <ExternalLink size={11} />
              </a>
            ) : (
              <p className="mcp-card-sub">
                <span>{card.def.subtitle}</span>
              </p>
            )}
          </div>
        </div>
        {soon ? <span className="mcp-soon-badge">v2 Roadmap</span> : <StatusPill status={card.status} />}
      </div>
      <div className="mcp-card-main">
        <p className="mcp-card-copy">{card.def.description}</p>
        {card.meta ? <p className="mcp-card-meta">{card.meta}</p> : null}
        {card.secret ? (
          <SecretField value={card.secret} copied={copied === `${card.def.id}-secret`} onCopy={() => onCopy(`${card.def.id}-secret`, card.secret || '')} />
        ) : null}
        {card.extraSecret ? (
          <SecretField
            value={card.extraSecret.value}
            copied={copied === `${card.def.id}-extra`}
            onCopy={() => onCopy(`${card.def.id}-extra`, card.extraSecret?.value || '')}
          />
        ) : null}
        {card.note ? <p className={`mcp-note${card.noteError ? ' error' : ''}`}>{card.note}</p> : null}
      </div>
      {!soon ? (
        <>
          <hr className="mcp-card-rule" />
          <div className="mcp-card-foot">
            <button
              type="button"
              className="mcp-toggle"
              role="switch"
              aria-checked={card.enabled}
              aria-label={`${card.enabled ? 'Disconnect' : 'Connect'} ${card.def.name}`}
              disabled={card.busy}
              onClick={onToggle}
            >
              <span />
            </button>
            <div className="mcp-card-actions">
              <button type="button" className="mcp-btn" onClick={onManage} disabled={card.busy}>
                <Settings size={14} />
                Manage Access
              </button>
              <button type="button" className="mcp-btn" onClick={onTest} disabled={card.busy}>
                <RefreshCw size={14} />
                {card.busy ? 'Testing…' : 'Test Connection'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <hr className="mcp-card-rule" />
          <div className="mcp-card-foot">
            <button type="button" className="mcp-toggle" role="switch" aria-checked={false} disabled aria-label={`${card.def.name} coming soon`}>
              <span />
            </button>
          </div>
        </>
      )}
    </article>
  );
}

export function ConnectorGrid({
  cards,
  copied,
  onToggle,
  onManage,
  onTest,
  onCopy,
}: {
  cards: CardState[];
  copied: string | null;
  onToggle: (id: string) => void;
  onManage: (id: string) => void;
  onTest: (id: string) => void;
  onCopy: (id: string, value: string) => void;
}) {
  return (
    <div className="mcp-card-grid">
      {cards.map((card) => (
        <ConnectorCard
          key={card.def.id}
          card={card}
          copied={copied}
          onToggle={() => onToggle(card.def.id)}
          onManage={() => onManage(card.def.id)}
          onTest={() => onTest(card.def.id)}
          onCopy={onCopy}
        />
      ))}
    </div>
  );
}

export function ConnectorsChrome({
  title,
  subtitle,
  summary,
  toolbar,
  children,
}: {
  title: string;
  subtitle: React.ReactNode;
  summary: React.ReactNode;
  toolbar?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mcp-connectors min-h-full">
      <div className="mcp-connectors-shell">
        <div className="mcp-connectors-header">
          <div>
            <h1>{title}</h1>
            <p>{subtitle}</p>
          </div>
          {summary}
        </div>
        {toolbar}
        {children}
      </div>
    </div>
  );
}
