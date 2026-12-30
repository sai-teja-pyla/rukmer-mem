import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pasteHint, stagePaste } from './importPaste';

describe('import paste staging', () => {
  it('stages pasted text instead of saving it immediately', () => {
    const staged = stagePaste('', 'Nori keeps the Friday notes in one folder.\nSecond line.');
    expect(staged.source).toBe('paste');
    expect(staged.title).toBe('Nori keeps the Friday notes in one folder.');
    expect(staged.text).toContain('Nori keeps the Friday notes');
    expect(staged.mime).toBe('text/plain');
  });

  it('keeps an explicit paste title', () => {
    expect(stagePaste('  Weekly recap  ', 'Body of the note').title).toBe('Weekly recap');
  });

  it('rejects a blank paste', () => {
    expect(pasteHint('   ')).toBe('Enter some text');
    expect(() => stagePaste('', '  ')).toThrow('Enter some text');
  });

  it('does not ingest paste from the Import page Save path', () => {
    const src = readFileSync(path.join(process.cwd(), 'src/pages/console/ImportPage.tsx'), 'utf8');
    expect(src).toContain('stagePaste(');
    expect(src).toContain('setStaged((p) => [...p, item])');
    expect(src).not.toMatch(/source:\s*'paste'/);
    expect(src).toContain('ingestBatch');
  });
});
