import { importTitle } from './importTitle';

export const PASTE_LIMIT = 50000;

export type StagedImport = {
  title: string;
  text?: string;
  pdfBase64?: string;
  imageBase64?: string;
  mime?: string;
  source: string;
};

export function pasteHint(text: string) {
  if (!String(text || '').trim()) return 'Enter some text';
  if (String(text).length > PASTE_LIMIT) return 'Keep it under 50,000 characters';
  return '';
}

/** Paste is staged with files. Nothing is saved until Import runs. */
export function stagePaste(title: string, text: string): StagedImport {
  const hint = pasteHint(text);
  if (hint) throw new Error(hint);
  const body = String(text).slice(0, PASTE_LIMIT);
  return {
    title: importTitle(title, body),
    text: body,
    mime: 'text/plain',
    source: 'paste',
  };
}
