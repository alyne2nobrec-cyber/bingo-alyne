import type { WinnerRecord } from './bingo';
import {
  DEFAULT_GENERAL_RANKING_SETTINGS,
  GENERAL_RANKING_GAME_KEYS,
  GENERAL_RANKING_GAME_LABELS,
  type AlphabetCumulativeRankingEntry,
  type CorreioRankingEntry,
  type GeneralRankingEntry,
  type GeneralRankingGameBreakdown,
  type GeneralRankingGameKey,
  type GeneralRankingGameStatus,
  type GeneralRankingMethod,
  type GeneralRankingSettings,
  type GeneralRankingTieBreakerRule,
  type GeneralWinnerDeclaration,
  type PhotoRankingEntry,
  type QuizRankingEntry,
} from './games';

const FLOAT_EPSILON = 0.001;
const PLACEMENT_POINTS_BY_RANK = [10, 7, 5, 3, 2] as const;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= FLOAT_EPSILON;
}

/**
 * Normaliza e valida as configurações do Ranking Geral:
 * pesos na faixa [0, 3] em incrementos de 0.5, pontos por Bingo >= 0 e método válido.
 */
export function sanitizeGeneralRankingSettings(
  raw?: Partial<GeneralRankingSettings> | null,
): GeneralRankingSettings {
  const method: GeneralRankingMethod = raw?.method === 'placement' ? 'placement' : 'normalized';

  const weights: Record<GeneralRankingGameKey, number> = {
    ...DEFAULT_GENERAL_RANKING_SETTINGS.weights,
  };
  const includedGames: Record<GeneralRankingGameKey, boolean> = {
    ...DEFAULT_GENERAL_RANKING_SETTINGS.includedGames,
  };

  for (const key of GENERAL_RANKING_GAME_KEYS) {
    const rawWeight = raw?.weights?.[key];
    if (typeof rawWeight === 'number' && Number.isFinite(rawWeight)) {
      const clamped = Math.max(0, Math.min(3, rawWeight));
      weights[key] = Math.round(clamped * 2) / 2;
    }
    if (typeof raw?.includedGames?.[key] === 'boolean') {
      includedGames[key] = Boolean(raw.includedGames[key]);
    }
  }

  let bingoPointsPerWin = DEFAULT_GENERAL_RANKING_SETTINGS.bingoPointsPerWin;
  if (typeof raw?.bingoPointsPerWin === 'number' && Number.isFinite(raw.bingoPointsPerWin)) {
    bingoPointsPerWin = Math.max(0, Math.min(10000, Math.round(raw.bingoPointsPerWin)));
  }

  const published = typeof raw?.published === 'boolean' ? raw.published : false;

  return {
    method,
    weights,
    bingoPointsPerWin,
    published,
    includedGames,
  };
}

export interface GeneralRankingParticipantInput {
  id: string;
  name: string;
  bingoMarkedCount?: number;
}

export interface GeneralRankingGamesStatusInput {
  bingoStatus: 'active' | 'closed';
  quizStatus: 'open' | 'closed';
  quizShowRanking: boolean;
  photosStatus: 'open' | 'closed';
  photosHasWinner: boolean;
  photosShowRanking: boolean;
  correioStatus: 'open' | 'closed';
  correioHasWinner: boolean;
  correioShowRanking: boolean;
  alphabetRoundStatus: 'waiting' | 'running' | 'closed' | 'published';
  alphabetPublishedRoundsCount: number;
}

export interface ComputeGeneralRankingInput {
  settings: GeneralRankingSettings;
  participants: GeneralRankingParticipantInput[];
  bingoWinners: WinnerRecord[];
  quizRanking: QuizRankingEntry[];
  photoRanking: PhotoRankingEntry[];
  correioRanking: CorreioRankingEntry[];
  alphabetCumulativeRanking: AlphabetCumulativeRankingEntry[];
  gamesStatus: GeneralRankingGamesStatusInput;
}

export interface ComputeGeneralRankingOutput {
  settings: GeneralRankingSettings;
  games: GeneralRankingGameStatus[];
  isPartial: boolean;
  ranking: GeneralRankingEntry[];
  tiedFirstPlaceIds: string[];
  hasAutomaticTieAtFirst: boolean;
}

function computeGamePlacements(
  rows: Array<{ participantId: string; raw: number; participated: boolean }>,
  method: GeneralRankingMethod,
  weight: number,
  enabled: boolean,
): {
  maxRaw: number;
  participantsWithScoreCount: number;
  breakdownByPid: Map<string, GeneralRankingGameBreakdown>;
} {
  const maxRaw = rows.reduce((max, row) => Math.max(max, row.raw), 0);
  const scorers = rows
    .filter((row) => row.raw > 0)
    .sort((a, b) => b.raw - a.raw);

  // Ranking de competição (1, 1, 3) apenas entre quem pontuou > 0 no jogo.
  const rankByPid = new Map<string, number>();
  let currentRank = 0;
  let lastScore: number | null = null;
  for (let i = 0; i < scorers.length; i += 1) {
    const item = scorers[i];
    if (lastScore === null || !approxEqual(item.raw, lastScore)) {
      currentRank = i + 1;
      lastScore = item.raw;
    }
    rankByPid.set(item.participantId, currentRank);
  }

  const breakdownByPid = new Map<string, GeneralRankingGameBreakdown>();
  for (const row of rows) {
    const gameRank = rankByPid.get(row.participantId) ?? null;

    let basePoints = 0;
    if (enabled && maxRaw > 0) {
      if (method === 'normalized') {
        basePoints = row.raw > 0 ? round2((row.raw / maxRaw) * 100) : 0;
      } else {
        // Por colocação: 1º=10, 2º=7, 3º=5, 4º=3, 5º=2, demais que participaram=1, não participou=0.
        // Quem participou mas terminou com 0 pontos recebe pontuação de participação (1 pt),
        // nunca pontuação de pódio na frente/no lugar de quem pontuou positivo.
        if (gameRank !== null) {
          basePoints = gameRank <= 5 ? PLACEMENT_POINTS_BY_RANK[gameRank - 1] : 1;
        } else if (row.participated) {
          basePoints = 1;
        } else {
          basePoints = 0;
        }
      }
    }

    const points = enabled ? round2(basePoints * weight) : 0;

    breakdownByPid.set(row.participantId, {
      raw: round2(row.raw),
      basePoints,
      points,
      gameRank,
      participated: row.participated,
    });
  }

  return {
    maxRaw: round2(maxRaw),
    participantsWithScoreCount: scorers.length,
    breakdownByPid,
  };
}

/**
 * Consolida os rankings já calculados de todos os 5 jogos por participantId.
 * Regra de justiça: nunca recalcula regras internas dos jogos, nunca quebra empate
 * por ordem alfabética e marca o placar como PARCIAL enquanto houver jogo ativo.
 */
export function computeGeneralRanking(
  input: ComputeGeneralRankingInput,
): ComputeGeneralRankingOutput {
  const settings = sanitizeGeneralRankingSettings(input.settings);

  // Mapas indexados por participantId para consulta O(1) sem depender de nome.
  const bingoWinsCountByPid = new Map<string, number>();
  for (const winner of input.bingoWinners) {
    bingoWinsCountByPid.set(
      winner.participantId,
      (bingoWinsCountByPid.get(winner.participantId) ?? 0) + 1,
    );
  }

  const quizByPid = new Map<string, QuizRankingEntry>();
  for (const entry of input.quizRanking) {
    quizByPid.set(entry.participantId, entry);
  }

  const photosByPid = new Map<string, PhotoRankingEntry>();
  for (const entry of input.photoRanking) {
    photosByPid.set(entry.participantId, entry);
  }

  const correioByPid = new Map<string, CorreioRankingEntry>();
  for (const entry of input.correioRanking) {
    correioByPid.set(entry.participantId, entry);
  }

  const alphabetByPid = new Map<string, AlphabetCumulativeRankingEntry>();
  for (const entry of input.alphabetCumulativeRanking) {
    alphabetByPid.set(entry.participantId, entry);
  }

  // Lista única de participantes conhecidos (inclui quem não jogou algum módulo).
  const participantsMap = new Map<string, GeneralRankingParticipantInput>();
  for (const p of input.participants) {
    participantsMap.set(p.id, p);
  }
  const participants = Array.from(participantsMap.values());

  // Extrai pontuação bruta e participação de cada jogo para cada participante.
  const rawRowsByGame: Record<
    GeneralRankingGameKey,
    Array<{ participantId: string; raw: number; participated: boolean }>
  > = {
    bingo: [],
    quiz: [],
    photos: [],
    correio: [],
    alphabet: [],
  };

  for (const p of participants) {
    const winsCount = bingoWinsCountByPid.get(p.id) ?? 0;
    const bingoRaw = winsCount * settings.bingoPointsPerWin;
    rawRowsByGame.bingo.push({
      participantId: p.id,
      raw: bingoRaw,
      participated: winsCount > 0 || (p.bingoMarkedCount ?? 0) > 0,
    });

    const quizEntry = quizByPid.get(p.id);
    rawRowsByGame.quiz.push({
      participantId: p.id,
      raw: quizEntry ? quizEntry.score : 0,
      participated: Boolean(quizEntry && (quizEntry.answeredCount > 0 || quizEntry.score > 0)),
    });

    const photoEntry = photosByPid.get(p.id);
    rawRowsByGame.photos.push({
      participantId: p.id,
      raw: photoEntry ? photoEntry.totalScore : 0,
      participated: Boolean(photoEntry && (photoEntry.photoCount > 0 || photoEntry.totalScore > 0)),
    });

    const correioEntry = correioByPid.get(p.id);
    rawRowsByGame.correio.push({
      participantId: p.id,
      raw: correioEntry ? correioEntry.totalScore : 0,
      participated: Boolean(correioEntry),
    });

    const alphabetEntry = alphabetByPid.get(p.id);
    rawRowsByGame.alphabet.push({
      participantId: p.id,
      raw: alphabetEntry ? alphabetEntry.totalScore : 0,
      participated: Boolean(alphabetEntry && alphabetEntry.roundsPlayed > 0),
    });
  }

  const enabledGames = GENERAL_RANKING_GAME_KEYS.filter(
    (key) => settings.includedGames[key] && settings.weights[key] > 0,
  );

  const computedByGame = {} as Record<
    GeneralRankingGameKey,
    ReturnType<typeof computeGamePlacements>
  >;

  for (const key of GENERAL_RANKING_GAME_KEYS) {
    const enabled = settings.includedGames[key] && settings.weights[key] > 0;
    computedByGame[key] = computeGamePlacements(
      rawRowsByGame[key],
      settings.method,
      settings.weights[key],
      enabled,
    );
  }

  // Determina o(s) jogo(s) habilitado(s) de maior peso para o critério de desempate (3).
  const maxEnabledWeight =
    enabledGames.length > 0
      ? Math.max(...enabledGames.map((key) => settings.weights[key]))
      : 0;
  const highestWeightGames = enabledGames.filter((key) =>
    approxEqual(settings.weights[key], maxEnabledWeight),
  );

  const entries: GeneralRankingEntry[] = participants.map((p) => {
    const perGame = {} as Record<GeneralRankingGameKey, GeneralRankingGameBreakdown>;
    let total = 0;
    let firstPlaces = 0;
    let podiums = 0;

    for (const key of GENERAL_RANKING_GAME_KEYS) {
      const breakdown = computedByGame[key].breakdownByPid.get(p.id) ?? {
        raw: 0,
        basePoints: 0,
        points: 0,
        gameRank: null,
        participated: false,
      };
      perGame[key] = breakdown;

      const enabled = settings.includedGames[key] && settings.weights[key] > 0;
      if (enabled) {
        total += breakdown.points;
        if (breakdown.raw > 0 && breakdown.gameRank === 1) {
          firstPlaces += 1;
        }
        if (breakdown.raw > 0 && breakdown.gameRank !== null && breakdown.gameRank <= 3) {
          podiums += 1;
        }
      }
    }

    // Desempate (3): maior pontuação normalizada no jogo de maior peso
    // (se vários jogos dividem o maior peso, considera o melhor desempenho normalizado entre eles).
    let highestWeightNormalizedScore = 0;
    for (const key of highestWeightGames) {
      const maxRaw = computedByGame[key].maxRaw;
      const raw = perGame[key].raw;
      if (maxRaw > 0 && raw > 0) {
        highestWeightNormalizedScore = Math.max(
          highestWeightNormalizedScore,
          round2((raw / maxRaw) * 100),
        );
      }
    }

    return {
      rank: 1,
      participantId: p.id,
      name: p.name,
      perGame,
      total: round2(total),
      firstPlaces,
      podiums,
      highestWeightNormalizedScore: round2(highestWeightNormalizedScore),
    };
  });

  // Ordenação estrita pelos critérios 1 -> 2 -> 3 (nome serve apenas para estabilidade visual).
  entries.sort((a, b) => {
    if (!approxEqual(b.total, a.total)) return b.total - a.total;
    if (b.firstPlaces !== a.firstPlaces) return b.firstPlaces - a.firstPlaces;
    if (b.podiums !== a.podiums) return b.podiums - a.podiums;
    if (!approxEqual(b.highestWeightNormalizedScore, a.highestWeightNormalizedScore)) {
      return b.highestWeightNormalizedScore - a.highestWeightNormalizedScore;
    }
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  // Ranking de competição (1, 1, 3) preservando empates reais nos 4 critérios numéricos.
  let currentRank = 1;
  for (let i = 0; i < entries.length; i += 1) {
    if (i > 0) {
      const prev = entries[i - 1];
      const curr = entries[i];
      const isSameStanding =
        approxEqual(prev.total, curr.total) &&
        prev.firstPlaces === curr.firstPlaces &&
        prev.podiums === curr.podiums &&
        approxEqual(prev.highestWeightNormalizedScore, curr.highestWeightNormalizedScore);
      if (!isSameStanding) {
        currentRank = i + 1;
      }
    }
    entries[i].rank = currentRank;
  }

  const topScore = entries.length > 0 ? entries[0].total : 0;
  const tiedFirstPlaceEntries =
    topScore > 0 ? entries.filter((entry) => entry.rank === 1) : [];
  const tiedFirstPlaceIds =
    tiedFirstPlaceEntries.length > 1
      ? tiedFirstPlaceEntries.map((entry) => entry.participantId)
      : [];

  const statusByKey: Record<
    GeneralRankingGameKey,
    { finished: boolean; rankingVisibleToPlayers: boolean }
  > = {
    bingo: {
      finished: input.gamesStatus.bingoStatus === 'closed',
      rankingVisibleToPlayers: true,
    },
    quiz: {
      finished: input.gamesStatus.quizStatus === 'closed',
      rankingVisibleToPlayers:
        input.gamesStatus.quizStatus === 'closed' || input.gamesStatus.quizShowRanking,
    },
    photos: {
      finished:
        input.gamesStatus.photosHasWinner || input.gamesStatus.photosStatus === 'closed',
      rankingVisibleToPlayers:
        input.gamesStatus.photosHasWinner || input.gamesStatus.photosShowRanking,
    },
    correio: {
      finished:
        input.gamesStatus.correioHasWinner || input.gamesStatus.correioStatus === 'closed',
      rankingVisibleToPlayers:
        input.gamesStatus.correioHasWinner || input.gamesStatus.correioShowRanking,
    },
    alphabet: {
      finished:
        input.gamesStatus.alphabetPublishedRoundsCount > 0 &&
        input.gamesStatus.alphabetRoundStatus !== 'running' &&
        input.gamesStatus.alphabetRoundStatus !== 'closed',
      rankingVisibleToPlayers: input.gamesStatus.alphabetPublishedRoundsCount > 0,
    },
  };

  const games: GeneralRankingGameStatus[] = GENERAL_RANKING_GAME_KEYS.map((key) => {
    const info = statusByKey[key];
    const included = settings.includedGames[key] && settings.weights[key] > 0;
    return {
      key,
      label: GENERAL_RANKING_GAME_LABELS[key],
      status: info.finished ? 'finished' : 'in_progress',
      statusLabel: info.finished ? 'Encerrado' : 'Em andamento',
      rankingVisibleToPlayers: info.rankingVisibleToPlayers,
      weight: settings.weights[key],
      included,
      maxRawScore: computedByGame[key].maxRaw,
      participantsWithScoreCount: computedByGame[key].participantsWithScoreCount,
    };
  });

  const isPartial = games.some((g) => g.included && g.status === 'in_progress');

  return {
    settings,
    games,
    isPartial,
    ranking: entries,
    tiedFirstPlaceIds,
    hasAutomaticTieAtFirst: tiedFirstPlaceIds.length > 1,
  };
}

/**
 * Gera o snapshot imutável do vencedor geral declarado pelo organizador.
 */
export function resolveGeneralWinnerDeclaration(params: {
  computed: ComputeGeneralRankingOutput;
  tieBreakerRule: GeneralRankingTieBreakerRule;
  manualParticipantIds?: string[];
  declaredAt?: string;
}): GeneralWinnerDeclaration {
  const { computed, tieBreakerRule, manualParticipantIds, declaredAt } = params;
  if (computed.ranking.length === 0 || computed.ranking[0].total <= 0) {
    throw new Error('Ainda não há pontuação registrada para declarar o vencedor geral.');
  }

  let winners = computed.ranking.filter((entry) => entry.rank === 1);
  if (winners.length > 1 && tieBreakerRule === 'manual') {
    const selectedIds = new Set(
      (manualParticipantIds ?? []).filter((id) =>
        winners.some((winner) => winner.participantId === id),
      ),
    );
    if (selectedIds.size === 0) {
      throw new Error('Selecione ao menos um participante empatado no 1º lugar.');
    }
    winners = winners.filter((winner) => selectedIds.has(winner.participantId));
  }

  return {
    isTie: winners.length > 1,
    tieBreakerRule,
    winners: winners.map((w) => ({
      ...w,
      perGame: { ...w.perGame },
    })),
    declaredAt: declaredAt ?? new Date().toISOString(),
    method: computed.settings.method,
    weights: { ...computed.settings.weights },
    bingoPointsPerWin: computed.settings.bingoPointsPerWin,
    includedGames: { ...computed.settings.includedGames },
    isPartial: computed.isPartial,
    gamesSnapshot: computed.games.map((g) => ({ ...g })),
    rankingSnapshot: computed.ranking.map((entry) => ({
      ...entry,
      perGame: { ...entry.perGame },
    })),
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Monta CSV compatível com Excel (UTF-8 com BOM) contendo bruto e ponderado por jogo.
 */
export function buildGeneralRankingCsv(
  ranking: GeneralRankingEntry[],
  games: GeneralRankingGameStatus[],
): string {
  const header: string[] = ['Posicao', 'Participante'];
  for (const game of games) {
    header.push(`${game.label} (Bruto)`);
    header.push(`${game.label} (Ponderado)`);
  }
  header.push('1os Lugares', 'Podios Top 3', 'Total Geral');

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const entry of ranking) {
    const row: Array<string | number> = [`${entry.rank}º`, entry.name];
    for (const game of games) {
      const b = entry.perGame[game.key];
      row.push(b ? b.raw : 0);
      row.push(b ? b.points : 0);
    }
    row.push(entry.firstPlaces, entry.podiums, entry.total);
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
