import {
  ALPHABET_SCORING_CONFIG,
  type AlphabetAnswerRecord,
  type AlphabetCumulativeRankingEntry,
  type AlphabetLetterResult,
  type AlphabetLetterReviewSummary,
  type AlphabetReviewAnswerItem,
  type AlphabetReviewGroup,
  type AlphabetRound,
  type AlphabetRoundRankingEntry,
} from './games.ts';

export const ALPHABET_LETTER_POOL = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'L',
  'M',
  'N',
  'O',
  'P',
  'Q',
  'R',
  'S',
  'T',
  'U',
  'V',
] as const;

const LEADING_ARTICLE_REGEX = /^(?:o|a|os|as|um|uma|uns|umas)\s+/i;
const WORD_FORMAT_REGEX = /^[\p{L}\s-]+$/u;
const HAS_LETTER_REGEX = /\p{L}/u;

export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function shuffleLetters<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function drawRoundLetters(
  previouslyUsedLetters: string[] = [],
  count = ALPHABET_SCORING_CONFIG.lettersPerRound,
): string[] {
  const usedSet = new Set(
    previouslyUsedLetters.map((l) => stripAccents(l).trim().toUpperCase()),
  );
  const freshPool = shuffleLetters(ALPHABET_LETTER_POOL.filter((l) => !usedSet.has(l)));
  const fallbackPool = shuffleLetters(ALPHABET_LETTER_POOL.filter((l) => usedSet.has(l)));
  return [...freshPool, ...fallbackPool].slice(0, count);
}

export function validateRoundLetters(letters: string[]): {
  ok: boolean;
  letters: string[];
  error?: string;
} {
  if (!Array.isArray(letters) || letters.length !== ALPHABET_SCORING_CONFIG.lettersPerRound) {
    return {
      ok: false,
      letters: [],
      error: `Escolha exatamente ${ALPHABET_SCORING_CONFIG.lettersPerRound} letras para a rodada.`,
    };
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of letters) {
    const clean = stripAccents(String(raw || '').trim()).toUpperCase();
    if (!/^[A-Z]$/.test(clean)) {
      return {
        ok: false,
        letters: [],
        error: 'Cada posição deve conter uma única letra válida de A a Z.',
      };
    }
    if (seen.has(clean)) {
      return {
        ok: false,
        letters: [],
        error: `A letra "${clean}" está repetida na mesma cartela.`,
      };
    }
    seen.add(clean);
    normalized.push(clean);
  }

  return { ok: true, letters: normalized };
}

export function validateAlphabetWordInput(
  letter: string,
  rawWord: string,
): {
  ok: boolean;
  cleanedWord: string;
  error?: string;
} {
  const cleanLetter = stripAccents(String(letter || '').trim()).toUpperCase();
  const cleaned = String(rawWord || '').trim().replace(/\s+/g, ' ');

  if (cleaned.length < ALPHABET_SCORING_CONFIG.minWordLength) {
    return {
      ok: false,
      cleanedWord: cleaned,
      error: `A palavra precisa ter pelo menos ${ALPHABET_SCORING_CONFIG.minWordLength} letras.`,
    };
  }
  if (cleaned.length > ALPHABET_SCORING_CONFIG.maxWordLength) {
    return {
      ok: false,
      cleanedWord: cleaned,
      error: `A palavra pode ter no máximo ${ALPHABET_SCORING_CONFIG.maxWordLength} caracteres.`,
    };
  }
  if (!WORD_FORMAT_REGEX.test(cleaned) || !HAS_LETTER_REGEX.test(cleaned)) {
    return {
      ok: false,
      cleanedWord: cleaned,
      error: 'Use apenas letras, espaços ou hífen (sem números ou símbolos).',
    };
  }
  if (cleaned.startsWith('-') || cleaned.endsWith('-')) {
    return {
      ok: false,
      cleanedWord: cleaned,
      error: 'A palavra não pode começar ou terminar com hífen.',
    };
  }

  const firstChar = stripAccents(cleaned[0] || '').toUpperCase();
  if (!cleanLetter || firstChar !== cleanLetter) {
    return {
      ok: false,
      cleanedWord: cleaned,
      error: `A palavra precisa começar com a letra ${cleanLetter}.`,
    };
  }

  return { ok: true, cleanedWord: cleaned };
}

function singularizeSingleToken(
  token: string,
  hasWord?: (candidateAccentlessLower: string) => boolean,
): string {
  if (token.length <= 3) return token;

  if (hasWord) {
    if (token.endsWith('oes') && token.length > 4) {
      const cand = `${token.slice(0, -3)}ao`;
      if (hasWord(cand)) return cand;
    }
    if (token.endsWith('aes') && token.length > 4) {
      const cand = `${token.slice(0, -3)}ao`;
      if (hasWord(cand)) return cand;
    }
    if (token.endsWith('is') && token.length > 3) {
      const cand1 = `${token.slice(0, -1)}l`;
      if (hasWord(cand1)) return cand1;
      const cand2 = `${token.slice(0, -2)}l`;
      if (hasWord(cand2)) return cand2;
    }
    if ((token.endsWith('res') || token.endsWith('zes') || token.endsWith('ses')) && token.length > 4) {
      const cand = token.slice(0, -2);
      if (hasWord(cand)) return cand;
    }
    if (token.endsWith('s')) {
      const cand = token.slice(0, -1);
      if (hasWord(cand)) return cand;
    }
    if (hasWord(token)) {
      return token;
    }
  }

  // Fallback simple -s plural handling when dictionary doesn't contain the word (e.g. brand names)
  if (
    token.endsWith('s') &&
    token.length >= 4 &&
    !token.endsWith('ss') &&
    !token.endsWith('is') &&
    !token.endsWith('us')
  ) {
    return token.slice(0, -1);
  }
  return token;
}

export function normalizeAlphabetWord(
  rawWord: string,
  hasWord?: (candidateAccentlessLower: string) => boolean,
): string {
  let text = String(rawWord || '').trim().replace(/\s+/g, ' ').toLowerCase();
  text = stripAccents(text);

  // Strip leading article (o/a/os/as/um/uma/uns/umas) if something remains after it
  const strippedArticle = text.replace(LEADING_ARTICLE_REGEX, '').trim();
  if (strippedArticle.length >= 2) {
    text = strippedArticle;
  }

  // Singularize single-word answers or the main head noun (first token if compound, or simple -s)
  const parts = text.split(' ').filter(Boolean);
  if (parts.length === 1) {
    return singularizeSingleToken(parts[0], hasWord);
  }
  return parts.map((p, idx) => (idx === 0 ? singularizeSingleToken(p, hasWord) : p)).join(' ');
}

export function resolveMergedGroupKey(
  normalizedWord: string,
  letterMerges?: Record<string, string>,
): string {
  if (!letterMerges) return normalizedWord;
  let current = normalizedWord;
  const visited = new Set<string>([current]);
  while (letterMerges[current] && !visited.has(letterMerges[current])) {
    current = letterMerges[current];
    visited.add(current);
  }
  return current;
}

export function isAnswerValidForScoring(
  answer: Pick<
    AlphabetAnswerRecord,
    'letter' | 'word' | 'dictionaryStatus' | 'adminApproved' | 'invalidatedByAdmin'
  >,
): boolean {
  if (answer.invalidatedByAdmin) return false;
  const check = validateAlphabetWordInput(answer.letter, answer.word);
  if (!check.ok) return false;
  if (answer.dictionaryStatus === 'unverified' && !answer.adminApproved) {
    return false;
  }
  return true;
}

export function computeRarityPoints(repeatCount: number, totalValid: number): number {
  if (totalValid <= 0 || repeatCount <= 0) return 0;
  const { uniqueWordPoints, allSameWordMinPoints } = ALPHABET_SCORING_CONFIG;
  const raw = Math.round(
    uniqueWordPoints * (1 - (repeatCount - 1) / Math.max(totalValid - 1, 1)),
  );
  return Math.max(allSameWordMinPoints, raw);
}

export function computeSpeedPoints(position: number, totalValid: number): number {
  if (totalValid <= 0 || position <= 0) return 0;
  const { firstSpeedBonus } = ALPHABET_SCORING_CONFIG;
  return Math.round(firstSpeedBonus * (1 - (position - 1) / Math.max(totalValid - 1, 1)));
}

export interface ScoredAlphabetAnswer {
  answer: AlphabetAnswerRecord;
  effectiveGroupKey: string;
  isValid: boolean;
  invalidReason: 'invalidated' | 'unapproved' | null;
  repeatCount: number;
  totalValidForLetter: number;
  speedPosition: number | null;
  rarityPoints: number;
  speedPoints: number;
  totalPoints: number;
}

export interface AlphabetRoundScoringOutput {
  scoredAnswersById: Record<string, ScoredAlphabetAnswer>;
  reviewByLetter: AlphabetLetterReviewSummary[];
  roundRanking: AlphabetRoundRankingEntry[];
  getPlayerLetterResults: (participantId: string) => AlphabetLetterResult[];
}

export function scoreAlphabetRound(params: {
  round: AlphabetRound;
  answers: AlphabetAnswerRecord[];
  participantsById: Record<string, { id: string; name: string }>;
}): AlphabetRoundScoringOutput {
  const { round, answers, participantsById } = params;
  const scoredAnswersById: Record<string, ScoredAlphabetAnswer> = {};
  const reviewByLetter: AlphabetLetterReviewSummary[] = [];

  for (const letter of round.letters) {
    const letterMerges = round.merges[letter] || {};
    const letterAnswers = answers
      .filter((a) => a.roundNumber === round.roundNumber && a.letter === letter)
      .sort((a, b) => a.submittedAtMs - b.submittedAtMs || a.id.localeCompare(b.id));

    const validAnswers = letterAnswers.filter((a) => isAnswerValidForScoring(a));
    const totalValid = validAnswers.length;

    // Count repeats per effective merged group key (across VALID answers only)
    const groupCounts = new Map<string, number>();
    for (const ans of validAnswers) {
      const groupKey = resolveMergedGroupKey(ans.normalizedWord, letterMerges);
      groupCounts.set(groupKey, (groupCounts.get(groupKey) || 0) + 1);
    }

    // Competition ranking by server timestamp (ties share same position, e.g. 1, 1, 3)
    const speedRankById = new Map<string, number>();
    let lastTimestamp: number | null = null;
    let currentRank = 0;
    for (let idx = 0; idx < validAnswers.length; idx += 1) {
      const ans = validAnswers[idx];
      if (lastTimestamp === null || ans.submittedAtMs !== lastTimestamp) {
        currentRank = idx + 1;
        lastTimestamp = ans.submittedAtMs;
      }
      speedRankById.set(ans.id, currentRank);
    }

    // Score each answer
    for (const ans of letterAnswers) {
      const groupKey = resolveMergedGroupKey(ans.normalizedWord, letterMerges);
      const valid = isAnswerValidForScoring(ans);
      if (!valid) {
        const invalidReason: 'invalidated' | 'unapproved' = ans.invalidatedByAdmin
          ? 'invalidated'
          : 'unapproved';
        scoredAnswersById[ans.id] = {
          answer: ans,
          effectiveGroupKey: groupKey,
          isValid: false,
          invalidReason,
          repeatCount: 0,
          totalValidForLetter: totalValid,
          speedPosition: null,
          rarityPoints: 0,
          speedPoints: 0,
          totalPoints: 0,
        };
      } else {
        const repeatCount = groupCounts.get(groupKey) || 1;
        const speedPos = speedRankById.get(ans.id) || 1;
        const rarityPoints = computeRarityPoints(repeatCount, totalValid);
        const speedPoints = computeSpeedPoints(speedPos, totalValid);
        scoredAnswersById[ans.id] = {
          answer: ans,
          effectiveGroupKey: groupKey,
          isValid: true,
          invalidReason: null,
          repeatCount,
          totalValidForLetter: totalValid,
          speedPosition: speedPos,
          rarityPoints,
          speedPoints,
          totalPoints: rarityPoints + speedPoints,
        };
      }
    }

    // Group answers for organizer review screen
    const groupBuckets = new Map<string, AlphabetAnswerRecord[]>();
    for (const ans of letterAnswers) {
      const key = resolveMergedGroupKey(ans.normalizedWord, letterMerges);
      const list = groupBuckets.get(key) || [];
      list.push(ans);
      groupBuckets.set(key, list);
    }

    const groups: AlphabetReviewGroup[] = [];
    for (const [groupKey, groupAnswers] of groupBuckets.entries()) {
      const variations = Array.from(new Set(groupAnswers.map((a) => a.word)));
      // Prefer the canonical target word if available, otherwise most common variation
      const canonicalCandidate =
        groupAnswers.find((a) => a.normalizedWord === groupKey)?.word || variations[0] || groupKey;
      const reviewItems: AlphabetReviewAnswerItem[] = groupAnswers.map((ans) => {
        const scored = scoredAnswersById[ans.id];
        return {
          id: ans.id,
          participantId: ans.participantId,
          participantName: participantsById[ans.participantId]?.name || 'Convidado',
          word: ans.word,
          normalizedWord: ans.normalizedWord,
          effectiveGroupKey: groupKey,
          dictionaryStatus: ans.dictionaryStatus,
          adminApproved: ans.adminApproved,
          invalidatedByAdmin: ans.invalidatedByAdmin,
          isValidForScoring: scored.isValid,
          submittedAtMs: ans.submittedAtMs,
          speedPosition: scored.speedPosition,
          rarityPoints: scored.rarityPoints,
          speedPoints: scored.speedPoints,
          totalPoints: scored.totalPoints,
        };
      });

      groups.push({
        letter,
        groupKey,
        displayWord: canonicalCandidate,
        count: groupAnswers.length,
        hasUnverified: groupAnswers.some(
          (a) => a.dictionaryStatus === 'unverified' && !a.adminApproved && !a.invalidatedByAdmin,
        ),
        hasMergedVariations:
          new Set(groupAnswers.map((a) => a.normalizedWord)).size > 1,
        variations,
        answers: reviewItems,
      });
    }

    groups.sort((a, b) => b.count - a.count || a.displayWord.localeCompare(b.displayWord, 'pt-BR'));

    reviewByLetter.push({
      letter,
      submittedCount: letterAnswers.length,
      validCount: totalValid,
      groups,
    });
  }

  // Build round ranking across all participants who submitted at least 1 answer in this round
  const participantAnswersMap = new Map<string, AlphabetAnswerRecord[]>();
  for (const ans of answers) {
    if (ans.roundNumber !== round.roundNumber) continue;
    const list = participantAnswersMap.get(ans.participantId) || [];
    list.push(ans);
    participantAnswersMap.set(ans.participantId, list);
  }

  const rawRanking: Array<Omit<AlphabetRoundRankingEntry, 'rank'>> = [];
  for (const [pid, pAnswers] of participantAnswersMap.entries()) {
    let roundScore = 0;
    let validCount = 0;
    let bestLetterScore = 0;
    const answeredLetters = new Set<string>();
    let latestSubmissionAt = 0;

    for (const ans of pAnswers) {
      const scored = scoredAnswersById[ans.id];
      if (scored) {
        roundScore += scored.totalPoints;
        if (scored.isValid) validCount += 1;
        if (scored.totalPoints > bestLetterScore) bestLetterScore = scored.totalPoints;
      }
      if (round.letters.includes(ans.letter)) {
        answeredLetters.add(ans.letter);
      }
      if (ans.submittedAtMs > latestSubmissionAt) {
        latestSubmissionAt = ans.submittedAtMs;
      }
    }

    const completedAll =
      round.letters.length > 0 && answeredLetters.size === round.letters.length;
    const completedCardAtMs = completedAll ? latestSubmissionAt : null;
    const completionElapsedMs =
      completedCardAtMs !== null && round.startedAt !== null
        ? Math.max(0, completedCardAtMs - round.startedAt)
        : null;

    rawRanking.push({
      participantId: pid,
      name: participantsById[pid]?.name || 'Convidado',
      roundScore,
      validCount,
      bestLetterScore,
      completedCardAtMs,
      completionElapsedMs,
    });
  }

  // Sort: highest score -> highest single letter score -> earliest full card completion -> name
  rawRanking.sort((a, b) => {
    if (b.roundScore !== a.roundScore) return b.roundScore - a.roundScore;
    if (b.bestLetterScore !== a.bestLetterScore) return b.bestLetterScore - a.bestLetterScore;
    if (a.completedCardAtMs !== null && b.completedCardAtMs !== null) {
      if (a.completedCardAtMs !== b.completedCardAtMs) {
        return a.completedCardAtMs - b.completedCardAtMs;
      }
    } else if (a.completedCardAtMs !== null) {
      return -1;
    } else if (b.completedCardAtMs !== null) {
      return 1;
    }
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  const roundRanking: AlphabetRoundRankingEntry[] = rawRanking.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));

  function getPlayerLetterResults(participantId: string): AlphabetLetterResult[] {
    const pAnswers = participantAnswersMap.get(participantId) || [];
    const byLetter = new Map(pAnswers.map((a) => [a.letter, a]));

    return round.letters.map((letter) => {
      const ans = byLetter.get(letter);
      if (!ans) {
        return {
          letter,
          answerId: null,
          word: null,
          normalizedWord: null,
          canonicalGroupWord: null,
          dictionaryStatus: null,
          isValid: false,
          invalidReason: 'empty',
          repeatCount: 0,
          totalValidForLetter:
            reviewByLetter.find((r) => r.letter === letter)?.validCount ?? 0,
          speedPosition: null,
          rarityPoints: 0,
          speedPoints: 0,
          totalPoints: 0,
        };
      }
      const scored = scoredAnswersById[ans.id];
      const letterGroup = reviewByLetter
        .find((r) => r.letter === letter)
        ?.groups.find((g) => g.groupKey === scored.effectiveGroupKey);

      return {
        letter,
        answerId: ans.id,
        word: ans.word,
        normalizedWord: ans.normalizedWord,
        canonicalGroupWord: letterGroup?.displayWord || ans.word,
        dictionaryStatus: ans.dictionaryStatus,
        isValid: scored.isValid,
        invalidReason: scored.invalidReason,
        repeatCount: scored.repeatCount,
        totalValidForLetter: scored.totalValidForLetter,
        speedPosition: scored.speedPosition,
        rarityPoints: scored.rarityPoints,
        speedPoints: scored.speedPoints,
        totalPoints: scored.totalPoints,
      };
    });
  }

  return {
    scoredAnswersById,
    reviewByLetter,
    roundRanking,
    getPlayerLetterResults,
  };
}

export function computeCumulativeAlphabetRanking(
  publishedRoundRankings: AlphabetRoundRankingEntry[][],
  participantsById: Record<string, { id: string; name: string }>,
): AlphabetCumulativeRankingEntry[] {
  const totals = new Map<
    string,
    {
      participantId: string;
      name: string;
      totalScore: number;
      roundsPlayed: number;
      bestLetterScore: number;
      fastestCompletionMs: number | null;
    }
  >();

  for (const ranking of publishedRoundRankings) {
    for (const entry of ranking) {
      const existing = totals.get(entry.participantId) || {
        participantId: entry.participantId,
        name: participantsById[entry.participantId]?.name || entry.name,
        totalScore: 0,
        roundsPlayed: 0,
        bestLetterScore: 0,
        fastestCompletionMs: null,
      };

      existing.name = participantsById[entry.participantId]?.name || existing.name;
      existing.totalScore += entry.roundScore;
      existing.roundsPlayed += 1;
      if (entry.bestLetterScore > existing.bestLetterScore) {
        existing.bestLetterScore = entry.bestLetterScore;
      }
      if (entry.completionElapsedMs !== null) {
        if (
          existing.fastestCompletionMs === null ||
          entry.completionElapsedMs < existing.fastestCompletionMs
        ) {
          existing.fastestCompletionMs = entry.completionElapsedMs;
        }
      }

      totals.set(entry.participantId, existing);
    }
  }

  const list = Array.from(totals.values()).sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.bestLetterScore !== a.bestLetterScore) return b.bestLetterScore - a.bestLetterScore;
    if (a.fastestCompletionMs !== null && b.fastestCompletionMs !== null) {
      if (a.fastestCompletionMs !== b.fastestCompletionMs) {
        return a.fastestCompletionMs - b.fastestCompletionMs;
      }
    } else if (a.fastestCompletionMs !== null) {
      return -1;
    } else if (b.fastestCompletionMs !== null) {
      return 1;
    }
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return list.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));
}
