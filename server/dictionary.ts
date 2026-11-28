import { createRequire } from 'node:module';
import path from 'node:path';
import { stripAccents } from '../src/shared/alphabet.ts';
import type { AlphabetDictionaryStatus } from '../src/shared/games.ts';

interface WordsPtModule {
  init: (options: { removeNames?: boolean }, cb: (err?: Error) => void) => void;
  isWord: (word: string) => boolean;
  getArray: () => string[];
}

const DICIONARIO_ABERTO_HOST = 'https://api.dicionario-aberto.net';
const FALLBACK_TIMEOUT_MS = 2000;
const MAX_CACHE_ENTRIES = 5000;

let exactWordSet: Set<string> | null = null;
let accentlessWordSet: Set<string> | null = null;
let initPromise: Promise<void> | null = null;
const lookupCache = new Map<string, AlphabetDictionaryStatus>();

function setCache(key: string, value: AlphabetDictionaryStatus): void {
  if (lookupCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = lookupCache.keys().next().value;
    if (oldestKey !== undefined) {
      lookupCache.delete(oldestKey);
    }
  }
  lookupCache.set(key, value);
}

export function initDictionary(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = new Promise<void>((resolve) => {
    try {
      const req = createRequire(path.resolve(process.cwd(), 'package.json'));
      const wordsPt = req('words-pt') as WordsPtModule;
      wordsPt.init({ removeNames: false }, (err?: Error) => {
        if (err) {
          console.warn('Portuguese dictionary init warning (falling back safely):', err.message);
          exactWordSet = new Set();
          accentlessWordSet = new Set();
          resolve();
          return;
        }
        const rawWords = wordsPt.getArray();
        const exact = new Set<string>();
        const accentless = new Set<string>();
        for (const w of rawWords) {
          const lower = w.trim().toLowerCase();
          if (!lower) continue;
          exact.add(lower);
          accentless.add(stripAccents(lower));
        }
        exactWordSet = exact;
        accentlessWordSet = accentless;
        console.log(`Portuguese dictionary loaded (${exact.size} words indexed).`);
        resolve();
      });
    } catch (err) {
      console.warn('Could not load words-pt package (falling back safely):', err);
      exactWordSet = new Set();
      accentlessWordSet = new Set();
      resolve();
    }
  });

  return initPromise;
}

export function hasDictionaryWord(candidateAccentlessOrExactLower: string): boolean {
  const lower = candidateAccentlessOrExactLower.trim().toLowerCase();
  if (!lower) return false;
  if (exactWordSet && exactWordSet.has(lower)) return true;
  if (accentlessWordSet && accentlessWordSet.has(stripAccents(lower))) return true;
  return false;
}

function isTokenInLocalDictionary(tokenLower: string): boolean {
  if (!tokenLower) return false;
  if (hasDictionaryWord(tokenLower)) return true;

  // Support hyphenated compounds (e.g. "guarda-chuva", "guarda-roupa", "lava-louça")
  if (tokenLower.includes('-')) {
    const subParts = tokenLower.split('-').filter(Boolean);
    if (subParts.length > 1 && subParts.every((part) => hasDictionaryWord(part))) {
      return true;
    }
  }
  return false;
}

async function queryDicionarioAberto(wordLower: string): Promise<boolean> {
  const cleaned = wordLower.trim().toLowerCase();
  if (!cleaned || /[^a-zà-öø-ÿ-]/i.test(cleaned)) {
    return false;
  }

  const candidates = Array.from(new Set([cleaned, stripAccents(cleaned)]));
  for (const candidate of candidates) {
    try {
      const targetUrl = new URL(`/word/${encodeURIComponent(candidate)}`, DICIONARIO_ABERTO_HOST);
      if (targetUrl.origin !== DICIONARIO_ABERTO_HOST) {
        return false;
      }
      const res = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const data = (await res.json().catch(() => null)) as unknown;
      if (Array.isArray(data) && data.length > 0) {
        return true;
      }
    } catch {
      // Never block gameplay on network failure or timeout
      return false;
    }
  }

  return false;
}

export async function checkWord(rawWord: string): Promise<AlphabetDictionaryStatus> {
  await initDictionary();

  const normalizedInput = String(rawWord || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normalizedInput) return 'unverified';

  const cached = lookupCache.get(normalizedInput);
  if (cached) return cached;

  // 1. Direct lookup (with accents or without accents)
  if (isTokenInLocalDictionary(normalizedInput)) {
    setCache(normalizedInput, 'verified');
    return 'verified';
  }

  // 2. Compound household phrases (e.g. "pano de prato", "escova de dente")
  const tokens = normalizedInput.split(' ').filter(Boolean);
  if (tokens.length > 1) {
    const allTokensInLocal = tokens.every((tok) => isTokenInLocalDictionary(tok));
    if (allTokensInLocal) {
      setCache(normalizedInput, 'verified');
      return 'verified';
    }
    // Compound expression with unknown term -> unverified without rejecting
    setCache(normalizedInput, 'unverified');
    return 'unverified';
  }

  // 3. Fallback to Dicionário Aberto API (2s timeout, cached)
  const foundOnline = await queryDicionarioAberto(normalizedInput);
  const result: AlphabetDictionaryStatus = foundOnline ? 'verified' : 'unverified';
  setCache(normalizedInput, result);
  return result;
}
