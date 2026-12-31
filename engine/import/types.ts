export type HistoryProvider = 'chatgpt' | 'claude' | 'grok';

export type NamedFile = {
  name: string;
  text?: string;
  bytes?: Buffer;
};

export type ParsedMessage = {
  role: 'user' | 'assistant' | 'system' | 'tool';
  text: string;
  at?: string;
};

export type ParsedConversation = {
  provider: HistoryProvider;
  id: string;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  messages: ParsedMessage[];
};

export type ParsedMemory = {
  provider: HistoryProvider;
  text: string;
  title?: string;
  projectId?: string;
  at?: string;
  source: 'memory' | 'paste';
};

export type ParseWarning = {
  file?: string;
  message: string;
};

export type ParseResult = {
  provider: HistoryProvider | 'mixed' | 'unknown';
  conversations: ParsedConversation[];
  memories: ParsedMemory[];
  warnings: ParseWarning[];
  files: string[];
};

export type CandidateProvenance = {
  provider: HistoryProvider | 'existing';
  conversationId?: string;
  conversationTitle?: string;
  at?: string;
  kind: 'chat' | 'memory' | 'existing';
};

export type ImportCandidate = {
  id: string;
  text: string;
  selected: boolean;
  destination: 'personal' | 'organization';
  provenance: CandidateProvenance;
};

export type RiskSeverity = 'critical' | 'high' | 'medium' | 'low';

export type RiskFinding = {
  id: string;
  severity: RiskSeverity;
  category: string;
  summary: string;
  masked: string;
  provider: string;
  conversationTitle?: string;
  conversationId?: string;
  at?: string;
  nextStep: string;
};

export type ProviderRiskBreakdown = {
  provider: string;
  findings: number;
  contradictions: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
};

export type RiskReport = {
  generatedAt: string;
  counts: Record<RiskSeverity, number> & { total: number };
  findings: RiskFinding[];
  contradictions: RiskFinding[];
  byProvider?: ProviderRiskBreakdown[];
};

export type HistorySessionRec = {
  id: string;
  uid: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  provider: ParseResult['provider'];
  files: string[];
  warnings: ParseWarning[];
  conversations: number;
  memories: number;
  candidates: ImportCandidate[];
  report: RiskReport;
};

export type HistoryRiskReportRec = {
  id: string;
  uid: string;
  updatedAt: string;
  report: RiskReport;
};

export const MAX_HISTORY_BYTES = 1024 * 1024 * 1024;
export const MAX_EXTRACTED_ENTRY_BYTES = 400 * 1024 * 1024;
export const MAX_CANDIDATES = 400;
