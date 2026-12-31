import { redactText } from '../governance.js';
import { heuristicExtract } from '../llm.js';
import { uid } from '../core.js';
import type {
  CandidateProvenance,
  HistoryProvider,
  ParsedConversation,
  ParsedMemory,
  ProviderRiskBreakdown,
  RiskFinding,
  RiskReport,
  RiskSeverity,
} from './types.js';

export type ScanSource = {
  text: string;
  provider: HistoryProvider | 'existing' | string;
  conversationId?: string;
  conversationTitle?: string;
  at?: string;
};

function luhn(num: string) {
  let sum = 0;
  let alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let n = num.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function maskSecret(value: string) {
  const raw = String(value || '').replace(/\s+/g, ' ').trim();
  if (!raw) return '••••';
  if (raw.length <= 4) return '••••';
  return `${raw.slice(0, 2)}••••${raw.slice(-2)}`;
}

type Hit = { category: string; severity: RiskSeverity; value: string; nextStep: string };

const SECRET_RULES: { category: string; severity: RiskSeverity; pattern: RegExp; nextStep: string }[] = [
  { category: 'api_key', severity: 'critical', pattern: /\b(?:sk-[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z\-_]{20,})\b/g, nextStep: 'Rotate this key and delete the chat or memory that contains it.' },
  { category: 'private_key', severity: 'critical', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{20,2000}?-----END [A-Z ]*PRIVATE KEY-----/g, nextStep: 'Rotate this private key and delete every copy from the AI history.' },
  { category: 'password', severity: 'critical', pattern: /\b(?:password|passwd|pwd|passcode)\s*(?:[:=]|is)\s*\S+/gi, nextStep: 'Change this password and delete the message from the AI.' },
  { category: 'token', severity: 'critical', pattern: /\b(?:api[_-]?key|secret|token|bearer)\s*(?:[:=]|is)\s*\S+/gi, nextStep: 'Rotate this token and delete the message from the AI.' },
  { category: 'ssn', severity: 'critical', pattern: /\b\d{3}-\d{2}-\d{4}\b/g, nextStep: 'Delete this government ID from the AI and watch for misuse.' },
  { category: 'ssn', severity: 'critical', pattern: /\b(?:ssn|social security(?: number)?)\s*[:=]?\s*\d{3}-?\d{2}-?\d{4}\b/gi, nextStep: 'Delete this government ID from the AI and watch for misuse.' },
  { category: 'passport', severity: 'high', pattern: /\bpassport(?:\s+number)?\s*[:=]?\s*[A-Z0-9]{6,12}\b/gi, nextStep: 'Delete this passport number from the AI.' },
  { category: 'health', severity: 'high', pattern: /\b(?:diagnosed with [^.\n]{0,80}|hiv positive|prescription for [^.\n]{0,40}|medical record|blood type\s*[:=]?\s*(?:A|B|AB|O)[+-]?)/gi, nextStep: 'Delete this health information from the AI.' },
  { category: 'bank_account', severity: 'high', pattern: /\b(?:account(?: number)?|iban|routing(?: number)?)\s*[:=]?\s*[A-Z0-9]{8,34}\b/gi, nextStep: 'Delete this financial account number from the AI and contact the bank if it was exposed.' },
  { category: 'confidential', severity: 'medium', pattern: /\b(?:confidential|internal only|do not share|nda|client secret|company[- ]confidential)\b[^.\n]{0,80}/gi, nextStep: 'Delete this confidential note from the AI, or keep a redacted copy in Organization memory only if your team needs it.' },
];

function cardHits(text: string): Hit[] {
  const hits: Hit[] = [];
  const pattern = /\b(?:\d[ -]?){13,19}\b/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) {
      hits.push({
        category: 'card',
        severity: 'critical',
        value: match[0],
        nextStep: 'Delete this card number from the AI and ask the issuer to watch the account.',
      });
    }
  }
  return hits;
}

export function detectSecrets(text: string): Hit[] {
  const hits: Hit[] = [];
  const source = String(text || '');
  for (const rule of SECRET_RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(source))) {
      hits.push({ category: rule.category, severity: rule.severity, value: match[0], nextStep: rule.nextStep });
    }
  }
  hits.push(...cardHits(source));
  return hits;
}

function secretNeedles(text: string) {
  const needles = new Set<string>();
  for (const hit of detectSecrets(text)) {
    const value = String(hit.value || '').trim();
    if (value) needles.add(value);
    const tail = value.split(/[:=\s]+/).filter(Boolean).pop();
    if (tail && tail.length >= 4 && tail !== value) needles.add(tail.replace(/[.,;:!?]+$/g, ''));
    const digits = value.replace(/\D/g, '');
    if (digits.length >= 13) needles.add(digits);
  }
  return [...needles].filter((row) => row.length >= 4).sort((a, b) => b.length - a.length);
}

export function collectSecretNeedles(texts: string[]) {
  const needles = new Set<string>();
  for (const text of texts) {
    for (const needle of secretNeedles(text)) needles.add(needle);
  }
  return [...needles].sort((a, b) => b.length - a.length);
}

export function redactKnownSecrets(text: string, needles: string[]) {
  let next = String(text || '');
  for (const needle of needles) {
    if (!needle || needle.length < 4) continue;
    if (next.includes(needle)) next = next.split(needle).join('[REDACTED]');
  }
  return next;
}

export function redactForStore(tenantId: string, text: string, needles: string[] = []) {
  const governed = redactText(tenantId, text);
  let next = governed.text;
  for (const hit of detectSecrets(next)) {
    next = next.split(hit.value).join(`[REDACTED:${hit.category}]`);
  }
  next = redactKnownSecrets(next, needles.length ? needles : secretNeedles(text));
  for (const hit of detectSecrets(text)) {
    next = next.split(hit.value).join(`[REDACTED:${hit.category}]`);
  }
  return { text: next, redacted: [...new Set([...governed.redacted, ...detectSecrets(text).map((hit) => hit.category)])] };
}

function providerDeleteStep(provider: string, fallback: string) {
  if (provider === 'chatgpt') return 'Delete this memory in ChatGPT (Settings → Personalization → Memory) and remove the chat if the same text is there.';
  if (provider === 'claude') return 'Delete this memory in Claude and remove the chat if the same text is there.';
  if (provider === 'grok') return 'Delete this conversation in Grok and rotate anything secret it contains.';
  return fallback;
}

export function findingsFromSources(sources: ScanSource[]): RiskFinding[] {
  const findings: RiskFinding[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    for (const hit of detectSecrets(source.text)) {
      const masked = maskSecret(hit.value);
      const key = `${source.provider}|${hit.category}|${masked}|${source.conversationId || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({
        id: uid('risk'),
        severity: hit.severity,
        category: hit.category,
        summary: `${labelFor(hit.category)} shared with ${providerLabel(source.provider)}`,
        masked,
        provider: String(source.provider),
        conversationTitle: source.conversationTitle,
        conversationId: source.conversationId,
        at: source.at,
        nextStep: hit.category === 'confidential' ? hit.nextStep : `${hit.nextStep} ${providerDeleteStep(String(source.provider), '')}`.trim(),
      });
    }
  }
  return findings;
}

function labelFor(category: string) {
  const labels: Record<string, string> = {
    api_key: 'An API key',
    private_key: 'A private key',
    password: 'A password',
    token: 'A token',
    ssn: 'A government ID number',
    passport: 'A passport number',
    health: 'Health information',
    bank_account: 'A financial account number',
    card: 'A payment card number',
    confidential: 'Client or company-confidential information',
  };
  return labels[category] || 'Sensitive information';
}

function providerLabel(provider: string) {
  if (provider === 'chatgpt') return 'ChatGPT';
  if (provider === 'claude') return 'Claude';
  if (provider === 'grok') return 'Grok';
  if (provider === 'existing') return 'Heed';
  return provider;
}

type FactRow = { subject: string; predicate: string; object: string; at?: string; provider: string; title?: string; id?: string };

function factsFromText(text: string, provider: string, title?: string, id?: string, at?: string): FactRow[] {
  const graph = heuristicExtract(text);
  return (graph.triples || []).map((triple) => ({
    subject: String(triple.subject || 'User'),
    predicate: String(triple.predicate || ''),
    object: String(triple.object || ''),
    at,
    provider,
    title,
    id,
  }));
}

export function findContradictions(sources: ScanSource[]): RiskFinding[] {
  const facts = sources.flatMap((source) => factsFromText(source.text, String(source.provider), source.conversationTitle, source.conversationId, source.at));
  const groups = new Map<string, FactRow[]>();
  for (const fact of facts) {
    if (!fact.predicate || !fact.object) continue;
    const key = `${fact.subject.toLowerCase()}::${fact.predicate.toLowerCase()}`;
    const list = groups.get(key) || [];
    list.push(fact);
    groups.set(key, list);
  }
  const findings: RiskFinding[] = [];
  for (const rows of groups.values()) {
    const values = [...new Set(rows.map((row) => row.object.trim().toLowerCase()))];
    if (values.length < 2) continue;
    const ordered = [...rows].sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    const older = ordered[0];
    const newer = ordered[ordered.length - 1];
    findings.push({
      id: uid('risk'),
      severity: 'medium',
      category: 'contradiction',
      summary: `Conflicting ${older.predicate.replace(/_/g, ' ')} memories: "${older.object}" vs "${newer.object}"`,
      masked: `${older.object} → ${newer.object}`,
      provider: newer.provider,
      conversationTitle: newer.title,
      conversationId: newer.id,
      at: newer.at,
      nextStep: `Confirm the current value, then delete the stale memory in ${providerLabel(older.provider)} so the older one is not still acted on.`,
    });
  }
  return findings;
}

function sanitizeField(tenantId: string, value: string | undefined, needles: string[]) {
  if (value == null) return value;
  return redactForStore(tenantId, String(value), needles).text;
}

export function sanitizeFinding(tenantId: string, finding: RiskFinding, needles: string[]): RiskFinding {
  return {
    ...finding,
    summary: sanitizeField(tenantId, finding.summary, needles) || '',
    masked: sanitizeField(tenantId, finding.masked, needles) || '••••',
    provider: sanitizeField(tenantId, finding.provider, needles) || finding.provider,
    conversationTitle: finding.conversationTitle ? sanitizeField(tenantId, finding.conversationTitle, needles) : finding.conversationTitle,
    conversationId: finding.conversationId ? sanitizeField(tenantId, finding.conversationId, needles) : finding.conversationId,
    nextStep: sanitizeField(tenantId, finding.nextStep, needles) || '',
  };
}

function providerBreakdown(findings: RiskFinding[], contradictions: RiskFinding[]): ProviderRiskBreakdown[] {
  const map = new Map<string, ProviderRiskBreakdown>();
  const bump = (provider: string, row: RiskFinding, kind: 'findings' | 'contradictions') => {
    const key = provider || 'unknown';
    const current = map.get(key) || { provider: key, findings: 0, contradictions: 0, critical: 0, high: 0, medium: 0, low: 0 };
    current[kind] += 1;
    current[row.severity] += 1;
    map.set(key, current);
  };
  for (const row of findings) bump(String(row.provider), row, 'findings');
  for (const row of contradictions) bump(String(row.provider), row, 'contradictions');
  return [...map.values()].sort((a, b) => a.provider.localeCompare(b.provider));
}

export function sanitizeRiskReport(tenantId: string, report: RiskReport, needles: string[] = []): RiskReport {
  const findings = (report.findings || []).map((row) => sanitizeFinding(tenantId, row, needles));
  const contradictions = (report.contradictions || []).map((row) => sanitizeFinding(tenantId, row, needles));
  const all = [...findings, ...contradictions];
  const counts = { critical: 0, high: 0, medium: 0, low: 0, total: all.length };
  for (const row of all) counts[row.severity] += 1;
  return {
    generatedAt: report.generatedAt,
    counts,
    findings,
    contradictions,
    byProvider: providerBreakdown(findings, contradictions),
  };
}

export function reportContainsRawSecrets(report: unknown, needles: string[]) {
  const blob = JSON.stringify(report || {});
  return needles.some((needle) => needle && blob.includes(needle));
}

export function buildRiskReport(sources: ScanSource[], tenantId = ''): RiskReport {
  const needles = collectSecretNeedles(sources.flatMap((source) => [source.text, source.conversationTitle || '']));
  const findings = findingsFromSources(sources);
  const contradictions = findContradictions(sources);
  const all = [...findings, ...contradictions];
  const counts = { critical: 0, high: 0, medium: 0, low: 0, total: all.length };
  for (const row of all) counts[row.severity] += 1;
  return sanitizeRiskReport(tenantId, { generatedAt: new Date().toISOString(), counts, findings, contradictions }, needles);
}

export function sourcesFromParsed(conversations: ParsedConversation[], memories: ParsedMemory[]): ScanSource[] {
  const sources: ScanSource[] = [];
  for (const conv of conversations) {
    for (const message of conv.messages) {
      if (message.role !== 'user') continue;
      sources.push({
        text: message.text,
        provider: conv.provider,
        conversationId: conv.id,
        conversationTitle: conv.title,
        at: message.at || conv.updatedAt || conv.createdAt,
      });
    }
  }
  for (const memory of memories) {
    sources.push({
      text: memory.text,
      provider: memory.provider,
      conversationTitle: memory.title,
      at: memory.at,
    });
  }
  return sources;
}

export function provenanceOf(source: ScanSource): CandidateProvenance {
  return {
    provider: (source.provider as CandidateProvenance['provider']) || 'existing',
    conversationId: source.conversationId,
    conversationTitle: source.conversationTitle,
    at: source.at,
    kind: source.conversationId ? 'chat' : source.provider === 'existing' ? 'existing' : 'memory',
  };
}
