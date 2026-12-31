import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { engine } from '../services/engineClient';

function appName(redirect: string, clientId: string) {
  const host = (() => {
    try {
      return new URL(redirect).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (host === 'chatgpt.com' || host.endsWith('.chatgpt.com') || host.endsWith('.openai.com')) return 'ChatGPT';
  if (host === 'claude.ai' || host === 'claude.com' || host.endsWith('.anthropic.com')) return 'Claude';
  if (host === 'grok.com' || host.endsWith('.grok.com') || host === 'x.ai' || host.endsWith('.x.ai')) return 'Grok';
  if (host.includes('chromiumapp.org')) return 'the Rukmer browser extension';
  if (clientId.includes('chatgpt.com')) return 'ChatGPT';
  if (clientId.includes('claude.ai')) return 'Claude';
  if (clientId.includes('grok.com')) return 'Grok';
  return 'this app';
}

function spaceLabel(tag: string, teams: { id: string; name: string }[]) {
  if (tag.startsWith('u_')) return 'Personal';
  if (tag.startsWith('tm_')) return teams.find((team) => team.id === tag.slice(3))?.name || 'Team';
  return tag;
}

export default function OAuthConsentPage() {
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readOnly, setReadOnly] = useState((params.get('scope') || '').split(/[+\s]+/).includes('memory:read'));
  const [tags, setTags] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string; orgId?: string }[]>([]);
  const [teamId, setTeamId] = useState('');
  const redirect = params.get('redirect_uri') || '';
  const clientId = params.get('client_id') || '';
  const client = appName(redirect, clientId);
  const missingPkce = !params.get('code_challenge') || (params.get('code_challenge_method') || 'S256').toUpperCase() !== 'S256';
  const missingRedirect = !redirect;

  useEffect(() => {
    engine.tags().then((out) => setTags((out.tags || []).map((row: { tag: string }) => row.tag))).catch(() => setTags([]));
    engine.teams().then((out) => {
      const rows = out.teams || [];
      setTeams(rows);
      if (rows.length === 1) setTeamId(rows[0].id);
    }).catch(() => setTeams([]));
  }, []);

  const setupError = useMemo(() => {
    if (missingRedirect) return 'This connection is missing a return address. Close this window and start again from ChatGPT, Claude, or Grok.';
    if (missingPkce) return 'This connection is missing a secure sign-in check. Close this window and start again from the app.';
    return '';
  }, [missingPkce, missingRedirect]);

  const allow = async () => {
    setBusy(true);
    setError('');
    try {
      const out = await engine.oauthCode({
        client_id: clientId,
        redirect_uri: redirect,
        state: params.get('state'),
        code_challenge: params.get('code_challenge'),
        code_challenge_method: params.get('code_challenge_method') || 'S256',
        resource: params.get('resource'),
        browser: params.get('browser'),
        connector: params.get('connector') || params.get('client'),
        readOnly,
        containerTags: picked,
        teamId,
        orgId: teams.find((team) => team.id === teamId)?.orgId || '',
        scope: readOnly ? 'memory:read' : params.get('scope') || 'memory',
      });
      if (out.redirect) {
        window.location.assign(out.redirect);
        return;
      }
      throw new Error('Rukmer could not finish the connection. Try again.');
    } catch (e: any) {
      setError(e.message || 'Could not connect. Sign in to Rukmer and try Allow again.');
      setBusy(false);
    }
  };

  const deny = async () => {
    setBusy(true);
    setError('');
    try {
      const out = await engine.oauthDeny({
        redirect_uri: redirect,
        state: params.get('state'),
      });
      if (out.redirect) {
        window.location.assign(out.redirect);
        return;
      }
      throw new Error('Could not return to the app.');
    } catch (e: any) {
      setError(e.message || 'Connection cancelled.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0a0a0b] text-zinc-200 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#141416] p-5 sm:p-6">
        <p className="text-[11px] tracking-[0.14em] text-zinc-500 mb-2">RUKMER MEMORY</p>
        <h1 className="text-[22px] font-semibold text-white mb-2">Allow {client} to use your memory?</h1>
        <p className="text-[13px] text-zinc-400 leading-relaxed mb-4">
          {redirect.includes('chromiumapp.org')
            ? 'The Rukmer browser extension wants to save pages you choose and search your private memory.'
            : `${client} wants to search and save facts in your Rukmer space. Allow once. After that, ${client} can use this memory in new chats. It cannot import old conversations from other apps. You can upload an export yourself on Import.`}
        </p>
        <p className="text-[13px] text-zinc-200 mb-2">Connecting {client}</p>
        {setupError ? <p className="text-[13px] text-red-400 mb-3">{setupError}</p> : null}
        <label className="block text-[12px] text-zinc-400 mb-3">
          Default space
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="mt-1 w-full h-9 px-2 rounded-lg bg-[#0c0c0e] border border-white/[0.08] text-zinc-200">
            <option value="">Personal</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        </label>
        <p className="text-[12px] text-zinc-400 mb-1">{readOnly ? 'Read only' : 'Read and write'}</p>
        <label className="flex items-center gap-2 text-[13px] text-zinc-300 mb-3">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
          Read only
        </label>
        {tags.length > 0 ? (
          <div className="mb-3 max-h-28 overflow-auto text-[12px] text-zinc-400">
            <p className="mb-1">Limit this connection to selected spaces. Leave all unchecked to use every space you can access.</p>
            {tags.map((tag) => (
              <label key={tag} className="flex items-center gap-2 py-0.5">
                <input type="checkbox" checked={picked.includes(tag)} onChange={() => setPicked((cur) => cur.includes(tag) ? cur.filter((item) => item !== tag) : [...cur, tag])} />
                {spaceLabel(tag, teams)}
              </label>
            ))}
          </div>
        ) : null}
        {redirect && <p className="text-[11px] text-zinc-500 break-all mb-4">You will return to {(() => { try { return new URL(redirect).hostname; } catch { return 'the app'; } })()} after you choose.</p>}
        {error && <p className="text-[13px] text-red-400 mb-3">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || !!setupError}
            onClick={allow}
            className="h-10 px-4 rounded-lg bg-[#2563eb] text-[13px] text-white disabled:opacity-50"
          >
            {busy ? 'Connecting…' : 'Allow'}
          </button>
          <button type="button" disabled={busy || missingRedirect} onClick={() => void deny()} className="h-10 px-4 text-[13px] text-zinc-400 disabled:opacity-50">
            Deny
          </button>
        </div>
      </div>
    </div>
  );
}
