export const GRID_SIZE = 3;
export const FREE_CELL_INDEX = 4;
export const FREE_CELL_TEXT = 'LIVRE 🎉';
export const TOTAL_CELLS = 9;
export const MARKABLE_CELLS_COUNT = 8;

export const BINGO_PHRASES: readonly string[] = [
  'Já ouviu a Alyne falar de Deus.',
  'Já recebeu áudio longo dela.',
  'Já viu a Alyne falando de corrida.',
  'Conhece uma história antiga da Alyne.',
  'Já tirou foto com a aniversariante.',
  'Conhece alguém da UFF.',
  'Já ouviu a Alyne falar de trabalho.',
  'Já deu conselho para a Alyne.',
  'Já recebeu mensagem dela fora de hora.',
  'Já ouviu uma opinião forte dela.',
  'Está aqui desde o começo da festa.',
  'Já elogiou alguma coisa da casa nova.',
  'Já participou de uma competição em festa.',
  'Veio de longe para comemorar.',
  'Conhece a Alyne há mais de cinco anos.',
  'Já riu de uma história dela.',
  'Já ajudou alguém a organizar alguma coisa.',
  'Já ganhou um presente engraçado.',
  'Já cantou junto com a música que tocou.',
  'Está torcendo para ganhar um brinde.',
  'Já falou "só mais cinco minutinhos".',
  'Acredita que é muito competitivo.',
  'Já comprou algo por impulso.',
  'Veio preparado para comer.',
  'Já ouviu a Alyne falar que é engenheira.',
  'Já ouviu alguma reclamação sobre política.',
  'Já ouviu a Alyne falar que vai correr.',
  'Já viu a Alyne empolgada com algum projeto.',
  'Já conhece algum meme que ela mandou.',
  'Já ouviu a Alyne falar que precisa descansar.',
  'Já conversou com a Alyne sobre algum plano futuro.',
  'Já viu a Alyne defendendo alguma opinião com convicção.',
  'Já ouviu a Alyne falar de uma viagem.',
  'Já viu a Alyne tentando organizar alguma coisa.',
  'Já ouviu falar de algum perrengue que ela passou.',
  'Já viu a Alyne fazendo alguma coisa inesperada.',
  'Já ouviu a Alyne falar sobre a maratona.',
  'Já recebeu indicação de algo da Alyne.',
  'Já discutiu algum assunto aleatório com ela.',
  'Já percebeu que a Alyne fala gesticulando.',
];

export interface WinningLine {
  label: string;
  indices: number[];
}

export const WINNING_LINES: readonly WinningLine[] = [
  { label: 'Linha 1', indices: [0, 1, 2] },
  { label: 'Linha 2', indices: [3, 4, 5] },
  { label: 'Linha 3', indices: [6, 7, 8] },
  { label: 'Coluna A', indices: [0, 3, 6] },
  { label: 'Coluna L', indices: [1, 4, 7] },
  { label: 'Coluna Y', indices: [2, 5, 8] },
  { label: 'Diagonal principal', indices: [0, 4, 8] },
  { label: 'Diagonal secundária', indices: [2, 4, 6] },
];

export type ClaimStatus = 'none' | 'pending' | 'validated' | 'rejected';
export type GameStatus = 'active' | 'closed';

export interface Participant {
  id: string;
  roundNumber: number;
  name: string;
  recoveryCode: string;
  card: string[];
  marked: number[];
  markedCount: number;
  claimStatus: ClaimStatus;
  winningLine: WinningLine | null;
  claimAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WinnerRecord {
  id: string;
  roundNumber: number;
  participantId: string;
  participantName: string;
  winningLineLabel: string;
  winningLineIndices: number[];
  card: string[];
  marked: number[];
  validatedAt: string;
}

export interface PublicGameState {
  roundNumber: number;
  status: GameStatus;
  participantCount: number;
  pendingClaimsCount: number;
  winners: WinnerRecord[];
  latestWinner: WinnerRecord | null;
  drawnPhrases: string[];
}

const VALID_BINGO_PHRASE_SET = new Set<string>(BINGO_PHRASES);

export function normalizeDrawnPhrases(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    if (typeof item === 'string' && VALID_BINGO_PHRASE_SET.has(item) && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

export function getRemainingBingoPhrases(drawnPhrases: readonly string[]): string[] {
  const drawnSet = new Set(drawnPhrases);
  return BINGO_PHRASES.filter((phrase) => !drawnSet.has(phrase));
}

export interface RecoveryCandidate {
  id: string;
  name: string;
  recoveryCode: string;
  markedCount: number;
  createdAt: string;
}

export function normalizeMarked(marked: number[]): number[] {
  const set = new Set<number>();
  for (const idx of marked) {
    if (Number.isInteger(idx) && idx >= 0 && idx < TOTAL_CELLS) {
      set.add(idx);
    }
  }
  set.add(FREE_CELL_INDEX);
  return Array.from(set).sort((a, b) => a - b);
}

export function countMarkedNonFree(marked: number[]): number {
  let count = 0;
  for (const idx of new Set(marked)) {
    if (idx !== FREE_CELL_INDEX && idx >= 0 && idx < TOTAL_CELLS) {
      count += 1;
    }
  }
  return count;
}

export function findWinningLines(marked: number[]): WinningLine[] {
  const markedSet = new Set(normalizeMarked(marked));
  return WINNING_LINES.filter((line) =>
    line.indices.every((index) => markedSet.has(index)),
  );
}

export function getBestAlmostLineCount(marked: number[]): number {
  const markedSet = new Set(normalizeMarked(marked));
  let maxMatched = 0;
  for (const line of WINNING_LINES) {
    let matched = 0;
    for (const index of line.indices) {
      if (markedSet.has(index)) {
        matched += 1;
      }
    }
    if (matched > maxMatched) {
      maxMatched = matched;
    }
  }
  return maxMatched;
}

export function shufflePhrases(phrases: readonly string[]): string[] {
  const copy = [...phrases];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j];
    copy[j] = temp;
  }
  return copy;
}

export function generateUniqueCard(existingSignatures: Set<string>): {
  cells: string[];
  signature: string;
} {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const picked = shufflePhrases(BINGO_PHRASES).slice(0, MARKABLE_CELLS_COUNT);
    const cells = [
      ...picked.slice(0, FREE_CELL_INDEX),
      FREE_CELL_TEXT,
      ...picked.slice(FREE_CELL_INDEX),
    ];
    const signature = picked.join('|');
    if (!existingSignatures.has(signature)) {
      return { cells, signature };
    }
  }
  const picked = shufflePhrases(BINGO_PHRASES).slice(0, MARKABLE_CELLS_COUNT);
  return {
    cells: [
      ...picked.slice(0, FREE_CELL_INDEX),
      FREE_CELL_TEXT,
      ...picked.slice(FREE_CELL_INDEX),
    ],
    signature: picked.join('|'),
  };
}

export const LEGACY_5X5_TO_3X3_INDICES = [6, 7, 8, 11, 12, 13, 16, 17, 18] as const;

export function projectCardTo3x3(
  rawCard: readonly string[],
  rawMarked: readonly number[],
): {
  card: string[];
  marked: number[];
  isLegacy25: boolean;
} {
  if (rawCard.length === TOTAL_CELLS) {
    return {
      card: [...rawCard],
      marked: normalizeMarked([...rawMarked]),
      isLegacy25: false,
    };
  }
  if (rawCard.length === 25) {
    const card3x3 = LEGACY_5X5_TO_3X3_INDICES.map((legacyIdx) =>
      legacyIdx === 12 ? FREE_CELL_TEXT : rawCard[legacyIdx] ?? '',
    );
    const legacyTo3x3 = new Map<number, number>(
      LEGACY_5X5_TO_3X3_INDICES.map((legacyIdx, idx3x3) => [legacyIdx, idx3x3]),
    );
    const mappedMarked: number[] = [FREE_CELL_INDEX];
    for (const idx of rawMarked) {
      const mapped = legacyTo3x3.get(idx);
      if (mapped !== undefined) {
        mappedMarked.push(mapped);
      }
    }
    return {
      card: card3x3,
      marked: normalizeMarked(mappedMarked),
      isLegacy25: true,
    };
  }
  const fallback = generateUniqueCard(new Set());
  return {
    card: fallback.cells,
    marked: [FREE_CELL_INDEX],
    isLegacy25: false,
  };
}
