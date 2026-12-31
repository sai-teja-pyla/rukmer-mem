import { extractGraph, heuristicExtract } from '../llm.js';
import { isChatter, looksLikeDurableFact } from '../quality.js';
import { uid } from '../core.js';
import { redactForStore } from './risk.js';
import { clip } from './text.js';
import { MAX_CANDIDATES, type ImportCandidate, type ParsedConversation, type ParsedMemory } from './types.js';

function candidateText(raw: string, tenantId: string) {
  return redactForStore(tenantId, clip(raw, 1200)).text.trim();
}

function pushCandidate(
  out: ImportCandidate[],
  seen: Set<string>,
  text: string,
  tenantId: string,
  provenance: ImportCandidate['provenance']
) {
  const clean = candidateText(text, tenantId);
  if (!clean || clean.length < 8) return;
  const key = clean.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  out.push({
    id: uid('cand'),
    text: clean,
    selected: true,
    destination: 'personal',
    provenance,
  });
}

async function factsFromMessage(text: string) {
  const quick = heuristicExtract(text);
  if (quick.triples.length) return quick.triples;
  if (!looksLikeDurableFact(text)) return [];
  const graph = await extractGraph(text.slice(0, 4000)).catch(() => quick);
  return graph.triples || [];
}

export async function extractCandidates(input: {
  tenantId: string;
  conversations: ParsedConversation[];
  memories: ParsedMemory[];
}): Promise<ImportCandidate[]> {
  const out: ImportCandidate[] = [];
  const seen = new Set<string>();

  for (const memory of input.memories) {
    if (out.length >= MAX_CANDIDATES) break;
    pushCandidate(out, seen, memory.text, input.tenantId, {
      provider: memory.provider,
      conversationTitle: memory.title ? redactForStore(input.tenantId, memory.title).text : memory.title,
      at: memory.at,
      kind: 'memory',
    });
  }

  for (const conv of input.conversations) {
    for (const message of conv.messages) {
      if (out.length >= MAX_CANDIDATES) break;
      if (message.role !== 'user') continue;
      if (isChatter(message.text) && !looksLikeDurableFact(message.text)) continue;
      if (!looksLikeDurableFact(message.text) && message.text.trim().length < 28) continue;
      const provenance = {
        provider: conv.provider,
        conversationId: conv.id,
        conversationTitle: redactForStore(input.tenantId, conv.title).text,
        at: message.at || conv.updatedAt || conv.createdAt,
        kind: 'chat' as const,
      };
      if (looksLikeDurableFact(message.text) || message.text.trim().length >= 28) {
        pushCandidate(out, seen, message.text, input.tenantId, provenance);
      }
      const triples = await factsFromMessage(message.text);
      for (const triple of triples) {
        if (out.length >= MAX_CANDIDATES) break;
        const line = `${triple.subject} ${String(triple.predicate || '').replace(/_/g, ' ')} ${triple.object}`.trim();
        pushCandidate(out, seen, line, input.tenantId, provenance);
      }
    }
  }
  return out;
}
