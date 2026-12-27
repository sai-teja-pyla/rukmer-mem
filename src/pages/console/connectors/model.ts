export type ConnectorStatus = 'connected' | 'error' | 'disconnected' | 'comingSoon';

export type ConnectorKind = 'mcp' | 'workspace' | 'import';

export type ConnectorId =
  | 'claude'
  | 'chatgpt'
  | 'grok'
  | 'cursor'
  | 'claude-code'
  | 'codex'
  | 'gmail'
  | 'browser'
  | 'notion'
  | 'github'
  | 's3'
  | 'crawler'
  | 'gemini'
  | 'gdrive'
  | 'slack'
  | 'outlook'
  | 'teams'
  | 'onedrive';

export type ConnectorDef = {
  id: ConnectorId;
  name: string;
  subtitle: string;
  href?: string;
  description: string;
  kind: ConnectorKind;
  comingSoon?: boolean;
  open?: string;
  steps: string[];
  agentKeys: string[];
  importProvider?: 'github' | 'notion' | 's3' | 'web';
};

export type AgentRow = {
  id: string;
  name?: string;
  connector?: string;
  lastUsed?: string;
  createdAt?: string;
  readOnly?: boolean;
  containerTags?: string[];
};

export const MCP_CONNECTORS: ConnectorDef[] = [
  {
    id: 'claude',
    name: 'Claude',
    subtitle: 'claude.ai Connectors',
    href: 'https://claude.ai/settings/connectors',
    open: 'https://claude.ai/settings/connectors',
    description: 'Paste the MCP URL in Claude, then Allow Rukmer in the browser. No Claude API key.',
    kind: 'mcp',
    agentKeys: ['claude'],
    steps: [
      'Open Claude → Settings → Connectors → Add custom connector.',
      'Paste the Rukmer MCP URL. Claude starts Rukmer OAuth in the browser.',
      'Sign in to Rukmer and click Allow. Do not paste an API key into the URL.',
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    subtitle: 'chatgpt.com Connectors',
    href: 'https://chatgpt.com/#settings/Connectors',
    open: 'https://chatgpt.com/#settings/Connectors',
    description: 'Add a custom connector with the MCP URL. ChatGPT signs in to Rukmer once.',
    kind: 'mcp',
    agentKeys: ['chatgpt'],
    steps: [
      'In ChatGPT, open Settings → Connectors (Developer mode if you do not see it).',
      'Create a connector and paste the Rukmer MCP URL. ChatGPT starts Rukmer login.',
      'If that screen is missing, create a Custom GPT Action with the OpenAPI file and a Rukmer API key.',
    ],
  },
  {
    id: 'grok',
    name: 'Grok',
    subtitle: 'grok.com Connectors',
    href: 'https://grok.com/connectors',
    open: 'https://grok.com/connectors',
    description: 'Add a custom MCP server in Grok, paste the URL, and Allow Rukmer.',
    kind: 'mcp',
    agentKeys: ['grok'],
    steps: [
      'Open grok.com → Connectors and add a custom MCP server.',
      'Paste the Rukmer MCP URL, sign in, and click Allow.',
      'Grok then calls Rukmer tools in new chats. Past grok.com threads stay on X.',
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    subtitle: 'Cursor MCP settings',
    href: 'https://cursor.com/docs/context/mcp',
    open: 'https://cursor.com/docs/context/mcp',
    description: 'Paste the MCP URL in Cursor Settings. Cursor opens the browser so you can Allow Rukmer.',
    kind: 'mcp',
    agentKeys: ['cursor', 'cli'],
    steps: [
      'Open Cursor Settings → MCP and add a new server.',
      'Paste the Rukmer MCP URL. Cursor opens your browser.',
      'Sign in to Rukmer and click Allow. An API key is only a fallback.',
    ],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    subtitle: 'Claude Code plugins',
    href: 'https://code.claude.com/docs/en/plugins',
    open: 'https://code.claude.com/docs/en/plugins',
    description: 'Install the Rukmer plugin, restart, and approve the browser sign-in.',
    kind: 'mcp',
    agentKeys: ['claude-code'],
    steps: [
      'Run /plugin marketplace add rukmer/rukmer-memory.',
      'Run /plugin install rukmer, then restart Claude Code.',
      'Approve Rukmer in the browser when the plugin asks.',
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    subtitle: 'Codex MCP',
    href: 'https://developers.openai.com/codex/mcp',
    open: 'https://developers.openai.com/codex/mcp',
    description: 'Add the MCP server with the Rukmer URL, restart Codex, and Allow in the browser.',
    kind: 'mcp',
    agentKeys: ['codex'],
    steps: [
      'Add the MCP server with the Rukmer URL.',
      'Restart Codex and approve Rukmer in the browser.',
    ],
  },
];

export const WORKSPACE_CONNECTORS: ConnectorDef[] = [
  {
    id: 'gmail',
    name: 'Gmail',
    subtitle: 'Google Account',
    href: 'https://mail.google.com',
    description: 'Read-only inbox sync. Sign-in codes and password resets are skipped.',
    kind: 'workspace',
    agentKeys: [],
    steps: ['Connect Gmail, pick a space, then sync recent mail into memory.'],
  },
  {
    id: 'browser',
    name: 'Chrome',
    subtitle: 'Rukmer browser extension',
    description: 'Save pages from Chrome into memory. Counts are pages the extension stored.',
    kind: 'workspace',
    agentKeys: ['browser'],
    steps: [
      'Install the Rukmer extension, then click Connect.',
      'Turn on Manual save in the extension and save a page.',
    ],
  },
  {
    id: 'notion',
    name: 'Notion',
    subtitle: 'Notion My Integrations',
    href: 'https://www.notion.so/my-integrations',
    description: 'Import pages you own with a Notion token. The token is used once and not stored.',
    kind: 'import',
    agentKeys: [],
    importProvider: 'notion',
    steps: ['Create a Notion integration, share the pages, then paste the token in Manage Access.'],
  },
  {
    id: 'github',
    name: 'GitHub',
    subtitle: 'GitHub tokens',
    href: 'https://github.com/settings/tokens',
    description: 'Import READMEs from repos you own. The token is used once and not stored.',
    kind: 'import',
    agentKeys: [],
    importProvider: 'github',
    steps: ['Create a GitHub token with repo read access, then paste it in Manage Access.'],
  },
  {
    id: 's3',
    name: 'Amazon S3',
    subtitle: 'Presigned object URL',
    description: 'Import one object from a presigned HTTPS URL. Secrets are not stored.',
    kind: 'import',
    agentKeys: [],
    importProvider: 's3',
    steps: ['Paste a presigned HTTPS URL in Manage Access and import it into memory.'],
  },
  {
    id: 'crawler',
    name: 'Web Crawler',
    subtitle: 'Public page URL',
    description: 'Import a public web page into memory from its URL.',
    kind: 'import',
    agentKeys: [],
    importProvider: 'web',
    steps: ['Paste a public https URL in Manage Access and import the page.'],
  },
];

export const COMING_SOON: ConnectorDef[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    subtitle: 'Gemini connectors',
    href: 'https://gemini.google.com/app',
    description: 'A Gemini connector is not available yet. Chat with Gemini in Playground until then.',
    kind: 'mcp',
    comingSoon: true,
    agentKeys: ['gemini'],
    steps: ['Playground can still use Gemini while this connector is in progress.'],
  },
  {
    id: 'gdrive',
    name: 'Google Drive',
    subtitle: 'Google Drive',
    description: 'Drive file sync is on the roadmap. Import files from the Import page until then.',
    kind: 'workspace',
    comingSoon: true,
    agentKeys: [],
    steps: [],
  },
  {
    id: 'slack',
    name: 'Slack',
    subtitle: 'Slack App Directory',
    description: 'Slack OAuth sync is on the roadmap. Connected chat apps can still read saved memory.',
    kind: 'workspace',
    comingSoon: true,
    agentKeys: [],
    steps: [],
  },
  {
    id: 'outlook',
    name: 'Outlook',
    subtitle: 'Microsoft Outlook',
    description: 'Outlook mail sync is on the roadmap.',
    kind: 'workspace',
    comingSoon: true,
    agentKeys: [],
    steps: [],
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    subtitle: 'Microsoft Teams',
    description: 'Teams sync is on the roadmap.',
    kind: 'workspace',
    comingSoon: true,
    agentKeys: [],
    steps: [],
  },
  {
    id: 'onedrive',
    name: 'OneDrive',
    subtitle: 'Microsoft OneDrive',
    description: 'OneDrive file sync is on the roadmap.',
    kind: 'workspace',
    comingSoon: true,
    agentKeys: [],
    steps: [],
  },
];

export const ALL_CONNECTORS = [...MCP_CONNECTORS, ...WORKSPACE_CONNECTORS, ...COMING_SOON];

export function maskSecret(value: string) {
  const text = String(value || '');
  if (!text) return '';
  if (text.length <= 10) return '•'.repeat(Math.max(8, text.length));
  const head = text.slice(0, Math.min(12, Math.floor(text.length / 3)));
  return `${head}${'•'.repeat(Math.min(22, Math.max(10, text.length - head.length)))}`;
}

export function relativeTime(value?: string | null) {
  if (!value) return '';
  const at = new Date(value).getTime();
  if (!Number.isFinite(at)) return '';
  const delta = Date.now() - at;
  if (delta < 45_000) return 'just now';
  const minutes = Math.round(delta / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days}d ago`;
  return new Date(value).toLocaleDateString();
}

export function latestAgent(agents: AgentRow[], keys: string[]) {
  const rows = agents.filter((row) => keys.includes(String(row.connector || '')));
  if (!rows.length) return null;
  return rows.slice().sort((a, b) => String(b.lastUsed || b.createdAt || '').localeCompare(String(a.lastUsed || a.createdAt || '')))[0];
}

export function countStatuses(statuses: ConnectorStatus[]) {
  return {
    connected: statuses.filter((status) => status === 'connected').length,
    error: statuses.filter((status) => status === 'error').length,
    disconnected: statuses.filter((status) => status === 'disconnected').length,
  };
}

export function statusLabel(status: ConnectorStatus) {
  if (status === 'connected') return 'Connected';
  if (status === 'error') return 'Error';
  if (status === 'comingSoon') return 'Coming soon';
  return 'Not Connected';
}
