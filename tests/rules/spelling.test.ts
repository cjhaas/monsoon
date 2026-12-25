// The game's text is in American spelling. This reads every piece of prose in the source and the
// data, so a sentence is checked whether or not anything in a test ever makes the game say it.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** British spellings, each with whatever inflection follows. */
const BRITISH = [
  '(?:favour|rumour|harbour|colour|honour|neighbour|labour|endeavour|armour|savour|vigour|splendour)[a-z]*',
  '(?:behaviour|flavour|humour|odour|valour|rigour|parlour|candour|clamour|fervour|vapour|succour)[a-z]*',
  'grey[a-z]*', '(?:centre|theatre|fibre|calibre|kilometre|metre)[ds]?',
  '(?:travell|cancell)(?:ed|ing|er|ers)', 'jewellery', 'licences?', '(?:defence|offence)[a-z]*', 'practis(?:e|es|ed|ing)',
  '[a-z]+(?:is|ys)(?:e|es|ed|er|ers|ing|ation|ations)',
  '(?:towards|afterwards|backwards|forwards|onwards|upwards|amongst|whilst)',
  '(?:learnt|spelt|burnt|dreamt)', 'storeys?', 'plough[a-z]*', 'cheques?', 'mould[a-z]*', 'draughts?', 'sceptic[a-z]*',
  'programmes?', 'ageing', 'judgement[a-z]*', 'sulphur', 'tyres?', 'kerbs?', 'manoeuvr[a-z]*',
];

/** Words that the -ise and -yse pattern finds and that are spelled so in American English too. */
const AMERICAN_ISE = /^(?:(?:a|sun|moon)?ris(?:e|es|er|ers|ing)|(?:other|like|clock|length)?wise|(?:com|sur)?pris(?:e|es|ed|ing)|(?:compro|pro|pre|de|re|super|ad|impro|demi)(?:mis|vis)(?:e|es|ed|er|ers|ing)|promis(?:e|es|ed|ing)|(?:ap|a)?rais(?:e|es|ed|er|ers|ing)|prais(?:e|es|ed|ing)|nois(?:e|es)|pois(?:e|es|ed)|cruis(?:e|es|ed|er|ers|ing)|exercis(?:e|es|ed|ing)|merchandis(?:e|es|ed|er|ers|ing)|enterpris(?:e|es|ing)|bruis(?:e|es|ed|ing)|disguis(?:e|es|ed|ing)|despis(?:e|es|ed|ing)|paradise|franchis(?:e|es|ed)|premis(?:e|es|ed)|(?:pre|con)cise|turquoise|analyses)$/i;

// Not the part of a file name, a class, an id or a custom property: harbour.json, .favours-view.
const WORD = new RegExp(`(?<![.#\\-_/A-Za-z])(?:${BRITISH.join('|')})(?![-_A-Za-z]|\\.json)`, 'gi');

const british = (text: string) => (text.match(WORD) ?? []).filter((word) => !AMERICAN_ISE.test(word));

/** A lone lower-case token is an id or a class name, which keeps its spelling; anything else is read. */
const isProse = (text: string) => /\s/.test(text.trim()) || /^\s*[\p{Lu}⚠]/u.test(text) || /^\s+|\s+$/.test(text);

interface Text { file: string; text: string }

function fromSource(): Text[] {
  const found: Text[] = [];
  for (const name of readdirSync(`${ROOT}src`, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.ts')) continue;
    const file = `src/${name}`;
    const walk = (node: unknown): void => {
      if (node === null || typeof node !== 'object') return;
      const { type, value } = node as { type?: string; value?: unknown };
      if (type === 'ImportDeclaration') return;
      const text = type === 'Literal' ? value : type === 'TemplateElement' ? (value as { cooked: string }).cooked : null;
      if (typeof text === 'string' && isProse(text)) found.push({ file, text });
      Object.values(node).forEach(walk);
    };
    const parsed = parseSync(file, readFileSync(ROOT + file, 'utf8'));
    expect(parsed.errors).toEqual([]);
    walk(parsed.program);
  }
  return found;
}

function fromData(): Text[] {
  const found: Text[] = [];
  for (const name of readdirSync(`${ROOT}data`)) {
    if (!name.endsWith('.json')) continue;
    const file = `data/${name}`;
    const walk = (value: unknown): void => {
      if (typeof value === 'string') {
        if (isProse(value)) found.push({ file, text: value });
      } else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(JSON.parse(readFileSync(ROOT + file, 'utf8')));
  }
  return found;
}

const faults = (texts: Text[]) => texts.flatMap(({ file, text }) => british(text).map((word) => `${file}: "${word}" in "${text}"`));

describe('the game is written in American spelling', () => {
  it('finds British words and leaves American ones', () => {
    expect(british('A favour, a Rumour, the harbour; grey skies towards the centre, travelled and realised.'))
      .toEqual(['favour', 'Rumour', 'harbour', 'grey', 'towards', 'centre', 'travelled', 'realised']);
    expect(british('Otherwise the promise to raise a surprise rises; a wise enterprise. Favors at the harbor.')).toEqual([]);
    expect(british('.overlay .favours-view and harbour.json and --colour-ink')).toEqual([]);
  });

  it('in every sentence of the source: the words files, the help, the screens and the refusals', () => {
    const texts = fromSource();
    for (const file of ['src/ui/audience-words.ts', 'src/ui/help.ts', 'src/sim/favours.ts']) {
      expect(texts.some((entry) => entry.file === file)).toBe(true);
    }
    expect(faults(texts)).toEqual([]);
  });

  it('in every name and line of the data, and in the page', () => {
    const texts = fromData();
    expect(texts.map((entry) => entry.text)).toContain('Favored');
    const page = { file: 'src/ui/index.html', text: readFileSync(`${ROOT}src/ui/index.html`, 'utf8') };
    expect(faults([...texts, page])).toEqual([]);
  });
});
