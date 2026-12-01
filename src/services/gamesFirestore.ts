import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { syncScrypt } from '../utils/scrypt';
import { db } from '../firebase';
import {
  BINGO_PHRASES,
  countMarkedNonFree,
  getRemainingBingoPhrases,
  normalizeDrawnPhrases,
  normalizeMarked,
  type WinnerRecord,
} from '../shared/bingo';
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
  type AlphabetDictionaryStatus,
  type AlphabetPlayerAnswerPublic,
  type AlphabetRound,
  type AlphabetRoundRankingEntry,
  type AlphabetRoundStatus,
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
  type QuizParticipantReviewItem,
  type QuizQuestion,
  type QuizQuestionAdminStats,
  type QuizRankingEntry,
  type QuizSettings,
  type QuizTimerDuration,
} from '../shared/games';
import {
  computeCumulativeAlphabetRanking,
  drawRoundLetters,
  normalizeAlphabetWord,
  scoreAlphabetRound,
  validateAlphabetWordInput,
  validateRoundLetters,
} from '../shared/alphabet';
import {
  buildGeneralRankingCsv,
  computeGeneralRanking,
  resolveGeneralWinnerDeclaration,
  sanitizeGeneralRankingSettings,
} from '../shared/generalRanking';
import { OperationType, handleFirestoreError } from './bingoFirestore';

export const FIRESTORE_ADMIN_SESSION_TOKEN = 'firestore-admin-session';

function requireDb(): Firestore {
  if (!db) {
    throw new Error(
      'Firebase Firestore não configurado. Defina as variáveis VITE_FIREBASE_* no ambiente.',
    );
  }
  return db;
}

export function isFirestorePermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('permission-denied')
  );
}

function createId(prefix = ''): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${raw}` : raw;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hashPinHex(pin: string, salt: string): string {
  const enc = new TextEncoder();
  const derived = syncScrypt(enc.encode(pin), enc.encode(salt), 16384, 8, 1, 64);
  return Array.from(derived)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function timestampToIso(value: unknown, fallbackIso?: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return fallbackIso || new Date().toISOString();
}

function timestampToMs(value: unknown, fallbackMs: number): number {
  if (value instanceof Timestamp) {
    return Math.trunc(value.toMillis());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  return Math.trunc(fallbackMs);
}

/* ============================================================================
 * ORGANIZER PIN AUTH (FIRESTORE config/admin)
 * ============================================================================ */

export async function getAdminAuthStatusFirestore(): Promise<{
  configured: boolean;
  mode: 'claimed' | 'unconfigured';
}> {
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'config', 'admin'));
    if (snap.exists()) {
      const data = snap.data();
      if (typeof data.hash === 'string' && typeof data.salt === 'string') {
        return { configured: true, mode: 'claimed' };
      }
    }
    return { configured: false, mode: 'unconfigured' };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'config/admin');
  }
}

export async function claimAdminPinFirestore(pin: string): Promise<string> {
  const clean = pin.trim();
  if (clean.length < 4 || clean.length > 64) {
    throw new Error('Escolha um PIN ou senha com 4 a 64 caracteres.');
  }
  const firestore = requireDb();
  try {
    const ref = doc(firestore, 'config', 'admin');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      if (typeof data.hash === 'string' && typeof data.salt === 'string') {
        throw new Error('O PIN da organização já foi configurado.');
      }
    }
    const salt = randomHex(16);
    const hash = hashPinHex(clean, salt);
    await setDoc(ref, {
      hash,
      salt,
      updatedAt: serverTimestamp(),
    });
    return FIRESTORE_ADMIN_SESSION_TOKEN;
  } catch (err) {
    if (err instanceof Error && err.message.includes('PIN da organização')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'config/admin');
  }
}

export async function loginAdminPinFirestore(pin: string): Promise<string> {
  const clean = pin.trim();
  if (!clean) {
    throw new Error('Digite o PIN da organização.');
  }
  const firestore = requireDb();
  try {
    const snap = await getDoc(doc(firestore, 'config', 'admin'));
    if (!snap.exists()) {
      throw new Error('Configure o PIN inicial da organização primeiro.');
    }
    const data = snap.data();
    if (typeof data.hash !== 'string' || typeof data.salt !== 'string') {
      throw new Error('Configure o PIN inicial da organização primeiro.');
    }
    const derived = hashPinHex(clean, data.salt);
    if (!constantTimeEqualHex(derived, data.hash)) {
      throw new Error('PIN incorreto. Tente novamente.');
    }
    return FIRESTORE_ADMIN_SESSION_TOKEN;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('PIN incorreto') || err.message.includes('Configure o PIN'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, 'config/admin');
  }
}

/* ============================================================================
 * BINGO DRAWS IN FIRESTORE (WORKS WITHOUT EXPRESS API)
 * ============================================================================ */

export async function drawBingoPhraseFirestore(): Promise<{
  drawnPhrase: string;
  drawnPhrases: string[];
}> {
  const firestore = requireDb();
  const gameRef = doc(firestore, 'game', 'current');
  try {
    return await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(gameRef);
      const data = snap.exists() ? snap.data() : { roundNumber: 1, status: 'active', drawnPhrases: [] };
      const roundNumber = Number(data.roundNumber || 1);
      const status = data.status === 'closed' ? 'closed' : 'active';
      if (status === 'closed') {
        throw new Error('A rodada atual está encerrada. Reabra a rodada para sortear.');
      }
      const existing = normalizeDrawnPhrases(data.drawnPhrases);
      const remaining = getRemainingBingoPhrases(existing);
      if (remaining.length === 0) {
        throw new Error(`Todas as ${BINGO_PHRASES.length} frases do Bingo já foram sorteadas nesta rodada.`);
      }
      const drawnPhrase = remaining[Math.floor(Math.random() * remaining.length)];
      const nextDraws = [...existing, drawnPhrase];
      tx.set(gameRef, {
        roundNumber: Math.trunc(roundNumber),
        status,
        drawnPhrases: nextDraws,
        updatedAt: serverTimestamp(),
      });
      return { drawnPhrase, drawnPhrases: nextDraws };
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('frases') || err.message.includes('encerrada'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'game/current');
  }
}

export async function undoBingoDrawFirestore(): Promise<{
  removedPhrase: string | null;
  drawnPhrases: string[];
}> {
  const firestore = requireDb();
  const gameRef = doc(firestore, 'game', 'current');
  try {
    return await runTransaction(firestore, async (tx) => {
      const snap = await tx.get(gameRef);
      const data = snap.exists() ? snap.data() : { roundNumber: 1, status: 'active', drawnPhrases: [] };
      const existing = normalizeDrawnPhrases(data.drawnPhrases);
      if (existing.length === 0) {
        return { removedPhrase: null, drawnPhrases: [] };
      }
      const nextDraws = existing.slice(0, -1);
      const removedPhrase = existing[existing.length - 1] ?? null;
      tx.set(gameRef, {
        roundNumber: Math.trunc(Number(data.roundNumber || 1)),
        status: data.status === 'closed' ? 'closed' : 'active',
        drawnPhrases: nextDraws,
        updatedAt: serverTimestamp(),
      });
      return { removedPhrase, drawnPhrases: nextDraws };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'game/current');
  }
}

export async function clearBingoDrawsFirestore(): Promise<{ drawnPhrases: string[] }> {
  const firestore = requireDb();
  const gameRef = doc(firestore, 'game', 'current');
  try {
    await updateDoc(gameRef, {
      drawnPhrases: [],
      updatedAt: serverTimestamp(),
    });
    return { drawnPhrases: [] };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'game/current');
  }
}

/* ============================================================================
 * INTERNAL DOC MODELS & ENSURE DEFAULTS
 * ============================================================================ */

interface QuizAnswerInternal {
  questionId: string;
  participantId: string;
  selectedIndex: number;
  isCorrect: boolean;
  pointsEarned: number;
  answeredAtMs: number;
}

interface QuizEntryDoc {
  participantId: string;
  started: boolean;
  currentQuestionId: string | null;
  questionStartedAtMs: number | null;
  completed: boolean;
  answers: Record<string, QuizAnswerInternal>;
}

interface QuizConfigDoc {
  settings: QuizSettings;
  questions: QuizQuestion[];
}

interface CorreioConfigDoc {
  settings: CorreioSettings;
  editAuthorizedParticipantIds: string[];
  winnerDeclaration: CorreioWinnerDeclaration | null;
}

interface CorreioMessageDoc {
  id: string;
  participantId: string;
  content: string;
  votes: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

interface PhotosConfigDoc {
  settings: PhotoCompetitionSettings;
  winnerDeclaration: PhotoWinnerDeclaration | null;
}

interface PhotoDoc {
  id: string;
  cloudinaryPublicId: string;
  imageUrl: string;
  participantId: string;
  ownerName: string;
  caption: string;
  totalScore: number;
  voteCount: number;
  votes: Record<string, number>;
  createdAt: string;
}

interface AlphabetConfigDoc {
  strictMode: boolean;
  currentRound: AlphabetRound;
  pastRounds: AlphabetRound[];
}

interface GeneralRankingConfigDoc {
  settings: GeneralRankingSettings;
  winnerDeclaration: GeneralWinnerDeclaration | null;
  lastUpdatedAt: string;
}

function createDefaultGeneralRankingDoc(): GeneralRankingConfigDoc {
  return {
    settings: sanitizeGeneralRankingSettings(DEFAULT_GENERAL_RANKING_SETTINGS),
    winnerDeclaration: null,
    lastUpdatedAt: new Date().toISOString(),
  };
}

function mapGeneralRankingDoc(raw?: DocumentData | null): GeneralRankingConfigDoc {
  if (!raw) return createDefaultGeneralRankingDoc();
  return {
    settings: sanitizeGeneralRankingSettings(raw.settings as Partial<GeneralRankingSettings> | undefined),
    winnerDeclaration: (raw.winnerDeclaration as GeneralWinnerDeclaration | null) ?? null,
    lastUpdatedAt: timestampToIso(raw.updatedAt),
  };
}

const DEFAULT_QUIZ_SETTINGS: QuizSettings = {
  status: 'open',
  timerSeconds: 0,
  speedBonusEnabled: false,
  revealAnswersImmediately: true,
  showRanking: true,
};

const DEFAULT_PHOTOS_SETTINGS: PhotoCompetitionSettings = {
  status: 'open',
  uploadsOpen: true,
  votingOpen: true,
  maxPhotosPerParticipant: 5,
  showAuthors: true,
  showRanking: true,
  allowVoteEdit: true,
};

const DEFAULT_CORREIO_SETTINGS: CorreioSettings = {
  status: 'open',
  submissionsOpen: true,
  votingOpen: true,
  showAuthors: false,
  showRanking: true,
  allowVoteEdit: true,
};

function createDefaultQuizQuestionsClean(): QuizQuestion[] {
  return INITIAL_QUIZ_QUESTIONS.map((q) => {
    const clean: QuizQuestion = {
      id: q.id,
      prompt: q.prompt,
      options: [...q.options] as [string, string, string, string],
      correctIndex: q.correctIndex,
      isExample: Boolean(q.isExample),
    };
    if (q.funFact) {
      clean.funFact = q.funFact;
    }
    return clean;
  });
}

function createDefaultAlphabetDoc(): AlphabetConfigDoc {
  return {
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
  };
}

function sanitizeQuestionsForFirestore(questions: QuizQuestion[]): Record<string, unknown>[] {
  return questions.map((q) => {
    const item: Record<string, unknown> = {
      id: q.id,
      prompt: q.prompt,
      options: q.options,
      correctIndex: Math.trunc(q.correctIndex),
      isExample: Boolean(q.isExample),
    };
    if (q.funFact && q.funFact.trim().length > 0) {
      item.funFact = q.funFact.trim();
    }
    return item;
  });
}

function buildQuizQuestionDocPayload(q: QuizQuestion, order: number): Record<string, unknown> {
  const item: Record<string, unknown> = {
    id: q.id,
    order: Math.trunc(order),
    prompt: q.prompt.trim().slice(0, 260),
    options: q.options.map((o) => String(o || '').trim().slice(0, 160)),
    correctIndex: Math.trunc(q.correctIndex),
    isExample: Boolean(q.isExample),
    updatedAt: serverTimestamp(),
  };
  if (q.funFact && q.funFact.trim().length > 0) {
    item.funFact = q.funFact.trim().slice(0, 200);
  }
  return item;
}

function mapQuizQuestionDoc(
  data: DocumentData,
): { order: number; question: QuizQuestion } | null {
  const id = String(data.id || '').trim();
  const prompt = String(data.prompt || '').trim();
  const options =
    Array.isArray(data.options) && data.options.length === 4
      ? (data.options.map((o: unknown) => String(o || '').trim()) as [
          string,
          string,
          string,
          string,
        ])
      : null;
  const correctIdx = Number(data.correctIndex);
  if (
    id.length < 4 ||
    prompt.length < 4 ||
    !options ||
    options.some((o) => o.length < 1) ||
    !Number.isInteger(correctIdx) ||
    correctIdx < 0 ||
    correctIdx > 3
  ) {
    return null;
  }
  const order =
    typeof data.order === 'number' && Number.isInteger(data.order) ? data.order : 9999;
  const funFact =
    typeof data.funFact === 'string' && data.funFact.trim() ? data.funFact.trim() : undefined;
  return {
    order,
    question: {
      id,
      prompt,
      options,
      correctIndex: correctIdx as 0 | 1 | 2 | 3,
      isExample: Boolean(data.isExample),
      ...(funFact ? { funFact } : {}),
    },
  };
}

async function syncQuizQuestionsCollectionFirestore(questions: QuizQuestion[]): Promise<void> {
  const firestore = requireDb();
  try {
    const existingSnap = await getDocs(collection(firestore, 'quiz_questions'));
    const keepIds = new Set(questions.map((q) => q.id));
    const batch = writeBatch(firestore);
    questions.slice(0, 100).forEach((q, idx) => {
      batch.set(doc(firestore, 'quiz_questions', q.id), buildQuizQuestionDocPayload(q, idx));
    });
    existingSnap.forEach((docSnap) => {
      if (!keepIds.has(docSnap.id)) {
        batch.delete(docSnap.ref);
      }
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'quiz_questions');
  }
}

function sanitizeAlphabetRound(round: AlphabetRound): Record<string, unknown> {
  return {
    roundNumber: Math.trunc(round.roundNumber),
    status: round.status,
    durationMinutes: Math.trunc(round.durationMinutes),
    letters: [...round.letters],
    startedAt: round.startedAt !== null ? Math.trunc(round.startedAt) : null,
    endsAt: round.endsAt !== null ? Math.trunc(round.endsAt) : null,
    closedAt: round.closedAt !== null ? Math.trunc(round.closedAt) : null,
    publishedAt: round.publishedAt !== null ? Math.trunc(round.publishedAt) : null,
    merges: round.merges || {},
  };
}

function mapQuizConfigDoc(data: DocumentData | undefined): QuizConfigDoc {
  if (!data) {
    return { settings: { ...DEFAULT_QUIZ_SETTINGS }, questions: createDefaultQuizQuestionsClean() };
  }
  const s = (data.settings || {}) as Partial<QuizSettings>;
  const settings: QuizSettings = {
    status: s.status === 'closed' ? 'closed' : 'open',
    timerSeconds: ([0, 10, 15, 20, 30].includes(Number(s.timerSeconds))
      ? Number(s.timerSeconds)
      : 0) as QuizTimerDuration,
    speedBonusEnabled: Boolean(s.speedBonusEnabled),
    revealAnswersImmediately:
      typeof s.revealAnswersImmediately === 'boolean' ? s.revealAnswersImmediately : true,
    showRanking: typeof s.showRanking === 'boolean' ? s.showRanking : true,
  };
  const questions: QuizQuestion[] = Array.isArray(data.questions)
    ? data.questions.map((q: DocumentData) => ({
        id: String(q.id || ''),
        prompt: String(q.prompt || ''),
        options: (Array.isArray(q.options) && q.options.length === 4
          ? q.options.map((o: unknown) => String(o || ''))
          : ['', '', '', '']) as [string, string, string, string],
        correctIndex: (Number.isInteger(Number(q.correctIndex)) &&
        Number(q.correctIndex) >= 0 &&
        Number(q.correctIndex) <= 3
          ? Number(q.correctIndex)
          : 0) as 0 | 1 | 2 | 3,
        isExample: Boolean(q.isExample),
        funFact: typeof q.funFact === 'string' && q.funFact ? q.funFact : undefined,
      }))
    : createDefaultQuizQuestionsClean();
  return { settings, questions };
}

function mapQuizEntryDoc(data: DocumentData): QuizEntryDoc {
  const rawAnswers = (data.answers || {}) as Record<string, DocumentData>;
  const answers: Record<string, QuizAnswerInternal> = {};
  for (const [qId, a] of Object.entries(rawAnswers)) {
    if (!a || typeof a !== 'object') continue;
    answers[qId] = {
      questionId: String(a.questionId || qId),
      participantId: String(a.participantId || data.participantId || ''),
      selectedIndex: Math.trunc(Number(a.selectedIndex ?? -1)),
      isCorrect: Boolean(a.isCorrect),
      pointsEarned: Math.trunc(Number(a.pointsEarned ?? 0)),
      answeredAtMs: Math.trunc(Number(a.answeredAtMs ?? 0)),
    };
  }
  return {
    participantId: String(data.participantId || ''),
    started: Boolean(data.started),
    currentQuestionId:
      typeof data.currentQuestionId === 'string' ? data.currentQuestionId : null,
    questionStartedAtMs:
      typeof data.questionStartedAtMs === 'number'
        ? Math.trunc(data.questionStartedAtMs)
        : null,
    completed: Boolean(data.completed),
    answers,
  };
}

function mapCorreioConfigDoc(data: DocumentData | undefined): CorreioConfigDoc {
  if (!data) {
    return {
      settings: { ...DEFAULT_CORREIO_SETTINGS },
      editAuthorizedParticipantIds: [],
      winnerDeclaration: null,
    };
  }
  const s = (data.settings || {}) as Partial<CorreioSettings>;
  return {
    settings: {
      status: s.status === 'closed' ? 'closed' : 'open',
      submissionsOpen: typeof s.submissionsOpen === 'boolean' ? s.submissionsOpen : true,
      votingOpen: typeof s.votingOpen === 'boolean' ? s.votingOpen : true,
      showAuthors: typeof s.showAuthors === 'boolean' ? s.showAuthors : false,
      showRanking: typeof s.showRanking === 'boolean' ? s.showRanking : true,
      allowVoteEdit: typeof s.allowVoteEdit === 'boolean' ? s.allowVoteEdit : true,
    },
    editAuthorizedParticipantIds: Array.isArray(data.editAuthorizedParticipantIds)
      ? data.editAuthorizedParticipantIds.map(String)
      : [],
    winnerDeclaration: (data.winnerDeclaration as CorreioWinnerDeclaration | null) ?? null,
  };
}

function mapCorreioMessageDoc(data: DocumentData): CorreioMessageDoc {
  const votes: Record<string, number> = {};
  if (data.votes && typeof data.votes === 'object') {
    for (const [k, v] of Object.entries(data.votes as Record<string, unknown>)) {
      const num = Math.trunc(Number(v));
      if (num >= 1 && num <= 10) votes[k] = num;
    }
  }
  return {
    id: String(data.id || ''),
    participantId: String(data.participantId || ''),
    content: String(data.content || ''),
    votes,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapPhotosConfigDoc(data: DocumentData | undefined): PhotosConfigDoc {
  if (!data) {
    return {
      settings: { ...DEFAULT_PHOTOS_SETTINGS },
      winnerDeclaration: null,
    };
  }
  const s = (data.settings || {}) as Partial<PhotoCompetitionSettings>;
  const maxP = Number(s.maxPhotosPerParticipant);
  return {
    settings: {
      status: s.status === 'closed' ? 'closed' : 'open',
      uploadsOpen: typeof s.uploadsOpen === 'boolean' ? s.uploadsOpen : true,
      votingOpen: typeof s.votingOpen === 'boolean' ? s.votingOpen : true,
      maxPhotosPerParticipant:
        Number.isInteger(maxP) && maxP >= 1 && maxP <= 20 ? maxP : 5,
      showAuthors: typeof s.showAuthors === 'boolean' ? s.showAuthors : true,
      showRanking: typeof s.showRanking === 'boolean' ? s.showRanking : true,
      allowVoteEdit: typeof s.allowVoteEdit === 'boolean' ? s.allowVoteEdit : true,
    },
    winnerDeclaration: (data.winnerDeclaration as PhotoWinnerDeclaration | null) ?? null,
  };
}

function mapPhotoDoc(data: DocumentData): PhotoDoc {
  const votes: Record<string, number> = {};
  if (data.votes && typeof data.votes === 'object') {
    for (const [k, v] of Object.entries(data.votes as Record<string, unknown>)) {
      const num = Math.trunc(Number(v));
      if (num >= 1 && num <= 10) votes[k] = num;
    }
  }
  const voteValues = Object.values(votes);
  return {
    id: String(data.id || ''),
    cloudinaryPublicId: String(data.cloudinaryPublicId || ''),
    imageUrl: String(data.imageUrl || ''),
    participantId: String(data.participantId || ''),
    ownerName: String(data.ownerName || 'Convidado'),
    caption: String(data.caption || ''),
    totalScore:
      typeof data.totalScore === 'number'
        ? Math.trunc(data.totalScore)
        : voteValues.reduce((s, v) => s + v, 0),
    voteCount:
      typeof data.voteCount === 'number' ? Math.trunc(data.voteCount) : voteValues.length,
    votes,
    createdAt: timestampToIso(data.createdAt),
  };
}

function mapAlphabetRound(raw: DocumentData | undefined, fallbackRoundNumber = 1): AlphabetRound {
  const letters =
    raw && Array.isArray(raw.letters) && raw.letters.length === 5
      ? raw.letters.map((l: unknown) => String(l || '').toUpperCase())
      : drawRoundLetters([]);
  const validStatuses: AlphabetRoundStatus[] = ['waiting', 'running', 'closed', 'published'];
  const status: AlphabetRoundStatus =
    raw && validStatuses.includes(raw.status as AlphabetRoundStatus)
      ? (raw.status as AlphabetRoundStatus)
      : 'waiting';
  const duration = Number(raw?.durationMinutes);
  const merges: Record<string, Record<string, string>> = {};
  if (raw?.merges && typeof raw.merges === 'object') {
    for (const [letter, map] of Object.entries(raw.merges as Record<string, unknown>)) {
      if (map && typeof map === 'object') {
        const inner: Record<string, string> = {};
        for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
          if (typeof v === 'string') inner[k] = v;
        }
        merges[letter] = inner;
      }
    }
  }
  return {
    roundNumber: Math.max(1, Math.trunc(Number(raw?.roundNumber || fallbackRoundNumber))),
    status,
    durationMinutes:
      Number.isInteger(duration) &&
      duration >= ALPHABET_SCORING_CONFIG.minRoundMinutes &&
      duration <= ALPHABET_SCORING_CONFIG.maxRoundMinutes
        ? duration
        : ALPHABET_SCORING_CONFIG.defaultRoundMinutes,
    letters,
    startedAt: typeof raw?.startedAt === 'number' ? Math.trunc(raw.startedAt) : null,
    endsAt: typeof raw?.endsAt === 'number' ? Math.trunc(raw.endsAt) : null,
    closedAt: typeof raw?.closedAt === 'number' ? Math.trunc(raw.closedAt) : null,
    publishedAt: typeof raw?.publishedAt === 'number' ? Math.trunc(raw.publishedAt) : null,
    merges,
  };
}

function mapAlphabetConfigDoc(data: DocumentData | undefined): AlphabetConfigDoc {
  if (!data) return createDefaultAlphabetDoc();
  return {
    strictMode: Boolean(data.strictMode),
    currentRound: mapAlphabetRound(data.currentRound, 1),
    pastRounds: Array.isArray(data.pastRounds)
      ? data.pastRounds.map((r: DocumentData, idx: number) => mapAlphabetRound(r, idx + 1))
      : [],
  };
}

function mapAlphabetAnswerDoc(data: DocumentData): AlphabetAnswerRecord {
  const clientMs =
    typeof data.submittedAtClientMs === 'number' ? Math.trunc(data.submittedAtClientMs) : Date.now();
  return {
    id: String(data.id || ''),
    roundNumber: Math.max(1, Math.trunc(Number(data.roundNumber || 1))),
    participantId: String(data.participantId || ''),
    letter: String(data.letter || '').toUpperCase(),
    word: String(data.word || ''),
    normalizedWord: String(data.normalizedWord || ''),
    dictionaryStatus: data.dictionaryStatus === 'unverified' ? 'unverified' : 'verified',
    adminApproved: Boolean(data.adminApproved),
    invalidatedByAdmin: Boolean(data.invalidatedByAdmin),
    submittedAtMs: timestampToMs(data.submittedAt, clientMs),
  };
}

async function ensureQuizDoc(): Promise<QuizConfigDoc> {
  const firestore = requireDb();
  const ref = doc(firestore, 'games', 'quiz');
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'games/quiz');
  }
  if (snap.exists()) return mapQuizConfigDoc(snap.data());

  let questions = createDefaultQuizQuestionsClean();
  try {
    const qSnap = await getDocs(collection(firestore, 'quiz_questions'));
    const existingQuestions = qSnap.docs
      .map((d) => mapQuizQuestionDoc(d.data()))
      .filter((item): item is { order: number; question: QuizQuestion } => item !== null)
      .sort((a, b) => a.order - b.order)
      .map((item) => item.question);
    if (existingQuestions.length > 0) {
      questions = existingQuestions;
    }
  } catch {
    // Fall back to default questions if collection is not readable yet
  }

  try {
    await setDoc(ref, {
      settings: { ...DEFAULT_QUIZ_SETTINGS },
      questions: sanitizeQuestionsForFirestore(questions),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  await syncQuizQuestionsCollectionFirestore(questions);
  return { settings: { ...DEFAULT_QUIZ_SETTINGS }, questions };
}

async function ensureCorreioDoc(): Promise<CorreioConfigDoc> {
  const firestore = requireDb();
  const ref = doc(firestore, 'games', 'correio');
  const snap = await getDoc(ref);
  if (snap.exists()) return mapCorreioConfigDoc(snap.data());
  await setDoc(ref, {
    settings: { ...DEFAULT_CORREIO_SETTINGS },
    editAuthorizedParticipantIds: [],
    winnerDeclaration: null,
    updatedAt: serverTimestamp(),
  });
  return {
    settings: { ...DEFAULT_CORREIO_SETTINGS },
    editAuthorizedParticipantIds: [],
    winnerDeclaration: null,
  };
}

async function ensurePhotosConfigDoc(): Promise<PhotosConfigDoc> {
  const firestore = requireDb();
  const ref = doc(firestore, 'games', 'photos');
  const snap = await getDoc(ref);
  if (snap.exists()) return mapPhotosConfigDoc(snap.data());
  await setDoc(ref, {
    settings: { ...DEFAULT_PHOTOS_SETTINGS },
    winnerDeclaration: null,
    updatedAt: serverTimestamp(),
  });
  return {
    settings: { ...DEFAULT_PHOTOS_SETTINGS },
    winnerDeclaration: null,
  };
}

async function ensureAlphabetDoc(): Promise<AlphabetConfigDoc> {
  const firestore = requireDb();
  const ref = doc(firestore, 'games', 'alphabet');
  const snap = await getDoc(ref);
  if (snap.exists()) return mapAlphabetConfigDoc(snap.data());
  const initial = createDefaultAlphabetDoc();
  await setDoc(ref, {
    strictMode: initial.strictMode,
    currentRound: sanitizeAlphabetRound(initial.currentRound),
    pastRounds: [],
    updatedAt: serverTimestamp(),
  });
  return initial;
}

/* ============================================================================
 * PURE STATE BUILDERS (MATCHING server/store.ts 100%)
 * ============================================================================ */

function buildQuizStates(params: {
  config: QuizConfigDoc;
  entries: QuizEntryDoc[];
  participantsById: Record<string, { id: string; name: string }>;
  participantId: string | null;
  connectedCount: number;
  nowMs: number;
}): { publicState: PublicQuizState; adminState: AdminQuizState } {
  const { config, entries, participantsById, participantId, connectedCount, nowMs } = params;
  const { settings, questions } = config;
  const entriesByPid = new Map(entries.map((e) => [e.participantId, e]));

  const scoreEntries: Omit<QuizRankingEntry, 'rank'>[] = [];
  let startedCount = 0;
  let completedCount = 0;

  for (const entry of entries) {
    const p = participantsById[entry.participantId];
    if (!p) continue;
    const answersList = Object.values(entry.answers).filter((a) =>
      questions.some((q) => q.id === a.questionId),
    );
    const hasStarted = entry.started || answersList.length > 0;
    if (!hasStarted) continue;

    startedCount += 1;
    if (
      questions.length > 0 &&
      answersList.length >= questions.length &&
      (entry.currentQuestionId === null || entry.completed)
    ) {
      completedCount += 1;
    }

    let score = 0;
    let correctCount = 0;
    for (const ans of answersList) {
      score += ans.pointsEarned;
      if (ans.isCorrect) correctCount += 1;
    }

    scoreEntries.push({
      participantId: entry.participantId,
      name: p.name,
      score,
      correctCount,
      answeredCount: answersList.length,
    });
  }

  scoreEntries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  const ranking: QuizRankingEntry[] = scoreEntries.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  const myEntry = participantId ? entriesByPid.get(participantId) : undefined;
  const myAnswersMap = myEntry?.answers ?? {};
  const myAnsweredCount = questions.reduce(
    (sum, q) => (myAnswersMap[q.id] ? sum + 1 : sum),
    0,
  );
  const myCorrectCount = questions.reduce(
    (sum, q) => (myAnswersMap[q.id]?.isCorrect ? sum + 1 : sum),
    0,
  );
  const myScore = questions.reduce(
    (sum, q) => sum + (myAnswersMap[q.id]?.pointsEarned ?? 0),
    0,
  );
  const firstUnansweredIndex = questions.findIndex((q) => !myAnswersMap[q.id]);
  const hasStarted = Boolean(myEntry?.started) || myAnsweredCount > 0;
  const isClosed = settings.status === 'closed';
  const showScores = isClosed || settings.revealAnswersImmediately;
  const exposeRanking = isClosed || settings.showRanking;

  let currentQuestionIndex = 0;
  let currentQuestion: PublicQuizQuestion | null = null;
  let currentQuestionAnswer: QuizAnswerSummary | null = null;
  let questionStartedAt: number | null = null;
  let questionEndsAt: number | null = null;
  let isCompleted = false;

  const toPublicQ = (q: QuizQuestion, includeCorrect: boolean): PublicQuizQuestion => ({
    id: q.id,
    prompt: q.prompt,
    options: q.options,
    isExample: q.isExample,
    funFact: includeCorrect ? q.funFact : undefined,
    correctIndex: includeCorrect ? q.correctIndex : undefined,
  });

  const toAnswerSummary = (
    ans: QuizAnswerInternal | undefined,
    reveal: boolean,
  ): QuizAnswerSummary | null => {
    if (!ans) return null;
    return {
      questionId: ans.questionId,
      selectedIndex: ans.selectedIndex,
      isCorrect: reveal ? ans.isCorrect : null,
      pointsEarned: reveal ? ans.pointsEarned : null,
      answeredAtMs: ans.answeredAtMs,
    };
  };

  if (questions.length > 0 && participantId && hasStarted && !isClosed) {
    let targetIdx = -1;
    if (myEntry?.currentQuestionId) {
      const idx = questions.findIndex((q) => q.id === myEntry.currentQuestionId);
      if (idx !== -1) targetIdx = idx;
    }
    if (targetIdx === -1 && firstUnansweredIndex !== -1) {
      targetIdx = firstUnansweredIndex;
    }

    if (targetIdx === -1) {
      isCompleted = myAnsweredCount >= questions.length;
    } else {
      currentQuestionIndex = targetIdx;
      const targetQ = questions[targetIdx];
      const existingAns = myAnswersMap[targetQ.id];
      const revealThis = settings.revealAnswersImmediately && Boolean(existingAns);
      currentQuestion = toPublicQ(targetQ, revealThis);
      currentQuestionAnswer = toAnswerSummary(existingAns, settings.revealAnswersImmediately);
      if (
        !existingAns &&
        settings.timerSeconds > 0 &&
        myEntry?.currentQuestionId === targetQ.id &&
        myEntry.questionStartedAtMs !== null
      ) {
        questionStartedAt = myEntry.questionStartedAtMs;
        questionEndsAt = myEntry.questionStartedAtMs + settings.timerSeconds * 1000;
      }
    }
  } else if (questions.length > 0 && isClosed) {
    isCompleted = myAnsweredCount >= questions.length;
  }

  const reviewItems: QuizParticipantReviewItem[] = [];
  if (participantId) {
    for (const q of questions) {
      const ans = myAnswersMap[q.id];
      if (!isClosed && !ans) continue;
      const revealThis = isClosed || (settings.revealAnswersImmediately && Boolean(ans));
      reviewItems.push({
        question: toPublicQ(q, revealThis),
        answer: toAnswerSummary(ans, isClosed || settings.revealAnswersImmediately),
      });
    }
  }

  const myRankEntry = participantId
    ? ranking.find((r) => r.participantId === participantId) ?? null
    : null;

  const questionStats: Record<string, QuizQuestionAdminStats> = {};
  for (const q of questions) {
    const counts: [number, number, number, number] = [0, 0, 0, 0];
    let totalAnswers = 0;
    let correctCount = 0;
    for (const entry of entries) {
      const ans = entry.answers[q.id];
      if (!ans) continue;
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
    publicState: {
      status: settings.status,
      settings,
      totalQuestions: questions.length,
      hasStarted,
      isCompleted,
      answeredCount: myAnsweredCount,
      correctCount: showScores ? myCorrectCount : null,
      myScore: showScores ? myScore : null,
      myRank: exposeRanking ? myRankEntry?.rank ?? null : null,
      currentQuestionIndex,
      currentQuestion,
      currentQuestionAnswer,
      questionStartedAt,
      questionEndsAt,
      serverNow: nowMs,
      participantsStartedCount: startedCount,
      participantsCompletedCount: completedCount,
      ranking: exposeRanking ? ranking : null,
      reviewItems,
    },
    adminState: {
      status: settings.status,
      settings,
      totalQuestions: questions.length,
      questions,
      questionStats,
      ranking,
      participantsStartedCount: startedCount,
      participantsCompletedCount: completedCount,
      connectedCount,
    },
  };
}

function buildPhotosRanking(
  photos: PhotoDoc[],
  participantsById: Record<string, { id: string; name: string }>,
): PhotoRankingEntry[] {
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

  for (const entry of photos) {
    const ownerName = participantsById[entry.participantId]?.name || entry.ownerName || 'Convidado';
    const values = Object.values(entry.votes);
    const photoScore = values.reduce((sum, v) => sum + v, 0);

    const record = byParticipant.get(entry.participantId) ?? {
      participantId: entry.participantId,
      participantName: ownerName,
      totalScore: 0,
      totalVotes: 0,
      bestPhotoScore: 0,
      photos: [],
    };
    record.totalScore += photoScore;
    record.totalVotes += values.length;
    record.bestPhotoScore = Math.max(record.bestPhotoScore, photoScore);
    record.photos.push({
      photoId: entry.id,
      imageUrl: entry.imageUrl,
      caption: entry.caption,
      score: photoScore,
      voteCount: values.length,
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

function buildPhotosStates(params: {
  config: PhotosConfigDoc;
  photos: PhotoDoc[];
  participantsById: Record<string, { id: string; name: string }>;
  participantId: string | null;
}): { publicState: PublicPhotosState; adminState: AdminPhotosState } {
  const { config, photos, participantsById, participantId } = params;
  const { settings, winnerDeclaration } = config;
  const isClosedOrDeclared = settings.status === 'closed' || winnerDeclaration !== null;
  const exposeAuthors = settings.showAuthors || isClosedOrDeclared;
  const exposeScores = settings.showRanking || isClosedOrDeclared;

  const sorted = photos.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let totalVotesCount = 0;

  const publicPhotos: PhotoEntryPublic[] = [];
  const adminPhotos: PhotoEntryPublic[] = [];

  for (const entry of sorted) {
    const values = Object.values(entry.votes);
    totalVotesCount += values.length;
    const totalScore = values.reduce((sum, v) => sum + v, 0);
    const ownerName = participantsById[entry.participantId]?.name || entry.ownerName || 'Convidado';
    const isMine = participantId === entry.participantId;
    const myVote = participantId && entry.votes[participantId] ? entry.votes[participantId] : null;
    const canEdit =
      isMine && settings.status === 'open' && settings.uploadsOpen && values.length === 0;

    publicPhotos.push({
      id: entry.id,
      participantId: entry.participantId,
      authorName: exposeAuthors || isMine ? ownerName : null,
      cloudinaryPublicId: entry.cloudinaryPublicId || null,
      imageUrl: entry.imageUrl,
      caption: entry.caption,
      createdAt: entry.createdAt,
      totalScore: exposeScores ? totalScore : null,
      voteCount: exposeScores ? values.length : null,
      myVote,
      isMine,
      canEdit,
      canDelete: canEdit,
    });

    adminPhotos.push({
      id: entry.id,
      participantId: entry.participantId,
      authorName: ownerName,
      cloudinaryPublicId: entry.cloudinaryPublicId || null,
      imageUrl: entry.imageUrl,
      caption: entry.caption,
      createdAt: entry.createdAt,
      totalScore,
      voteCount: values.length,
      myVote: null,
      isMine: false,
    });
  }

  const ranking = buildPhotosRanking(photos, participantsById);
  const myPhotoCount = participantId
    ? photos.filter((p) => p.participantId === participantId).length
    : 0;

  return {
    publicState: {
      settings,
      photos: publicPhotos,
      myPhotoCount,
      totalPhotosCount: photos.length,
      totalVotesCount,
      ranking: exposeScores ? ranking : null,
      winnerDeclaration,
    },
    adminState: {
      settings,
      photos: adminPhotos,
      myPhotoCount: 0,
      totalPhotosCount: photos.length,
      totalVotesCount,
      ranking,
      winnerDeclaration,
    },
  };
}

function buildCorreioRanking(
  messages: CorreioMessageDoc[],
  participantsById: Record<string, { id: string; name: string }>,
  exposeAuthors: boolean,
): CorreioRankingEntry[] {
  const list = messages.map((msg) => {
    const values = Object.values(msg.votes);
    return {
      messageId: msg.id,
      participantId: msg.participantId,
      authorName: exposeAuthors
        ? participantsById[msg.participantId]?.name || 'Convidado'
        : null,
      content: msg.content,
      totalScore: values.reduce((s, v) => s + v, 0),
      voteCount: values.length,
    };
  });
  list.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    if (b.voteCount !== a.voteCount) return b.voteCount - a.voteCount;
    return a.messageId.localeCompare(b.messageId);
  });
  return list.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

function buildCorreioStates(params: {
  config: CorreioConfigDoc;
  messages: CorreioMessageDoc[];
  participantsById: Record<string, { id: string; name: string }>;
  participantId: string | null;
}): { publicState: PublicCorreioState; adminState: AdminCorreioState } {
  const { config, messages, participantsById, participantId } = params;
  const { settings, editAuthorizedParticipantIds, winnerDeclaration } = config;
  const isClosedOrDeclared = settings.status === 'closed' || winnerDeclaration !== null;
  const exposeAuthors = settings.showAuthors || isClosedOrDeclared;
  const exposeScores = settings.showRanking || isClosedOrDeclared;

  const sorted = messages.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let totalVotesCount = 0;

  const publicMessages: CorreioMessagePublic[] = [];
  const adminMessages: CorreioMessagePublic[] = [];

  for (const msg of sorted) {
    const values = Object.values(msg.votes);
    totalVotesCount += values.length;
    const totalScore = values.reduce((s, v) => s + v, 0);
    const authorName = participantsById[msg.participantId]?.name || 'Convidado';
    const isMine = participantId === msg.participantId;
    const canEdit = isMine && editAuthorizedParticipantIds.includes(msg.participantId);
    const canDelete =
      isMine && settings.status === 'open' && settings.submissionsOpen && values.length === 0;
    const myVote = participantId && msg.votes[participantId] ? msg.votes[participantId] : null;

    publicMessages.push({
      id: msg.id,
      participantId: msg.participantId,
      authorName: exposeAuthors || isMine ? authorName : null,
      content: msg.content,
      createdAt: msg.createdAt,
      updatedAt: msg.updatedAt,
      canEdit,
      canDelete,
      totalScore: exposeScores ? totalScore : null,
      voteCount: exposeScores ? values.length : null,
      myVote,
      isMine,
    });

    adminMessages.push({
      id: msg.id,
      participantId: msg.participantId,
      authorName,
      content: msg.content,
      createdAt: msg.createdAt,
      updatedAt: msg.updatedAt,
      canEdit: editAuthorizedParticipantIds.includes(msg.participantId),
      totalScore,
      voteCount: values.length,
      myVote: null,
      isMine: false,
    });
  }

  const myMessage = participantId
    ? publicMessages.find((m) => m.participantId === participantId) ?? null
    : null;

  return {
    publicState: {
      settings,
      messages: publicMessages,
      myMessage,
      totalMessagesCount: messages.length,
      totalVotesCount,
      ranking: exposeScores ? buildCorreioRanking(messages, participantsById, exposeAuthors) : null,
      winnerDeclaration,
    },
    adminState: {
      settings,
      messages: adminMessages,
      myMessage: null,
      totalMessagesCount: messages.length,
      totalVotesCount,
      ranking: buildCorreioRanking(messages, participantsById, true),
      winnerDeclaration,
      editAuthorizedParticipantIds: [...editAuthorizedParticipantIds],
      participantsCount: Object.keys(participantsById).length,
    },
  };
}

function buildAlphabetStates(params: {
  config: AlphabetConfigDoc;
  answers: AlphabetAnswerRecord[];
  participantsById: Record<string, { id: string; name: string }>;
  participantId: string | null;
  connectedCount: number;
  nowMs: number;
}): { publicState: PublicAlphabetState; adminState: AdminAlphabetState } {
  const { config, answers, participantsById, participantId, connectedCount, nowMs } = params;

  // Treat expired running round immediately as closed in UI
  const rawRound = config.currentRound;
  const effectiveRound: AlphabetRound =
    rawRound.status === 'running' && rawRound.endsAt !== null && nowMs >= rawRound.endsAt
      ? { ...rawRound, status: 'closed', closedAt: rawRound.endsAt }
      : rawRound;

  const roundAnswers = answers.filter((a) => a.roundNumber === effectiveRound.roundNumber);
  const byPid = new Map<string, AlphabetAnswerRecord[]>();
  for (const ans of roundAnswers) {
    const list = byPid.get(ans.participantId) || [];
    list.push(ans);
    byPid.set(ans.participantId, list);
  }

  const completedPlayers: AlphabetCompletedPlayerInfo[] = [];
  for (const [pid, list] of byPid.entries()) {
    const uniqueLetters = new Set(list.map((a) => a.letter));
    if (effectiveRound.letters.length > 0 && uniqueLetters.size >= effectiveRound.letters.length) {
      const completedAtMs = Math.max(...list.map((a) => a.submittedAtMs));
      const elapsedMs =
        effectiveRound.startedAt !== null
          ? Math.max(0, completedAtMs - effectiveRound.startedAt)
          : 0;
      completedPlayers.push({
        participantId: pid,
        name: participantsById[pid]?.name || 'Convidado',
        completedAtMs,
        elapsedMs,
      });
    }
  }
  completedPlayers.sort((a, b) => a.completedAtMs - b.completedAtMs);

  const letterProgress = effectiveRound.letters.map((letter) => ({
    letter,
    count: roundAnswers.filter((a) => a.letter === letter).length,
  }));

  const publishedRounds: AlphabetRound[] = [
    ...config.pastRounds.filter((r) => r.status === 'published'),
    ...(effectiveRound.status === 'published' ? [effectiveRound] : []),
  ];

  const publishedRoundRankings: AlphabetRoundRankingEntry[][] = publishedRounds.map((r) => {
    const scoredPast = scoreAlphabetRound({
      round: r,
      answers,
      participantsById,
    });
    return scoredPast.roundRanking;
  });

  const cumulativeRanking = computeCumulativeAlphabetRanking(
    publishedRoundRankings,
    participantsById,
  );
  const publishedRoundsCount = publishedRounds.length;

  const currentScored = scoreAlphabetRound({
    round: effectiveRound,
    answers,
    participantsById,
  });

  const myAnswers: AlphabetPlayerAnswerPublic[] =
    participantId && effectiveRound.status !== 'waiting'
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

  if (effectiveRound.status === 'published') {
    roundRanking = currentScored.roundRanking;
    if (participantId) {
      letterResults = currentScored.getPlayerLetterResults(participantId);
      const myEntry =
        currentScored.roundRanking.find((r) => r.participantId === participantId) || null;
      myRoundScore = myEntry ? myEntry.roundScore : 0;
      myRoundRank = myEntry ? myEntry.rank : null;
    }
  }

  return {
    publicState: {
      roundNumber: effectiveRound.roundNumber,
      status: effectiveRound.status,
      durationMinutes: effectiveRound.durationMinutes,
      strictMode: config.strictMode,
      letters: effectiveRound.status === 'waiting' ? [] : [...effectiveRound.letters],
      startedAt: effectiveRound.startedAt,
      endsAt: effectiveRound.endsAt,
      serverNow: nowMs,
      myAnswers,
      mySubmittedCount: myAnswers.length,
      connectedCount,
      participantsWithAnswersCount: byPid.size,
      completedPlayersCount: completedPlayers.length,
      letterResults,
      myRoundScore,
      myRoundRank,
      roundRanking,
      cumulativeRanking,
      publishedRoundsCount,
    },
    adminState: {
      roundNumber: effectiveRound.roundNumber,
      status: effectiveRound.status,
      durationMinutes: effectiveRound.durationMinutes,
      strictMode: config.strictMode,
      letters: [...effectiveRound.letters],
      startedAt: effectiveRound.startedAt,
      endsAt: effectiveRound.endsAt,
      serverNow: nowMs,
      connectedCount,
      totalAnswersCount: roundAnswers.length,
      letterProgress,
      completedPlayers,
      reviewByLetter: currentScored.reviewByLetter,
      merges: effectiveRound.merges,
      roundRanking: currentScored.roundRanking,
      cumulativeRanking,
      publishedRoundsCount,
    },
  };
}

function buildGeneralRankingStates(params: {
  config: GeneralRankingConfigDoc;
  participantsById: Record<string, { id: string; name: string }>;
  bingoMarkedCountByPid: Record<string, number>;
  bingoStatus: 'active' | 'closed';
  bingoWinners: WinnerRecord[];
  quizAdmin: AdminQuizState;
  photosAdmin: AdminPhotosState;
  correioAdmin: AdminCorreioState;
  alphabetAdmin: AdminAlphabetState;
  participantId: string | null;
}): { publicState: PublicGeneralRankingState; adminState: AdminGeneralRankingState } {
  const participants = Object.values(params.participantsById).map((p) => ({
    id: p.id,
    name: p.name,
    bingoMarkedCount: params.bingoMarkedCountByPid[p.id] ?? 0,
  }));

  const computed = computeGeneralRanking({
    settings: params.config.settings,
    participants,
    bingoWinners: params.bingoWinners,
    quizRanking: params.quizAdmin.ranking,
    photoRanking: params.photosAdmin.ranking,
    correioRanking: params.correioAdmin.ranking,
    alphabetCumulativeRanking: params.alphabetAdmin.cumulativeRanking,
    gamesStatus: {
      bingoStatus: params.bingoStatus,
      quizStatus: params.quizAdmin.settings.status,
      quizShowRanking: params.quizAdmin.settings.showRanking,
      photosStatus: params.photosAdmin.settings.status,
      photosHasWinner: params.photosAdmin.winnerDeclaration !== null,
      photosShowRanking: params.photosAdmin.settings.showRanking,
      correioStatus: params.correioAdmin.settings.status,
      correioHasWinner: params.correioAdmin.winnerDeclaration !== null,
      correioShowRanking: params.correioAdmin.settings.showRanking,
      alphabetRoundStatus: params.alphabetAdmin.status,
      alphabetPublishedRoundsCount: params.alphabetAdmin.publishedRoundsCount,
    },
  });

  const winnerDeclaration = params.config.winnerDeclaration;
  const isVisible = computed.settings.published || winnerDeclaration !== null;

  const activeRanking: GeneralRankingEntry[] | null = !isVisible
    ? null
    : winnerDeclaration
      ? winnerDeclaration.rankingSnapshot
      : computed.ranking;

  const myEntry =
    params.participantId && activeRanking
      ? activeRanking.find((entry) => entry.participantId === params.participantId) ?? null
      : null;

  return {
    publicState: {
      settings: computed.settings,
      published: computed.settings.published,
      isPartial: winnerDeclaration ? winnerDeclaration.isPartial : computed.isPartial,
      hasWinnerDeclaration: winnerDeclaration !== null,
      games: winnerDeclaration ? winnerDeclaration.gamesSnapshot : computed.games,
      ranking: activeRanking,
      myEntry,
      totalParticipantsCount: participants.length,
      winnerDeclaration: isVisible ? winnerDeclaration : null,
      lastUpdatedAt: params.config.lastUpdatedAt,
    },
    adminState: {
      settings: computed.settings,
      isPartial: computed.isPartial,
      games: computed.games,
      ranking: computed.ranking,
      tiedFirstPlaceIds: computed.tiedFirstPlaceIds,
      hasAutomaticTieAtFirst: computed.hasAutomaticTieAtFirst,
      totalParticipantsCount: participants.length,
      winnerDeclaration,
      lastUpdatedAt: params.config.lastUpdatedAt,
    },
  };
}

/* ============================================================================
 * READ HELPERS FOR MUTATION RETURN VALUES
 * ============================================================================ */

async function fetchParticipantsByIdMap(): Promise<Record<string, { id: string; name: string }>> {
  const firestore = requireDb();
  const snap = await getDocs(collection(firestore, 'participants'));
  const map: Record<string, { id: string; name: string }> = {};
  snap.forEach((d) => {
    const data = d.data();
    const id = String(data.id || d.id);
    map[id] = { id, name: String(data.name || 'Convidado') };
  });
  return map;
}

async function getOnlineCountFromPresence(nowMs: number): Promise<number> {
  const firestore = requireDb();
  const snap = await getDocs(collection(firestore, 'alphabet_presence'));
  let count = 0;
  snap.forEach((d) => {
    const seen = timestampToMs(d.data().lastSeenAt, 0);
    if (seen > 0 && nowMs - seen <= 50_000) count += 1;
  });
  return count;
}

async function loadCurrentQuizStates(participantId: string | null) {
  const firestore = requireDb();
  const [config, entriesSnap, participantsById, onlineCount] = await Promise.all([
    ensureQuizDoc(),
    getDocs(collection(firestore, 'quiz_entries')),
    fetchParticipantsByIdMap(),
    getOnlineCountFromPresence(Date.now()),
  ]);
  const entries = entriesSnap.docs.map((d) => mapQuizEntryDoc(d.data()));
  return buildQuizStates({
    config,
    entries,
    participantsById,
    participantId,
    connectedCount: Math.max(onlineCount, Object.keys(participantsById).length > 0 ? 1 : 0),
    nowMs: Date.now(),
  });
}

async function loadCurrentPhotosStates(participantId: string | null) {
  const firestore = requireDb();
  const [config, photosSnap, participantsById] = await Promise.all([
    ensurePhotosConfigDoc(),
    getDocs(collection(firestore, 'photos')),
    fetchParticipantsByIdMap(),
  ]);
  const photos = photosSnap.docs.map((d) => mapPhotoDoc(d.data()));
  return buildPhotosStates({ config, photos, participantsById, participantId });
}

async function loadCurrentCorreioStates(participantId: string | null) {
  const firestore = requireDb();
  const [config, msgSnap, participantsById] = await Promise.all([
    ensureCorreioDoc(),
    getDocs(collection(firestore, 'correio_messages')),
    fetchParticipantsByIdMap(),
  ]);
  const messages = msgSnap.docs.map((d) => mapCorreioMessageDoc(d.data()));
  return buildCorreioStates({ config, messages, participantsById, participantId });
}

async function loadCurrentAlphabetStates(participantId: string | null) {
  const firestore = requireDb();
  const nowMs = Date.now();
  const [config, ansSnap, participantsById, onlineCount] = await Promise.all([
    ensureAlphabetDoc(),
    getDocs(collection(firestore, 'alphabet_answers')),
    fetchParticipantsByIdMap(),
    getOnlineCountFromPresence(nowMs),
  ]);
  const answers = ansSnap.docs.map((d) => mapAlphabetAnswerDoc(d.data()));
  return buildAlphabetStates({
    config,
    answers,
    participantsById,
    participantId,
    connectedCount: onlineCount,
    nowMs,
  });
}

/* ============================================================================
 * REAL-TIME SUBSCRIPTION FOR ALL GAMES + PRESENCE HEARTBEAT
 * ============================================================================ */

export interface AllGamesSubscriptionCallbacks {
  participantId: string | null;
  isAdmin: boolean;
  onQuizUpdate: (pub: PublicQuizState, admin: AdminQuizState | null) => void;
  onPhotosUpdate: (pub: PublicPhotosState, admin: AdminPhotosState | null) => void;
  onCorreioUpdate: (pub: PublicCorreioState, admin: AdminCorreioState | null) => void;
  onAlphabetUpdate: (pub: PublicAlphabetState, admin: AdminAlphabetState | null) => void;
  onGeneralRankingUpdate: (
    pub: PublicGeneralRankingState,
    admin: AdminGeneralRankingState | null,
  ) => void;
  onClockOffset: (offsetMs: number) => void;
  onReady: () => void;
  onPermissionDenied: () => void;
  onError: (err: Error) => void;
}

export function subscribeAllGamesFirestore(cb: AllGamesSubscriptionCallbacks): () => void {
  if (!db) {
    cb.onError(new Error('Firebase Firestore não configurado.'));
    return () => {};
  }
  const firestore = db;

  let participantsById: Record<string, { id: string; name: string }> = {};
  let bingoMarkedCountByPid: Record<string, number> = {};
  let bingoStatus: 'active' | 'closed' = 'active';
  let bingoWinners: WinnerRecord[] = [];
  let quizConfig: QuizConfigDoc = {
    settings: { ...DEFAULT_QUIZ_SETTINGS },
    questions: createDefaultQuizQuestionsClean(),
  };
  let quizConfigLoaded = false;
  let quizQuestionDocsLoaded = false;
  let quizQuestionDocs: QuizQuestion[] = [];
  let quizQuestionsBackfilled = false;
  let quizEntries: QuizEntryDoc[] = [];
  let photosConfig: PhotosConfigDoc = {
    settings: { ...DEFAULT_PHOTOS_SETTINGS },
    winnerDeclaration: null,
  };
  let photosList: PhotoDoc[] = [];
  let correioConfig: CorreioConfigDoc = {
    settings: { ...DEFAULT_CORREIO_SETTINGS },
    editAuthorizedParticipantIds: [],
    winnerDeclaration: null,
  };
  let correioMessages: CorreioMessageDoc[] = [];
  let alphabetConfig: AlphabetConfigDoc = createDefaultAlphabetDoc();
  let alphabetAnswers: AlphabetAnswerRecord[] = [];
  let generalRankingConfig: GeneralRankingConfigDoc = createDefaultGeneralRankingDoc();
  let presenceMap = new Map<string, number>();

  let clockOffsetMs = 0;
  let lastPresenceWriteClientMs = Date.now();
  let closingExpiredRound = false;
  let unsubscribed = false;

  const getOnlineCount = () => {
    const serverNow = Date.now() + clockOffsetMs;
    let count = 0;
    for (const seenMs of presenceMap.values()) {
      if (seenMs > 0 && serverNow - seenMs <= 50_000) {
        count += 1;
      }
    }
    return count;
  };

  const emitQuiz = () => {
    const { publicState, adminState } = buildQuizStates({
      config: quizConfig,
      entries: quizEntries,
      participantsById,
      participantId: cb.participantId,
      connectedCount: getOnlineCount(),
      nowMs: Date.now() + clockOffsetMs,
    });
    cb.onQuizUpdate(publicState, cb.isAdmin ? adminState : null);
  };

  const emitPhotos = () => {
    const { publicState, adminState } = buildPhotosStates({
      config: photosConfig,
      photos: photosList,
      participantsById,
      participantId: cb.participantId,
    });
    cb.onPhotosUpdate(publicState, cb.isAdmin ? adminState : null);
  };

  const emitCorreio = () => {
    const { publicState, adminState } = buildCorreioStates({
      config: correioConfig,
      messages: correioMessages,
      participantsById,
      participantId: cb.participantId,
    });
    cb.onCorreioUpdate(publicState, cb.isAdmin ? adminState : null);
  };

  const maybeCloseExpiredAlphabetRound = () => {
    if (closingExpiredRound || unsubscribed) return;
    const round = alphabetConfig.currentRound;
    const serverNow = Date.now() + clockOffsetMs;
    if (round.status === 'running' && round.endsAt !== null && serverNow >= round.endsAt) {
      closingExpiredRound = true;
      runTransaction(firestore, async (tx) => {
        const ref = doc(firestore, 'games', 'alphabet');
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const latest = mapAlphabetConfigDoc(snap.data());
        if (
          latest.currentRound.roundNumber === round.roundNumber &&
          latest.currentRound.status === 'running' &&
          latest.currentRound.endsAt !== null &&
          Date.now() + clockOffsetMs >= latest.currentRound.endsAt
        ) {
          latest.currentRound.status = 'closed';
          latest.currentRound.closedAt = latest.currentRound.endsAt;
          tx.set(ref, {
            strictMode: latest.strictMode,
            currentRound: sanitizeAlphabetRound(latest.currentRound),
            pastRounds: latest.pastRounds.map(sanitizeAlphabetRound),
            updatedAt: serverTimestamp(),
          });
        }
      })
        .catch(() => {})
        .finally(() => {
          closingExpiredRound = false;
        });
    }
  };

  const emitGeneralRanking = () => {
    const serverNow = Date.now() + clockOffsetMs;
    const quizStates = buildQuizStates({
      config: quizConfig,
      entries: quizEntries,
      participantsById,
      participantId: cb.participantId,
      connectedCount: getOnlineCount(),
      nowMs: serverNow,
    });
    const photosStates = buildPhotosStates({
      config: photosConfig,
      photos: photosList,
      participantsById,
      participantId: cb.participantId,
    });
    const correioStates = buildCorreioStates({
      config: correioConfig,
      messages: correioMessages,
      participantsById,
      participantId: cb.participantId,
    });
    const alphabetStates = buildAlphabetStates({
      config: alphabetConfig,
      answers: alphabetAnswers,
      participantsById,
      participantId: cb.participantId,
      connectedCount: getOnlineCount(),
      nowMs: serverNow,
    });

    const { publicState, adminState } = buildGeneralRankingStates({
      config: generalRankingConfig,
      participantsById,
      bingoMarkedCountByPid,
      bingoStatus,
      bingoWinners,
      quizAdmin: quizStates.adminState,
      photosAdmin: photosStates.adminState,
      correioAdmin: correioStates.adminState,
      alphabetAdmin: alphabetStates.adminState,
      participantId: cb.participantId,
    });
    cb.onGeneralRankingUpdate(publicState, cb.isAdmin ? adminState : null);
  };

  const emitAlphabet = () => {
    const serverNow = Date.now() + clockOffsetMs;
    const { publicState, adminState } = buildAlphabetStates({
      config: alphabetConfig,
      answers: alphabetAnswers,
      participantsById,
      participantId: cb.participantId,
      connectedCount: getOnlineCount(),
      nowMs: serverNow,
    });
    cb.onAlphabetUpdate(publicState, cb.isAdmin ? adminState : null);
    maybeCloseExpiredAlphabetRound();
  };

  const handleErr = (op: OperationType, path: string) => (err: unknown) => {
    if (isFirestorePermissionError(err)) {
      cb.onPermissionDenied();
      return;
    }
    const wrapped = err instanceof Error ? err : new Error(String(err));
    console.warn(`Firestore listener (${op} ${path}):`, wrapped.message);
    cb.onError(wrapped);
  };

  const unsubs: Array<() => void> = [];

  // 1. Participants map (shared across all games)
  unsubs.push(
    onSnapshot(
      collection(firestore, 'participants'),
      (snap) => {
        const map: Record<string, { id: string; name: string }> = {};
        const markedMap: Record<string, number> = {};
        snap.forEach((d) => {
          const data = d.data();
          const id = String(data.id || d.id);
          map[id] = { id, name: String(data.name || 'Convidado') };
          markedMap[id] = countMarkedNonFree(normalizeMarked(data.marked));
        });
        participantsById = map;
        bingoMarkedCountByPid = markedMap;
        emitQuiz();
        emitPhotos();
        emitCorreio();
        emitAlphabet();
        emitGeneralRanking();
        cb.onReady();
      },
      handleErr(OperationType.LIST, 'participants'),
    ),
  );

  // 2. Quiz config, questions collection & entries
  unsubs.push(
    onSnapshot(
      doc(firestore, 'games', 'quiz'),
      (snap) => {
        if (!snap.exists()) {
          ensureQuizDoc().catch(handleErr(OperationType.WRITE, 'games/quiz'));
          return;
        }
        quizConfigLoaded = true;
        quizConfig = mapQuizConfigDoc(snap.data());
        emitQuiz();
        emitGeneralRanking();
        if (
          !quizQuestionsBackfilled &&
          quizQuestionDocsLoaded &&
          quizQuestionDocs.length === 0 &&
          quizConfig.questions.length > 0
        ) {
          quizQuestionsBackfilled = true;
          syncQuizQuestionsCollectionFirestore(quizConfig.questions).catch(
            handleErr(OperationType.WRITE, 'quiz_questions'),
          );
        }
      },
      handleErr(OperationType.GET, 'games/quiz'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'quiz_questions'),
      (snap) => {
        quizQuestionDocsLoaded = true;
        quizQuestionDocs = snap.docs
          .map((d) => mapQuizQuestionDoc(d.data()))
          .filter((item): item is { order: number; question: QuizQuestion } => item !== null)
          .sort((a, b) => a.order - b.order)
          .map((item) => item.question);
        if (
          !quizQuestionsBackfilled &&
          quizConfigLoaded &&
          quizQuestionDocs.length === 0 &&
          quizConfig.questions.length > 0
        ) {
          quizQuestionsBackfilled = true;
          syncQuizQuestionsCollectionFirestore(quizConfig.questions).catch(
            handleErr(OperationType.WRITE, 'quiz_questions'),
          );
        } else if (quizQuestionDocs.length > 0 && !quizConfigLoaded) {
          quizConfig = { ...quizConfig, questions: quizQuestionDocs };
          emitQuiz();
          emitGeneralRanking();
        }
      },
      handleErr(OperationType.LIST, 'quiz_questions'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'quiz_entries'),
      (snap) => {
        quizEntries = snap.docs.map((d) => mapQuizEntryDoc(d.data()));
        emitQuiz();
        emitGeneralRanking();
      },
      handleErr(OperationType.LIST, 'quiz_entries'),
    ),
  );

  // 3. Photos config & photos
  unsubs.push(
    onSnapshot(
      doc(firestore, 'games', 'photos'),
      (snap) => {
        if (!snap.exists()) {
          ensurePhotosConfigDoc().catch(handleErr(OperationType.WRITE, 'games/photos'));
          return;
        }
        photosConfig = mapPhotosConfigDoc(snap.data());
        emitPhotos();
        emitGeneralRanking();
      },
      handleErr(OperationType.GET, 'games/photos'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'photos'),
      (snap) => {
        photosList = snap.docs.map((d) => mapPhotoDoc(d.data()));
        emitPhotos();
        emitGeneralRanking();
      },
      handleErr(OperationType.LIST, 'photos'),
    ),
  );

  // 4. Correio config & messages
  unsubs.push(
    onSnapshot(
      doc(firestore, 'games', 'correio'),
      (snap) => {
        if (!snap.exists()) {
          ensureCorreioDoc().catch(handleErr(OperationType.WRITE, 'games/correio'));
          return;
        }
        correioConfig = mapCorreioConfigDoc(snap.data());
        emitCorreio();
        emitGeneralRanking();
      },
      handleErr(OperationType.GET, 'games/correio'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'correio_messages'),
      (snap) => {
        correioMessages = snap.docs.map((d) => mapCorreioMessageDoc(d.data()));
        emitCorreio();
        emitGeneralRanking();
      },
      handleErr(OperationType.LIST, 'correio_messages'),
    ),
  );

  // 5. Alphabet config, answers & presence
  unsubs.push(
    onSnapshot(
      doc(firestore, 'games', 'alphabet'),
      (snap) => {
        if (!snap.exists()) {
          ensureAlphabetDoc().catch(handleErr(OperationType.WRITE, 'games/alphabet'));
          return;
        }
        alphabetConfig = mapAlphabetConfigDoc(snap.data());
        emitAlphabet();
        emitGeneralRanking();
      },
      handleErr(OperationType.GET, 'games/alphabet'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'alphabet_answers'),
      (snap) => {
        alphabetAnswers = snap.docs.map((d) => mapAlphabetAnswerDoc(d.data()));
        emitAlphabet();
        emitGeneralRanking();
      },
      handleErr(OperationType.LIST, 'alphabet_answers'),
    ),
  );

  // 6. Bingo game/current & winners + Ranking Geral config (leitura apenas para convidados)
  unsubs.push(
    onSnapshot(
      doc(firestore, 'game', 'current'),
      (snap) => {
        if (snap.exists()) {
          bingoStatus = snap.data().status === 'closed' ? 'closed' : 'active';
          emitGeneralRanking();
        }
      },
      handleErr(OperationType.GET, 'game/current'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'winners'),
      (snap) => {
        bingoWinners = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: String(data.id || d.id),
            roundNumber: Number(data.roundNumber || 1),
            participantId: String(data.participantId || ''),
            participantName: String(data.participantName || 'Convidado'),
            winningLineLabel: String(data.winningLineLabel || ''),
            winningLineIndices: Array.isArray(data.winningLineIndices)
              ? data.winningLineIndices.map(Number)
              : [],
            card: Array.isArray(data.card) ? data.card.map(String) : [],
            marked: Array.isArray(data.marked) ? data.marked.map(Number) : [],
            validatedAt: timestampToIso(data.validatedAt),
          };
        });
        emitGeneralRanking();
      },
      handleErr(OperationType.LIST, 'winners'),
    ),
  );

  unsubs.push(
    onSnapshot(
      doc(firestore, 'games', 'general_ranking'),
      (snap) => {
        // Convidados não escrevem neste documento caso ele ainda não exista.
        generalRankingConfig = snap.exists()
          ? mapGeneralRankingDoc(snap.data())
          : createDefaultGeneralRankingDoc();
        emitGeneralRanking();
      },
      handleErr(OperationType.GET, 'games/general_ranking'),
    ),
  );

  unsubs.push(
    onSnapshot(
      collection(firestore, 'alphabet_presence'),
      (snap) => {
        const nextMap = new Map<string, number>();
        snap.forEach((d) => {
          const data = d.data();
          const pid = String(data.participantId || d.id);
          const seenAt = data.lastSeenAt;
          if (seenAt instanceof Timestamp) {
            const ms = Math.trunc(seenAt.toMillis());
            nextMap.set(pid, ms);
            if (cb.participantId && pid === cb.participantId) {
              const approxDelta = ms - lastPresenceWriteClientMs;
              if (Math.abs(approxDelta) < 60 * 60 * 1000) {
                clockOffsetMs = approxDelta;
                cb.onClockOffset(approxDelta);
              }
            }
          }
        });
        presenceMap = nextMap;
        emitQuiz();
        emitAlphabet();
      },
      handleErr(OperationType.LIST, 'alphabet_presence'),
    ),
  );

  // Presence heartbeat & round-expiration watcher
  const sendPresence = () => {
    if (unsubscribed || !cb.participantId) return;
    lastPresenceWriteClientMs = Date.now();
    setDoc(doc(firestore, 'alphabet_presence', cb.participantId), {
      participantId: cb.participantId,
      lastSeenAt: serverTimestamp(),
    }).catch((err) => {
      if (isFirestorePermissionError(err)) {
        cb.onPermissionDenied();
      }
    });
  };

  sendPresence();
  const heartbeatId = window.setInterval(() => {
    sendPresence();
    emitAlphabet();
  }, 20_000);

  const expiryCheckId = window.setInterval(() => {
    maybeCloseExpiredAlphabetRound();
  }, 2_000);

  return () => {
    unsubscribed = true;
    window.clearInterval(heartbeatId);
    window.clearInterval(expiryCheckId);
    for (const u of unsubs) u();
  };
}

/* ============================================================================
 * QUIZ FIRESTORE ACTIONS
 * ============================================================================ */

export async function startQuizFirestore(participantId: string) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se antes de iniciar o Quiz.');
  }
  const config = await ensureQuizDoc();
  if (config.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }
  if (config.questions.length === 0) {
    throw new Error('Ainda não há perguntas disponíveis no Quiz.');
  }

  const entryRef = doc(firestore, 'quiz_entries', participantId);
  const entrySnap = await getDoc(entryRef);
  const existing = entrySnap.exists() ? mapQuizEntryDoc(entrySnap.data()) : null;

  if (existing && existing.started && existing.currentQuestionId) {
    const stillExists = config.questions.some((q) => q.id === existing.currentQuestionId);
    if (stillExists) {
      const states = await loadCurrentQuizStates(participantId);
      return { state: states.publicState };
    }
  }

  const existingAnswers = existing?.answers ?? {};
  const firstUnanswered = config.questions.find((q) => !existingAnswers[q.id]);

  await setDoc(entryRef, {
    participantId,
    started: true,
    currentQuestionId: firstUnanswered ? firstUnanswered.id : null,
    questionStartedAtMs: firstUnanswered ? Math.trunc(Date.now()) : null,
    completed: !firstUnanswered,
    answers: existingAnswers,
    updatedAt: serverTimestamp(),
  });

  const states = await loadCurrentQuizStates(participantId);
  return { state: states.publicState };
}

export async function submitQuizAnswerFirestore(
  participantId: string,
  questionId: string,
  selectedIndex: number,
) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se antes de responder ao Quiz.');
  }
  const config = await ensureQuizDoc();
  if (config.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }
  const q = config.questions.find((item) => item.id === questionId);
  if (!q) {
    throw new Error('Pergunta não encontrada.');
  }
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    throw new Error('Alternativa inválida.');
  }

  const entryRef = doc(firestore, 'quiz_entries', participantId);
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(entryRef);
    const now = Math.trunc(Date.now());
    const entry: QuizEntryDoc = snap.exists()
      ? mapQuizEntryDoc(snap.data())
      : {
          participantId,
          started: true,
          currentQuestionId: q.id,
          questionStartedAtMs: now,
          completed: false,
          answers: {},
        };

    if (entry.answers[q.id]) {
      throw new Error('Você já respondeu a esta pergunta.');
    }

    const timerSeconds = config.settings.timerSeconds;
    const startedAt = entry.currentQuestionId === q.id ? entry.questionStartedAtMs : now;

    let finalRecord: QuizAnswerInternal;
    if (timerSeconds > 0 && startedAt !== null && now > startedAt + timerSeconds * 1000 + 1500) {
      finalRecord = {
        questionId: q.id,
        participantId,
        selectedIndex: -1,
        isCorrect: false,
        pointsEarned: 0,
        answeredAtMs: now,
      };
    } else {
      const isCorrect = selectedIndex === q.correctIndex;
      let pointsEarned = 0;
      if (isCorrect) {
        pointsEarned = 100;
        if (timerSeconds > 0 && config.settings.speedBonusEnabled && startedAt !== null) {
          const totalMs = Math.max(1000, timerSeconds * 1000);
          const endsAt = startedAt + totalMs;
          const remainingMs = Math.max(0, endsAt - now);
          pointsEarned += Math.round(50 * (remainingMs / totalMs));
        }
      }
      finalRecord = {
        questionId: q.id,
        participantId,
        selectedIndex: Math.trunc(selectedIndex),
        isCorrect,
        pointsEarned: Math.trunc(pointsEarned),
        answeredAtMs: now,
      };
    }

    entry.answers[q.id] = finalRecord;
    tx.set(entryRef, {
      participantId,
      started: true,
      currentQuestionId: q.id,
      questionStartedAtMs: entry.questionStartedAtMs !== null ? Math.trunc(entry.questionStartedAtMs) : now,
      completed: false,
      answers: entry.answers,
      updatedAt: serverTimestamp(),
    });
  });

  const states = await loadCurrentQuizStates(participantId);
  return { state: states.publicState };
}

export async function nextQuizQuestionFirestore(participantId: string) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se antes de continuar o Quiz.');
  }
  const config = await ensureQuizDoc();
  if (config.settings.status !== 'open') {
    throw new Error('O Quiz já foi encerrado pela organização.');
  }

  const entryRef = doc(firestore, 'quiz_entries', participantId);
  const now = Math.trunc(Date.now());
  const snap = await getDoc(entryRef);
  const entry: QuizEntryDoc = snap.exists()
    ? mapQuizEntryDoc(snap.data())
    : {
        participantId,
        started: true,
        currentQuestionId: null,
        questionStartedAtMs: null,
        completed: false,
        answers: {},
      };

  if (entry.currentQuestionId) {
    const currentQ = config.questions.find((q) => q.id === entry.currentQuestionId);
    if (currentQ && !entry.answers[currentQ.id]) {
      const timerSeconds = config.settings.timerSeconds;
      const expired =
        timerSeconds > 0 &&
        entry.questionStartedAtMs !== null &&
        now >= entry.questionStartedAtMs + timerSeconds * 1000;
      if (!expired) {
        throw new Error('Selecione uma alternativa antes de avançar para a próxima pergunta.');
      }
      entry.answers[currentQ.id] = {
        questionId: currentQ.id,
        participantId,
        selectedIndex: -1,
        isCorrect: false,
        pointsEarned: 0,
        answeredAtMs: now,
      };
    }
  }

  const currentIdx = entry.currentQuestionId
    ? config.questions.findIndex((q) => q.id === entry.currentQuestionId)
    : -1;
  let nextQuestion: QuizQuestion | undefined;
  if (currentIdx >= 0) {
    nextQuestion = config.questions
      .slice(currentIdx + 1)
      .find((q) => !entry.answers[q.id]);
  }
  if (!nextQuestion) {
    nextQuestion = config.questions.find((q) => !entry.answers[q.id]);
  }

  await setDoc(entryRef, {
    participantId,
    started: true,
    currentQuestionId: nextQuestion ? nextQuestion.id : null,
    questionStartedAtMs: nextQuestion ? now : null,
    completed: !nextQuestion,
    answers: entry.answers,
    updatedAt: serverTimestamp(),
  });

  const states = await loadCurrentQuizStates(participantId);
  return { state: states.publicState };
}

export async function fetchAdminQuizFirestore(): Promise<AdminQuizState> {
  const states = await loadCurrentQuizStates(null);
  return states.adminState;
}

export async function updateQuizSettingsFirestore(input: Partial<QuizSettings>) {
  const firestore = requireDb();
  const config = await ensureQuizDoc();
  const next: QuizSettings = { ...config.settings };
  if (input.status === 'open' || input.status === 'closed') next.status = input.status;
  if (input.timerSeconds !== undefined) {
    const allowed: QuizTimerDuration[] = [0, 10, 15, 20, 30];
    if (!allowed.includes(input.timerSeconds)) {
      throw new Error('Tempo permitido: Sem limite, 10, 15, 20 ou 30 segundos.');
    }
    next.timerSeconds = input.timerSeconds;
  }
  if (typeof input.speedBonusEnabled === 'boolean') next.speedBonusEnabled = input.speedBonusEnabled;
  if (typeof input.revealAnswersImmediately === 'boolean') {
    next.revealAnswersImmediately = input.revealAnswersImmediately;
  }
  if (typeof input.showRanking === 'boolean') next.showRanking = input.showRanking;

  try {
    await setDoc(doc(firestore, 'games', 'quiz'), {
      settings: next,
      questions: sanitizeQuestionsForFirestore(config.questions),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  const states = await loadCurrentQuizStates(null);
  return { settings: next, adminState: states.adminState };
}

export async function createQuizQuestionFirestore(input: {
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  funFact?: string;
}) {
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

  const firestore = requireDb();
  const config = await ensureQuizDoc();
  if (config.questions.length >= 100) {
    throw new Error('Limite de 100 perguntas no Quiz atingido.');
  }
  const question: QuizQuestion = {
    id: `q-${createId().slice(0, 8)}`,
    prompt,
    options: cleanOptions,
    correctIndex: input.correctIndex as 0 | 1 | 2 | 3,
    isExample: false,
    funFact: input.funFact?.trim().slice(0, 200) || undefined,
  };
  const nextQuestions = [...config.questions, question];

  try {
    await setDoc(doc(firestore, 'games', 'quiz'), {
      settings: config.settings,
      questions: sanitizeQuestionsForFirestore(nextQuestions),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  await syncQuizQuestionsCollectionFirestore(nextQuestions);
  const states = await loadCurrentQuizStates(null);
  return { question, adminState: states.adminState };
}

export async function updateQuizQuestionFirestore(
  questionId: string,
  input: {
    prompt: string;
    options: [string, string, string, string];
    correctIndex: number;
    funFact?: string;
  },
) {
  const firestore = requireDb();
  const config = await ensureQuizDoc();
  const idx = config.questions.findIndex((q) => q.id === questionId);
  if (idx === -1) throw new Error('Pergunta não encontrada.');

  const prompt = input.prompt.trim();
  if (prompt.length < 4 || prompt.length > 260) {
    throw new Error('A pergunta deve ter entre 4 e 260 caracteres.');
  }
  const cleanOptions = input.options.map((o) => String(o || '').trim()) as [
    string,
    string,
    string,
    string,
  ];
  if (cleanOptions.length !== 4 || cleanOptions.some((o) => o.length < 1 || o.length > 160)) {
    throw new Error('Todas as 4 alternativas devem ser preenchidas.');
  }
  if (!Number.isInteger(input.correctIndex) || input.correctIndex < 0 || input.correctIndex > 3) {
    throw new Error('Selecione a alternativa correta.');
  }

  const updated: QuizQuestion = {
    ...config.questions[idx],
    prompt,
    options: cleanOptions,
    correctIndex: input.correctIndex as 0 | 1 | 2 | 3,
    isExample: false,
    funFact: input.funFact?.trim().slice(0, 200) || undefined,
  };
  const nextQuestions = [...config.questions];
  nextQuestions[idx] = updated;

  try {
    await setDoc(doc(firestore, 'games', 'quiz'), {
      settings: config.settings,
      questions: sanitizeQuestionsForFirestore(nextQuestions),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  await syncQuizQuestionsCollectionFirestore(nextQuestions);
  const states = await loadCurrentQuizStates(null);
  return { question: updated, adminState: states.adminState };
}

export async function deleteQuizQuestionFirestore(questionId: string) {
  const firestore = requireDb();
  const config = await ensureQuizDoc();
  if (config.questions.length <= 1) {
    throw new Error('O Quiz precisa ter pelo menos 1 pergunta cadastrada.');
  }
  const idx = config.questions.findIndex((q) => q.id === questionId);
  if (idx === -1) throw new Error('Pergunta não encontrada.');

  const nextQuestions = config.questions.filter((q) => q.id !== questionId);
  try {
    const entriesSnap = await getDocs(collection(firestore, 'quiz_entries'));
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'games', 'quiz'), {
      settings: config.settings,
      questions: sanitizeQuestionsForFirestore(nextQuestions),
      updatedAt: serverTimestamp(),
    });

    entriesSnap.forEach((d) => {
      const entry = mapQuizEntryDoc(d.data());
      let dirty = false;
      if (entry.answers[questionId]) {
        delete entry.answers[questionId];
        dirty = true;
      }
      if (entry.currentQuestionId === questionId) {
        entry.currentQuestionId = null;
        entry.questionStartedAtMs = null;
        dirty = true;
      }
      if (dirty) {
        batch.set(d.ref, {
          ...entry,
          updatedAt: serverTimestamp(),
        });
      }
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  await syncQuizQuestionsCollectionFirestore(nextQuestions);
  const states = await loadCurrentQuizStates(null);
  return { adminState: states.adminState };
}

export async function controlQuizFirestore(action: 'finish' | 'reopen' | 'reset') {
  const firestore = requireDb();
  const config = await ensureQuizDoc();
  if (config.questions.length === 0) {
    throw new Error('Cadastre perguntas antes de controlar o Quiz.');
  }
  const nextSettings = { ...config.settings };
  if (action === 'finish') nextSettings.status = 'closed';
  if (action === 'reopen' || action === 'reset') nextSettings.status = 'open';

  try {
    if (action === 'reset') {
      const entriesSnap = await getDocs(collection(firestore, 'quiz_entries'));
      const refs = entriesSnap.docs.map((d) => d.ref);
      for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(firestore);
        for (const ref of refs.slice(i, i + 400)) {
          batch.delete(ref);
        }
        await batch.commit();
      }
    }

    await setDoc(doc(firestore, 'games', 'quiz'), {
      settings: nextSettings,
      questions: sanitizeQuestionsForFirestore(config.questions),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'games/quiz');
  }
  const states = await loadCurrentQuizStates(null);
  return { adminState: states.adminState };
}

/* ============================================================================
 * CLICK & AWARDS (FOTOS) FIRESTORE ACTIONS
 * ============================================================================ */

async function compressPhotoForFirestore(rawInput: string): Promise<string> {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('https://')) {
    return trimmed;
  }
  const src = trimmed.includes(',') ? trimmed : `data:image/jpeg;base64,${trimmed}`;
  if (src.length <= 350_000 && src.startsWith('data:image/')) {
    return src;
  }
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    if (src.length <= 700_000) return src;
    throw new Error('Imagem muito grande. Reduza o tamanho da foto e tente novamente.');
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || 1) * scale));
      const height = Math.max(1, Math.round((img.height || 1) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Não foi possível processar a imagem selecionada.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const qualities = [0.78, 0.65, 0.52, 0.4];
      for (const q of qualities) {
        const out = canvas.toDataURL('image/jpeg', q);
        if (out.length <= 500_000) {
          resolve(out);
          return;
        }
      }
      const smallest = canvas.toDataURL('image/jpeg', 0.32);
      if (smallest.length <= 700_000) {
        resolve(smallest);
      } else {
        reject(new Error('A imagem ficou grande demais mesmo após compressão. Escolha outra foto.'));
      }
    };
    img.onerror = () => reject(new Error('Selecione uma imagem JPG, PNG ou WebP válida.'));
    img.src = src;
  });
}

async function tryUploadToCloudinaryServer(
  participantId: string,
  imageDataBase64: string,
  caption: string,
): Promise<{ id: string; imageUrl: string; cloudinaryPublicId: string } | null> {
  try {
    const res = await fetch('/api/photos/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantId, imageDataBase64, caption }),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      entry?: { id?: string; imageUrl?: string; cloudinaryPublicId?: string | null };
    } | null;
    const entryId = data?.entry?.id || '';
    const imageUrl = data?.entry?.imageUrl || '';
    const pubId = data?.entry?.cloudinaryPublicId || '';
    // Only reuse server URL if it's a public HTTPS URL (Cloudinary), NOT a host-local /api/photos/image/* path
    if (entryId && imageUrl.startsWith('https://') && pubId) {
      return { id: entryId, imageUrl, cloudinaryPublicId: pubId };
    }
    return null;
  } catch {
    return null;
  }
}

export async function uploadPhotoFirestore(
  participantId: string,
  imageDataBase64: string,
  caption: string,
) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se antes de enviar uma foto.');
  }
  const ownerName = String(pSnap.data().name || 'Convidado');
  const config = await ensurePhotosConfigDoc();
  if (config.settings.status !== 'open' || !config.settings.uploadsOpen) {
    throw new Error('O envio de fotos está bloqueado pela organização no momento.');
  }

  const mineSnap = await getDocs(
    query(collection(firestore, 'photos'), where('participantId', '==', participantId)),
  );
  if (mineSnap.size >= config.settings.maxPhotosPerParticipant) {
    throw new Error(
      `Você já atingiu seu limite de ${config.settings.maxPhotosPerParticipant} fotos. Agora é torcer pela votação!`,
    );
  }

  const cleanCaption = (caption || '').trim().slice(0, 140);
  const cloudResult = await tryUploadToCloudinaryServer(
    participantId,
    imageDataBase64,
    cleanCaption,
  );
  const photoId = cloudResult ? cloudResult.id : createId('ph');
  const imageUrl = cloudResult
    ? cloudResult.imageUrl
    : await compressPhotoForFirestore(imageDataBase64);
  const cloudinaryPublicId = cloudResult ? cloudResult.cloudinaryPublicId : `inline:${photoId}`;

  const photoRef = doc(firestore, 'photos', photoId);
  const existingOnFirestore = cloudResult ? await getDoc(photoRef) : null;
  if (!existingOnFirestore || !existingOnFirestore.exists()) {
    await setDoc(photoRef, {
      id: photoId,
      cloudinaryPublicId,
      imageUrl,
      participantId,
      ownerName,
      caption: cleanCaption,
      totalScore: 0,
      voteCount: 0,
      votes: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const states = await loadCurrentPhotosStates(participantId);
  const createdEntry = states.publicState.photos.find((p) => p.id === photoId) || {
    id: photoId,
    participantId,
    authorName: ownerName,
    cloudinaryPublicId,
    imageUrl,
    caption: cleanCaption,
    createdAt: new Date().toISOString(),
    totalScore: 0,
    voteCount: 0,
    myVote: null,
    isMine: true,
    canEdit: true,
    canDelete: true,
  };
  return { entry: createdEntry, state: states.publicState };
}

export async function editPhotoFirestore(
  participantId: string,
  photoId: string,
  input: { imageDataBase64?: string; caption?: string },
) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se antes de editar uma foto.');
  }
  const config = await ensurePhotosConfigDoc();
  if (config.settings.status !== 'open' || !config.settings.uploadsOpen) {
    throw new Error('A edição de fotos está bloqueada pela organização no momento.');
  }

  const photoRef = doc(firestore, 'photos', photoId);
  const photoSnap = await getDoc(photoRef);
  if (!photoSnap.exists()) {
    throw new Error('Foto não encontrada.');
  }
  const current = mapPhotoDoc(photoSnap.data());
  if (current.participantId !== participantId) {
    throw new Error('Você só pode editar suas próprias fotos.');
  }
  if (Object.keys(current.votes).length > 0) {
    throw new Error('Esta foto já recebeu avaliações e não pode mais ser editada.');
  }

  const hasNewImage =
    typeof input.imageDataBase64 === 'string' && input.imageDataBase64.trim().length > 0;
  const hasNewCaption = typeof input.caption === 'string';
  if (!hasNewImage && !hasNewCaption) {
    throw new Error('Envie uma nova foto ou altere a legenda.');
  }

  const nextCaption = hasNewCaption ? input.caption!.trim().slice(0, 140) : current.caption;
  let nextImageUrl = current.imageUrl;
  let nextPubId = current.cloudinaryPublicId;

  if (hasNewImage) {
    const cloudResult = await tryUploadToCloudinaryServer(
      participantId,
      input.imageDataBase64!,
      nextCaption,
    );
    nextImageUrl = cloudResult
      ? cloudResult.imageUrl
      : await compressPhotoForFirestore(input.imageDataBase64!);
    nextPubId = cloudResult ? cloudResult.cloudinaryPublicId : `inline:${photoId}`;
  }

  await updateDoc(photoRef, {
    cloudinaryPublicId: nextPubId,
    imageUrl: nextImageUrl,
    caption: nextCaption,
    updatedAt: serverTimestamp(),
  });

  const states = await loadCurrentPhotosStates(participantId);
  const entry = states.publicState.photos.find((p) => p.id === photoId)!;
  return { entry, state: states.publicState };
}

export async function deletePhotoFirestore(participantId: string, photoId: string) {
  const firestore = requireDb();
  const config = await ensurePhotosConfigDoc();
  if (config.settings.status !== 'open' || !config.settings.uploadsOpen) {
    throw new Error('A exclusão de fotos está bloqueada pela organização no momento.');
  }
  const photoRef = doc(firestore, 'photos', photoId);
  const snap = await getDoc(photoRef);
  if (!snap.exists()) throw new Error('Foto não encontrada.');
  const current = mapPhotoDoc(snap.data());
  if (current.participantId !== participantId) {
    throw new Error('Você só pode excluir suas próprias fotos.');
  }
  if (Object.keys(current.votes).length > 0) {
    throw new Error('Esta foto já recebeu avaliações e não pode mais ser excluída.');
  }
  await deleteDoc(photoRef);
  const states = await loadCurrentPhotosStates(participantId);
  return { state: states.publicState };
}

export async function voteOnPhotoFirestore(participantId: string, photoId: string, score: number) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) throw new Error('Identifique-se antes de votar.');
  const config = await ensurePhotosConfigDoc();
  if (config.settings.status !== 'open' || !config.settings.votingOpen) {
    throw new Error('A votação de fotos está encerrada ou pausada.');
  }
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    throw new Error('A nota deve ser um número inteiro de 1 a 10.');
  }

  const photoRef = doc(firestore, 'photos', photoId);
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(photoRef);
    if (!snap.exists()) throw new Error('Foto não encontrada.');
    const current = mapPhotoDoc(snap.data());
    if (current.participantId === participantId) {
      throw new Error('Você não pode votar na sua própria foto.');
    }
    if (current.votes[participantId] !== undefined && !config.settings.allowVoteEdit) {
      throw new Error('Você já votou nesta foto e a alteração de nota está desativada.');
    }
    const nextVotes = { ...current.votes, [participantId]: Math.trunc(score) };
    const values = Object.values(nextVotes);
    tx.update(photoRef, {
      votes: nextVotes,
      voteCount: Math.trunc(values.length),
      totalScore: Math.trunc(values.reduce((s, v) => s + v, 0)),
      updatedAt: serverTimestamp(),
    });
  });

  const states = await loadCurrentPhotosStates(participantId);
  return { state: states.publicState };
}

export async function fetchAdminPhotosFirestore(): Promise<AdminPhotosState> {
  const states = await loadCurrentPhotosStates(null);
  return states.adminState;
}

export async function updatePhotoSettingsFirestore(input: Partial<PhotoCompetitionSettings>) {
  const firestore = requireDb();
  const config = await ensurePhotosConfigDoc();
  const nextSettings = { ...config.settings };
  let nextWinner = config.winnerDeclaration;

  if (input.status === 'open' || input.status === 'closed') {
    nextSettings.status = input.status;
    if (input.status === 'open') nextWinner = null;
  }
  if (typeof input.uploadsOpen === 'boolean') nextSettings.uploadsOpen = input.uploadsOpen;
  if (typeof input.votingOpen === 'boolean') nextSettings.votingOpen = input.votingOpen;
  if (
    typeof input.maxPhotosPerParticipant === 'number' &&
    Number.isInteger(input.maxPhotosPerParticipant) &&
    input.maxPhotosPerParticipant >= 1 &&
    input.maxPhotosPerParticipant <= 20
  ) {
    nextSettings.maxPhotosPerParticipant = Math.trunc(input.maxPhotosPerParticipant);
  }
  if (typeof input.showAuthors === 'boolean') nextSettings.showAuthors = input.showAuthors;
  if (typeof input.showRanking === 'boolean') nextSettings.showRanking = input.showRanking;
  if (typeof input.allowVoteEdit === 'boolean') nextSettings.allowVoteEdit = input.allowVoteEdit;

  await setDoc(doc(firestore, 'games', 'photos'), {
    settings: nextSettings,
    winnerDeclaration: nextWinner,
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentPhotosStates(null);
  return { adminState: states.adminState };
}

export async function deletePhotoAdminFirestore(photoId: string) {
  const firestore = requireDb();
  await deleteDoc(doc(firestore, 'photos', photoId));
  const states = await loadCurrentPhotosStates(null);
  return { adminState: states.adminState };
}

export async function declarePhotoWinnerFirestore(
  tieBreakerRule: 'none' | 'highest_single_photo' | 'highest_average' | 'manual',
  manualParticipantIds?: string[],
) {
  const firestore = requireDb();
  const statesBefore = await loadCurrentPhotosStates(null);
  const ranking = statesBefore.adminState.ranking;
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
      const avg = (f: PhotoRankingEntry) => (f.totalVotes > 0 ? f.totalScore / f.totalVotes : 0);
      const topAvg = Math.max(...finalists.map(avg));
      finalists = finalists.filter((f) => Math.abs(avg(f) - topAvg) < 0.0001);
    } else if (
      tieBreakerRule === 'manual' &&
      Array.isArray(manualParticipantIds) &&
      manualParticipantIds.length > 0
    ) {
      const picked = finalists.filter((f) => manualParticipantIds.includes(f.participantId));
      if (picked.length > 0) finalists = picked;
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

  await setDoc(doc(firestore, 'games', 'photos'), {
    settings: {
      ...statesBefore.adminState.settings,
      status: 'closed',
      uploadsOpen: false,
      votingOpen: false,
    },
    winnerDeclaration: declaration,
    updatedAt: serverTimestamp(),
  });

  const statesAfter = await loadCurrentPhotosStates(null);
  return { declaration, adminState: statesAfter.adminState };
}

export async function exportPhotosResultsFirestore(): Promise<Record<string, unknown>> {
  const states = await loadCurrentPhotosStates(null);
  return {
    exportedAt: new Date().toISOString(),
    game: 'Click & Awards',
    ...states.adminState,
  };
}

/* ============================================================================
 * CORREIO ELEGANTE FIRESTORE ACTIONS
 * ============================================================================ */

export async function submitCorreioMessageFirestore(participantId: string, rawContent: string) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) throw new Error('Identifique-se antes de enviar uma mensagem.');
  const config = await ensureCorreioDoc();
  if (config.settings.status !== 'open' || !config.settings.submissionsOpen) {
    throw new Error('O envio de mensagens está bloqueado pela organização no momento.');
  }

  const existingSnap = await getDocs(
    query(collection(firestore, 'correio_messages'), where('participantId', '==', participantId)),
  );
  if (!existingSnap.empty) {
    throw new Error('Você já enviou sua mensagem! Cada participante pode enviar apenas 1 mensagem.');
  }

  const content = rawContent.trim();
  if (content.length < 3 || content.length > 500) {
    throw new Error('A mensagem deve ter entre 3 e 500 caracteres.');
  }

  const msgId = createId('msg');
  await setDoc(doc(firestore, 'correio_messages', msgId), {
    id: msgId,
    participantId,
    content,
    votes: {},
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const states = await loadCurrentCorreioStates(participantId);
  return { state: states.publicState };
}

export async function editCorreioMessageFirestore(participantId: string, rawContent: string) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) throw new Error('Participante não encontrado.');
  const config = await ensureCorreioDoc();
  if (config.settings.status !== 'open') {
    throw new Error('A competição já foi encerrada.');
  }
  if (!config.editAuthorizedParticipantIds.includes(participantId)) {
    throw new Error('A edição da sua mensagem não foi autorizada pela organizadora.');
  }

  const existingSnap = await getDocs(
    query(collection(firestore, 'correio_messages'), where('participantId', '==', participantId)),
  );
  if (existingSnap.empty) throw new Error('Mensagem não encontrada.');
  const msgDoc = existingSnap.docs[0];

  const content = rawContent.trim();
  if (content.length < 3 || content.length > 500) {
    throw new Error('A mensagem deve ter entre 3 e 500 caracteres.');
  }

  const batch = writeBatch(firestore);
  batch.update(msgDoc.ref, {
    content,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(firestore, 'games', 'correio'), {
    settings: config.settings,
    editAuthorizedParticipantIds: config.editAuthorizedParticipantIds.filter(
      (id) => id !== participantId,
    ),
    winnerDeclaration: config.winnerDeclaration,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  const states = await loadCurrentCorreioStates(participantId);
  return { state: states.publicState };
}

export async function deleteCorreioMessageFirestore(participantId: string, messageId: string) {
  const firestore = requireDb();
  const config = await ensureCorreioDoc();
  if (config.settings.status !== 'open' || !config.settings.submissionsOpen) {
    throw new Error('A exclusão de mensagens está bloqueada pela organização no momento.');
  }

  const msgRef = doc(firestore, 'correio_messages', messageId);
  const snap = await getDoc(msgRef);
  if (!snap.exists()) throw new Error('Mensagem não encontrada.');
  const msg = mapCorreioMessageDoc(snap.data());
  if (msg.participantId !== participantId) {
    throw new Error('Você só pode excluir sua própria mensagem.');
  }
  if (Object.keys(msg.votes).length > 0) {
    throw new Error('Esta mensagem já recebeu avaliações e não pode mais ser excluída.');
  }

  await deleteDoc(msgRef);
  const states = await loadCurrentCorreioStates(participantId);
  return { state: states.publicState };
}

export async function voteOnCorreioFirestore(
  participantId: string,
  messageId: string,
  score: number,
) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) throw new Error('Identifique-se antes de votar.');
  const config = await ensureCorreioDoc();
  if (config.settings.status !== 'open' || !config.settings.votingOpen) {
    throw new Error('A votação do Correio Elegante está encerrada ou pausada.');
  }
  if (!Number.isInteger(score) || score < 1 || score > 10) {
    throw new Error('A nota deve ser um número inteiro de 1 a 10.');
  }

  const msgRef = doc(firestore, 'correio_messages', messageId);
  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(msgRef);
    if (!snap.exists()) throw new Error('Mensagem não encontrada.');
    const msg = mapCorreioMessageDoc(snap.data());
    if (msg.participantId === participantId) {
      throw new Error('Você não pode avaliar a sua própria mensagem.');
    }
    if (msg.votes[participantId] !== undefined && !config.settings.allowVoteEdit) {
      throw new Error('Você já avaliou esta mensagem e a alteração de nota está desativada.');
    }
    const nextVotes = { ...msg.votes, [participantId]: Math.trunc(score) };
    tx.update(msgRef, {
      votes: nextVotes,
      updatedAt: serverTimestamp(),
    });
  });

  const states = await loadCurrentCorreioStates(participantId);
  return { state: states.publicState };
}

export async function fetchAdminCorreioFirestore(): Promise<AdminCorreioState> {
  const states = await loadCurrentCorreioStates(null);
  return states.adminState;
}

export async function updateCorreioSettingsFirestore(input: Partial<CorreioSettings>) {
  const firestore = requireDb();
  const config = await ensureCorreioDoc();
  const nextSettings = { ...config.settings };
  let nextWinner = config.winnerDeclaration;

  if (input.status === 'open' || input.status === 'closed') {
    nextSettings.status = input.status;
    if (input.status === 'open') nextWinner = null;
  }
  if (typeof input.submissionsOpen === 'boolean') nextSettings.submissionsOpen = input.submissionsOpen;
  if (typeof input.votingOpen === 'boolean') nextSettings.votingOpen = input.votingOpen;
  if (typeof input.showAuthors === 'boolean') nextSettings.showAuthors = input.showAuthors;
  if (typeof input.showRanking === 'boolean') nextSettings.showRanking = input.showRanking;
  if (typeof input.allowVoteEdit === 'boolean') nextSettings.allowVoteEdit = input.allowVoteEdit;

  await setDoc(doc(firestore, 'games', 'correio'), {
    settings: nextSettings,
    editAuthorizedParticipantIds: config.editAuthorizedParticipantIds,
    winnerDeclaration: nextWinner,
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentCorreioStates(null);
  return { adminState: states.adminState };
}

export async function authorizeCorreioEditFirestore(participantId: string, allow: boolean) {
  const firestore = requireDb();
  const config = await ensureCorreioDoc();
  const set = new Set(config.editAuthorizedParticipantIds);
  if (allow) set.add(participantId);
  else set.delete(participantId);

  await setDoc(doc(firestore, 'games', 'correio'), {
    settings: config.settings,
    editAuthorizedParticipantIds: Array.from(set),
    winnerDeclaration: config.winnerDeclaration,
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentCorreioStates(null);
  return { adminState: states.adminState };
}

export async function deleteCorreioAdminFirestore(messageId: string) {
  const firestore = requireDb();
  await deleteDoc(doc(firestore, 'correio_messages', messageId));
  const states = await loadCurrentCorreioStates(null);
  return { adminState: states.adminState };
}

export async function declareCorreioWinnerFirestore(
  tieBreakerRule: 'none' | 'most_votes' | 'manual',
  manualParticipantIds?: string[],
) {
  const firestore = requireDb();
  const statesBefore = await loadCurrentCorreioStates(null);
  const ranking = statesBefore.adminState.ranking;
  if (ranking.length === 0) {
    throw new Error('Ainda não há mensagens enviadas para declarar vencedor.');
  }

  const maxScore = ranking[0].totalScore;
  let finalists = ranking.filter((r) => r.totalScore === maxScore);
  if (finalists.length > 1) {
    if (tieBreakerRule === 'most_votes') {
      const topVotes = Math.max(...finalists.map((f) => f.voteCount));
      finalists = finalists.filter((f) => f.voteCount === topVotes);
    } else if (
      tieBreakerRule === 'manual' &&
      Array.isArray(manualParticipantIds) &&
      manualParticipantIds.length > 0
    ) {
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

  await setDoc(doc(firestore, 'games', 'correio'), {
    settings: {
      ...statesBefore.adminState.settings,
      status: 'closed',
      submissionsOpen: false,
      votingOpen: false,
    },
    editAuthorizedParticipantIds: statesBefore.adminState.editAuthorizedParticipantIds,
    winnerDeclaration: declaration,
    updatedAt: serverTimestamp(),
  });
  const statesAfter = await loadCurrentCorreioStates(null);
  return { declaration, adminState: statesAfter.adminState };
}

export async function exportCorreioResultsFirestore(): Promise<Record<string, unknown>> {
  const states = await loadCurrentCorreioStates(null);
  return {
    exportedAt: new Date().toISOString(),
    game: 'Correio Elegante do Caos',
    ...states.adminState,
  };
}

/* ============================================================================
 * CORRIDA DO ALFABETO FIRESTORE ACTIONS
 * ============================================================================ */

async function checkDictionaryViaOptionalBackend(
  word: string,
): Promise<AlphabetDictionaryStatus> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(`/api/alphabet/check-word?word=${encodeURIComponent(word)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return 'verified';
    const data = (await res.json().catch(() => null)) as {
      dictionaryStatus?: AlphabetDictionaryStatus;
    } | null;
    return data?.dictionaryStatus === 'unverified' ? 'unverified' : 'verified';
  } catch {
    return 'verified';
  } finally {
    window.clearTimeout(timer);
  }
}

export async function submitAlphabetAnswerFirestore(
  participantId: string,
  letter: string,
  word: string,
  forceUnverified = false,
) {
  const firestore = requireDb();
  const pSnap = await getDoc(doc(firestore, 'participants', participantId));
  if (!pSnap.exists()) {
    throw new Error('Identifique-se primeiro para participar da Corrida do Alfabeto.');
  }

  const config = await ensureAlphabetDoc();
  const round = config.currentRound;
  if (
    round.status !== 'running' ||
    (round.endsAt !== null && Date.now() >= round.endsAt)
  ) {
    throw new Error('A rodada não está recebendo respostas no momento.');
  }

  const cleanLetter = letter.trim().toUpperCase();
  if (!round.letters.includes(cleanLetter)) {
    throw new Error('Esta letra não faz parte da cartela desta rodada.');
  }

  const answerId = `${round.roundNumber}_${participantId}_${cleanLetter}`;
  const answerRef = doc(firestore, 'alphabet_answers', answerId);
  const existingSnap = await getDoc(answerRef);
  if (existingSnap.exists()) {
    const existing = mapAlphabetAnswerDoc(existingSnap.data());
    const states = await loadCurrentAlphabetStates(participantId);
    return {
      saved: true,
      alreadyAnswered: true,
      autoClosed: false,
      answer: {
        id: existing.id,
        letter: existing.letter,
        word: existing.word,
        dictionaryStatus: existing.dictionaryStatus,
        submittedAtMs: existing.submittedAtMs,
      },
      state: states.publicState,
    };
  }

  const validation = validateAlphabetWordInput(cleanLetter, word);
  if (!validation.ok) {
    throw new Error(validation.error || 'Palavra inválida.');
  }

  const dictionaryStatus = await checkDictionaryViaOptionalBackend(validation.cleanedWord);

  if (dictionaryStatus === 'unverified') {
    const statesNow = await loadCurrentAlphabetStates(participantId);
    if (config.strictMode) {
      return {
        strictRejected: true,
        dictionaryStatus,
        cleanedWord: validation.cleanedWord,
        state: statesNow.publicState,
      };
    }
    if (!forceUnverified) {
      return {
        needsUnverifiedConfirmation: true,
        dictionaryStatus,
        cleanedWord: validation.cleanedWord,
        state: statesNow.publicState,
      };
    }
  }

  const latestConfig = await ensureAlphabetDoc();
  if (
    latestConfig.currentRound.roundNumber !== round.roundNumber ||
    latestConfig.currentRound.status !== 'running' ||
    (latestConfig.currentRound.endsAt !== null && Date.now() >= latestConfig.currentRound.endsAt)
  ) {
    throw new Error('O tempo da rodada acabou enquanto sua palavra estava sendo conferida.');
  }

  const clientMs = Math.trunc(Date.now());
  await setDoc(answerRef, {
    id: answerId,
    roundNumber: Math.trunc(round.roundNumber),
    participantId,
    letter: cleanLetter,
    word: validation.cleanedWord,
    normalizedWord: normalizeAlphabetWord(validation.cleanedWord),
    dictionaryStatus,
    adminApproved: dictionaryStatus === 'verified',
    invalidatedByAdmin: false,
    submittedAt: serverTimestamp(),
    submittedAtClientMs: clientMs,
    updatedAt: serverTimestamp(),
  });

  // Auto-close if every registered participant has answered all 5 letters
  let autoClosed = false;
  const [participantsSnap, roundAnswersSnap] = await Promise.all([
    getDocs(collection(firestore, 'participants')),
    getDocs(
      query(collection(firestore, 'alphabet_answers'), where('roundNumber', '==', round.roundNumber)),
    ),
  ]);
  const participantIds = participantsSnap.docs.map((d) => String(d.data().id || d.id));
  if (participantIds.length >= 2 && round.letters.length > 0) {
    const byPid = new Map<string, Set<string>>();
    roundAnswersSnap.forEach((d) => {
      const a = mapAlphabetAnswerDoc(d.data());
      const set = byPid.get(a.participantId) || new Set<string>();
      set.add(a.letter);
      byPid.set(a.participantId, set);
    });
    const everyoneDone = participantIds.every(
      (pid) => (byPid.get(pid)?.size ?? 0) >= round.letters.length,
    );
    if (everyoneDone) {
      await runTransaction(firestore, async (tx) => {
        const ref = doc(firestore, 'games', 'alphabet');
        const s = await tx.get(ref);
        if (!s.exists()) return;
        const c = mapAlphabetConfigDoc(s.data());
        if (
          c.currentRound.roundNumber === round.roundNumber &&
          c.currentRound.status === 'running'
        ) {
          c.currentRound.status = 'closed';
          c.currentRound.closedAt = clientMs;
          tx.set(ref, {
            strictMode: c.strictMode,
            currentRound: sanitizeAlphabetRound(c.currentRound),
            pastRounds: c.pastRounds.map(sanitizeAlphabetRound),
            updatedAt: serverTimestamp(),
          });
          autoClosed = true;
        }
      });
    }
  }

  const savedSnap = await getDoc(answerRef);
  const saved = savedSnap.exists() ? mapAlphabetAnswerDoc(savedSnap.data()) : null;
  const states = await loadCurrentAlphabetStates(participantId);
  return {
    saved: true,
    alreadyAnswered: false,
    autoClosed,
    answer: {
      id: answerId,
      letter: cleanLetter,
      word: validation.cleanedWord,
      dictionaryStatus,
      submittedAtMs: saved?.submittedAtMs ?? clientMs,
    },
    state: states.publicState,
  };
}

export async function fetchAdminAlphabetFirestore(): Promise<AdminAlphabetState> {
  const states = await loadCurrentAlphabetStates(null);
  return states.adminState;
}

export async function updateAlphabetSettingsFirestore(input: {
  strictMode?: boolean;
  durationMinutes?: number;
}) {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  if (typeof input.strictMode === 'boolean') {
    config.strictMode = input.strictMode;
  }
  if (input.durationMinutes !== undefined) {
    if (config.currentRound.status !== 'waiting') {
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
    config.currentRound.durationMinutes = mins;
  }

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function updateAlphabetLettersFirestore(input: {
  reroll?: boolean;
  letters?: string[];
  durationMinutes?: number;
}) {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  if (config.currentRound.status !== 'waiting') {
    throw new Error('As letras só podem ser alteradas antes do início da rodada.');
  }

  if (input.durationMinutes !== undefined) {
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
    config.currentRound.durationMinutes = mins;
  }

  if (input.reroll) {
    const previouslyUsed = config.pastRounds.flatMap((r) => r.letters);
    let nextLetters = drawRoundLetters([...previouslyUsed, ...config.currentRound.letters]);
    if (nextLetters.join(',') === config.currentRound.letters.join(',')) {
      nextLetters = drawRoundLetters(previouslyUsed);
    }
    config.currentRound.letters = nextLetters;
  } else if (input.letters) {
    const checked = validateRoundLetters(input.letters);
    if (!checked.ok) {
      throw new Error(checked.error || 'Letras inválidas.');
    }
    config.currentRound.letters = checked.letters;
  }

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function startAlphabetRoundFirestore(durationMinutes?: number) {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  if (config.currentRound.status !== 'waiting') {
    throw new Error('A rodada atual já foi iniciada.');
  }
  if (durationMinutes !== undefined) {
    const mins = Math.round(Number(durationMinutes));
    if (
      !Number.isFinite(mins) ||
      mins < ALPHABET_SCORING_CONFIG.minRoundMinutes ||
      mins > ALPHABET_SCORING_CONFIG.maxRoundMinutes
    ) {
      throw new Error(
        `A duração deve ficar entre ${ALPHABET_SCORING_CONFIG.minRoundMinutes} e ${ALPHABET_SCORING_CONFIG.maxRoundMinutes} minutos.`,
      );
    }
    config.currentRound.durationMinutes = mins;
  }

  const checked = validateRoundLetters(config.currentRound.letters);
  if (!checked.ok) {
    throw new Error(checked.error || 'Defina 5 letras válidas antes de iniciar.');
  }

  // Compute server-aligned start time using presence timestamp if available, or current clock
  const now = Math.trunc(Date.now());
  config.currentRound = {
    ...config.currentRound,
    letters: checked.letters,
    status: 'running',
    startedAt: now,
    endsAt: now + config.currentRound.durationMinutes * 60 * 1000,
    closedAt: null,
    publishedAt: null,
  };

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function endAlphabetRoundFirestore() {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  if (config.currentRound.status !== 'running') {
    throw new Error('A rodada não está em andamento.');
  }
  config.currentRound.status = 'closed';
  config.currentRound.closedAt = Math.trunc(Date.now());

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function reviewAlphabetRoundFirestore(input: {
  action: 'approve' | 'invalidate' | 'restore' | 'merge' | 'unmerge';
  answerId?: string;
  letter?: string;
  groupKey?: string;
  sourceKey?: string;
  targetKey?: string;
}) {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  const round = config.currentRound;
  if (round.status === 'waiting') {
    throw new Error('A rodada ainda não começou.');
  }

  if (input.action === 'approve' || input.action === 'invalidate' || input.action === 'restore') {
    const snap = await getDocs(
      query(collection(firestore, 'alphabet_answers'), where('roundNumber', '==', round.roundNumber)),
    );
    const matchingDocs = snap.docs.filter((d) => {
      const a = mapAlphabetAnswerDoc(d.data());
      if (input.answerId) return a.id === input.answerId;
      if (input.letter && input.groupKey) {
        const mapped = round.merges[a.letter]?.[a.normalizedWord] || a.normalizedWord;
        return a.letter === input.letter && mapped === input.groupKey;
      }
      return false;
    });

    if (matchingDocs.length === 0) {
      throw new Error('Resposta não encontrada para revisão.');
    }

    const batch = writeBatch(firestore);
    for (const d of matchingDocs) {
      const updates =
        input.action === 'invalidate'
          ? { invalidatedByAdmin: true, adminApproved: false, updatedAt: serverTimestamp() }
          : { invalidatedByAdmin: false, adminApproved: true, updatedAt: serverTimestamp() };
      batch.update(d.ref, updates);
    }
    await batch.commit();
    const states = await loadCurrentAlphabetStates(null);
    return { adminState: states.adminState };
  }

  if (input.action === 'merge') {
    const letter = (input.letter || '').trim().toUpperCase();
    const sourceKey = (input.sourceKey || '').trim();
    const targetKey = (input.targetKey || '').trim();
    if (!round.letters.includes(letter) || !sourceKey || !targetKey || sourceKey === targetKey) {
      throw new Error('Selecione duas palavras diferentes da mesma letra para mesclar.');
    }
    if (!round.merges[letter]) round.merges[letter] = {};
    for (const [k, v] of Object.entries(round.merges[letter])) {
      if (v === sourceKey) round.merges[letter][k] = targetKey;
    }
    round.merges[letter][sourceKey] = targetKey;
  } else if (input.action === 'unmerge') {
    const letter = (input.letter || '').trim().toUpperCase();
    const sourceKey = (input.sourceKey || '').trim();
    if (round.merges[letter]) {
      if (sourceKey) delete round.merges[letter][sourceKey];
      else delete round.merges[letter];
    }
  }

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function publishAlphabetRoundFirestore() {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  if (
    config.currentRound.status === 'running' &&
    config.currentRound.endsAt !== null &&
    Date.now() >= config.currentRound.endsAt
  ) {
    config.currentRound.status = 'closed';
    config.currentRound.closedAt = config.currentRound.endsAt;
  }
  if (config.currentRound.status === 'waiting' || config.currentRound.status === 'running') {
    throw new Error('Encerre a rodada antes de publicar o resultado.');
  }
  config.currentRound.status = 'published';
  config.currentRound.publishedAt = Math.trunc(Date.now());

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function nextAlphabetRoundFirestore() {
  const firestore = requireDb();
  const config = await ensureAlphabetDoc();
  const current = config.currentRound;
  if (current.status === 'running' && (current.endsAt === null || Date.now() < current.endsAt)) {
    throw new Error('Encerre e publique a rodada atual antes de criar uma nova rodada.');
  }
  if (current.status === 'closed') {
    throw new Error('Publique o resultado da rodada atual antes de iniciar a próxima.');
  }

  if (current.status === 'published') {
    config.pastRounds.push({
      ...current,
      letters: [...current.letters],
      merges: { ...current.merges },
    });
  }

  const previouslyUsed = config.pastRounds.flatMap((r) => r.letters);
  config.currentRound = {
    roundNumber: current.roundNumber + 1,
    status: 'waiting',
    durationMinutes: current.durationMinutes,
    letters: drawRoundLetters(previouslyUsed),
    startedAt: null,
    endsAt: null,
    closedAt: null,
    publishedAt: null,
    merges: {},
  };

  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: config.strictMode,
    currentRound: sanitizeAlphabetRound(config.currentRound),
    pastRounds: config.pastRounds.map(sanitizeAlphabetRound),
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

export async function resetAlphabetGameFirestore() {
  const firestore = requireDb();
  const ansSnap = await getDocs(collection(firestore, 'alphabet_answers'));
  const refs = ansSnap.docs.map((d) => d.ref);
  for (let i = 0; i < refs.length; i += 400) {
    const batch = writeBatch(firestore);
    for (const ref of refs.slice(i, i + 400)) {
      batch.delete(ref);
    }
    await batch.commit();
  }

  const fresh = createDefaultAlphabetDoc();
  await setDoc(doc(firestore, 'games', 'alphabet'), {
    strictMode: fresh.strictMode,
    currentRound: sanitizeAlphabetRound(fresh.currentRound),
    pastRounds: [],
    updatedAt: serverTimestamp(),
  });
  const states = await loadCurrentAlphabetStates(null);
  return { adminState: states.adminState };
}

/* ============================================================================
 * RANKING GERAL FIRESTORE ACTIONS
 * ============================================================================ */

async function loadCurrentGeneralRankingBundle(participantId: string | null) {
  const firestore = requireDb();
  const nowMs = Date.now();
  const [
    generalSnap,
    participantsSnap,
    gameSnap,
    winnersSnap,
    quizConfig,
    quizEntriesSnap,
    photosConfig,
    photosSnap,
    correioConfig,
    correioMsgSnap,
    alphabetConfig,
    alphabetAnsSnap,
    onlineCount,
  ] = await Promise.all([
    getDoc(doc(firestore, 'games', 'general_ranking')),
    getDocs(collection(firestore, 'participants')),
    getDoc(doc(firestore, 'game', 'current')),
    getDocs(collection(firestore, 'winners')),
    ensureQuizDoc(),
    getDocs(collection(firestore, 'quiz_entries')),
    ensurePhotosConfigDoc(),
    getDocs(collection(firestore, 'photos')),
    ensureCorreioDoc(),
    getDocs(collection(firestore, 'correio_messages')),
    ensureAlphabetDoc(),
    getDocs(collection(firestore, 'alphabet_answers')),
    getOnlineCountFromPresence(nowMs),
  ]);

  const participantsById: Record<string, { id: string; name: string }> = {};
  const bingoMarkedCountByPid: Record<string, number> = {};
  participantsSnap.forEach((d) => {
    const data = d.data();
    const id = String(data.id || d.id);
    participantsById[id] = { id, name: String(data.name || 'Convidado') };
    bingoMarkedCountByPid[id] = countMarkedNonFree(normalizeMarked(data.marked));
  });

  const bingoStatus: 'active' | 'closed' =
    gameSnap.exists() && gameSnap.data().status === 'closed' ? 'closed' : 'active';

  const bingoWinners: WinnerRecord[] = winnersSnap.docs.map((d) => {
    const data = d.data();
    return {
      id: String(data.id || d.id),
      roundNumber: Number(data.roundNumber || 1),
      participantId: String(data.participantId || ''),
      participantName: String(data.participantName || 'Convidado'),
      winningLineLabel: String(data.winningLineLabel || ''),
      winningLineIndices: Array.isArray(data.winningLineIndices)
        ? data.winningLineIndices.map(Number)
        : [],
      card: Array.isArray(data.card) ? data.card.map(String) : [],
      marked: Array.isArray(data.marked) ? data.marked.map(Number) : [],
      validatedAt: timestampToIso(data.validatedAt),
    };
  });

  const quizStates = buildQuizStates({
    config: quizConfig,
    entries: quizEntriesSnap.docs.map((d) => mapQuizEntryDoc(d.data())),
    participantsById,
    participantId,
    connectedCount: Math.max(onlineCount, Object.keys(participantsById).length > 0 ? 1 : 0),
    nowMs,
  });

  const photosStates = buildPhotosStates({
    config: photosConfig,
    photos: photosSnap.docs.map((d) => mapPhotoDoc(d.data())),
    participantsById,
    participantId,
  });

  const correioStates = buildCorreioStates({
    config: correioConfig,
    messages: correioMsgSnap.docs.map((d) => mapCorreioMessageDoc(d.data())),
    participantsById,
    participantId,
  });

  const alphabetStates = buildAlphabetStates({
    config: alphabetConfig,
    answers: alphabetAnsSnap.docs.map((d) => mapAlphabetAnswerDoc(d.data())),
    participantsById,
    participantId,
    connectedCount: onlineCount,
    nowMs,
  });

  const config = generalSnap.exists()
    ? mapGeneralRankingDoc(generalSnap.data())
    : createDefaultGeneralRankingDoc();

  const states = buildGeneralRankingStates({
    config,
    participantsById,
    bingoMarkedCountByPid,
    bingoStatus,
    bingoWinners,
    quizAdmin: quizStates.adminState,
    photosAdmin: photosStates.adminState,
    correioAdmin: correioStates.adminState,
    alphabetAdmin: alphabetStates.adminState,
    participantId,
  });

  return {
    config,
    participantsById,
    bingoMarkedCountByPid,
    bingoStatus,
    bingoWinners,
    quizAdmin: quizStates.adminState,
    photosAdmin: photosStates.adminState,
    correioAdmin: correioStates.adminState,
    alphabetAdmin: alphabetStates.adminState,
    ...states,
  };
}

function sanitizeSettingsForFirestoreWrite(settings: GeneralRankingSettings): GeneralRankingSettings {
  const clean = sanitizeGeneralRankingSettings(settings);
  return {
    method: clean.method,
    weights: {
      bingo: Number(clean.weights.bingo),
      quiz: Number(clean.weights.quiz),
      photos: Number(clean.weights.photos),
      correio: Number(clean.weights.correio),
      alphabet: Number(clean.weights.alphabet),
    },
    bingoPointsPerWin: Math.trunc(clean.bingoPointsPerWin),
    published: Boolean(clean.published),
    includedGames: {
      bingo: Boolean(clean.includedGames.bingo),
      quiz: Boolean(clean.includedGames.quiz),
      photos: Boolean(clean.includedGames.photos),
      correio: Boolean(clean.includedGames.correio),
      alphabet: Boolean(clean.includedGames.alphabet),
    },
  };
}

export async function fetchAdminGeneralRankingFirestore(): Promise<AdminGeneralRankingState> {
  const bundle = await loadCurrentGeneralRankingBundle(null);
  return bundle.adminState;
}

export async function updateGeneralRankingSettingsFirestore(
  input: Partial<GeneralRankingSettings>,
): Promise<{ adminState: AdminGeneralRankingState }> {
  const firestore = requireDb();
  const bundle = await loadCurrentGeneralRankingBundle(null);
  const current = bundle.config.settings;
  const nextSettings = sanitizeSettingsForFirestoreWrite({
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

  await setDoc(doc(firestore, 'games', 'general_ranking'), {
    settings: nextSettings,
    winnerDeclaration: bundle.config.winnerDeclaration,
    updatedAt: serverTimestamp(),
  });
  const after = await loadCurrentGeneralRankingBundle(null);
  return { adminState: after.adminState };
}

export async function publishGeneralRankingFirestore(
  published: boolean,
): Promise<{ adminState: AdminGeneralRankingState }> {
  const firestore = requireDb();
  const bundle = await loadCurrentGeneralRankingBundle(null);
  const nextSettings = sanitizeSettingsForFirestoreWrite({
    ...bundle.config.settings,
    published: Boolean(published),
  });

  await setDoc(doc(firestore, 'games', 'general_ranking'), {
    settings: nextSettings,
    winnerDeclaration: bundle.config.winnerDeclaration,
    updatedAt: serverTimestamp(),
  });
  const after = await loadCurrentGeneralRankingBundle(null);
  return { adminState: after.adminState };
}

export async function declareGeneralWinnerFirestore(
  tieBreakerRule: GeneralRankingTieBreakerRule,
  manualParticipantIds?: string[],
): Promise<{ declaration: GeneralWinnerDeclaration; adminState: AdminGeneralRankingState }> {
  const firestore = requireDb();
  const bundle = await loadCurrentGeneralRankingBundle(null);
  const participants = Object.values(bundle.participantsById).map((p) => ({
    id: p.id,
    name: p.name,
    bingoMarkedCount: bundle.bingoMarkedCountByPid[p.id] ?? 0,
  }));

  const computed = computeGeneralRanking({
    settings: bundle.config.settings,
    participants,
    bingoWinners: bundle.bingoWinners,
    quizRanking: bundle.quizAdmin.ranking,
    photoRanking: bundle.photosAdmin.ranking,
    correioRanking: bundle.correioAdmin.ranking,
    alphabetCumulativeRanking: bundle.alphabetAdmin.cumulativeRanking,
    gamesStatus: {
      bingoStatus: bundle.bingoStatus,
      quizStatus: bundle.quizAdmin.settings.status,
      quizShowRanking: bundle.quizAdmin.settings.showRanking,
      photosStatus: bundle.photosAdmin.settings.status,
      photosHasWinner: bundle.photosAdmin.winnerDeclaration !== null,
      photosShowRanking: bundle.photosAdmin.settings.showRanking,
      correioStatus: bundle.correioAdmin.settings.status,
      correioHasWinner: bundle.correioAdmin.winnerDeclaration !== null,
      correioShowRanking: bundle.correioAdmin.settings.showRanking,
      alphabetRoundStatus: bundle.alphabetAdmin.status,
      alphabetPublishedRoundsCount: bundle.alphabetAdmin.publishedRoundsCount,
    },
  });

  const declaration = resolveGeneralWinnerDeclaration({
    computed,
    tieBreakerRule,
    manualParticipantIds,
  });

  const nextSettings = sanitizeSettingsForFirestoreWrite({
    ...bundle.config.settings,
    published: true,
  });

  await setDoc(doc(firestore, 'games', 'general_ranking'), {
    settings: nextSettings,
    winnerDeclaration: JSON.parse(JSON.stringify(declaration)) as GeneralWinnerDeclaration,
    updatedAt: serverTimestamp(),
  });

  const after = await loadCurrentGeneralRankingBundle(null);
  return { declaration, adminState: after.adminState };
}

export async function reopenGeneralRankingFirestore(): Promise<{
  adminState: AdminGeneralRankingState;
}> {
  const firestore = requireDb();
  const bundle = await loadCurrentGeneralRankingBundle(null);
  const nextSettings = sanitizeSettingsForFirestoreWrite(bundle.config.settings);

  await setDoc(doc(firestore, 'games', 'general_ranking'), {
    settings: nextSettings,
    winnerDeclaration: null,
    updatedAt: serverTimestamp(),
  });

  const after = await loadCurrentGeneralRankingBundle(null);
  return { adminState: after.adminState };
}

export async function exportGeneralRankingFirestore() {
  const bundle = await loadCurrentGeneralRankingBundle(null);
  const adminState = bundle.adminState;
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

