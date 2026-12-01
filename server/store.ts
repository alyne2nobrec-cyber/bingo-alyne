import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  FREE_CELL_INDEX,
  TOTAL_CELLS,
  countMarkedNonFree,
  findWinningLines,
  generateUniqueCard,
  getRemainingBingoPhrases,
  normalizeDrawnPhrases,
  normalizeMarked,
  type ClaimStatus,
  type GameStatus,
  type Participant,
  type PublicGameState,
  type RecoveryCandidate,
  type WinnerRecord,
  type WinningLine,
} from '../src/shared/bingo.ts';
import {
  ALPHABET_SCORING_CONFIG,
  DEFAULT_GENERAL_RANKING_SETTINGS,
  INITIAL_QUIZ_QUESTIONS,
  type AdminAlphabetState,
  type AdminCorreioState,
  type AdminGeneralRankingState,
  type AdminPhotosState,
  type AdminQuizState,
  type AlphabetAnswerRecord,
  type AlphabetCompletedPlayerInfo,
  type AlphabetCumulativeRankingEntry,
  type AlphabetDictionaryStatus,
  type AlphabetPlayerAnswerPublic,
  type AlphabetRound,
  type AlphabetRoundRankingEntry,
  type CompetitionStatus,
  type CorreioMessagePublic,
  type CorreioRankingEntry,
  type CorreioSettings,
  type CorreioWinnerDeclaration,
  type GeneralRankingEntry,
  type GeneralRankingSettings,
  type GeneralRankingTieBreakerRule,
  type GeneralWinnerDeclaration,
  type PhotoCompetitionSettings,
  type PhotoEntryPublic,
  type PhotoRankingEntry,
  type PhotoWinnerDeclaration,
  type PublicAlphabetState,
  type PublicCorreioState,
  type PublicGeneralRankingState,
  type PublicPhotosState,
  type PublicQuizQuestion,
  type PublicQuizState,
  type QuizAnswerSummary,
  type QuizCompetitionStatus,
  type QuizParticipantReviewItem,
  type QuizQuestion,
  type QuizQuestionAdminStats,
  type QuizRankingEntry,
  type QuizSettings,
  type QuizTimerDuration,
  type SharedParticipant,
} from '../src/shared/games.ts';
import {
  buildGeneralRankingCsv,
  computeGeneralRanking,
  resolveGeneralWinnerDeclaration,
  sanitizeGeneralRankingSettings,
} from '../src/shared/generalRanking.ts';
import {
  drawRoundLetters,
  normalizeAlphabetWord,
  scoreAlphabetRound,
  computeCumulativeAlphabetRanking,
  validateAlphabetWordInput,
  validateRoundLetters,
} from '../src/shared/alphabet.ts';
import {
  deleteImageFromCloudinary,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
} from './cloudinary.ts';
import { checkWord, hasDictionaryWord } from './dictionary.ts';
import { doc, getDoc } from 'firebase/firestore/lite';
import { serverDb } from './firebaseClient.ts';
import {
  createPhotoIndexInFirestore,
  deletePhotoIndexInFirestore,
  fetchAllPhotoIndexesFromFirestore,
  updatePhotoMetadataInFirestore,
  updatePhotoScoreInFirestore,
} from './photoFirestoreIndex.ts';
import {
  fetchQuizStateFromFirestore,
  syncQuizStateToFirestore,
} from './quizFirestoreSync.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STATE_FILE = path.resolve(DATA_DIR, 'alyne-games-state.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

interface StoredParticipant extends SharedParticipant {
  nameNormalized: string;
  roundNumber: number;
  card: string[];
  cardSignature: string;
  marked: number[];
  claimStatus: ClaimStatus;
  winningLine: WinningLine | null;
  claimAt: string | null;
  updatedAt: string;
}

interface QuizAnswerRecord {
  questionId: string;
  participantId: string;
  selectedIndex: -1 | 0 | 1 | 2 | 3;
  isCorrect: boolean;
  pointsEarned: number;
  answeredAtMs: number;
}

interface QuizParticipantProgress {
  started: boolean;
  currentQuestionId: string | null;
  questionStartedAt: number | null;
  completed: boolean;
}

interface StoredPhotoEntry {
  id: string;
  participantId: string;
  ownerName?: string;
  cloudinaryPublicId?: string | null;
  cloudinaryDeleteToken?: string;
  imageUrl?: string;
  filename?: string;
  caption: string;
  createdAt: string;
}

interface StoredCorreioMessage {
  id: string;
  participantId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

interface StoreState {
  adminPin: { hash: string; salt: string } | null;
  participants: Record<string, StoredParticipant>;
  bingo: {
    roundNumber: number;
    status: GameStatus;
    winners: WinnerRecord[];
    drawnPhrases: string[];
  };
  quiz: {
    settings: QuizSettings;
    questions: QuizQuestion[];
    answers: Record<string, Record<string, QuizAnswerRecord>>;
    participantProgress: Record<string, QuizParticipantProgress>;
  };
  photos: {
    settings: PhotoCompetitionSettings;
    entries: StoredPhotoEntry[];
    votes: Record<string, Record<string, number>>;
    winnerDeclaration: PhotoWinnerDeclaration | null;
  };
  correio: {
    settings: CorreioSettings;
    messages: StoredCorreioMessage[];
    votes: Record<string, Record<string, number>>;
    editAuthorizedParticipantIds: string[];
    winnerDeclaration: CorreioWinnerDeclaration | null;
  };
  alphabet: {
    strictMode: boolean;
    currentRound: AlphabetRound;
    pastRounds: AlphabetRound[];
    answers: AlphabetAnswerRecord[];
  };
  generalRanking: {
    settings: GeneralRankingSettings;
    winnerDeclaration: GeneralWinnerDeclaration | null;
    lastUpdatedAt: string;
  };
}

function createDefaultState(): StoreState {
  return {
    adminPin: null,
    participants: {},
    bingo: {
      roundNumber: 1,
      status: 'active',
      winners: [],
      drawnPhrases: [],
    },
    quiz: {
      settings: {
        status: 'open',
        timerSeconds: 0,
        speedBonusEnabled: false,
        revealAnswersImmediately: true,
        showRanking: true,
      },
      questions: INITIAL_QUIZ_QUESTIONS.map((q) => ({
        ...q,
        options: [...q.options] as [string, string, string, string],
      })),
      answers: {},
      participantProgress: {},
    },
    photos: {
      settings: {
        status: 'open',
        uploadsOpen: true,
        votingOpen: true,
        maxPhotosPerParticipant: 5,
        showAuthors: true,
        showRanking: true,
        allowVoteEdit: true,
      },
      entries: [],
      votes: {},
      winnerDeclaration: null,
    },
    correio: {
      settings: {
        status: 'open',
        submissionsOpen: true,
        votingOpen: true,
        showAuthors: false,
        showRanking: true,
        allowVoteEdit: true,
      },
      messages: [],
      votes: {},
      editAuthorizedParticipantIds: [],
      winnerDeclaration: null,
    },
    alphabet: {
      strictMode: false,
      currentRound: {
        roundNumber: 1,
        status: 'waiting',
        durationMinutes: ALPHABET_SCORING_CONFIG.defaultRoundMinutes,
        letters: drawRoundLetters([]),
        startedAt: null,
        endsAt: null,
        closedAt: null,
        publishedAt: null,
        merges: {},
      },
      pastRounds: [],
      answers: [],
    },
    generalRanking: {
      settings: sanitizeGeneralRankingSettings(DEFAULT_GENERAL_RANKING_SETTINGS),
      winnerDeclaration: null,
      lastUpdatedAt: new Date().toISOString(),
    },
  };
}

function loadStateFromDisk(): StoreState {
  const defaults = createDefaultState();
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return defaults;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    const rawParticipants = parsed.participants ?? defaults.participants;
    const migratedParticipants: Record<string, StoredParticipant> = {};
    const seenSignatures = new Set<string>();
    for (const [pid, p] of Object.entries(rawParticipants)) {
      if (Array.isArray(p.card) && p.card.length === TOTAL_CELLS) {
        if (p.cardSignature) seenSignatures.add(p.cardSignature);
        migratedParticipants[pid] = {
          ...p,
          marked: normalizeMarked(p.marked),
        };
      } else {
        const { cells, signature } = generateUniqueCard(seenSignatures);
        seenSignatures.add(signature);
        migratedParticipants[pid] = {
          ...p,
          card: cells,
          cardSignature: signature,
          marked: [FREE_CELL_INDEX],
          claimStatus: 'none',
          winningLine: null,
          claimAt: null,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    return {
      adminPin: parsed.adminPin ?? defaults.adminPin,
      participants: migratedParticipants,
      bingo: {
        ...defaults.bingo,
        ...(parsed.bingo || {}),
        winners: Array.isArray(parsed.bingo?.winners) ? parsed.bingo.winners : [],
        drawnPhrases: normalizeDrawnPhrases(parsed.bingo?.drawnPhrases),
      },
      quiz: (() => {
        const legacyQuiz = parsed.quiz as
          | (Partial<StoreState['quiz']> & { phase?: string })
          | undefined;
        const isLegacyLive =
          Boolean(legacyQuiz && 'phase' in legacyQuiz) &&
          legacyQuiz?.settings?.revealAnswersImmediately === undefined;
        return {
          ...defaults.quiz,
          settings: {
            ...defaults.quiz.settings,
            ...(isLegacyLive ? {} : parsed.quiz?.settings || {}),
            status:
              parsed.quiz?.settings?.status === 'closed' || legacyQuiz?.phase === 'finished'
                ? 'closed'
                : 'open',
            timerSeconds: isLegacyLive
              ? 0
              : ([0, 10, 15, 20, 30] as QuizTimerDuration[]).includes(
                    (parsed.quiz?.settings?.timerSeconds ?? 0) as QuizTimerDuration,
                  )
                ? (parsed.quiz?.settings?.timerSeconds as QuizTimerDuration)
                : 0,
          },
          questions:
            Array.isArray(parsed.quiz?.questions) && parsed.quiz.questions.length > 0
              ? parsed.quiz.questions
              : defaults.quiz.questions,
          answers: parsed.quiz?.answers ?? {},
          participantProgress: parsed.quiz?.participantProgress ?? {},
        };
      })(),
      photos: {
        ...defaults.photos,
        ...(parsed.photos || {}),
        settings: {
          ...defaults.photos.settings,
          ...(parsed.photos?.settings || {}),
        },
        entries: Array.isArray(parsed.photos?.entries) ? parsed.photos.entries : [],
        votes: parsed.photos?.votes ?? {},
        winnerDeclaration: parsed.photos?.winnerDeclaration ?? null,
      },
      correio: {
        ...defaults.correio,
        ...(parsed.correio || {}),
        settings: {
          ...defaults.correio.settings,
          ...(parsed.correio?.settings || {}),
        },
        messages: Array.isArray(parsed.correio?.messages) ? parsed.correio.messages : [],
        votes: parsed.correio?.votes ?? {},
        editAuthorizedParticipantIds: Array.isArray(parsed.correio?.editAuthorizedParticipantIds)
          ? parsed.correio.editAuthorizedParticipantIds
          : [],
        winnerDeclaration: parsed.correio?.winnerDeclaration ?? null,
      },
      alphabet: {
        strictMode: Boolean(parsed.alphabet?.strictMode),
        currentRound: parsed.alphabet?.currentRound
          ? {
              ...defaults.alphabet.currentRound,
              ...parsed.alphabet.currentRound,
              letters: Array.isArray(parsed.alphabet.currentRound.letters) && parsed.alphabet.currentRound.letters.length === ALPHABET_SCORING_CONFIG.lettersPerRound
                ? parsed.alphabet.currentRound.letters
                : defaults.alphabet.currentRound.letters,
              merges: parsed.alphabet.currentRound.merges ?? {},
            }
          : defaults.alphabet.currentRound,
        pastRounds: Array.isArray(parsed.alphabet?.pastRounds) ? parsed.alphabet.pastRounds : [],
        answers: Array.isArray(parsed.alphabet?.answers) ? parsed.alphabet.answers : [],
      },
      generalRanking: {
        settings: sanitizeGeneralRankingSettings(parsed.generalRanking?.settings),
        winnerDeclaration: parsed.generalRanking?.winnerDeclaration ?? null,
        lastUpdatedAt:
          typeof parsed.generalRanking?.lastUpdatedAt === 'string'
            ? parsed.generalRanking.lastUpdatedAt
            : defaults.generalRanking.lastUpdatedAt,
      },
    };
  } catch (err) {
    console.warn('Could not load persisted state, starting fresh:', err);
    return defaults;
  }
}

export const store: StoreState = loadStateFromDisk();

let persistTimer: NodeJS.Timeout | null = null;
let persistChain: Promise<void> = Promise.resolve();

export function flushPersistSync(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    const tmpFile = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store), 'utf8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to flush store synchronously:', err);
  }
}

export function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const snapshot = JSON.stringify(store);
    persistChain = persistChain
      .then(async () => {
        const tmpFile = `${STATE_FILE}.tmp`;
        await fs.promises.writeFile(tmpFile, snapshot, 'utf8');
        await fs.promises.rename(tmpFile, STATE_FILE);
      })
      .catch((err) => {
        console.error('Failed to persist store:', err);
      });
  }, 80);
}

function normalizeGuestName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function createId(): string {
  return crypto.randomUUID();
}

function generateRecoveryCode(existingCodes: Set<string>): string {
  for (let i = 0; i < 50; i += 1) {
    const code = `ALY-${Math.floor(100 + Math.random() * 900)}`;
    if (!existingCodes.has(code)) return code;
  }
  return `ALY-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function toBingoParticipant(p: StoredParticipant): Participant {
  const marked = normalizeMarked(p.marked);
  return {
    id: p.id,
    roundNumber: p.roundNumber,
    name: p.name,
    recoveryCode: p.recoveryCode,
    card: p.card,
    marked,
    markedCount: countMarkedNonFree(marked),
    claimStatus: p.claimStatus,
    winningLine: p.winningLine,
    claimAt: p.claimAt,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

/* ============================================================================
 * ADMIN PIN FALLBACK (WHEN FIRESTORE IS NOT CONFIGURED)
 * ============================================================================ */

export function getLocalAdminPin(): { hash: string; salt: string } | null {
  return store.adminPin;
}

export function setLocalAdminPin(hash: string, salt: string): void {
  store.adminPin = { hash, salt };
  flushPersistSync();
}

/* ============================================================================
 * SHARED PARTICIPANTS + SERVER-BACKED BINGO FALLBACK
 * ============================================================================ */

export function syncParticipantRecord(input: {
  id: string;
  name: string;
  recoveryCode: string;
  createdAt?: string;
}): SharedParticipant {
  const cleanId = input.id.trim();
  const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 40);
  const cleanCode = input.recoveryCode.trim().toUpperCase().slice(0, 16);

  if (!cleanId || cleanId.length < 4 || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    throw new Error('Identificação de participante inválida.');
  }
  if (cleanName.length < 2) {
    throw new Error('Nome inválido.');
  }

  const existing = store.participants[cleanId];
  if (existing) {
    if (existing.name !== cleanName || existing.recoveryCode !== cleanCode) {
      existing.name = cleanName;
      existing.nameNormalized = normalizeGuestName(cleanName);
      existing.recoveryCode = cleanCode || existing.recoveryCode;
      existing.updatedAt = new Date().toISOString();
      schedulePersist();
    }
    return {
      id: existing.id,
      name: existing.name,
      recoveryCode: existing.recoveryCode,
      createdAt: existing.createdAt,
    };
  }

  const now = new Date().toISOString();
  const existingSignatures = new Set(
    Object.values(store.participants).map((p) => p.cardSignature),
  );
  const { cells, signature } = generateUniqueCard(existingSignatures);
  const created: StoredParticipant = {
    id: cleanId,
    name: cleanName,
    nameNormalized: normalizeGuestName(cleanName),
    recoveryCode:
      cleanCode ||
      generateRecoveryCode(new Set(Object.values(store.participants).map((p) => p.recoveryCode))),
    roundNumber: store.bingo.roundNumber,
    card: cells,
    cardSignature: signature,
    marked: [FREE_CELL_INDEX],
    claimStatus: 'none',
    winningLine: null,
    claimAt: null,
    createdAt: input.createdAt || now,
    updatedAt: now,
  };
  store.participants[cleanId] = created;
  schedulePersist();

  return {
    id: created.id,
    name: created.name,
    recoveryCode: created.recoveryCode,
    createdAt: created.createdAt,
  };
}

export function getParticipantById(id: string): StoredParticipant | null {
  return store.participants[id] ?? null;
}

const participantHydrationInFlight = new Map<string, Promise<StoredParticipant | null>>();

export async function ensureParticipantLoaded(id: string): Promise<StoredParticipant | null> {
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId || !/^[a-zA-Z0-9_-]{4,128}$/.test(cleanId)) {
    return null;
  }
  const existing = store.participants[cleanId];
  if (existing) return existing;
  if (!serverDb) return null;

  const inflight = participantHydrationInFlight.get(cleanId);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const snap = await getDoc(doc(serverDb, 'participants', cleanId));
      if (!snap.exists()) return null;
      const data = snap.data();
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (name.length < 2) return null;
      const recoveryCode = typeof data.recoveryCode === 'string' ? data.recoveryCode.trim() : '';
      const rawCreatedAt = data.createdAt;
      const createdAt =
        rawCreatedAt && typeof rawCreatedAt === 'object' && 'toDate' in rawCreatedAt && typeof rawCreatedAt.toDate === 'function'
          ? (rawCreatedAt.toDate() as Date).toISOString()
          : typeof rawCreatedAt === 'string'
            ? rawCreatedAt
            : undefined;
      syncParticipantRecord({
        id: cleanId,
        name,
        recoveryCode,
        createdAt,
      });
      return store.participants[cleanId] ?? null;
    } catch {
      return null;
    } finally {
      participantHydrationInFlight.delete(cleanId);
    }
  })();

  participantHydrationInFlight.set(cleanId, task);
  return task;
}

export function joinLocalParticipant(
  rawName: string,
  forceNew = false,
): {
  needsRecoveryConfirmation?: boolean;
  matches?: RecoveryCandidate[];
  participant?: Participant;
} {
  const cleanName = rawName.trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 40) {
    throw new Error('Digite seu nome com pelo menos 2 letras (máximo 40 caracteres).');
  }

  const normalized = normalizeGuestName(cleanName);
  const all = Object.values(store.participants);

  if (!forceNew) {
    const matches = all
      .filter((p) => p.nameNormalized === normalized)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({
        id: p.id,
        name: p.name,
        recoveryCode: p.recoveryCode,
        markedCount: countMarkedNonFree(p.marked),
        createdAt: p.createdAt,
      }));
    if (matches.length > 0) {
      return { needsRecoveryConfirmation: true, matches };
    }
  }

  const existingSignatures = new Set(all.map((p) => p.cardSignature));
  const existingCodes = new Set(all.map((p) => p.recoveryCode));
  const { cells, signature } = generateUniqueCard(existingSignatures);
  const id = createId();
  const now = new Date().toISOString();

  const created: StoredParticipant = {
    id,
    name: cleanName,
    nameNormalized: normalized,
    recoveryCode: generateRecoveryCode(existingCodes),
    roundNumber: store.bingo.roundNumber,
    card: cells,
    cardSignature: signature,
    marked: [FREE_CELL_INDEX],
    claimStatus: 'none',
    winningLine: null,
    claimAt: null,
    createdAt: now,
    updatedAt: now,
  };
  store.participants[id] = created;
  schedulePersist();

  return { participant: toBingoParticipant(created) };
}

export function lookupLocalParticipantByCode(code: string): Participant {
  const clean = code.trim().toUpperCase();
  if (!clean) {
    throw new Error('Informe o código da cartela.');
  }
  const found = Object.values(store.participants).find(
    (p) => p.recoveryCode.toUpperCase() === clean,
  );
  if (!found) {
    throw new Error('Nenhuma cartela encontrada com esse código.');
  }
  return toBingoParticipant(found);
}

export function getLocalPublicGameState(): PublicGameState {
  const roundParticipants = Object.values(store.participants).filter(
    (p) => p.roundNumber === store.bingo.roundNumber,
  );
  const pendingClaimsCount = roundParticipants.filter((p) => p.claimStatus === 'pending').length;
  return {
    roundNumber: store.bingo.roundNumber,
    status: store.bingo.status,
    participantCount: roundParticipants.length,
    pendingClaimsCount,
    winners: store.bingo.winners,
    latestWinner: store.bingo.winners[0] ?? null,
    drawnPhrases: [...store.bingo.drawnPhrases],
  };
}

export function getLocalBingoParticipant(id: string): Participant | null {
  const p = store.participants[id];
  return p ? toBingoParticipant(p) : null;
}

export function listLocalBingoParticipants(): Participant[] {
  const priority: Record<ClaimStatus, number> = {
    pending: 0,
    validated: 1,
    none: 2,
    rejected: 3,
  };
  return Object.values(store.participants)
    .filter((p) => p.roundNumber === store.bingo.roundNumber)
    .map(toBingoParticipant)
    .sort((a, b) => {
      const diff = priority[a.claimStatus] - priority[b.claimStatus];
      if (diff !== 0) return diff;
      if (a.claimAt && b.claimAt) return b.claimAt.localeCompare(a.claimAt);
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function toggleLocalBingoCell(participantId: string, index: number): Participant {
  const p = store.participants[participantId];
  if (!p) throw new Error('Participante não encontrado.');
  if (store.bingo.status === 'closed') {
    throw new Error('Esta rodada do bingo já foi encerrada pela organização.');
  }
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS || index === FREE_CELL_INDEX) {
    return toBingoParticipant(p);
  }
  const set = new Set(p.marked);
  if (set.has(index)) {
    set.delete(index);
  } else {
    set.add(index);
  }
  p.marked = normalizeMarked(Array.from(set));
  const lines = findWinningLines(p.marked);
  if (p.claimStatus === 'rejected' || (p.claimStatus === 'pending' && lines.length === 0)) {
    p.claimStatus = 'none';
    p.winningLine = null;
    p.claimAt = null;
  }
  p.updatedAt = new Date().toISOString();
  schedulePersist();
  return toBingoParticipant(p);
}

export function claimLocalBingo(participantId: string): {
  participant: Participant;
  winningLines: WinningLine[];
} {
  const p = store.participants[participantId];
  if (!p) throw new Error('Participante não encontrado.');
  if (store.bingo.status === 'closed') {
    throw new Error('Esta rodada do bingo já foi encerrada.');
  }
  const lines = findWinningLines(p.marked);
  if (lines.length === 0) {
    throw new Error('Complete uma linha, coluna ou diagonal antes de gritar Bingo!');
  }
  p.claimStatus = 'pending';
  p.winningLine = lines[0];
  p.claimAt = new Date().toISOString();
  p.updatedAt = p.claimAt;
  schedulePersist();
  return { participant: toBingoParticipant(p), winningLines: lines };
}

export function validateLocalBingoWinner(participantId: string): WinnerRecord {
  const p = store.participants[participantId];
  if (!p) throw new Error('Participante não encontrado.');
  const lines = findWinningLines(p.marked);
  const chosenLine = p.winningLine || lines[0];
  if (!chosenLine) {
    throw new Error('Esta cartela ainda não possui uma linha, coluna ou diagonal completa.');
  }
  p.claimStatus = 'validated';
  p.winningLine = chosenLine;
  p.updatedAt = new Date().toISOString();

  const winner: WinnerRecord = {
    id: createId(),
    roundNumber: p.roundNumber,
    participantId: p.id,
    participantName: p.name,
    winningLineLabel: chosenLine.label,
    winningLineIndices: chosenLine.indices,
    card: p.card,
    marked: normalizeMarked(p.marked),
    validatedAt: new Date().toISOString(),
  };
  store.bingo.winners.unshift(winner);
  schedulePersist();
  return winner;
}

export function rejectLocalBingoClaim(participantId: string): void {
  const p = store.participants[participantId];
  if (!p) throw new Error('Participante não encontrado.');
  p.claimStatus = 'rejected';
  p.updatedAt = new Date().toISOString();
  schedulePersist();
}

export function setLocalBingoStatus(status: GameStatus): void {
  store.bingo.status = status;
  schedulePersist();
}

export function startLocalNewRound(): void {
  const nextRound = store.bingo.roundNumber + 1;
  store.bingo.roundNumber = nextRound;
  store.bingo.status = 'active';
  store.bingo.drawnPhrases = [];
  const signatures = new Set<string>();
  const now = new Date().toISOString();
  for (const p of Object.values(store.participants)) {
    const { cells, signature } = generateUniqueCard(signatures);
    signatures.add(signature);
    p.roundNumber = nextRound;
    p.card = cells;
    p.cardSignature = signature;
    p.marked = [FREE_CELL_INDEX];
    p.claimStatus = 'none';
    p.winningLine = null;
    p.claimAt = null;
    p.updatedAt = now;
  }
  schedulePersist();
}

export function resetLocalBingo(): void {
  store.bingo.roundNumber = 1;
  store.bingo.status = 'active';
  store.bingo.winners = [];
  store.bingo.drawnPhrases = [];
  const signatures = new Set<string>();
  const now = new Date().toISOString();
  for (const p of Object.values(store.participants)) {
    const { cells, signature } = generateUniqueCard(signatures);
    signatures.add(signature);
    p.roundNumber = 1;
    p.card = cells;
    p.cardSignature = signature;
    p.marked = [FREE_CELL_INDEX];
    p.claimStatus = 'none';
    p.winningLine = null;
    p.claimAt = null;
    p.updatedAt = now;
  }
  schedulePersist();
}

export function drawLocalBingoPhrase(): { drawnPhrase: string; drawnPhrases: string[] } {
  const remaining = getRemainingBingoPhrases(store.bingo.drawnPhrases);
  if (remaining.length === 0) {
    throw new Error('Todas as 40 frases do Bingo já foram sorteadas nesta rodada.');
  }
  const index = crypto.randomInt(remaining.length);
  const drawnPhrase = remaining[index];
  store.bingo.drawnPhrases = [...store.bingo.drawnPhrases, drawnPhrase];
  schedulePersist();
  return {
    drawnPhrase,
    drawnPhrases: [...store.bingo.drawnPhrases],
  };
}

export function undoLocalBingoDraw(): { removedPhrase: string | null; drawnPhrases: string[] } {
  if (store.bingo.drawnPhrases.length === 0) {
    return { removedPhrase: null, drawnPhrases: [] };
  }
  const copy = [...store.bingo.drawnPhrases];
  const removedPhrase = copy.pop() ?? null;
  store.bingo.drawnPhrases = copy;
  schedulePersist();
  return {
    removedPhrase,
    drawnPhrases: [...store.bingo.drawnPhrases],
  };
}

export function clearLocalBingoDraws(): { drawnPhrases: string[] } {
  store.bingo.drawnPhrases = [];
  schedulePersist();
  return { drawnPhrases: [] };
}

/* ============================================================================
 * QUIZ INDIVIDUAL / ASSÍNCRONO ENGINE
 * ============================================================================ */

export function computeQuizRanking(): QuizRankingEntry[] {
  const scoreMap = new Map<
    string,
    { score: number; correctCount: number; answeredCount: number }
  >();

  for (const q of store.quiz.questions) {
    const qAnswers = store.quiz.answers[q.id] ?? {};
    for (const ans of Object.values(qAnswers)) {
      const current = scoreMap.get(ans.participantId) ?? {
        score: 0,
        correctCount: 0,
        answeredCount: 0,
      };
      current.score += ans.pointsEarned;
      current.answeredCount += 1;
      if (ans.isCorrect) current.correctCount += 1;
      scoreMap.set(ans.participantId, current);
    }
  }

  for (const [pid, prog] of Object.entries(store.quiz.participantProgress)) {
    if (prog.started && !scoreMap.has(pid) && store.participants[pid]) {
      scoreMap.set(pid, { score: 0, correctCount: 0, answeredCount: 0 });
    }
  }

  const entries: Omit<QuizRankingEntry, 'rank'>[] = [];
  for (const [participantId, stats] of scoreMap.entries()) {
    const p = store.participants[participantId];
    if (!p) continue;
    entries.push({
      participantId,
      name: p.name,
      score: stats.score,
      correctCount: stats.correctCount,
      answeredCount: stats.answeredCount,
    });
  }

  entries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return entries.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}

function getParticipantQuizMetrics(participantId: string | null): {
  startedCount: number;
  completedCount: number;
  answeredCount: number;
  correctCount: number;
  score: number;
  firstUnansweredIndex: number;
} {
  const questions = store.quiz.questions;
  const startedSet = new Set<string>();
  const answeredByParticipant = new Map<string, number>();

  for (const [pid, prog] of Object.entries(store.quiz.participantProgress)) {
    if (prog.started && store.participants[pid]) {
      startedSet.add(pid);
    }
  }

  let myAnswered = 0;
  let myCorrect = 0;
  let myScore = 0;
  let firstUnansweredIndex = -1;

  questions.forEach((q, idx) => {
    const qAns = store.quiz.answers[q.id] ?? {};
    for (const [pid, ans] of Object.entries(qAns)) {
      if (!store.participants[pid]) continue;
      startedSet.add(pid);
      answeredByParticipant.set(pid, (answeredByParticipant.get(pid) ?? 0) + 1);
      if (participantId && pid === participantId) {
        myAnswered += 1;
        myScore += ans.pointsEarned;
        if (ans.isCorrect) myCorrect += 1;
      }
    }
    if (firstUnansweredIndex === -1 && participantId && !qAns[participantId]) {
      firstUnansweredIndex = idx;
    }
  });

  let completedCount = 0;
  if (questions.length > 0) {
    for (const pid of startedSet) {
      const count = answeredByParticipant.get(pid) ?? 0;
      const prog = store.quiz.participantProgress[pid];
      if (count >= questions.length && (!prog || prog.currentQuestionId === null || prog.completed)) {
        completedCount += 1;
      }
    }
  }

  return {
    startedCount: startedSet.size,
    completedCount,
    answeredCount: myAnswered,
    correctCount: myCorrect,
    score: myScore,
    firstUnansweredIndex,
  };
}

function toPublicQuestion(q: QuizQuestion, includeCorrect: boolean): PublicQuizQuestion {
  return {
    id: q.id,
    prompt: q.prompt,
    options: q.options,
    isExample: q.isExample,
    funFact: includeCorrect ? q.funFact : undefined,
    correctIndex: includeCorrect ? q.correctIndex : undefined,
  };
}

function toPublicAnswerSummary(
  ans: QuizAnswerRecord | undefined,
  revealDetails: boolean,
): QuizAnswerSummary | null {
  if (!ans) return null;
  return {
    questionId: ans.questionId,
    selectedIndex: ans.selectedIndex,
    isCorrect: revealDetails ? ans.isCorrect : null,
    pointsEarned: revealDetails ? ans.pointsEarned : null,
    answeredAtMs: ans.answeredAtMs,
  };
}

export function getPublicQuizState(
  participantId: string | null,
  _connectedParticipantIds?: Set<string>,
): PublicQuizState {
  const { settings, questions } = store.quiz;
  const metrics = getParticipantQuizMetrics(participantId);
  const fullRanking = computeQuizRanking();
  const isClosed = settings.status === 'closed';
  const showScores = isClosed || settings.revealAnswersImmediately;
  const exposeRanking = isClosed || settings.showRanking;

  const prog = participantId ? store.quiz.participantProgress[participantId] : undefined;
  const hasStarted = Boolean(prog?.started) || metrics.answeredCount > 0;

  let currentQuestionIndex = 0;
  let currentQuestion: PublicQuizQuestion | null = null;
  let currentQuestionAnswer: QuizAnswerSummary | null = null;
  let questionStartedAt: number | null = null;
  let questionEndsAt: number | null = null;
  let isCompleted = false;

  if (questions.length > 0 && participantId && hasStarted && !isClosed) {
    let targetIdx = -1;
    if (prog?.currentQuestionId) {
      const idx = questions.findIndex((q) => q.id === prog.currentQuestionId);
      if (idx !== -1) {
        targetIdx = idx;
      }
    }
    if (targetIdx === -1 && metrics.firstUnansweredIndex !== -1) {
      targetIdx = metrics.firstUnansweredIndex;
    }

    if (targetIdx === -1) {
      isCompleted = metrics.answeredCount >= questions.length;
    } else {
      currentQuestionIndex = targetIdx;
      const targetQ = questions[targetIdx];
      const existingAns = store.quiz.answers[targetQ.id]?.[participantId];
      const revealThis = settings.revealAnswersImmediately && Boolean(existingAns);
      currentQuestion = toPublicQuestion(targetQ, revealThis);
      currentQuestionAnswer = toPublicAnswerSummary(existingAns, settings.revealAnswersImmediately);
      if (!existingAns && settings.timerSeconds > 0 && prog?.currentQuestionId === targetQ.id) {
        questionStartedAt = prog.questionStartedAt;
        questionEndsAt =
          prog.questionStartedAt !== null
            ? prog.questionStartedAt + settings.timerSeconds * 1000
            : null;
      }
    }
  } else if (questions.length > 0 && isClosed) {
    isCompleted = metrics.answeredCount >= questions.length;
  }

  const reviewItems: QuizParticipantReviewItem[] = [];
  if (participantId) {
    for (const q of questions) {
      const ans = store.quiz.answers[q.id]?.[participantId];
      if (!isClosed && !ans) continue;
      const revealThis = isClosed || (settings.revealAnswersImmediately && Boolean(ans));
      reviewItems.push({
        question: toPublicQuestion(q, revealThis),
        answer: toPublicAnswerSummary(ans, isClosed || settings.revealAnswersImmediately),
      });
    }
  }

  const myRankEntry = participantId
    ? fullRanking.find((r) => r.participantId === participantId) ?? null
    : null;

  return {
    status: settings.status,
    settings,
    totalQuestions: questions.length,
    hasStarted,
    isCompleted,
    answeredCount: metrics.answeredCount,
    correctCount: showScores ? metrics.correctCount : null,
    myScore: showScores ? metrics.score : null,
    myRank: exposeRanking ? myRankEntry?.rank ?? null : null,
    currentQuestionIndex,
    currentQuestion,
    currentQuestionAnswer,
    questionStartedAt,
    questionEndsAt,
    serverNow: Date.now(),
    participantsStartedCount: metrics.startedCount,
    participantsCompletedCount: metrics.completedCount,
    ranking: exposeRanking ? fullRanking : null,
    reviewItems,
  };
}

export function getAdminQuizState(connectedParticipantIds: Set<string>): AdminQuizState {
  const { settings, questions } = store.quiz;
  const metrics = getParticipantQuizMetrics(null);
  const questionStats: Record<string, QuizQuestionAdminStats> = {};

  for (const q of questions) {
    const qAnswers = store.quiz.answers[q.id] ?? {};
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    let totalAnswers = 0;
    let correctCount = 0;
    for (const ans of Object.values(qAnswers)) {
      totalAnswers += 1;
      if (ans.isCorrect) correctCount += 1;
      if (
        ans.selectedIndex === 0 ||
        ans.selectedIndex === 1 ||
        ans.selectedIndex === 2 ||
        ans.selectedIndex === 3
      ) {
        counts[ans.selectedIndex] += 1;
      }
    }
    questionStats[q.id] = {
      questionId: q.id,
      totalAnswers,
      correctCount,
      countsByOption: counts,
    };
  }

  return {
    status: settings.status,
    settings,
    totalQuestions: questions.length,
    questions,
    questionStats,
    ranking: computeQuizRanking(),
    participantsStartedCount: metrics.startedCount,
    participantsCompletedCount: metrics.completedCount,
    connectedCount: connectedParticipantIds.size,
  };
}

export function startParticipantQuiz(participantId: string): void {
  const p = store.participants[participantId];
  if (!p) {
    throw new Error('Identifique-se antes de iniciar o Quiz.');
  }
  if (store.quiz.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }
  if (store.quiz.questions.length === 0) {
    throw new Error('Ainda não há perguntas disponíveis no Quiz.');
  }

  const existing = store.quiz.participantProgress[participantId];
  if (existing && existing.started && existing.currentQuestionId) {
    const stillExists = store.quiz.questions.some((q) => q.id === existing.currentQuestionId);
    if (stillExists) {
      return;
    }
  }

  const firstUnanswered = store.quiz.questions.find(
    (q) => !store.quiz.answers[q.id]?.[participantId],
  );
  if (!firstUnanswered) {
    store.quiz.participantProgress[participantId] = {
      started: true,
      currentQuestionId: null,
      questionStartedAt: null,
      completed: true,
    };
  } else {
    store.quiz.participantProgress[participantId] = {
      started: true,
      currentQuestionId: firstUnanswered.id,
      questionStartedAt: Date.now(),
      completed: false,
    };
  }
  schedulePersist();
}

export function submitQuizAnswer(
  participantId: string,
  questionId: string,
  selectedIndex: number,
): QuizAnswerSummary {
  const p = store.participants[participantId];
  if (!p) {
    throw new Error('Identifique-se antes de responder ao Quiz.');
  }
  if (store.quiz.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }
  const q = store.quiz.questions.find((item) => item.id === questionId);
  if (!q) {
    throw new Error('Pergunta não encontrada.');
  }
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    throw new Error('Alternativa inválida.');
  }

  if (!store.quiz.answers[q.id]) {
    store.quiz.answers[q.id] = {};
  }
  if (store.quiz.answers[q.id][participantId]) {
    throw new Error('Você já respondeu a esta pergunta.');
  }

  const now = Date.now();
  const prog = store.quiz.participantProgress[participantId] ?? {
    started: true,
    currentQuestionId: q.id,
    questionStartedAt: now,
    completed: false,
  };
  store.quiz.participantProgress[participantId] = {
    ...prog,
    started: true,
    currentQuestionId: q.id,
    completed: false,
  };

  const timerSeconds = store.quiz.settings.timerSeconds;
  const startedAt = prog.currentQuestionId === q.id ? prog.questionStartedAt : now;

  if (timerSeconds > 0 && startedAt !== null) {
    const endsAt = startedAt + timerSeconds * 1000;
    if (now > endsAt + 1500) {
      const timeoutRecord: QuizAnswerRecord = {
        questionId: q.id,
        participantId,
        selectedIndex: -1,
        isCorrect: false,
        pointsEarned: 0,
        answeredAtMs: now,
      };
      store.quiz.answers[q.id][participantId] = timeoutRecord;
      schedulePersist();
      return toPublicAnswerSummary(timeoutRecord, store.quiz.settings.revealAnswersImmediately)!;
    }
  }

  const isCorrect = selectedIndex === q.correctIndex;
  let pointsEarned = 0;
  if (isCorrect) {
    pointsEarned = 100;
    if (timerSeconds > 0 && store.quiz.settings.speedBonusEnabled && startedAt !== null) {
      const totalMs = Math.max(1000, timerSeconds * 1000);
      const endsAt = startedAt + totalMs;
      const remainingMs = Math.max(0, endsAt - now);
      const speedBonus = Math.round(50 * (remainingMs / totalMs));
      pointsEarned += speedBonus;
    }
  }

  const record: QuizAnswerRecord = {
    questionId: q.id,
    participantId,
    selectedIndex: selectedIndex as 0 | 1 | 2 | 3,
    isCorrect,
    pointsEarned,
    answeredAtMs: now,
  };
  store.quiz.answers[q.id][participantId] = record;
  schedulePersist();

  return toPublicAnswerSummary(record, store.quiz.settings.revealAnswersImmediately)!;
}

export function advanceParticipantQuiz(participantId: string): void {
  const p = store.participants[participantId];
  if (!p) {
    throw new Error('Identifique-se antes de continuar o Quiz.');
  }
  if (store.quiz.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }

  const prog = store.quiz.participantProgress[participantId];
  const now = Date.now();

  if (prog?.currentQuestionId) {
    const currentQ = store.quiz.questions.find((q) => q.id === prog.currentQuestionId);
    if (currentQ && !store.quiz.answers[currentQ.id]?.[participantId]) {
      const timerSeconds = store.quiz.settings.timerSeconds;
      const expired =
        timerSeconds > 0 &&
        prog.questionStartedAt !== null &&
        now >= prog.questionStartedAt + timerSeconds * 1000;
      if (!expired) {
        throw new Error('Selecione uma alternativa antes de avançar para a próxima pergunta.');
      }
      if (!store.quiz.answers[currentQ.id]) {
        store.quiz.answers[currentQ.id] = {};
      }
      store.quiz.answers[currentQ.id][participantId] = {
        questionId: currentQ.id,
        participantId,
        selectedIndex: -1,
        isCorrect: false,
        pointsEarned: 0,
        answeredAtMs: now,
      };
    }
  }

  const currentIdx = prog?.currentQuestionId
    ? store.quiz.questions.findIndex((q) => q.id === prog.currentQuestionId)
    : -1;

  let nextQuestion: QuizQuestion | undefined;
  if (currentIdx >= 0) {
    nextQuestion = store.quiz.questions
      .slice(currentIdx + 1)
      .find((q) => !store.quiz.answers[q.id]?.[participantId]);
  }
  if (!nextQuestion) {
    nextQuestion = store.quiz.questions.find(
      (q) => !store.quiz.answers[q.id]?.[participantId],
    );
  }

  if (!nextQuestion) {
    store.quiz.participantProgress[participantId] = {
      started: true,
      currentQuestionId: null,
      questionStartedAt: null,
      completed: true,
    };
  } else {
    store.quiz.participantProgress[participantId] = {
      started: true,
      currentQuestionId: nextQuestion.id,
      questionStartedAt: now,
      completed: false,
    };
  }
  schedulePersist();
}

export function updateQuizSettings(input: Partial<QuizSettings>): QuizSettings {
  if (input.status === 'open' || input.status === 'closed') {
    store.quiz.settings.status = input.status;
  }
  if (input.timerSeconds !== undefined) {
    const allowed: QuizTimerDuration[] = [0, 10, 15, 20, 30];
    if (!allowed.includes(input.timerSeconds)) {
      throw new Error('Tempo permitido: Sem limite, 10, 15, 20 ou 30 segundos.');
    }
    store.quiz.settings.timerSeconds = input.timerSeconds;
  }
  if (typeof input.speedBonusEnabled === 'boolean') {
    store.quiz.settings.speedBonusEnabled = input.speedBonusEnabled;
  }
  if (typeof input.revealAnswersImmediately === 'boolean') {
    store.quiz.settings.revealAnswersImmediately = input.revealAnswersImmediately;
  }
  if (typeof input.showRanking === 'boolean') {
    store.quiz.settings.showRanking = input.showRanking;
  }
  schedulePersist();
  void syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
  return store.quiz.settings;
}

export function createQuizQuestion(input: {
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  funFact?: string;
}): QuizQuestion {
  const prompt = input.prompt.trim();
  if (prompt.length < 4 || prompt.length > 260) {
    throw new Error('A pergunta deve ter entre 4 e 260 caracteres.');
  }
  if (!Array.isArray(input.options) || input.options.length !== 4) {
    throw new Error('Informe exatamente 4 alternativas (A, B, C, D).');
  }
  const cleanOptions = input.options.map((o) => String(o || '').trim()) as [
    string,
    string,
    string,
    string,
  ];
  if (cleanOptions.some((o) => o.length < 1 || o.length > 160)) {
    throw new Error('Todas as 4 alternativas devem ser preenchidas (até 160 caracteres).');
  }
  if (!Number.isInteger(input.correctIndex) || input.correctIndex < 0 || input.correctIndex > 3) {
    throw new Error('Selecione qual alternativa é a correta.');
  }

  const question: QuizQuestion = {
    id: `q-${createId().slice(0, 8)}`,
    prompt,
    options: cleanOptions,
    correctIndex: input.correctIndex as 0 | 1 | 2 | 3,
    isExample: false,
    funFact: input.funFact?.trim().slice(0, 200) || undefined,
  };
  store.quiz.questions.push(question);
  schedulePersist();
  void syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
  return question;
}

export function updateQuizQuestion(
  questionId: string,
  input: {
    prompt: string;
    options: [string, string, string, string];
    correctIndex: number;
    funFact?: string;
  },
): QuizQuestion {
  const idx = store.quiz.questions.findIndex((q) => q.id === questionId);
  if (idx === -1) throw new Error('Pergunta não encontrada.');

  const prompt = input.prompt.trim();
  if (prompt.length < 4 || prompt.length > 260) {
    throw new Error('A pergunta deve ter entre 4 e 260 caracteres.');
  }
  if (!Array.isArray(input.options) || input.options.length !== 4) {
    throw new Error('Informe exatamente 4 alternativas.');
  }
  const cleanOptions = input.options.map((o) => String(o || '').trim()) as [
    string,
    string,
    string,
    string,
  ];
  if (cleanOptions.some((o) => o.length < 1 || o.length > 160)) {
    throw new Error('Todas as 4 alternativas devem ser preenchidas.');
  }
  if (!Number.isInteger(input.correctIndex) || input.correctIndex < 0 || input.correctIndex > 3) {
    throw new Error('Selecione a alternativa correta.');
  }

  const updated: QuizQuestion = {
    ...store.quiz.questions[idx],
    prompt,
    options: cleanOptions,
    correctIndex: input.correctIndex as 0 | 1 | 2 | 3,
    isExample: false,
    funFact: input.funFact?.trim().slice(0, 200) || undefined,
  };
  store.quiz.questions[idx] = updated;
  schedulePersist();
  void syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
  return updated;
}

export function deleteQuizQuestion(questionId: string): void {
  if (store.quiz.questions.length <= 1) {
    throw new Error('O Quiz precisa ter pelo menos 1 pergunta cadastrada.');
  }
  const idx = store.quiz.questions.findIndex((q) => q.id === questionId);
  if (idx === -1) throw new Error('Pergunta não encontrada.');
  store.quiz.questions.splice(idx, 1);
  delete store.quiz.answers[questionId];
  for (const prog of Object.values(store.quiz.participantProgress)) {
    if (prog.currentQuestionId === questionId) {
      prog.currentQuestionId = null;
      prog.questionStartedAt = null;
    }
  }
  schedulePersist();
  void syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
}

export function controlQuiz(action: 'finish' | 'reopen' | 'reset'): void {
  if (store.quiz.questions.length === 0) {
    throw new Error('Cadastre perguntas antes de controlar o Quiz.');
  }
  switch (action) {
    case 'finish': {
      store.quiz.settings.status = 'closed';
      break;
    }
    case 'reopen': {
      store.quiz.settings.status = 'open';
      break;
    }
    case 'reset': {
      store.quiz.settings.status = 'open';
      store.quiz.answers = {};
      store.quiz.participantProgress = {};
      break;
    }
  }
  schedulePersist();
  void syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
}

export async function hydrateQuizFromFirestore(): Promise<boolean> {
  const remote = await fetchQuizStateFromFirestore();
  if (!remote) {
    await syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
    return false;
  }

  store.quiz.settings = remote.settings;
  store.quiz.questions = remote.questions;
  schedulePersist();

  if (!remote.hasRemoteQuizDoc || !remote.hasRemoteQuestionsCollection) {
    await syncQuizStateToFirestore(store.quiz.settings, store.quiz.questions);
  }
  return true;
}

/* ============================================================================
 * CLICK & AWARDS — COMPETIÇÃO DE FOTOS
 * ============================================================================ */

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

function detectImageExtension(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function resolvePhotoImageUrl(entry: StoredPhotoEntry): string {
  if (entry.imageUrl) return entry.imageUrl;
  if (entry.filename) return `/api/photos/image/${entry.filename}`;
  return '';
}

function resolvePhotoOwnerName(entry: StoredPhotoEntry): string {
  return store.participants[entry.participantId]?.name ?? entry.ownerName ?? 'Convidado';
}

export async function hydratePhotosFromFirestore(): Promise<number> {
  const indexed = await fetchAllPhotoIndexesFromFirestore();
  if (indexed.length === 0) return 0;

  let mergedCount = 0;
  for (const item of indexed) {
    const existingIdx = store.photos.entries.findIndex((e) => e.id === item.id);
    if (existingIdx === -1) {
      store.photos.entries.push({
        id: item.id,
        participantId: item.participantId,
        ownerName: item.ownerName,
        cloudinaryPublicId: item.cloudinaryPublicId,
        imageUrl: item.imageUrl,
        caption: item.caption,
        createdAt: item.createdAt,
      });
      store.photos.votes[item.id] = { ...item.votes };
      mergedCount += 1;
    } else {
      const existing = store.photos.entries[existingIdx];
      store.photos.entries[existingIdx] = {
        ...existing,
        ownerName: existing.ownerName || item.ownerName,
        cloudinaryPublicId: existing.cloudinaryPublicId || item.cloudinaryPublicId,
        imageUrl: existing.imageUrl || item.imageUrl,
      };
      if (!store.photos.votes[item.id] || Object.keys(store.photos.votes[item.id]).length === 0) {
        store.photos.votes[item.id] = { ...item.votes };
      }
    }
  }

  if (mergedCount > 0) {
    schedulePersist();
  }
  return mergedCount;
}

export function computePhotoRanking(): PhotoRankingEntry[] {
  const byParticipant = new Map<
    string,
    {
      participantId: string;
      participantName: string;
      totalScore: number;
      totalVotes: number;
      bestPhotoScore: number;
      photos: Array<{
        photoId: string;
        imageUrl: string;
        caption: string;
        score: number;
        voteCount: number;
      }>;
    }
  >();

  for (const entry of store.photos.entries) {
    const ownerName = resolvePhotoOwnerName(entry);
    const photoVotes = Object.values(store.photos.votes[entry.id] ?? {});
    const photoScore = photoVotes.reduce((sum, v) => sum + v, 0);
    const imageUrl = resolvePhotoImageUrl(entry);

    const record = byParticipant.get(entry.participantId) ?? {
      participantId: entry.participantId,
      participantName: ownerName,
      totalScore: 0,
      totalVotes: 0,
      bestPhotoScore: 0,
      photos: [],
    };
    record.totalScore += photoScore;
    record.totalVotes += photoVotes.length;
    record.bestPhotoScore = Math.max(record.bestPhotoScore, photoScore);
    record.photos.push({
      photoId: entry.id,
      imageUrl,
      caption: entry.caption,
      score: photoScore,
      voteCount: photoVotes.length,
    });
    byParticipant.set(entry.participantId, record);
  }

  const list = Array.from(byParticipant.values());
  for (const item of list) {
    item.photos.sort((a, b) => b.score - a.score);
  }

  list.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.bestPhotoScore !== a.bestPhotoScore) return b.bestPhotoScore - a.bestPhotoScore;
    return a.participantName.localeCompare(b.participantName, 'pt-BR');
  });

  return list.map((item, idx) => ({
    rank: idx + 1,
    participantId: item.participantId,
    participantName: item.participantName,
    photoCount: item.photos.length,
    totalScore: item.totalScore,
    totalVotes: item.totalVotes,
    bestPhotoScore: item.bestPhotoScore,
    photos: item.photos,
  }));
}

export function getPublicPhotosState(participantId: string | null): PublicPhotosState {
  const { settings } = store.photos;
  const isClosedOrDeclared =
    settings.status === 'closed' || store.photos.winnerDeclaration !== null;
  const exposeAuthors = settings.showAuthors || isClosedOrDeclared;
  const exposeScores = settings.showRanking || isClosedOrDeclared;

  let totalVotesCount = 0;
  const photos: PhotoEntryPublic[] = store.photos.entries
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((entry) => {
      const voteMap = store.photos.votes[entry.id] ?? {};
      const values = Object.values(voteMap);
      totalVotesCount += values.length;
      const totalScore = values.reduce((sum, v) => sum + v, 0);
      const ownerName = resolvePhotoOwnerName(entry);
      const isMine = participantId === entry.participantId;
      const myVote = participantId && voteMap[participantId] ? voteMap[participantId] : null;
      const canEdit =
        isMine &&
        settings.status === 'open' &&
        settings.uploadsOpen &&
        values.length === 0;
      const canDelete = canEdit;

      return {
        id: entry.id,
        participantId: entry.participantId,
        authorName: exposeAuthors || isMine ? ownerName : null,
        cloudinaryPublicId: entry.cloudinaryPublicId ?? null,
        imageUrl: resolvePhotoImageUrl(entry),
        caption: entry.caption,
        createdAt: entry.createdAt,
        totalScore: exposeScores ? totalScore : null,
        voteCount: exposeScores ? values.length : null,
        myVote,
        isMine,
        canEdit,
        canDelete,
      };
    });

  const myPhotoCount = participantId
    ? store.photos.entries.filter((e) => e.participantId === participantId).length
    : 0;

  return {
    settings,
    photos,
    myPhotoCount,
    totalPhotosCount: store.photos.entries.length,
    totalVotesCount,
    ranking: exposeScores ? computePhotoRanking() : null,
    winnerDeclaration: store.photos.winnerDeclaration,
  };
}

export function getAdminPhotosState(): AdminPhotosState {
  const { settings } = store.photos;
  let totalVotesCount = 0;
  const photos: PhotoEntryPublic[] = store.photos.entries
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((entry) => {
      const voteMap = store.photos.votes[entry.id] ?? {};
      const values = Object.values(voteMap);
      totalVotesCount += values.length;
      const totalScore = values.reduce((sum, v) => sum + v, 0);
      const ownerName = resolvePhotoOwnerName(entry);
      return {
        id: entry.id,
        participantId: entry.participantId,
        authorName: ownerName,
        cloudinaryPublicId: entry.cloudinaryPublicId ?? null,
        imageUrl: resolvePhotoImageUrl(entry),
        caption: entry.caption,
        createdAt: entry.createdAt,
        totalScore,
        voteCount: values.length,
        myVote: null,
        isMine: false,
      };
    });

  return {
    settings,
    photos,
    myPhotoCount: 0,
    totalPhotosCount: store.photos.entries.length,
    totalVotesCount,
    ranking: computePhotoRanking(),
    winnerDeclaration: store.photos.winnerDeclaration,
  };
}

export async function uploadPhotoEntry(input: {
  participantId: string;
  imageDataBase64: string;
  caption?: string;
}): Promise<PhotoEntryPublic> {
  const p = store.participants[input.participantId];
  if (!p) {
    throw new Error('Identifique-se antes de enviar uma foto.');
  }
  const { settings } = store.photos;
  if (settings.status !== 'open' || !settings.uploadsOpen) {
    throw new Error('O envio de fotos está bloqueado pela organização no momento.');
  }

  const currentCount = store.photos.entries.filter(
    (e) => e.participantId === input.participantId,
  ).length;
  if (currentCount >= settings.maxPhotosPerParticipant) {
    throw new Error(
      `Você já atingiu seu limite de ${settings.maxPhotosPerParticipant} fotos. Agora é torcer pela votação!`,
    );
  }

  const raw = input.imageDataBase64.trim();
  const base64Payload = raw.includes(',') ? raw.split(',')[1] : raw;
  if (!base64Payload) {
    throw new Error('Selecione uma imagem válida.');
  }

  const buf = Buffer.from(base64Payload, 'base64');
  if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) {
    throw new Error('A imagem deve ter no máximo 8 MB.');
  }

  const ext = detectImageExtension(buf);
  if (!ext) {
    throw new Error('Formato não suportado. Envie uma foto JPG, PNG ou WebP.');
  }

  const mimeType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const id = `ph-${createId()}`;
  const cleanCaption = (input.caption || '').trim().slice(0, 140);
  const createdAt = new Date().toISOString();

  let cloudinaryPublicId: string;
  let cloudinaryDeleteToken: string | undefined;
  let imageUrl: string;
  let localFilename: string | undefined;

  if (isCloudinaryConfigured()) {
    const uploaded = await uploadImageToCloudinary(buf, {
      publicId: id,
      folder: 'alyne-games/click-awards',
      mimeType,
    });
    cloudinaryPublicId = uploaded.publicId;
    cloudinaryDeleteToken = uploaded.deleteToken;
    imageUrl = uploaded.secureUrl;
  } else {
    localFilename = `${id}.${ext}`;
    const filePath = path.resolve(UPLOADS_DIR, localFilename);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
      throw new Error('Caminho de arquivo inválido.');
    }
    await fs.promises.writeFile(filePath, buf);
    cloudinaryPublicId = `local:${localFilename}`;
    imageUrl = `/api/photos/image/${localFilename}`;
  }

  const entry: StoredPhotoEntry = {
    id,
    participantId: input.participantId,
    ownerName: p.name,
    cloudinaryPublicId,
    cloudinaryDeleteToken,
    imageUrl,
    filename: localFilename,
    caption: cleanCaption,
    createdAt,
  };
  store.photos.entries.push(entry);
  store.photos.votes[id] = {};
  schedulePersist();

  await createPhotoIndexInFirestore({
    id,
    cloudinaryPublicId,
    imageUrl,
    participantId: input.participantId,
    ownerName: p.name,
    caption: cleanCaption,
  });

  return {
    id: entry.id,
    participantId: entry.participantId,
    authorName: p.name,
    cloudinaryPublicId,
    imageUrl,
    caption: entry.caption,
    createdAt: entry.createdAt,
    totalScore: 0,
    voteCount: 0,
    myVote: null,
    isMine: true,
    canEdit: true,
    canDelete: true,
  };
}

export async function editPhotoEntry(input: {
  participantId: string;
  photoId: string;
  imageDataBase64?: string;
  caption?: string;
}): Promise<PhotoEntryPublic> {
  const p = store.participants[input.participantId];
  if (!p) {
    throw new Error('Identifique-se antes de editar uma foto.');
  }
  const { settings } = store.photos;
  if (settings.status !== 'open' || !settings.uploadsOpen) {
    throw new Error('A edição de fotos está bloqueada pela organização no momento.');
  }

  const entryIdx = store.photos.entries.findIndex((e) => e.id === input.photoId);
  if (entryIdx === -1) {
    throw new Error('Foto não encontrada.');
  }
  const entry = store.photos.entries[entryIdx];
  if (entry.participantId !== input.participantId) {
    throw new Error('Você só pode editar suas próprias fotos.');
  }

  const existingVotes = Object.keys(store.photos.votes[input.photoId] ?? {}).length;
  if (existingVotes > 0) {
    throw new Error('Esta foto já recebeu avaliações e não pode mais ser editada.');
  }

  const hasNewImage =
    typeof input.imageDataBase64 === 'string' && input.imageDataBase64.trim().length > 0;
  const hasNewCaption = typeof input.caption === 'string';
  if (!hasNewImage && !hasNewCaption) {
    throw new Error('Envie uma nova foto ou altere a legenda.');
  }

  let nextCloudinaryPublicId = entry.cloudinaryPublicId || `local:${entry.filename || entry.id}`;
  let nextDeleteToken = entry.cloudinaryDeleteToken;
  let nextImageUrl = resolvePhotoImageUrl(entry);
  let nextFilename = entry.filename;
  const previousCloudinaryPublicId = entry.cloudinaryPublicId;
  const previousDeleteToken = entry.cloudinaryDeleteToken;
  const previousFilename = entry.filename;

  if (hasNewImage) {
    const raw = input.imageDataBase64!.trim();
    const base64Payload = raw.includes(',') ? raw.split(',')[1] : raw;
    if (!base64Payload) {
      throw new Error('Selecione uma imagem válida.');
    }

    const buf = Buffer.from(base64Payload, 'base64');
    if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) {
      throw new Error('A imagem deve ter no máximo 8 MB.');
    }

    const ext = detectImageExtension(buf);
    if (!ext) {
      throw new Error('Formato não suportado. Envie uma foto JPG, PNG ou WebP.');
    }

    const mimeType =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const versionSuffix = Date.now().toString(36);
    const uploadPublicId = `${entry.id}-${versionSuffix}`;

    if (isCloudinaryConfigured()) {
      const uploaded = await uploadImageToCloudinary(buf, {
        publicId: uploadPublicId,
        folder: 'alyne-games/click-awards',
        mimeType,
      });
      nextCloudinaryPublicId = uploaded.publicId;
      nextDeleteToken = uploaded.deleteToken;
      nextImageUrl = uploaded.secureUrl;
      nextFilename = undefined;
    } else {
      const localFilename = `${uploadPublicId}.${ext}`;
      const filePath = path.resolve(UPLOADS_DIR, localFilename);
      if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
        throw new Error('Caminho de arquivo inválido.');
      }
      await fs.promises.writeFile(filePath, buf);
      nextCloudinaryPublicId = `local:${localFilename}`;
      nextDeleteToken = undefined;
      nextImageUrl = `/api/photos/image/${localFilename}`;
      nextFilename = localFilename;
    }

    // Re-check votes after async upload to avoid race condition
    if (Object.keys(store.photos.votes[input.photoId] ?? {}).length > 0) {
      if (nextCloudinaryPublicId && !nextCloudinaryPublicId.startsWith('local:')) {
        await deleteImageFromCloudinary(nextCloudinaryPublicId, nextDeleteToken).catch(() => {});
      }
      if (nextFilename) {
        const orphanPath = path.resolve(UPLOADS_DIR, nextFilename);
        if (orphanPath.startsWith(UPLOADS_DIR + path.sep)) {
          fs.promises.unlink(orphanPath).catch(() => {});
        }
      }
      throw new Error('Esta foto recebeu uma avaliação durante o envio e não pode mais ser editada.');
    }
  }

  const nextCaption = hasNewCaption
    ? input.caption!.trim().slice(0, 140)
    : entry.caption;

  store.photos.entries[entryIdx] = {
    ...entry,
    ownerName: p.name,
    cloudinaryPublicId: nextCloudinaryPublicId,
    cloudinaryDeleteToken: nextDeleteToken,
    imageUrl: nextImageUrl,
    filename: nextFilename,
    caption: nextCaption,
  };
  schedulePersist();

  if (hasNewImage) {
    if (
      previousCloudinaryPublicId &&
      !previousCloudinaryPublicId.startsWith('local:') &&
      previousCloudinaryPublicId !== nextCloudinaryPublicId
    ) {
      await deleteImageFromCloudinary(previousCloudinaryPublicId, previousDeleteToken).catch(() => {});
    }
    if (previousFilename && previousFilename !== nextFilename) {
      const oldPath = path.resolve(UPLOADS_DIR, previousFilename);
      if (oldPath.startsWith(UPLOADS_DIR + path.sep)) {
        fs.promises.unlink(oldPath).catch(() => {});
      }
    }
  }

  await updatePhotoMetadataInFirestore(entry.id, {
    cloudinaryPublicId: nextCloudinaryPublicId,
    imageUrl: nextImageUrl,
    caption: nextCaption,
  });

  return {
    id: entry.id,
    participantId: entry.participantId,
    authorName: p.name,
    cloudinaryPublicId: nextCloudinaryPublicId,
    imageUrl: nextImageUrl,
    caption: nextCaption,
    createdAt: entry.createdAt,
    totalScore: 0,
    voteCount: 0,
    myVote: null,
    isMine: true,
    canEdit: true,
    canDelete: true,
  };
}

export async function deletePhotoEntryByOwner(
  participantId: string,
  photoId: string,
): Promise<void> {
  const p = store.participants[participantId];
  if (!p) {
    throw new Error('Identifique-se antes de excluir uma foto.');
  }
  const { settings } = store.photos;
  if (settings.status !== 'open' || !settings.uploadsOpen) {
    throw new Error('A exclusão de fotos está bloqueada pela organização no momento.');
  }

  const idx = store.photos.entries.findIndex((e) => e.id === photoId);
  if (idx === -1) {
    throw new Error('Foto não encontrada.');
  }
  const entry = store.photos.entries[idx];
  if (entry.participantId !== participantId) {
    throw new Error('Você só pode excluir suas próprias fotos.');
  }

  const existingVotes = Object.keys(store.photos.votes[photoId] ?? {}).length;
  if (existingVotes > 0) {
    throw new Error('Esta foto já recebeu avaliações e não pode mais ser excluída.');
  }

  const [removed] = store.photos.entries.splice(idx, 1);
  delete store.photos.votes[photoId];
  schedulePersist();

  if (removed.cloudinaryPublicId && !removed.cloudinaryPublicId.startsWith('local:')) {
    await deleteImageFromCloudinary(
      removed.cloudinaryPublicId,
      removed.cloudinaryDeleteToken,
    ).catch(() => {});
  }

  if (removed.filename) {
    const filePath = path.resolve(UPLOADS_DIR, removed.filename);
    if (filePath.startsWith(UPLOADS_DIR + path.sep)) {
      fs.promises.unlink(filePath).catch(() => {});
    }
  }

  await deletePhotoIndexInFirestore(photoId);
}

export async function voteOnPhoto(
  participantId: string,
  photoId: string,
  score: number,
): Promise<void> {
  const p = store.participants[participantId];
  if (!p) throw new Error('Identifique-se antes de votar.');

  const { settings } = store.photos;
  if (settings.status !== 'open' || !settings.votingOpen) {
    throw new Error('A votação de fotos está encerrada ou pausada.');
  }

  const photo = store.photos.entries.find((e) => e.id === photoId);
  if (!photo) throw new Error('Foto não encontrada.');
  if (photo.participantId === participantId) {
    throw new Error('Você não pode votar na sua própria foto.');
  }
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    throw new Error('A nota deve ser um número inteiro de 1 a 10.');
  }

  if (!store.photos.votes[photoId]) {
    store.photos.votes[photoId] = {};
  }
  const existingVote = store.photos.votes[photoId][participantId];
  if (existingVote !== undefined && !settings.allowVoteEdit) {
    throw new Error('Você já votou nesta foto e a alteração de nota está desativada.');
  }

  store.photos.votes[photoId][participantId] = score;
  schedulePersist();

  await updatePhotoScoreInFirestore(photoId, store.photos.votes[photoId]);
}

export function updatePhotoSettings(
  input: Partial<PhotoCompetitionSettings>,
): PhotoCompetitionSettings {
  const s = store.photos.settings;
  if (input.status === 'open' || input.status === 'closed') {
    s.status = input.status;
    if (input.status === 'open') {
      store.photos.winnerDeclaration = null;
    }
  }
  if (typeof input.uploadsOpen === 'boolean') s.uploadsOpen = input.uploadsOpen;
  if (typeof input.votingOpen === 'boolean') s.votingOpen = input.votingOpen;
  if (
    typeof input.maxPhotosPerParticipant === 'number' &&
    Number.isInteger(input.maxPhotosPerParticipant) &&
    input.maxPhotosPerParticipant >= 1 &&
    input.maxPhotosPerParticipant <= 20
  ) {
    s.maxPhotosPerParticipant = input.maxPhotosPerParticipant;
  }
  if (typeof input.showAuthors === 'boolean') s.showAuthors = input.showAuthors;
  if (typeof input.showRanking === 'boolean') s.showRanking = input.showRanking;
  if (typeof input.allowVoteEdit === 'boolean') s.allowVoteEdit = input.allowVoteEdit;
  schedulePersist();
  return s;
}

export async function removePhotoByAdmin(photoId: string): Promise<void> {
  const idx = store.photos.entries.findIndex((e) => e.id === photoId);
  if (idx === -1) throw new Error('Foto não encontrada.');
  const [removed] = store.photos.entries.splice(idx, 1);
  delete store.photos.votes[photoId];
  schedulePersist();

  if (removed.cloudinaryPublicId && !removed.cloudinaryPublicId.startsWith('local:')) {
    await deleteImageFromCloudinary(
      removed.cloudinaryPublicId,
      removed.cloudinaryDeleteToken,
    ).catch(() => {});
  }

  if (removed.filename) {
    const filePath = path.resolve(UPLOADS_DIR, removed.filename);
    if (filePath.startsWith(UPLOADS_DIR + path.sep)) {
      fs.promises.unlink(filePath).catch(() => {});
    }
  }

  await deletePhotoIndexInFirestore(photoId);
}

export function declarePhotoWinner(
  tieBreakerRule: 'none' | 'highest_single_photo' | 'highest_average' | 'manual',
  manualParticipantIds?: string[],
): PhotoWinnerDeclaration {
  const ranking = computePhotoRanking();
  if (ranking.length === 0) {
    throw new Error('Ainda não há fotos participantes para declarar vencedor.');
  }

  const maxScore = ranking[0].totalScore;
  let finalists = ranking.filter((r) => r.totalScore === maxScore);

  if (finalists.length > 1) {
    if (tieBreakerRule === 'highest_single_photo') {
      const topSingle = Math.max(...finalists.map((f) => f.bestPhotoScore));
      finalists = finalists.filter((f) => f.bestPhotoScore === topSingle);
    } else if (tieBreakerRule === 'highest_average') {
      const avg = (f: PhotoRankingEntry) =>
        f.totalVotes > 0 ? f.totalScore / f.totalVotes : 0;
      const topAvg = Math.max(...finalists.map(avg));
      finalists = finalists.filter((f) => Math.abs(avg(f) - topAvg) < 0.0001);
    } else if (tieBreakerRule === 'manual' && Array.isArray(manualParticipantIds) && manualParticipantIds.length > 0) {
      const picked = finalists.filter((f) => manualParticipantIds.includes(f.participantId));
      if (picked.length > 0) {
        finalists = picked;
      }
    }
  }

  const declaration: PhotoWinnerDeclaration = {
    isTie: finalists.length > 1,
    tieBreakerRule,
    winners: finalists.map((f) => {
      const topPhoto = f.photos[0];
      return {
        participantId: f.participantId,
        participantName: f.participantName,
        totalScore: f.totalScore,
        totalVotes: f.totalVotes,
        topPhotoUrl: topPhoto?.imageUrl ?? '',
        topPhotoCaption: topPhoto?.caption ?? '',
        topPhotoScore: topPhoto?.score ?? 0,
      };
    }),
    declaredAt: new Date().toISOString(),
  };

  store.photos.settings.status = 'closed';
  store.photos.settings.uploadsOpen = false;
  store.photos.settings.votingOpen = false;
  store.photos.winnerDeclaration = declaration;
  schedulePersist();
  return declaration;
}

/* ============================================================================
 * CORREIO ELEGANTE DO CAOS — COMPETIÇÃO DE MENSAGENS
 * ============================================================================ */

export function computeCorreioRanking(exposeAuthors: boolean): CorreioRankingEntry[] {
  const entries = store.correio.messages.map((msg) => {
    const votes = Object.values(store.correio.votes[msg.id] ?? {});
    const totalScore = votes.reduce((sum, v) => sum + v, 0);
    const author = store.participants[msg.participantId];
    return {
      messageId: msg.id,
      participantId: msg.participantId,
      authorName: exposeAuthors ? author?.name ?? 'Convidado' : null,
      content: msg.content,
      totalScore,
      voteCount: votes.length,
    };
  });

  entries.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
    return a.messageId.localeCompare(b.messageId);
  });

  return entries.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}

export function getPublicCorreioState(participantId: string | null): PublicCorreioState {
  const { settings } = store.correio;
  const isClosedOrDeclared =
    settings.status === 'closed' || store.correio.winnerDeclaration !== null;
  const exposeAuthors = settings.showAuthors || isClosedOrDeclared;
  const exposeScores = settings.showRanking || isClosedOrDeclared;

  let totalVotesCount = 0;
  const messages: CorreioMessagePublic[] = store.correio.messages
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((msg) => {
      const voteMap = store.correio.votes[msg.id] ?? {};
      const values = Object.values(voteMap);
      totalVotesCount += values.length;
      const totalScore = values.reduce((sum, v) => sum + v, 0);
      const author = store.participants[msg.participantId];
      const isMine = participantId === msg.participantId;
      const canEdit =
        isMine && store.correio.editAuthorizedParticipantIds.includes(msg.participantId);
      const canDelete =
        isMine &&
        settings.status === 'open' &&
        settings.submissionsOpen &&
        values.length === 0;
      const myVote = participantId && voteMap[participantId] ? voteMap[participantId] : null;

      return {
        id: msg.id,
        participantId: msg.participantId,
        authorName: exposeAuthors || isMine ? author?.name ?? 'Convidado' : null,
        content: msg.content,
        createdAt: msg.createdAt,
        updatedAt: msg.updatedAt,
        canEdit,
        canDelete,
        totalScore: exposeScores ? totalScore : null,
        voteCount: exposeScores ? values.length : null,
        myVote,
        isMine,
      };
    });

  const myMessage = participantId
    ? messages.find((m) => m.participantId === participantId) ?? null
    : null;

  return {
    settings,
    messages,
    myMessage,
    totalMessagesCount: store.correio.messages.length,
    totalVotesCount,
    ranking: exposeScores ? computeCorreioRanking(exposeAuthors) : null,
    winnerDeclaration: store.correio.winnerDeclaration,
  };
}

export function getAdminCorreioState(): AdminCorreioState {
  const { settings } = store.correio;
  let totalVotesCount = 0;
  const messages: CorreioMessagePublic[] = store.correio.messages
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((msg) => {
      const voteMap = store.correio.votes[msg.id] ?? {};
      const values = Object.values(voteMap);
      totalVotesCount += values.length;
      const totalScore = values.reduce((sum, v) => sum + v, 0);
      const author = store.participants[msg.participantId];
      return {
        id: msg.id,
        participantId: msg.participantId,
        authorName: author?.name ?? 'Convidado',
        content: msg.content,
        createdAt: msg.createdAt,
        updatedAt: msg.updatedAt,
        canEdit: store.correio.editAuthorizedParticipantIds.includes(msg.participantId),
        totalScore,
        voteCount: values.length,
        myVote: null,
        isMine: false,
      };
    });

  return {
    settings,
    messages,
    myMessage: null,
    totalMessagesCount: store.correio.messages.length,
    totalVotesCount,
    ranking: computeCorreioRanking(true),
    winnerDeclaration: store.correio.winnerDeclaration,
    editAuthorizedParticipantIds: [...store.correio.editAuthorizedParticipantIds],
    participantsCount: Object.keys(store.participants).length,
  };
}

export function submitCorreioMessage(participantId: string, rawContent: string): CorreioMessagePublic {
  const p = store.participants[participantId];
  if (!p) throw new Error('Identifique-se antes de enviar uma mensagem.');
  const { settings } = store.correio;
  if (settings.status !== 'open' || !settings.submissionsOpen) {
    throw new Error('O envio de mensagens está bloqueado pela organização no momento.');
  }

  const existing = store.correio.messages.find((m) => m.participantId === participantId);
  if (existing) {
    throw new Error('Você já enviou sua mensagem! Cada participante pode enviar apenas 1 mensagem.');
  }

  const content = rawContent.trim();
  if (content.length < 3 || content.length > 500) {
    throw new Error('A mensagem deve ter entre 3 e 500 caracteres.');
  }

  const now = new Date().toISOString();
  const msg: StoredCorreioMessage = {
    id: `msg-${createId()}`,
    participantId,
    content,
    createdAt: now,
    updatedAt: now,
  };
  store.correio.messages.push(msg);
  store.correio.votes[msg.id] = {};
  schedulePersist();

  return {
    id: msg.id,
    participantId: msg.participantId,
    authorName: p.name,
    content: msg.content,
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
    canEdit: false,
    canDelete: true,
    totalScore: 0,
    voteCount: 0,
    myVote: null,
    isMine: true,
  };
}

export function editCorreioMessage(participantId: string, rawContent: string): CorreioMessagePublic {
  const p = store.participants[participantId];
  if (!p) throw new Error('Participante não encontrado.');
  if (store.correio.settings.status !== 'open') {
    throw new Error('A competição já foi encerrada.');
  }
  if (!store.correio.editAuthorizedParticipantIds.includes(participantId)) {
    throw new Error('A edição da sua mensagem não foi autorizada pela organizadora.');
  }

  const msg = store.correio.messages.find((m) => m.participantId === participantId);
  if (!msg) throw new Error('Mensagem não encontrada.');

  const content = rawContent.trim();
  if (content.length < 3 || content.length > 500) {
    throw new Error('A mensagem deve ter entre 3 e 500 caracteres.');
  }

  msg.content = content;
  msg.updatedAt = new Date().toISOString();
  store.correio.editAuthorizedParticipantIds = store.correio.editAuthorizedParticipantIds.filter(
    (id) => id !== participantId,
  );
  schedulePersist();

  const votes = Object.values(store.correio.votes[msg.id] ?? {});
  return {
    id: msg.id,
    participantId: msg.participantId,
    authorName: p.name,
    content: msg.content,
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
    canEdit: false,
    canDelete:
      store.correio.settings.status === 'open' &&
      store.correio.settings.submissionsOpen &&
      votes.length === 0,
    totalScore: votes.reduce((s, v) => s + v, 0),
    voteCount: votes.length,
    myVote: null,
    isMine: true,
  };
}

export function deleteCorreioMessageByOwner(participantId: string, messageId?: string): void {
  const p = store.participants[participantId];
  if (!p) {
    throw new Error('Identifique-se antes de excluir sua mensagem.');
  }
  const { settings } = store.correio;
  if (settings.status !== 'open' || !settings.submissionsOpen) {
    throw new Error('A exclusão de mensagens está bloqueada pela organização no momento.');
  }

  const idx = messageId
    ? store.correio.messages.findIndex((m) => m.id === messageId)
    : store.correio.messages.findIndex((m) => m.participantId === participantId);

  if (idx === -1) {
    throw new Error('Mensagem não encontrada.');
  }
  const msg = store.correio.messages[idx];
  if (msg.participantId !== participantId) {
    throw new Error('Você só pode excluir sua própria mensagem.');
  }

  const existingVotes = Object.keys(store.correio.votes[msg.id] ?? {}).length;
  if (existingVotes > 0) {
    throw new Error('Esta mensagem já recebeu avaliações e não pode mais ser excluída.');
  }

  store.correio.messages.splice(idx, 1);
  delete store.correio.votes[msg.id];
  store.correio.editAuthorizedParticipantIds = store.correio.editAuthorizedParticipantIds.filter(
    (id) => id !== participantId,
  );
  schedulePersist();
}

export function voteOnCorreioMessage(
  participantId: string,
  messageId: string,
  score: number,
): void {
  const p = store.participants[participantId];
  if (!p) throw new Error('Identifique-se antes de votar.');

  const { settings } = store.correio;
  if (settings.status !== 'open' || !settings.votingOpen) {
    throw new Error('A votação do Correio Elegante está encerrada ou pausada.');
  }

  const msg = store.correio.messages.find((m) => m.id === messageId);
  if (!msg) throw new Error('Mensagem não encontrada.');
  if (msg.participantId === participantId) {
    throw new Error('Você não pode avaliar a sua própria mensagem.');
  }
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    throw new Error('A nota deve ser um número inteiro de 1 a 10.');
  }

  if (!store.correio.votes[messageId]) {
    store.correio.votes[messageId] = {};
  }
  const existingVote = store.correio.votes[messageId][participantId];
  if (existingVote !== undefined && !settings.allowVoteEdit) {
    throw new Error('Você já avaliou esta mensagem e a alteração de nota está desativada.');
  }

  store.correio.votes[messageId][participantId] = score;
  schedulePersist();
}

export function updateCorreioSettings(input: Partial<CorreioSettings>): CorreioSettings {
  const s = store.correio.settings;
  if (input.status === 'open' || input.status === 'closed') {
    s.status = input.status;
    if (input.status === 'open') {
      store.correio.winnerDeclaration = null;
    }
  }
  if (typeof input.submissionsOpen === 'boolean') s.submissionsOpen = input.submissionsOpen;
  if (typeof input.votingOpen === 'boolean') s.votingOpen = input.votingOpen;
  if (typeof input.showAuthors === 'boolean') s.showAuthors = input.showAuthors;
  if (typeof input.showRanking === 'boolean') s.showRanking = input.showRanking;
  if (typeof input.allowVoteEdit === 'boolean') s.allowVoteEdit = input.allowVoteEdit;
  schedulePersist();
  return s;
}

export function authorizeCorreioEdit(participantId: string, allow: boolean): void {
  const has = store.correio.editAuthorizedParticipantIds.includes(participantId);
  if (allow && !has) {
    store.correio.editAuthorizedParticipantIds.push(participantId);
  } else if (!allow && has) {
    store.correio.editAuthorizedParticipantIds = store.correio.editAuthorizedParticipantIds.filter(
      (id) => id !== participantId,
    );
  }
  schedulePersist();
}

export function removeCorreioMessageByAdmin(messageId: string): void {
  const idx = store.correio.messages.findIndex((m) => m.id === messageId);
  if (idx === -1) throw new Error('Mensagem não encontrada.');
  store.correio.messages.splice(idx, 1);
  delete store.correio.votes[messageId];
  schedulePersist();
}

export function declareCorreioWinner(
  tieBreakerRule: 'none' | 'most_votes' | 'manual',
  manualParticipantIds?: string[],
): CorreioWinnerDeclaration {
  const ranking = computeCorreioRanking(true);
  if (ranking.length === 0) {
    throw new Error('Ainda não há mensagens enviadas para declarar vencedor.');
  }

  const maxScore = ranking[0].totalScore;
  let finalists = ranking.filter((r) => r.totalScore === maxScore);

  if (finalists.length > 1) {
    if (tieBreakerRule === 'most_votes') {
      const topVotes = Math.max(...finalists.map((f) => f.voteCount));
      finalists = finalists.filter((f) => f.voteCount === topVotes);
    } else if (tieBreakerRule === 'manual' && Array.isArray(manualParticipantIds) && manualParticipantIds.length > 0) {
      const picked = finalists.filter((f) => manualParticipantIds.includes(f.participantId));
      if (picked.length > 0) finalists = picked;
    }
  }

  const declaration: CorreioWinnerDeclaration = {
    isTie: finalists.length > 1,
    tieBreakerRule,
    winners: finalists.map((f) => ({
      messageId: f.messageId,
      participantId: f.participantId,
      authorName: f.authorName ?? 'Convidado',
      content: f.content,
      totalScore: f.totalScore,
      voteCount: f.voteCount,
    })),
    declaredAt: new Date().toISOString(),
  };

  store.correio.settings.status = 'closed';
  store.correio.settings.submissionsOpen = false;
  store.correio.settings.votingOpen = false;
  store.correio.winnerDeclaration = declaration;
  schedulePersist();
  return declaration;
}

/* ============================================================================
 * CORRIDA DO ALFABETO — ADEDONHA DE CASA NOVA
 * ============================================================================ */

let alphabetRoundTimer: NodeJS.Timeout | null = null;
let alphabetTimerExpiredCallback: (() => void) | null = null;

function clearAlphabetRoundTimer(): void {
  if (alphabetRoundTimer) {
    clearTimeout(alphabetRoundTimer);
    alphabetRoundTimer = null;
  }
}

function scheduleAlphabetRoundTimer(): void {
  clearAlphabetRoundTimer();
  const round = store.alphabet.currentRound;
  if (round.status !== 'running' || round.endsAt === null) {
    return;
  }
  const delayMs = round.endsAt - Date.now();
  if (delayMs <= 0) {
    round.status = 'closed';
    round.closedAt = round.endsAt;
    schedulePersist();
    if (alphabetTimerExpiredCallback) {
      alphabetTimerExpiredCallback();
    }
    return;
  }
  alphabetRoundTimer = setTimeout(() => {
    alphabetRoundTimer = null;
    const current = store.alphabet.currentRound;
    if (current.status === 'running') {
      current.status = 'closed';
      current.closedAt = Date.now();
      schedulePersist();
      if (alphabetTimerExpiredCallback) {
        alphabetTimerExpiredCallback();
      }
    }
  }, delayMs);
}

export function registerAlphabetTimerHandler(onExpired: () => void): void {
  alphabetTimerExpiredCallback = onExpired;
  scheduleAlphabetRoundTimer();
}

function closeAlphabetRoundIfExpired(): boolean {
  const round = store.alphabet.currentRound;
  if (round.status === 'running' && round.endsAt !== null && Date.now() >= round.endsAt) {
    round.status = 'closed';
    round.closedAt = round.endsAt;
    clearAlphabetRoundTimer();
    schedulePersist();
    return true;
  }
  return false;
}

function getAlphabetCumulativeData(): {
  cumulativeRanking: AlphabetCumulativeRankingEntry[];
  publishedRoundsCount: number;
} {
  const publishedRounds: AlphabetRound[] = [
    ...store.alphabet.pastRounds.filter((r) => r.status === 'published'),
    ...(store.alphabet.currentRound.status === 'published' ? [store.alphabet.currentRound] : []),
  ];

  const roundRankings: AlphabetRoundRankingEntry[][] = publishedRounds.map((r) => {
    const output = scoreAlphabetRound({
      round: r,
      answers: store.alphabet.answers,
      participantsById: store.participants,
    });
    return output.roundRanking;
  });

  return {
    cumulativeRanking: computeCumulativeAlphabetRanking(roundRankings, store.participants),
    publishedRoundsCount: publishedRounds.length,
  };
}

function getRoundProgressStats(round: AlphabetRound) {
  const roundAnswers = store.alphabet.answers.filter((a) => a.roundNumber === round.roundNumber);
  const participantsByAnsweredLetters = new Map<string, AlphabetAnswerRecord[]>();

  for (const ans of roundAnswers) {
    const list = participantsByAnsweredLetters.get(ans.participantId) || [];
    list.push(ans);
    participantsByAnsweredLetters.set(ans.participantId, list);
  }

  const completedPlayers: AlphabetCompletedPlayerInfo[] = [];
  for (const [pid, list] of participantsByAnsweredLetters.entries()) {
    const uniqueLetters = new Set(list.map((a) => a.letter));
    if (round.letters.length > 0 && uniqueLetters.size >= round.letters.length) {
      const completedAtMs = Math.max(...list.map((a) => a.submittedAtMs));
      const elapsedMs = round.startedAt !== null ? Math.max(0, completedAtMs - round.startedAt) : 0;
      completedPlayers.push({
        participantId: pid,
        name: store.participants[pid]?.name || 'Convidado',
        completedAtMs,
        elapsedMs,
      });
    }
  }
  completedPlayers.sort((a, b) => a.completedAtMs - b.completedAtMs);

  const letterProgress = round.letters.map((letter) => ({
    letter,
    count: roundAnswers.filter((a) => a.letter === letter).length,
  }));

  return {
    roundAnswers,
    participantsWithAnswersCount: participantsByAnsweredLetters.size,
    completedPlayers,
    letterProgress,
  };
}

export function getPublicAlphabetState(
  participantId: string | null,
  connectedParticipantIds: Set<string>,
): PublicAlphabetState {
  closeAlphabetRoundIfExpired();

  const round = store.alphabet.currentRound;
  const now = Date.now();
  const { roundAnswers, participantsWithAnswersCount, completedPlayers } = getRoundProgressStats(round);
  const { cumulativeRanking, publishedRoundsCount } = getAlphabetCumulativeData();

  const myAnswers: AlphabetPlayerAnswerPublic[] =
    participantId && round.status !== 'waiting'
      ? roundAnswers
          .filter((a) => a.participantId === participantId)
          .map((a) => ({
            id: a.id,
            letter: a.letter,
            word: a.word,
            dictionaryStatus: a.dictionaryStatus,
            submittedAtMs: a.submittedAtMs,
          }))
      : [];

  let letterResults: PublicAlphabetState['letterResults'] = null;
  let myRoundScore: number | null = null;
  let myRoundRank: number | null = null;
  let roundRanking: AlphabetRoundRankingEntry[] | null = null;

  if (round.status === 'published') {
    const scored = scoreAlphabetRound({
      round,
      answers: store.alphabet.answers,
      participantsById: store.participants,
    });
    roundRanking = scored.roundRanking;
    if (participantId) {
      letterResults = scored.getPlayerLetterResults(participantId);
      const myRankEntry = scored.roundRanking.find((r) => r.participantId === participantId) || null;
      myRoundScore = myRankEntry ? myRankEntry.roundScore : 0;
      myRoundRank = myRankEntry ? myRankEntry.rank : null;
    }
  }

  return {
    roundNumber: round.roundNumber,
    status: round.status,
    durationMinutes: round.durationMinutes,
    strictMode: store.alphabet.strictMode,
    // Letters are ONLY revealed once the round leaves 'waiting'
    letters: round.status === 'waiting' ? [] : [...round.letters],
    startedAt: round.startedAt,
    endsAt: round.endsAt,
    serverNow: now,
    myAnswers,
    mySubmittedCount: myAnswers.length,
    connectedCount: connectedParticipantIds.size,
    participantsWithAnswersCount,
    completedPlayersCount: completedPlayers.length,
    letterResults,
    myRoundScore,
    myRoundRank,
    roundRanking,
    cumulativeRanking,
    publishedRoundsCount,
  };
}

export function getAdminAlphabetState(connectedParticipantIds: Set<string>): AdminAlphabetState {
  closeAlphabetRoundIfExpired();

  const round = store.alphabet.currentRound;
  const { roundAnswers, completedPlayers, letterProgress } = getRoundProgressStats(round);
  const { cumulativeRanking, publishedRoundsCount } = getAlphabetCumulativeData();

  const scored = scoreAlphabetRound({
    round,
    answers: store.alphabet.answers,
    participantsById: store.participants,
  });

  return {
    roundNumber: round.roundNumber,
    status: round.status,
    durationMinutes: round.durationMinutes,
    strictMode: store.alphabet.strictMode,
    letters: [...round.letters],
    startedAt: round.startedAt,
    endsAt: round.endsAt,
    serverNow: Date.now(),
    connectedCount: connectedParticipantIds.size,
    totalAnswersCount: roundAnswers.length,
    letterProgress,
    completedPlayers,
    reviewByLetter: scored.reviewByLetter,
    merges: round.merges,
    roundRanking: scored.roundRanking,
    cumulativeRanking,
    publishedRoundsCount,
  };
}

export function updateAlphabetSettings(input: {
  strictMode?: boolean;
  durationMinutes?: number;
}): void {
  if (typeof input.strictMode === 'boolean') {
    store.alphabet.strictMode = input.strictMode;
  }
  if (input.durationMinutes !== undefined) {
    if (store.alphabet.currentRound.status !== 'waiting') {
      throw new Error('Só é possível alterar a duração enquanto a rodada está aguardando início.');
    }
    const mins = Math.round(Number(input.durationMinutes));
    if (
      !Number.isFinite(mins) ||
      mins < ALPHABET_SCORING_CONFIG.minRoundMinutes ||
      mins > ALPHABET_SCORING_CONFIG.maxRoundMinutes
    ) {
      throw new Error(
        `A duração deve ficar entre ${ALPHABET_SCORING_CONFIG.minRoundMinutes} e ${ALPHABET_SCORING_CONFIG.maxRoundMinutes} minutos.`,
      );
    }
    store.alphabet.currentRound.durationMinutes = mins;
  }
  schedulePersist();
}

export function updateAlphabetRoundLetters(input: {
  reroll?: boolean;
  letters?: string[];
  durationMinutes?: number;
}): AlphabetRound {
  const round = store.alphabet.currentRound;
  if (round.status !== 'waiting') {
    throw new Error('As letras só podem ser alteradas antes do início da rodada.');
  }

  if (input.durationMinutes !== undefined) {
    updateAlphabetSettings({ durationMinutes: input.durationMinutes });
  }

  if (input.reroll) {
    const previouslyUsed = store.alphabet.pastRounds.flatMap((r) => r.letters);
    // Also prefer different letters from the current draft when rerolling if pool allows
    let nextLetters = drawRoundLetters([...previouslyUsed, ...round.letters]);
    if (nextLetters.join(',') === round.letters.join(',')) {
      nextLetters = drawRoundLetters(previouslyUsed);
    }
    round.letters = nextLetters;
    schedulePersist();
    return round;
  }

  if (input.letters) {
    const checked = validateRoundLetters(input.letters);
    if (!checked.ok) {
      throw new Error(checked.error || 'Letras inválidas.');
    }
    round.letters = checked.letters;
    schedulePersist();
  }

  return round;
}

export function startAlphabetRound(durationMinutes?: number): AlphabetRound {
  const round = store.alphabet.currentRound;
  if (round.status !== 'waiting') {
    throw new Error('A rodada atual já foi iniciada.');
  }

  if (durationMinutes !== undefined) {
    updateAlphabetSettings({ durationMinutes });
  }

  const checked = validateRoundLetters(round.letters);
  if (!checked.ok) {
    throw new Error(checked.error || 'Defina 5 letras válidas antes de iniciar.');
  }

  const now = Date.now();
  round.letters = checked.letters;
  round.status = 'running';
  round.startedAt = now;
  round.endsAt = now + round.durationMinutes * 60 * 1000;
  round.closedAt = null;
  round.publishedAt = null;
  flushPersistSync();
  scheduleAlphabetRoundTimer();
  return round;
}

export function endAlphabetRoundNow(): AlphabetRound {
  const round = store.alphabet.currentRound;
  if (round.status !== 'running') {
    throw new Error('A rodada não está em andamento.');
  }
  clearAlphabetRoundTimer();
  round.status = 'closed';
  round.closedAt = Date.now();
  flushPersistSync();
  return round;
}

export function publishAlphabetRound(): AlphabetRound {
  closeAlphabetRoundIfExpired();
  const round = store.alphabet.currentRound;
  if (round.status === 'waiting' || round.status === 'running') {
    throw new Error('Encerre a rodada antes de publicar o resultado.');
  }
  round.status = 'published';
  round.publishedAt = Date.now();
  flushPersistSync();
  return round;
}

export function nextAlphabetRound(): AlphabetRound {
  closeAlphabetRoundIfExpired();
  const current = store.alphabet.currentRound;
  if (current.status === 'running') {
    throw new Error('Encerre e publique a rodada atual antes de criar uma nova rodada.');
  }
  if (current.status === 'closed') {
    throw new Error('Publique o resultado da rodada atual antes de iniciar a próxima.');
  }

  if (current.status === 'published') {
    store.alphabet.pastRounds.push({
      ...current,
      letters: [...current.letters],
      merges: { ...current.merges },
    });
  }

  const previouslyUsed = store.alphabet.pastRounds.flatMap((r) => r.letters);
  const nextNumber = current.roundNumber + 1;

  store.alphabet.currentRound = {
    roundNumber: nextNumber,
    status: 'waiting',
    durationMinutes: current.durationMinutes,
    letters: drawRoundLetters(previouslyUsed),
    startedAt: null,
    endsAt: null,
    closedAt: null,
    publishedAt: null,
    merges: {},
  };

  clearAlphabetRoundTimer();
  flushPersistSync();
  return store.alphabet.currentRound;
}

export function resetAlphabetGame(): AlphabetRound {
  clearAlphabetRoundTimer();
  store.alphabet = {
    strictMode: false,
    currentRound: {
      roundNumber: 1,
      status: 'waiting',
      durationMinutes: ALPHABET_SCORING_CONFIG.defaultRoundMinutes,
      letters: drawRoundLetters([]),
      startedAt: null,
      endsAt: null,
      closedAt: null,
      publishedAt: null,
      merges: {},
    },
    pastRounds: [],
    answers: [],
  };
  flushPersistSync();
  return store.alphabet.currentRound;
}

export async function submitAlphabetAnswer(params: {
  participantId: string;
  letter: string;
  word: string;
  forceUnverified?: boolean;
}): Promise<
  | { status: 'saved'; answer: AlphabetAnswerRecord; autoClosed: boolean }
  | { status: 'already_answered'; answer: AlphabetAnswerRecord; autoClosed: false }
  | { status: 'needs_confirmation'; dictionaryStatus: AlphabetDictionaryStatus; cleanedWord: string }
  | { status: 'strict_rejected'; dictionaryStatus: AlphabetDictionaryStatus; cleanedWord: string }
> {
  closeAlphabetRoundIfExpired();

  const participant = store.participants[params.participantId];
  if (!participant) {
    throw new Error('Identifique-se primeiro para participar da Corrida do Alfabeto.');
  }

  const round = store.alphabet.currentRound;
  if (round.status !== 'running') {
    throw new Error('A rodada não está recebendo respostas no momento.');
  }

  const cleanLetter = params.letter.trim().toUpperCase();
  if (!round.letters.includes(cleanLetter)) {
    throw new Error('Esta letra não faz parte da cartela desta rodada.');
  }

  // Idempotent guard: 1 answer per player per letter per round
  const existingBeforeLookup = store.alphabet.answers.find(
    (a) =>
      a.roundNumber === round.roundNumber &&
      a.participantId === params.participantId &&
      a.letter === cleanLetter,
  );
  if (existingBeforeLookup) {
    return { status: 'already_answered', answer: existingBeforeLookup, autoClosed: false };
  }

  const validation = validateAlphabetWordInput(cleanLetter, params.word);
  if (!validation.ok) {
    throw new Error(validation.error || 'Palavra inválida.');
  }

  const dictionaryStatus = await checkWord(validation.cleanedWord);

  // Re-check round status & idempotency after async dictionary lookup
  closeAlphabetRoundIfExpired();
  if (store.alphabet.currentRound.status !== 'running' || store.alphabet.currentRound.roundNumber !== round.roundNumber) {
    throw new Error('O tempo da rodada acabou enquanto sua palavra estava sendo conferida.');
  }

  const existingAfterLookup = store.alphabet.answers.find(
    (a) =>
      a.roundNumber === round.roundNumber &&
      a.participantId === params.participantId &&
      a.letter === cleanLetter,
  );
  if (existingAfterLookup) {
    return { status: 'already_answered', answer: existingAfterLookup, autoClosed: false };
  }

  if (dictionaryStatus === 'unverified') {
    if (store.alphabet.strictMode) {
      return {
        status: 'strict_rejected',
        dictionaryStatus,
        cleanedWord: validation.cleanedWord,
      };
    }
    if (!params.forceUnverified) {
      return {
        status: 'needs_confirmation',
        dictionaryStatus,
        cleanedWord: validation.cleanedWord,
      };
    }
  }

  const nowMs = Date.now();
  const record: AlphabetAnswerRecord = {
    id: createId(),
    roundNumber: round.roundNumber,
    participantId: params.participantId,
    letter: cleanLetter,
    word: validation.cleanedWord,
    normalizedWord: normalizeAlphabetWord(validation.cleanedWord, hasDictionaryWord),
    dictionaryStatus,
    adminApproved: dictionaryStatus === 'verified',
    invalidatedByAdmin: false,
    submittedAtMs: nowMs,
  };

  store.alphabet.answers.push(record);

  // Check if all registered participants have submitted all 5 letters
  let autoClosed = false;
  const allParticipantIds = Object.keys(store.participants);
  if (allParticipantIds.length > 0 && round.letters.length > 0) {
    const roundAnswers = store.alphabet.answers.filter((a) => a.roundNumber === round.roundNumber);
    const byPid = new Map<string, Set<string>>();
    for (const ans of roundAnswers) {
      const set = byPid.get(ans.participantId) || new Set<string>();
      set.add(ans.letter);
      byPid.set(ans.participantId, set);
    }
    const everyoneCompleted = allParticipantIds.every(
      (pid) => (byPid.get(pid)?.size ?? 0) >= round.letters.length,
    );
    if (everyoneCompleted) {
      round.status = 'closed';
      round.closedAt = nowMs;
      clearAlphabetRoundTimer();
      autoClosed = true;
    }
  }

  schedulePersist();
  return { status: 'saved', answer: record, autoClosed };
}

export function reviewAlphabetRoundAction(input: {
  action: 'approve' | 'invalidate' | 'restore' | 'merge' | 'unmerge';
  answerId?: string;
  letter?: string;
  groupKey?: string;
  sourceKey?: string;
  targetKey?: string;
}): void {
  closeAlphabetRoundIfExpired();
  const round = store.alphabet.currentRound;
  if (round.status === 'waiting') {
    throw new Error('A rodada ainda não começou.');
  }

  if (input.action === 'approve' || input.action === 'invalidate' || input.action === 'restore') {
    const targetAnswers = input.answerId
      ? store.alphabet.answers.filter(
          (a) => a.roundNumber === round.roundNumber && a.id === input.answerId,
        )
      : input.letter && input.groupKey
        ? store.alphabet.answers.filter(
            (a) =>
              a.roundNumber === round.roundNumber &&
              a.letter === input.letter &&
              (round.merges[a.letter]?.[a.normalizedWord] || a.normalizedWord) === input.groupKey,
          )
        : [];

    if (targetAnswers.length === 0) {
      throw new Error('Resposta não encontrada para revisão.');
    }

    for (const ans of targetAnswers) {
      if (input.action === 'approve') {
        ans.adminApproved = true;
        ans.invalidatedByAdmin = false;
      } else if (input.action === 'invalidate') {
        ans.invalidatedByAdmin = true;
        ans.adminApproved = false;
      } else {
        ans.invalidatedByAdmin = false;
        ans.adminApproved = true;
      }
    }
    schedulePersist();
    return;
  }

  if (input.action === 'merge') {
    const letter = (input.letter || '').trim().toUpperCase();
    const sourceKey = (input.sourceKey || '').trim();
    const targetKey = (input.targetKey || '').trim();
    if (!round.letters.includes(letter) || !sourceKey || !targetKey || sourceKey === targetKey) {
      throw new Error('Selecione duas palavras diferentes da mesma letra para mesclar.');
    }
    if (!round.merges[letter]) {
      round.merges[letter] = {};
    }
    // Flatten transitive merges pointing to sourceKey so there are no cycles
    for (const [k, v] of Object.entries(round.merges[letter])) {
      if (v === sourceKey) {
        round.merges[letter][k] = targetKey;
      }
    }
    round.merges[letter][sourceKey] = targetKey;
    schedulePersist();
    return;
  }

  if (input.action === 'unmerge') {
    const letter = (input.letter || '').trim().toUpperCase();
    const sourceKey = (input.sourceKey || '').trim();
    if (round.merges[letter]) {
      if (sourceKey) {
        delete round.merges[letter][sourceKey];
      } else {
        delete round.merges[letter];
      }
      schedulePersist();
    }
  }
}

/* ============================================================================
 * RANKING GERAL (PLACAR CONSOLIDADO DA FESTA)
 * ============================================================================ */

function computeStoreGeneralRanking() {
  closeAlphabetRoundIfExpired();
  const alphabetData = getAlphabetCumulativeData();
  const participants = Object.values(store.participants).map((p) => ({
    id: p.id,
    name: p.name,
    bingoMarkedCount: countMarkedNonFree(normalizeMarked(p.marked)),
  }));

  return computeGeneralRanking({
    settings: store.generalRanking.settings,
    participants,
    bingoWinners: store.bingo.winners,
    quizRanking: computeQuizRanking(),
    photoRanking: computePhotoRanking(),
    // Uso interno por participantId: não expõe autor oculto antes da liberação.
    correioRanking: computeCorreioRanking(true),
    alphabetCumulativeRanking: alphabetData.cumulativeRanking,
    gamesStatus: {
      bingoStatus: store.bingo.status,
      quizStatus: store.quiz.settings.status,
      quizShowRanking: store.quiz.settings.showRanking,
      photosStatus: store.photos.settings.status,
      photosHasWinner: store.photos.winnerDeclaration !== null,
      photosShowRanking: store.photos.settings.showRanking,
      correioStatus: store.correio.settings.status,
      correioHasWinner: store.correio.winnerDeclaration !== null,
      correioShowRanking: store.correio.settings.showRanking,
      alphabetRoundStatus: store.alphabet.currentRound.status,
      alphabetPublishedRoundsCount: alphabetData.publishedRoundsCount,
    },
  });
}

export function getPublicGeneralRankingState(
  participantId: string | null,
): PublicGeneralRankingState {
  const computed = computeStoreGeneralRanking();
  const winnerDeclaration = store.generalRanking.winnerDeclaration;
  const isVisible = computed.settings.published || winnerDeclaration !== null;

  const activeRanking: GeneralRankingEntry[] | null = !isVisible
    ? null
    : winnerDeclaration
      ? winnerDeclaration.rankingSnapshot
      : computed.ranking;

  const myEntry =
    participantId && activeRanking
      ? activeRanking.find((entry) => entry.participantId === participantId) ?? null
      : null;

  return {
    settings: computed.settings,
    published: computed.settings.published,
    isPartial: winnerDeclaration ? winnerDeclaration.isPartial : computed.isPartial,
    hasWinnerDeclaration: winnerDeclaration !== null,
    games: winnerDeclaration ? winnerDeclaration.gamesSnapshot : computed.games,
    ranking: activeRanking,
    myEntry,
    totalParticipantsCount: Object.keys(store.participants).length,
    winnerDeclaration: isVisible ? winnerDeclaration : null,
    lastUpdatedAt: store.generalRanking.lastUpdatedAt,
  };
}

export function getAdminGeneralRankingState(): AdminGeneralRankingState {
  const computed = computeStoreGeneralRanking();
  return {
    settings: computed.settings,
    isPartial: computed.isPartial,
    games: computed.games,
    ranking: computed.ranking,
    tiedFirstPlaceIds: computed.tiedFirstPlaceIds,
    hasAutomaticTieAtFirst: computed.hasAutomaticTieAtFirst,
    totalParticipantsCount: Object.keys(store.participants).length,
    winnerDeclaration: store.generalRanking.winnerDeclaration,
    lastUpdatedAt: store.generalRanking.lastUpdatedAt,
  };
}

export function updateGeneralRankingSettings(
  input: Partial<GeneralRankingSettings>,
): AdminGeneralRankingState {
  const current = store.generalRanking.settings;
  const merged = sanitizeGeneralRankingSettings({
    method: input.method ?? current.method,
    bingoPointsPerWin:
      input.bingoPointsPerWin !== undefined
        ? input.bingoPointsPerWin
        : current.bingoPointsPerWin,
    published: input.published !== undefined ? input.published : current.published,
    weights: {
      ...current.weights,
      ...(input.weights || {}),
    },
    includedGames: {
      ...current.includedGames,
      ...(input.includedGames || {}),
    },
  });

  store.generalRanking.settings = merged;
  store.generalRanking.lastUpdatedAt = new Date().toISOString();
  schedulePersist();
  return getAdminGeneralRankingState();
}

export function setGeneralRankingPublished(published: boolean): AdminGeneralRankingState {
  store.generalRanking.settings = sanitizeGeneralRankingSettings({
    ...store.generalRanking.settings,
    published: Boolean(published),
  });
  store.generalRanking.lastUpdatedAt = new Date().toISOString();
  schedulePersist();
  return getAdminGeneralRankingState();
}

export function declareGeneralWinner(
  tieBreakerRule: GeneralRankingTieBreakerRule,
  manualParticipantIds?: string[],
): { declaration: GeneralWinnerDeclaration; adminState: AdminGeneralRankingState } {
  const computed = computeStoreGeneralRanking();
  const declaration = resolveGeneralWinnerDeclaration({
    computed,
    tieBreakerRule,
    manualParticipantIds,
  });

  store.generalRanking.winnerDeclaration = declaration;
  store.generalRanking.settings = sanitizeGeneralRankingSettings({
    ...store.generalRanking.settings,
    published: true,
  });
  store.generalRanking.lastUpdatedAt = declaration.declaredAt;
  flushPersistSync();

  return {
    declaration,
    adminState: getAdminGeneralRankingState(),
  };
}

export function reopenGeneralRanking(): AdminGeneralRankingState {
  store.generalRanking.winnerDeclaration = null;
  store.generalRanking.lastUpdatedAt = new Date().toISOString();
  flushPersistSync();
  return getAdminGeneralRankingState();
}

export function exportGeneralRankingCsv() {
  const adminState = getAdminGeneralRankingState();
  const rankingToExport = adminState.winnerDeclaration
    ? adminState.winnerDeclaration.rankingSnapshot
    : adminState.ranking;
  const gamesToExport = adminState.winnerDeclaration
    ? adminState.winnerDeclaration.gamesSnapshot
    : adminState.games;
  const csv = buildGeneralRankingCsv(rankingToExport, gamesToExport);
  const exportedAt = new Date().toISOString();
  return {
    filename: `ranking-geral-alyne-games-${Date.now()}.csv`,
    csv,
    exportedAt,
    settings: adminState.settings,
    ranking: rankingToExport,
    winnerDeclaration: adminState.winnerDeclaration,
  };
}


