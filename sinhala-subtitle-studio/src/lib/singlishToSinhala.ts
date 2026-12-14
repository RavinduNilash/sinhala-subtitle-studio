import type { WordToken } from '@/types/caption';
import { segmentSinhalaGraphemes } from '@/lib/sinhalaTextUtils';

// ─── Singlish → Sinhala Phonetic Transliteration ─────────────────
// Handles independent vowels, vowel signs (පිල්ලම්), conjuncts &
// prenasalized stops (බැඳි අකුරු / සඤ්ඤක), ru/ruu, virama (්),
// anusvara (ං), numbers, and [bracketed] literal English/brand terms.

/** Independent vowels (used at word start or after another vowel/space) — longest keys first */
const VOWELS: [string, string][] = [
  ['aee', '\u0D88'], // ඈ
  ['ruu', '\u0D8E'], // ඎ
  ['aa', '\u0D86'],  // ආ
  ['ae', '\u0D87'],  // ඇ
  ['ii', '\u0D8A'],  // ඊ
  ['uu', '\u0D8C'],  // ඌ
  ['ru', '\u0D8D'],  // ඍ
  ['ee', '\u0D92'],  // ඒ
  ['ai', '\u0D93'],  // ඓ
  ['ei', '\u0D93'],  // ඓ
  ['oo', '\u0D95'],  // ඕ
  ['au', '\u0D96'],  // ඖ
  ['ou', '\u0D96'],  // ඖ
  ['a', '\u0D85'],   // අ
  ['i', '\u0D89'],   // ඉ
  ['u', '\u0D8B'],   // උ
  ['e', '\u0D91'],   // එ
  ['o', '\u0D94'],   // ඔ
];

/** Vowel signs / පිල්ලම් (applied after a consonant) — longest keys first */
const VOWEL_SIGNS: [string, string][] = [
  ['aee', '\u0DD1'], // ෑ
  ['ruu', '\u0DF2'], // ෲ
  ['aa', '\u0DCF'],  // ා
  ['ae', '\u0DD0'],  // ැ
  ['ii', '\u0DD3'],  // ී
  ['uu', '\u0DD6'],  // ූ
  ['ru', '\u0DD8'],  // ෘ
  ['ee', '\u0DDA'],  // ේ
  ['ai', '\u0DDB'],  // ෛ
  ['ei', '\u0DDB'],  // ෛ
  ['oo', '\u0DDD'],  // ෝ
  ['au', '\u0DDE'],  // ෞ
  ['ou', '\u0DDE'],  // ෞ
  ['a', ''],         // inherent 'a'
  ['i', '\u0DD2'],   // ි
  ['u', '\u0DD4'],   // ු
  ['e', '\u0DD9'],   // ෙ
  ['o', '\u0DDC'],   // ො
];

/** Consonants & conjuncts — longest keys first for greedy matching */
const CONSONANTS: [string, string][] = [
  ['nndh', '\u0DB3'],            // ඳ (sanyaka da)
  ['nng', '\u0D9F'],             // ඟ (sanyaka ga)
  ['ndh', '\u0DB3'],             // ඳ
  ['chh', '\u0DA1'],             // ඡ
  ['thh', '\u0DAE'],             // ථ
  ['dhh', '\u0DB0'],             // ධ
  ['shh', '\u0DC2'],             // ෂ
  ['ch', '\u0DA0'],              // ච
  ['sh', '\u0DC1'],              // ශ
  ['th', '\u0DAD'],              // ත
  ['dh', '\u0DAF'],              // ද
  ['gh', '\u0D9D'],              // ඝ
  ['bh', '\u0DB7'],              // භ
  ['ph', '\u0DB5'],              // ඵ
  ['kh', '\u0D9B'],              // ඛ
  ['jh', '\u0DA3'],              // ඣ
  ['gn', '\u0DA5'],              // ඥ
  ['kn', '\u0DA4'],              // ඤ
  ['nd', '\u0DAC'],              // ඬ (sanyaka retroflex da)
  ['mb', '\u0DB9'],              // ඹ (sanyaka ba)
  ['nn', '\u0DAB'],              // ණ
  ['ll', '\u0DC5'],              // ළ
  ['tt', '\u0DA8'],              // ඨ
  ['dd', '\u0DAA'],              // ඪ
  ['kk', '\u0D9A\u0DCA\u0D9A'],  // ක්ක
  ['gg', '\u0D9C\u0DCA\u0D9C'],  // ග්ග
  ['pp', '\u0DB4\u0DCA\u0DB4'],  // ප්ප
  ['k', '\u0D9A'],               // ක
  ['g', '\u0D9C'],               // ග
  ['t', '\u0DA7'],               // ට
  ['d', '\u0DA9'],               // ඩ
  ['n', '\u0DB1'],               // න
  ['p', '\u0DB4'],               // ප
  ['b', '\u0DB6'],               // බ
  ['m', '\u0DB8'],               // ම
  ['y', '\u0DBA'],               // ය
  ['r', '\u0DBB'],               // ර
  ['l', '\u0DBD'],               // ල
  ['w', '\u0DC0'],               // ව
  ['v', '\u0DC0'],               // ව
  ['s', '\u0DC3'],               // ස
  ['h', '\u0DC4'],               // හ
  ['j', '\u0DA2'],               // ජ
  ['f', '\u0DC6'],               // ෆ
];

/** Non-consonant phonetic modifiers (do not take a trailing virama) */
const MODIFIERS: [string, string][] = [
  ['ng', '\u0D82'], // ං (anusvara)
];

function matchFrom(
  rules: [string, string][],
  input: string,
  pos: number
): [string, number] | null {
  const remaining = input.substring(pos).toLowerCase();
  for (const [key, val] of rules) {
    if (remaining.startsWith(key)) {
      return [val, key.length];
    }
  }
  return null;
}

/**
 * Convert Singlish (phonetic Latin) text to Sinhala Unicode.
 * - Text inside [brackets] is passed through verbatim (for brand names / English).
 * - Numbers and punctuation are preserved.
 * - When `enabled` is false, returns the input unmodified.
 */
export function singlishToSinhala(input: string, enabled: boolean): string {
  if (!enabled) return input;

  let result = '';
  let i = 0;
  let afterConsonant = false;

  while (i < input.length) {
    const ch = input[i];

    // Pass through [bracketed] text verbatim (e.g. [ZEESTUDIO])
    if (ch === '[') {
      const close = input.indexOf(']', i + 1);
      if (close !== -1) {
        if (afterConsonant) {
          result += '\u0DCA';
          afterConsonant = false;
        }
        result += input.substring(i + 1, close);
        i = close + 1;
        continue;
      }
    }

    // Pass through digits, whitespace, and punctuation
    if (/[\d.,!?;:'"()\-–—…\s]/.test(ch)) {
      if (afterConsonant) {
        result += '\u0DCA'; // hal kirīma (virama) at word end
        afterConsonant = false;
      }
      result += ch;
      i++;
      continue;
    }

    // Check vowel signs immediately after a consonant (including ru / ruu)
    if (afterConsonant) {
      const vs = matchFrom(VOWEL_SIGNS, input, i);
      if (vs) {
        result += vs[0];
        i += vs[1];
        afterConsonant = false;
        continue;
      }
    }

    // Check non-consonant modifiers like `ng` -> ං (only when not followed by a vowel, and not `nng`)
    if (!input.substring(i).toLowerCase().startsWith('nng')) {
      const mod = matchFrom(MODIFIERS, input, i);
      if (mod) {
        if (afterConsonant) {
          result += '\u0DCA';
          afterConsonant = false;
        }
        result += mod[0];
        i += mod[1];
        continue;
      }
    }

    // Try consonant match (longest first)
    const cm = matchFrom(CONSONANTS, input, i);
    if (cm) {
      if (afterConsonant) {
        result += '\u0DCA'; // virama before next consonant
      }
      result += cm[0];
      i += cm[1];
      afterConsonant = true;

      // Immediately apply any following vowel sign (පිල්ලම්)
      const vs = matchFrom(VOWEL_SIGNS, input, i);
      if (vs) {
        result += vs[0];
        i += vs[1];
        afterConsonant = false;
      }
      continue;
    }

    // Try independent vowel (start of word or after another vowel)
    const vm = matchFrom(VOWELS, input, i);
    if (vm) {
      result += vm[0];
      i += vm[1];
      afterConsonant = false;
      continue;
    }

    // Fallback: pass through unknown characters (e.g. already-Sinhala Unicode, emojis)
    if (afterConsonant) {
      result += '\u0DCA';
      afterConsonant = false;
    }
    result += ch;
    i++;
  }

  // Trailing consonant gets virama (්)
  if (afterConsonant) {
    result += '\u0DCA';
  }

  return result;
}

/**
 * Split text into whole words and assign grapheme-weighted timestamps.
 * Never splits a Sinhala word character-by-character so vowel signs (පිල්ලම්)
 * and conjuncts (බැඳි අකුරු) stay intact, and longer Sinhala words receive
 * proportionally more speaking duration than short particles.
 */
export function textToWordTokens(
  lineId: string,
  text: string,
  startSec: number,
  endSec: number
): WordToken[] {
  const rawWords = text
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (rawWords.length === 0) return [];

  const safeDuration = Math.max(endSec - startSec, 0.1);
  // Weight each word by its Sinhala grapheme cluster length (+1 base floor for word onset/pause)
  const weights = rawWords.map((word) => {
    const clean = word.replace(/[^\p{L}\p{N}\u0D80-\u0DFF]/gu, '');
    const graphemeCount = segmentSinhalaGraphemes(clean).length;
    return Math.max(1.8, graphemeCount + 1);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  let cursor = startSec;
  return rawWords.map((word, idx) => {
    const wordDur = (weights[idx] / totalWeight) * safeDuration;
    const wordStart = cursor;
    const wordEnd = idx === rawWords.length - 1 ? startSec + safeDuration : cursor + wordDur;
    cursor = wordEnd;
    return {
      id: `${lineId}-w${idx}`,
      text: word,
      startSec: Number(wordStart.toFixed(3)),
      endSec: Number(Math.max(wordEnd, wordStart + 0.04).toFixed(3)),
    };
  });
}
