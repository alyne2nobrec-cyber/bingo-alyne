import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameStatus, Participant, PublicGameState, RecoveryCandidate } from '../shared/bingo';
import {
  ALPHABET_SCORING_CONFIG,
  type AdminAlphabetState,
  type AdminCorreioState,
  type AdminPhotosState,
  type AdminQuizState,
  type AlphabetAiSuggestion,
  type AlphabetPlayerAnswerPublic,
  type CorreioSettings,
  type CorreioWinnerDeclaration,
  type PhotoCompetitionSettings,
  type PhotoEntryPublic,
  type PhotoWinnerDeclaration,
  type PublicAlphabetState,
  type PublicCorreioState,
  type PublicPhotosState,
  type PublicQuizState,
  type QuizQuestion,
  type QuizSettings,
  type SharedParticipant,
} from '../shared/games';

async function apiJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data;
}

function adminHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

/* ============================================================================
 * PARTICIPANT SYNC & FALLBACK API
 * ============================================================================ */

export async function syncParticipantWithServer(input: {
  id: string;
  name: string;
  recoveryCode: string;
  createdAt?: string;
}): Promise<SharedParticipant> {
  const res = await apiJson<{ participant: SharedParticipant }>('/api/participants/sync', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.participant;
}

export async function joinParticipantLocalApi(
  name: string,
  forceNew = false,
): Promise<{
  needsRecoveryConfirmation?: boolean;
  matches?: RecoveryCandidate[];
  participant?: Participant;
}> {
  return apiJson('/api/participants/join', {
    method: 'POST',
    body: JSON.stringify({ name, forceNew }),
  });
}

export async function lookupParticipantLocalApi(code: string): Promise<Participant> {
  const res = await apiJson<{ participant: Participant }>('/api/participants/recover', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  return res.participant;
}

export async function toggleBingoCellLocalApi(
  participantId: string,
  index: number,
): Promise<Participant> {
  const res = await apiJson<{ participant: Participant }>('/api/bingo/toggle', {
    method: 'POST',
    body: JSON.stringify({ participantId, index }),
  });
  return res.participant;
}

export async function claimBingoLocalApi(participantId: string) {
  return apiJson<{ participant: Participant; winningLines: Array<{ label: string; indices: number[] }> }>(
    '/api/bingo/claim',
    {
      method: 'POST',
      body: JSON.stringify({ participantId }),
    },
  );
}

export interface AdminBingoActionResponse {
  ok?: boolean;
  drawnPhrase?: string;
  removedPhrase?: string | null;
  drawnPhrases?: string[];
  gameState?: PublicGameState;
}

export async function adminBingoActionLocalApi(
  token: string,
  endpoint: 'validate' | 'reject' | 'status' | 'new-round' | 'reset' | 'draw' | 'undo-draw' | 'clear-draws',
  body?: Record<string, unknown>,
): Promise<AdminBingoActionResponse> {
  return apiJson<AdminBingoActionResponse>(`/api/admin/bingo/${endpoint}`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(body || {}),
  });
}

/* ============================================================================
 * QUIZ API (INDIVIDUAL / NO SEU RITMO)
 * ============================================================================ */

export async function startQuizApi(participantId: string) {
  return apiJson<{ state: PublicQuizState }>('/api/quiz/start', {
    method: 'POST',
    body: JSON.stringify({ participantId }),
  });
}

export async function submitQuizAnswerApi(
  participantId: string,
  questionId: string,
  selectedIndex: number,
) {
  return apiJson<{ state: PublicQuizState }>('/api/quiz/answer', {
    method: 'POST',
    body: JSON.stringify({ participantId, questionId, selectedIndex }),
  });
}

export async function nextQuizQuestionApi(participantId: string) {
  return apiJson<{ state: PublicQuizState }>('/api/quiz/next', {
    method: 'POST',
    body: JSON.stringify({ participantId }),
  });
}

export async function fetchAdminQuizApi(token: string): Promise<AdminQuizState> {
  return apiJson<AdminQuizState>('/api/admin/quiz/state', {
    headers: adminHeaders(token),
  });
}

export async function updateQuizSettingsApi(token: string, settings: Partial<QuizSettings>) {
  return apiJson<{ settings: QuizSettings; adminState: AdminQuizState }>('/api/admin/quiz/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function createQuizQuestionApi(
  token: string,
  input: { prompt: string; options: [string, string, string, string]; correctIndex: number; funFact?: string },
) {
  return apiJson<{ question: QuizQuestion; adminState: AdminQuizState }>(
    '/api/admin/quiz/questions',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(input),
    },
  );
}

export async function updateQuizQuestionApi(
  token: string,
  questionId: string,
  input: { prompt: string; options: [string, string, string, string]; correctIndex: number; funFact?: string },
) {
  return apiJson<{ question: QuizQuestion; adminState: AdminQuizState }>(
    `/api/admin/quiz/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'PUT',
      headers: adminHeaders(token),
      body: JSON.stringify(input),
    },
  );
}

export async function deleteQuizQuestionApi(token: string, questionId: string) {
  return apiJson<{ adminState: AdminQuizState }>(
    `/api/admin/quiz/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token),
    },
  );
}

export async function controlQuizApi(token: string, action: 'finish' | 'reopen' | 'reset') {
  return apiJson<{ adminState: AdminQuizState }>('/api/admin/quiz/control', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ action }),
  });
}

/* ============================================================================
 * CLICK & AWARDS (FOTOS) API
 * ============================================================================ */

export async function uploadPhotoApi(
  participantId: string,
  imageDataBase64: string,
  caption: string,
) {
  return apiJson<{ entry: PhotoEntryPublic; state: PublicPhotosState }>('/api/photos/upload', {
    method: 'POST',
    body: JSON.stringify({ participantId, imageDataBase64, caption }),
  });
}

export async function editPhotoApi(
  participantId: string,
  photoId: string,
  input: { imageDataBase64?: string; caption?: string },
) {
  return apiJson<{ entry: PhotoEntryPublic; state: PublicPhotosState }>(
    `/api/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ participantId, ...input }),
    },
  );
}

export async function deletePhotoApi(participantId: string, photoId: string) {
  return apiJson<{ state: PublicPhotosState }>(
    `/api/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ participantId }),
    },
  );
}

export async function voteOnPhotoApi(participantId: string, photoId: string, score: number) {
  return apiJson<{ state: PublicPhotosState }>('/api/photos/vote', {
    method: 'POST',
    body: JSON.stringify({ participantId, photoId, score }),
  });
}

export async function fetchAdminPhotosApi(token: string): Promise<AdminPhotosState> {
  return apiJson<AdminPhotosState>('/api/admin/photos/state', {
    headers: adminHeaders(token),
  });
}

export async function updatePhotoSettingsApi(
  token: string,
  settings: Partial<PhotoCompetitionSettings>,
) {
  return apiJson<{ adminState: AdminPhotosState }>('/api/admin/photos/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function deletePhotoAdminApi(token: string, photoId: string) {
  return apiJson<{ adminState: AdminPhotosState }>(
    `/api/admin/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token),
    },
  );
}

export async function declarePhotoWinnerApi(
  token: string,
  tieBreakerRule: 'none' | 'highest_single_photo' | 'highest_average' | 'manual',
  manualParticipantIds?: string[],
) {
  return apiJson<{ declaration: PhotoWinnerDeclaration; adminState: AdminPhotosState }>(
    '/api/admin/photos/declare-winner',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ tieBreakerRule, manualParticipantIds }),
    },
  );
}

export async function exportPhotosResultsApi(token: string) {
  return apiJson<Record<string, unknown>>('/api/admin/photos/export', {
    headers: adminHeaders(token),
  });
}

/* ============================================================================
 * CORREIO ELEGANTE DO CAOS API
 * ============================================================================ */

export async function submitCorreioMessageApi(participantId: string, content: string) {
  return apiJson<{ state: PublicCorreioState }>('/api/correio/message', {
    method: 'POST',
    body: JSON.stringify({ participantId, content }),
  });
}

export async function editCorreioMessageApi(participantId: string, content: string) {
  return apiJson<{ state: PublicCorreioState }>('/api/correio/message', {
    method: 'PUT',
    body: JSON.stringify({ participantId, content }),
  });
}

export async function deleteCorreioMessageApi(participantId: string, messageId: string) {
  return apiJson<{ state: PublicCorreioState }>(
    `/api/correio/message/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ participantId }),
    },
  );
}

export async function voteOnCorreioApi(participantId: string, messageId: string, score: number) {
  return apiJson<{ state: PublicCorreioState }>('/api/correio/vote', {
    method: 'POST',
    body: JSON.stringify({ participantId, messageId, score }),
  });
}

export async function fetchAdminCorreioApi(token: string): Promise<AdminCorreioState> {
  return apiJson<AdminCorreioState>('/api/admin/correio/state', {
    headers: adminHeaders(token),
  });
}

export async function updateCorreioSettingsApi(
  token: string,
  settings: Partial<CorreioSettings>,
) {
  return apiJson<{ adminState: AdminCorreioState }>('/api/admin/correio/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function authorizeCorreioEditApi(
  token: string,
  participantId: string,
  allow: boolean,
) {
  return apiJson<{ adminState: AdminCorreioState }>('/api/admin/correio/authorize-edit', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ participantId, allow }),
  });
}

export async function deleteCorreioAdminApi(token: string, messageId: string) {
  return apiJson<{ adminState: AdminCorreioState }>(
    `/api/admin/correio/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token),
    },
  );
}

export async function declareCorreioWinnerApi(
  token: string,
  tieBreakerRule: 'none' | 'most_votes' | 'manual',
  manualParticipantIds?: string[],
) {
  return apiJson<{ declaration: CorreioWinnerDeclaration; adminState: AdminCorreioState }>(
    '/api/admin/correio/declare-winner',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ tieBreakerRule, manualParticipantIds }),
    },
  );
}

export async function exportCorreioResultsApi(token: string) {
  return apiJson<Record<string, unknown>>('/api/admin/correio/export', {
    headers: adminHeaders(token),
  });
}

/* ============================================================================
 * CORRIDA DO ALFABETO API
 * ============================================================================ */

export interface SubmitAlphabetAnswerResponse {
  saved?: boolean;
  alreadyAnswered?: boolean;
  autoClosed?: boolean;
  needsUnverifiedConfirmation?: boolean;
  strictRejected?: boolean;
  dictionaryStatus?: 'verified' | 'unverified';
  cleanedWord?: string;
  answer?: AlphabetPlayerAnswerPublic;
  state: PublicAlphabetState;
}

export async function submitAlphabetAnswerApi(
  participantId: string,
  letter: string,
  word: string,
  forceUnverified = false,
): Promise<SubmitAlphabetAnswerResponse> {
  return apiJson<SubmitAlphabetAnswerResponse>('/api/alphabet/answer', {
    method: 'POST',
    body: JSON.stringify({ participantId, letter, word, forceUnverified }),
  });
}

export async function fetchAdminAlphabetApi(token: string): Promise<AdminAlphabetState> {
  return apiJson<AdminAlphabetState>('/api/admin/alphabet/state', {
    headers: adminHeaders(token),
  });
}

export async function updateAlphabetSettingsApi(
  token: string,
  settings: { strictMode?: boolean; durationMinutes?: number },
) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function updateAlphabetLettersApi(
  token: string,
  input: { reroll?: boolean; letters?: string[]; durationMinutes?: number },
) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/letters', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(input),
  });
}

export async function startAlphabetRoundApi(token: string, durationMinutes?: number) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/start', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ durationMinutes }),
  });
}

export async function endAlphabetRoundApi(token: string) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/end', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function reviewAlphabetRoundApi(
  token: string,
  input: {
    action: 'approve' | 'invalidate' | 'restore' | 'merge' | 'unmerge';
    answerId?: string;
    letter?: string;
    groupKey?: string;
    sourceKey?: string;
    targetKey?: string;
  },
) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/review', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(input),
  });
}

export async function publishAlphabetRoundApi(token: string) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/publish', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function nextAlphabetRoundApi(token: string) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/next-round', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function resetAlphabetGameApi(token: string) {
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/reset', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function suggestAlphabetAiReviewApi(token: string) {
  return apiJson<{ suggestions: AlphabetAiSuggestion[] }>('/api/admin/alphabet/ai-suggest', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

/* ============================================================================
 * REAL-TIME WEBSOCKET + FALLBACK HOOK
 * ============================================================================ */

const INITIAL_QUIZ_STATE: PublicQuizState = {
  status: 'open',
  settings: {
    status: 'open',
    timerSeconds: 0,
    speedBonusEnabled: false,
    revealAnswersImmediately: true,
    showRanking: true,
  },
  totalQuestions: 15,
  hasStarted: false,
  isCompleted: false,
  answeredCount: 0,
  correctCount: 0,
  myScore: 0,
  myRank: null,
  currentQuestionIndex: 0,
  currentQuestion: null,
  currentQuestionAnswer: null,
  questionStartedAt: null,
  questionEndsAt: null,
  serverNow: Date.now(),
  participantsStartedCount: 0,
  participantsCompletedCount: 0,
  ranking: [],
  reviewItems: [],
};

const INITIAL_PHOTOS_STATE: PublicPhotosState = {
  settings: {
    status: 'open',
    uploadsOpen: true,
    votingOpen: true,
    maxPhotosPerParticipant: 5,
    showAuthors: true,
    showRanking: true,
    allowVoteEdit: true,
  },
  photos: [],
  myPhotoCount: 0,
  totalPhotosCount: 0,
  totalVotesCount: 0,
  ranking: [],
  winnerDeclaration: null,
};

const INITIAL_CORREIO_STATE: PublicCorreioState = {
  settings: {
    status: 'open',
    submissionsOpen: true,
    votingOpen: true,
    showAuthors: false,
    showRanking: true,
    allowVoteEdit: true,
  },
  messages: [],
  myMessage: null,
  totalMessagesCount: 0,
  totalVotesCount: 0,
  ranking: [],
  winnerDeclaration: null,
};

const INITIAL_ALPHABET_STATE: PublicAlphabetState = {
  roundNumber: 1,
  status: 'waiting',
  durationMinutes: ALPHABET_SCORING_CONFIG.defaultRoundMinutes,
  strictMode: false,
  letters: [],
  startedAt: null,
  endsAt: null,
  serverNow: Date.now(),
  myAnswers: [],
  mySubmittedCount: 0,
  connectedCount: 0,
  participantsWithAnswersCount: 0,
  completedPlayersCount: 0,
  letterResults: null,
  myRoundScore: null,
  myRoundRank: null,
  roundRanking: null,
  cumulativeRanking: [],
  publishedRoundsCount: 0,
};

export interface LocalBingoRealtimeState {
  gameState: PublicGameState;
  participant: Participant | null;
  adminParticipants: Participant[];
}

export function useAlyneRealtime(
  participantId: string | null,
  adminToken: string | null,
  useLocalBingoFallback: boolean,
) {
  const [quizState, setQuizState] = useState<PublicQuizState>(INITIAL_QUIZ_STATE);
  const [adminQuizState, setAdminQuizState] = useState<AdminQuizState | null>(null);
  const [photosState, setPhotosState] = useState<PublicPhotosState>(INITIAL_PHOTOS_STATE);
  const [adminPhotosState, setAdminPhotosState] = useState<AdminPhotosState | null>(null);
  const [correioState, setCorreioState] = useState<PublicCorreioState>(INITIAL_CORREIO_STATE);
  const [adminCorreioState, setAdminCorreioState] = useState<AdminCorreioState | null>(null);
  const [alphabetState, setAlphabetState] = useState<PublicAlphabetState>(INITIAL_ALPHABET_STATE);
  const [adminAlphabetState, setAdminAlphabetState] = useState<AdminAlphabetState | null>(null);
  const [localBingo, setLocalBingo] = useState<LocalBingoRealtimeState>({
    gameState: {
      roundNumber: 1,
      status: 'active' as GameStatus,
      participantCount: 0,
      pendingClaimsCount: 0,
      winners: [],
      latestWinner: null,
      drawnPhrases: [],
    },
    participant: null,
    adminParticipants: [],
  });
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [wsConnected, setWsConnected] = useState(false);
  const [initialSyncDone, setInitialSyncDone] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const participantIdRef = useRef(participantId);
  const adminTokenRef = useRef(adminToken);
  participantIdRef.current = participantId;
  adminTokenRef.current = adminToken;

  const refreshHttpFallback = useCallback(async () => {
    const qParam = participantIdRef.current
      ? `?participantId=${encodeURIComponent(participantIdRef.current)}`
      : '';
    try {
      const [quiz, photos, correio, alphabet, bingoRes] = await Promise.all([
        apiJson<PublicQuizState>(`/api/quiz/state${qParam}`),
        apiJson<PublicPhotosState>(`/api/photos/state${qParam}`),
        apiJson<PublicCorreioState>(`/api/correio/state${qParam}`),
        apiJson<PublicAlphabetState>(`/api/alphabet/state${qParam}`),
        apiJson<{ gameState: PublicGameState; participant: Participant | null }>(
          `/api/bingo/state${qParam}`,
        ),
      ]);
      setQuizState(quiz);
      setClockOffsetMs(alphabet.serverNow - Date.now());
      setPhotosState(photos);
      setCorreioState(correio);
      setAlphabetState(alphabet);
      setLocalBingo((prev) => ({
        ...prev,
        gameState: bingoRes.gameState,
        participant: useLocalBingoFallback ? bingoRes.participant : prev.participant,
      }));

      if (adminTokenRef.current) {
        const token = adminTokenRef.current;
        const [aQuiz, aPhotos, aCorreio, aAlphabet] = await Promise.all([
          fetchAdminQuizApi(token).catch(() => null),
          fetchAdminPhotosApi(token).catch(() => null),
          fetchAdminCorreioApi(token).catch(() => null),
          fetchAdminAlphabetApi(token).catch(() => null),
        ]);
        if (aQuiz) setAdminQuizState(aQuiz);
        if (aPhotos) setAdminPhotosState(aPhotos);
        if (aCorreio) setAdminCorreioState(aCorreio);
        if (aAlphabet) setAdminAlphabetState(aAlphabet);
        if (useLocalBingoFallback) {
          const aBingo = await apiJson<{ gameState: PublicGameState; participants: Participant[] }>(
            '/api/admin/bingo/participants',
            { headers: adminHeaders(token) },
          ).catch(() => null);
          if (aBingo) {
            setLocalBingo((prev) => ({
              ...prev,
              gameState: aBingo.gameState,
              adminParticipants: aBingo.participants,
            }));
          }
        }
      }
    } catch {
      // Transient polling errors ignored
    } finally {
      setInitialSyncDone(true);
    }
  }, [useLocalBingoFallback]);

  useEffect(() => {
    refreshHttpFallback();
  }, [refreshHttpFallback, participantId, adminToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let backoffMs = 1000;

    function connect() {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams();
      if (participantIdRef.current) params.set('p', participantIdRef.current);
      if (adminTokenRef.current) params.set('adminToken', adminTokenRef.current);
      const wsUrl = `${proto}//${window.location.host}/ws?${params.toString()}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        backoffMs = 1000;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            quiz?: PublicQuizState;
            photos?: PublicPhotosState;
            correio?: PublicCorreioState;
            alphabet?: PublicAlphabetState;
            bingo?: { gameState: PublicGameState; participant: Participant | null };
            adminQuiz?: AdminQuizState;
            adminPhotos?: AdminPhotosState;
            adminCorreio?: AdminCorreioState;
            adminAlphabet?: AdminAlphabetState;
            adminBingoParticipants?: Participant[];
            data?: unknown;
            adminData?: unknown;
            participant?: Participant | null;
            adminParticipants?: Participant[];
          };

          if (msg.type === 'state:init') {
            if (msg.quiz) {
              setQuizState(msg.quiz);
              setClockOffsetMs(msg.quiz.serverNow - Date.now());
            }
            if (msg.photos) setPhotosState(msg.photos);
            if (msg.correio) setCorreioState(msg.correio);
            if (msg.alphabet) {
              setAlphabetState(msg.alphabet);
              setClockOffsetMs(msg.alphabet.serverNow - Date.now());
            }
            if (msg.bingo) {
              setLocalBingo((prev) => ({
                ...prev,
                gameState: msg.bingo!.gameState,
                participant: msg.bingo!.participant,
                adminParticipants: msg.adminBingoParticipants ?? prev.adminParticipants,
              }));
            }
            if (msg.adminQuiz) setAdminQuizState(msg.adminQuiz);
            if (msg.adminPhotos) setAdminPhotosState(msg.adminPhotos);
            if (msg.adminCorreio) setAdminCorreioState(msg.adminCorreio);
            if (msg.adminAlphabet) setAdminAlphabetState(msg.adminAlphabet);
            setInitialSyncDone(true);
          } else if (msg.type === 'quiz:update' && msg.data) {
            const nextQuiz = msg.data as PublicQuizState;
            setQuizState(nextQuiz);
            setClockOffsetMs(nextQuiz.serverNow - Date.now());
            if (msg.adminData) setAdminQuizState(msg.adminData as AdminQuizState);
          } else if (msg.type === 'photos:update' && msg.data) {
            setPhotosState(msg.data as PublicPhotosState);
            if (msg.adminData) setAdminPhotosState(msg.adminData as AdminPhotosState);
          } else if (msg.type === 'correio:update' && msg.data) {
            setCorreioState(msg.data as PublicCorreioState);
            if (msg.adminData) setAdminCorreioState(msg.adminData as AdminCorreioState);
          } else if (msg.type === 'alphabet:update' && msg.data) {
            const nextAlphabet = msg.data as PublicAlphabetState;
            setAlphabetState(nextAlphabet);
            setClockOffsetMs(nextAlphabet.serverNow - Date.now());
            if (msg.adminData) setAdminAlphabetState(msg.adminData as AdminAlphabetState);
          } else if (msg.type === 'bingo:update' && msg.data) {
            setLocalBingo((prev) => ({
              gameState: msg.data as PublicGameState,
              participant:
                msg.participant !== undefined ? msg.participant : prev.participant,
              adminParticipants: msg.adminParticipants ?? prev.adminParticipants,
            }));
          }
        } catch {
          // Ignore invalid WS messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, backoffMs);
          backoffMs = Math.min(8000, backoffMs * 1.5);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  // Push identity updates over existing WS without reconnecting
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'identity:update',
          participantId,
          adminToken,
        }),
      );
    }
  }, [participantId, adminToken]);

  // Safety-net polling when WebSocket is disconnected
  useEffect(() => {
    if (wsConnected) return;
    const id = window.setInterval(refreshHttpFallback, 4000);
    return () => window.clearInterval(id);
  }, [wsConnected, refreshHttpFallback]);

  return {
    quizState,
    setQuizState,
    adminQuizState,
    setAdminQuizState,
    photosState,
    setPhotosState,
    adminPhotosState,
    setAdminPhotosState,
    correioState,
    setCorreioState,
    adminCorreioState,
    setAdminCorreioState,
    alphabetState,
    setAlphabetState,
    adminAlphabetState,
    setAdminAlphabetState,
    localBingo,
    setLocalBingo,
    clockOffsetMs,
    wsConnected,
    initialSyncDone,
    refreshHttpFallback,
  };
}
