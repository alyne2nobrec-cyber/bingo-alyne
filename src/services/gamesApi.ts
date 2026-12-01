import { useCallback, useEffect, useRef, useState } from 'react';
import { isFirebaseConfigured } from '../firebase';
import type { GameStatus, Participant, PublicGameState, RecoveryCandidate } from '../shared/bingo';
import {
  ALPHABET_SCORING_CONFIG,
  DEFAULT_GENERAL_RANKING_SETTINGS,
  GENERAL_RANKING_GAME_KEYS,
  GENERAL_RANKING_GAME_LABELS,
  type AdminAlphabetState,
  type AdminCorreioState,
  type AdminGeneralRankingState,
  type AdminPhotosState,
  type AdminQuizState,
  type AlphabetAiSuggestion,
  type AlphabetPlayerAnswerPublic,
  type CorreioSettings,
  type CorreioWinnerDeclaration,
  type GeneralRankingEntry,
  type GeneralRankingSettings,
  type GeneralRankingTieBreakerRule,
  type GeneralWinnerDeclaration,
  type PhotoCompetitionSettings,
  type PhotoEntryPublic,
  type PhotoWinnerDeclaration,
  type PublicAlphabetState,
  type PublicCorreioState,
  type PublicGeneralRankingState,
  type PublicPhotosState,
  type PublicQuizState,
  type QuizQuestion,
  type QuizSettings,
  type SharedParticipant,
} from '../shared/games';
import {
  FIRESTORE_ADMIN_SESSION_TOKEN,
  authorizeCorreioEditFirestore,
  controlQuizFirestore,
  createQuizQuestionFirestore,
  declareCorreioWinnerFirestore,
  declareGeneralWinnerFirestore,
  declarePhotoWinnerFirestore,
  deleteCorreioAdminFirestore,
  deleteCorreioMessageFirestore,
  deletePhotoAdminFirestore,
  deletePhotoFirestore,
  deleteQuizQuestionFirestore,
  editCorreioMessageFirestore,
  editPhotoFirestore,
  endAlphabetRoundFirestore,
  exportCorreioResultsFirestore,
  exportGeneralRankingFirestore,
  exportPhotosResultsFirestore,
  fetchAdminAlphabetFirestore,
  fetchAdminCorreioFirestore,
  fetchAdminGeneralRankingFirestore,
  fetchAdminPhotosFirestore,
  fetchAdminQuizFirestore,
  nextAlphabetRoundFirestore,
  nextQuizQuestionFirestore,
  publishAlphabetRoundFirestore,
  publishGeneralRankingFirestore,
  reopenGeneralRankingFirestore,
  resetAlphabetGameFirestore,
  reviewAlphabetRoundFirestore,
  startAlphabetRoundFirestore,
  startQuizFirestore,
  submitAlphabetAnswerFirestore,
  submitCorreioMessageFirestore,
  submitQuizAnswerFirestore,
  subscribeAllGamesFirestore,
  updateAlphabetLettersFirestore,
  updateAlphabetSettingsFirestore,
  updateCorreioSettingsFirestore,
  updateGeneralRankingSettingsFirestore,
  updatePhotoSettingsFirestore,
  updateQuizQuestionFirestore,
  updateQuizSettingsFirestore,
  uploadPhotoFirestore,
  voteOnCorreioFirestore,
  voteOnPhotoFirestore,
} from './gamesFirestore';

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
    const err = new Error(data.error || `Erro na requisição (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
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
 * QUIZ API (FIRESTORE + SERVER FALLBACK)
 * ============================================================================ */

export async function startQuizApi(participantId: string) {
  if (isFirebaseConfigured) return startQuizFirestore(participantId);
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
  if (isFirebaseConfigured) return submitQuizAnswerFirestore(participantId, questionId, selectedIndex);
  return apiJson<{ state: PublicQuizState }>('/api/quiz/answer', {
    method: 'POST',
    body: JSON.stringify({ participantId, questionId, selectedIndex }),
  });
}

export async function nextQuizQuestionApi(participantId: string) {
  if (isFirebaseConfigured) return nextQuizQuestionFirestore(participantId);
  return apiJson<{ state: PublicQuizState }>('/api/quiz/next', {
    method: 'POST',
    body: JSON.stringify({ participantId }),
  });
}

export async function fetchAdminQuizApi(token: string): Promise<AdminQuizState> {
  if (isFirebaseConfigured) return fetchAdminQuizFirestore();
  return apiJson<AdminQuizState>('/api/admin/quiz/state', {
    headers: adminHeaders(token),
  });
}

export async function updateQuizSettingsApi(token: string, settings: Partial<QuizSettings>) {
  if (isFirebaseConfigured) return updateQuizSettingsFirestore(settings);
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
  if (isFirebaseConfigured) return createQuizQuestionFirestore(input);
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
  if (isFirebaseConfigured) return updateQuizQuestionFirestore(questionId, input);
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
  if (isFirebaseConfigured) return deleteQuizQuestionFirestore(questionId);
  return apiJson<{ adminState: AdminQuizState }>(
    `/api/admin/quiz/questions/${encodeURIComponent(questionId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token),
    },
  );
}

export async function controlQuizApi(token: string, action: 'finish' | 'reopen' | 'reset') {
  if (isFirebaseConfigured) return controlQuizFirestore(action);
  return apiJson<{ adminState: AdminQuizState }>('/api/admin/quiz/control', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ action }),
  });
}

/* ============================================================================
 * CLICK & AWARDS (FOTOS) API (FIRESTORE + SERVER FALLBACK)
 * ============================================================================ */

export async function uploadPhotoApi(
  participantId: string,
  imageDataBase64: string,
  caption: string,
) {
  if (isFirebaseConfigured) return uploadPhotoFirestore(participantId, imageDataBase64, caption);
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
  if (isFirebaseConfigured) return editPhotoFirestore(participantId, photoId, input);
  return apiJson<{ entry: PhotoEntryPublic; state: PublicPhotosState }>(
    `/api/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ participantId, ...input }),
    },
  );
}

export async function deletePhotoApi(participantId: string, photoId: string) {
  if (isFirebaseConfigured) return deletePhotoFirestore(participantId, photoId);
  return apiJson<{ state: PublicPhotosState }>(
    `/api/photos/${encodeURIComponent(photoId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ participantId }),
    },
  );
}

export async function voteOnPhotoApi(participantId: string, photoId: string, score: number) {
  if (isFirebaseConfigured) return voteOnPhotoFirestore(participantId, photoId, score);
  return apiJson<{ state: PublicPhotosState }>('/api/photos/vote', {
    method: 'POST',
    body: JSON.stringify({ participantId, photoId, score }),
  });
}

export async function fetchAdminPhotosApi(token: string): Promise<AdminPhotosState> {
  if (isFirebaseConfigured) return fetchAdminPhotosFirestore();
  return apiJson<AdminPhotosState>('/api/admin/photos/state', {
    headers: adminHeaders(token),
  });
}

export async function updatePhotoSettingsApi(
  token: string,
  settings: Partial<PhotoCompetitionSettings>,
) {
  if (isFirebaseConfigured) return updatePhotoSettingsFirestore(settings);
  return apiJson<{ adminState: AdminPhotosState }>('/api/admin/photos/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function deletePhotoAdminApi(token: string, photoId: string) {
  if (isFirebaseConfigured) return deletePhotoAdminFirestore(photoId);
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
  if (isFirebaseConfigured) return declarePhotoWinnerFirestore(tieBreakerRule, manualParticipantIds);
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
  if (isFirebaseConfigured) return exportPhotosResultsFirestore();
  return apiJson<Record<string, unknown>>('/api/admin/photos/export', {
    headers: adminHeaders(token),
  });
}

/* ============================================================================
 * CORREIO ELEGANTE DO CAOS API (FIRESTORE + SERVER FALLBACK)
 * ============================================================================ */

export async function submitCorreioMessageApi(participantId: string, content: string) {
  if (isFirebaseConfigured) return submitCorreioMessageFirestore(participantId, content);
  return apiJson<{ state: PublicCorreioState }>('/api/correio/message', {
    method: 'POST',
    body: JSON.stringify({ participantId, content }),
  });
}

export async function editCorreioMessageApi(participantId: string, content: string) {
  if (isFirebaseConfigured) return editCorreioMessageFirestore(participantId, content);
  return apiJson<{ state: PublicCorreioState }>('/api/correio/message', {
    method: 'PUT',
    body: JSON.stringify({ participantId, content }),
  });
}

export async function deleteCorreioMessageApi(participantId: string, messageId: string) {
  if (isFirebaseConfigured) return deleteCorreioMessageFirestore(participantId, messageId);
  return apiJson<{ state: PublicCorreioState }>(
    `/api/correio/message/${encodeURIComponent(messageId)}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ participantId }),
    },
  );
}

export async function voteOnCorreioApi(participantId: string, messageId: string, score: number) {
  if (isFirebaseConfigured) return voteOnCorreioFirestore(participantId, messageId, score);
  return apiJson<{ state: PublicCorreioState }>('/api/correio/vote', {
    method: 'POST',
    body: JSON.stringify({ participantId, messageId, score }),
  });
}

export async function fetchAdminCorreioApi(token: string): Promise<AdminCorreioState> {
  if (isFirebaseConfigured) return fetchAdminCorreioFirestore();
  return apiJson<AdminCorreioState>('/api/admin/correio/state', {
    headers: adminHeaders(token),
  });
}

export async function updateCorreioSettingsApi(
  token: string,
  settings: Partial<CorreioSettings>,
) {
  if (isFirebaseConfigured) return updateCorreioSettingsFirestore(settings);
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
  if (isFirebaseConfigured) return authorizeCorreioEditFirestore(participantId, allow);
  return apiJson<{ adminState: AdminCorreioState }>('/api/admin/correio/authorize-edit', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ participantId, allow }),
  });
}

export async function deleteCorreioAdminApi(token: string, messageId: string) {
  if (isFirebaseConfigured) return deleteCorreioAdminFirestore(messageId);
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
  if (isFirebaseConfigured) return declareCorreioWinnerFirestore(tieBreakerRule, manualParticipantIds);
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
  if (isFirebaseConfigured) return exportCorreioResultsFirestore();
  return apiJson<Record<string, unknown>>('/api/admin/correio/export', {
    headers: adminHeaders(token),
  });
}

/* ============================================================================
 * CORRIDA DO ALFABETO API (FIRESTORE + SERVER FALLBACK)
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
  if (isFirebaseConfigured) {
    return submitAlphabetAnswerFirestore(participantId, letter, word, forceUnverified);
  }
  return apiJson<SubmitAlphabetAnswerResponse>('/api/alphabet/answer', {
    method: 'POST',
    body: JSON.stringify({ participantId, letter, word, forceUnverified }),
  });
}

export async function fetchAdminAlphabetApi(token: string): Promise<AdminAlphabetState> {
  if (isFirebaseConfigured) return fetchAdminAlphabetFirestore();
  return apiJson<AdminAlphabetState>('/api/admin/alphabet/state', {
    headers: adminHeaders(token),
  });
}

export async function updateAlphabetSettingsApi(
  token: string,
  settings: { strictMode?: boolean; durationMinutes?: number },
) {
  if (isFirebaseConfigured) return updateAlphabetSettingsFirestore(settings);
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
  if (isFirebaseConfigured) return updateAlphabetLettersFirestore(input);
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/letters', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(input),
  });
}

export async function startAlphabetRoundApi(token: string, durationMinutes?: number) {
  if (isFirebaseConfigured) return startAlphabetRoundFirestore(durationMinutes);
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/start', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ durationMinutes }),
  });
}

export async function endAlphabetRoundApi(token: string) {
  if (isFirebaseConfigured) return endAlphabetRoundFirestore();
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
  if (isFirebaseConfigured) return reviewAlphabetRoundFirestore(input);
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/review', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(input),
  });
}

export async function publishAlphabetRoundApi(token: string) {
  if (isFirebaseConfigured) return publishAlphabetRoundFirestore();
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/publish', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function nextAlphabetRoundApi(token: string) {
  if (isFirebaseConfigured) return nextAlphabetRoundFirestore();
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/next-round', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function resetAlphabetGameApi(token: string) {
  if (isFirebaseConfigured) return resetAlphabetGameFirestore();
  return apiJson<{ adminState: AdminAlphabetState }>('/api/admin/alphabet/reset', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function suggestAlphabetAiReviewApi(token: string) {
  if (token === FIRESTORE_ADMIN_SESSION_TOKEN) {
    throw new Error(
      'A revisão automática com IA precisa do servidor conectado. Você pode aprovar, invalidar e mesclar respostas manualmente logo abaixo.',
    );
  }
  try {
    return await apiJson<{ suggestions: AlphabetAiSuggestion[] }>('/api/admin/alphabet/ai-suggest', {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({}),
    });
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status === 404 || status === 401) {
      throw new Error(
        'A revisão automática com IA está disponível apenas no link principal do servidor. Você pode revisar tudo manualmente logo abaixo.',
      );
    }
    throw err;
  }
}

/* ============================================================================
 * RANKING GERAL API (FIRESTORE + SERVER FALLBACK)
 * ============================================================================ */

export async function fetchAdminGeneralRankingApi(
  token: string,
): Promise<AdminGeneralRankingState> {
  if (isFirebaseConfigured) return fetchAdminGeneralRankingFirestore();
  return apiJson<AdminGeneralRankingState>('/api/admin/general-ranking/state', {
    headers: adminHeaders(token),
  });
}

export async function updateGeneralRankingSettingsApi(
  token: string,
  settings: Partial<GeneralRankingSettings>,
): Promise<{ adminState: AdminGeneralRankingState }> {
  if (isFirebaseConfigured) return updateGeneralRankingSettingsFirestore(settings);
  return apiJson<{ adminState: AdminGeneralRankingState }>('/api/admin/general-ranking/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(settings),
  });
}

export async function publishGeneralRankingApi(
  token: string,
  published: boolean,
): Promise<{ adminState: AdminGeneralRankingState }> {
  if (isFirebaseConfigured) return publishGeneralRankingFirestore(published);
  return apiJson<{ adminState: AdminGeneralRankingState }>('/api/admin/general-ranking/publish', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ published }),
  });
}

export async function declareGeneralWinnerApi(
  token: string,
  tieBreakerRule: GeneralRankingTieBreakerRule,
  manualParticipantIds?: string[],
): Promise<{ declaration: GeneralWinnerDeclaration; adminState: AdminGeneralRankingState }> {
  if (isFirebaseConfigured) {
    return declareGeneralWinnerFirestore(tieBreakerRule, manualParticipantIds);
  }
  return apiJson<{ declaration: GeneralWinnerDeclaration; adminState: AdminGeneralRankingState }>(
    '/api/admin/general-ranking/declare-winner',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ tieBreakerRule, manualParticipantIds }),
    },
  );
}

export async function reopenGeneralRankingApi(
  token: string,
): Promise<{ adminState: AdminGeneralRankingState }> {
  if (isFirebaseConfigured) return reopenGeneralRankingFirestore();
  return apiJson<{ adminState: AdminGeneralRankingState }>('/api/admin/general-ranking/reopen', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({}),
  });
}

export async function exportGeneralRankingApi(token: string): Promise<{
  filename: string;
  csv: string;
  exportedAt: string;
  settings: GeneralRankingSettings;
  ranking: GeneralRankingEntry[];
  winnerDeclaration: GeneralWinnerDeclaration | null;
}> {
  if (isFirebaseConfigured) return exportGeneralRankingFirestore();
  return apiJson('/api/admin/general-ranking/export', {
    headers: adminHeaders(token),
  });
}

/* ============================================================================
 * REAL-TIME HOOK (FIRESTORE PRIMARY + WEBSOCKET/HTTP FALLBACK)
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

const INITIAL_GENERAL_RANKING_STATE: PublicGeneralRankingState = {
  settings: DEFAULT_GENERAL_RANKING_SETTINGS,
  published: false,
  isPartial: true,
  hasWinnerDeclaration: false,
  games: GENERAL_RANKING_GAME_KEYS.map((key) => ({
    key,
    label: GENERAL_RANKING_GAME_LABELS[key],
    status: 'in_progress',
    statusLabel: 'Em andamento',
    rankingVisibleToPlayers: key === 'bingo' || key === 'quiz' || key === 'photos' || key === 'correio',
    weight: DEFAULT_GENERAL_RANKING_SETTINGS.weights[key],
    included: DEFAULT_GENERAL_RANKING_SETTINGS.includedGames[key],
    maxRawScore: 0,
    participantsWithScoreCount: 0,
  })),
  ranking: null,
  myEntry: null,
  totalParticipantsCount: 0,
  winnerDeclaration: null,
  lastUpdatedAt: new Date(0).toISOString(),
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
  onPermissionDenied?: () => void,
) {
  const [quizState, setQuizState] = useState<PublicQuizState>(INITIAL_QUIZ_STATE);
  const [adminQuizState, setAdminQuizState] = useState<AdminQuizState | null>(null);
  const [photosState, setPhotosState] = useState<PublicPhotosState>(INITIAL_PHOTOS_STATE);
  const [adminPhotosState, setAdminPhotosState] = useState<AdminPhotosState | null>(null);
  const [correioState, setCorreioState] = useState<PublicCorreioState>(INITIAL_CORREIO_STATE);
  const [adminCorreioState, setAdminCorreioState] = useState<AdminCorreioState | null>(null);
  const [alphabetState, setAlphabetState] = useState<PublicAlphabetState>(INITIAL_ALPHABET_STATE);
  const [adminAlphabetState, setAdminAlphabetState] = useState<AdminAlphabetState | null>(null);
  const [generalRankingState, setGeneralRankingState] =
    useState<PublicGeneralRankingState>(INITIAL_GENERAL_RANKING_STATE);
  const [adminGeneralRankingState, setAdminGeneralRankingState] =
    useState<AdminGeneralRankingState | null>(null);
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
  const [backendError, setBackendError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const participantIdRef = useRef(participantId);
  const adminTokenRef = useRef(adminToken);
  const onPermissionDeniedRef = useRef(onPermissionDenied);
  participantIdRef.current = participantId;
  adminTokenRef.current = adminToken;
  onPermissionDeniedRef.current = onPermissionDenied;

  const refreshHttpFallback = useCallback(async () => {
    if (isFirebaseConfigured) {
      return;
    }
    const qParam = participantIdRef.current
      ? `?participantId=${encodeURIComponent(participantIdRef.current)}`
      : '';
    try {
      const [quiz, photos, correio, alphabet, generalRanking, bingoRes] = await Promise.all([
        apiJson<PublicQuizState>(`/api/quiz/state${qParam}`),
        apiJson<PublicPhotosState>(`/api/photos/state${qParam}`),
        apiJson<PublicCorreioState>(`/api/correio/state${qParam}`),
        apiJson<PublicAlphabetState>(`/api/alphabet/state${qParam}`),
        apiJson<PublicGeneralRankingState>(`/api/general-ranking/state${qParam}`),
        apiJson<{ gameState: PublicGameState; participant: Participant | null }>(
          `/api/bingo/state${qParam}`,
        ),
      ]);
      setQuizState(quiz);
      setClockOffsetMs(alphabet.serverNow - Date.now());
      setPhotosState(photos);
      setCorreioState(correio);
      setAlphabetState(alphabet);
      setGeneralRankingState(generalRanking);
      setBackendError(null);
      setLocalBingo((prev) => ({
        ...prev,
        gameState: bingoRes.gameState,
        participant: useLocalBingoFallback ? bingoRes.participant : prev.participant,
      }));

      if (adminTokenRef.current) {
        const token = adminTokenRef.current;
        const [aQuiz, aPhotos, aCorreio, aAlphabet, aGeneralRanking] = await Promise.all([
          fetchAdminQuizApi(token).catch(() => null),
          fetchAdminPhotosApi(token).catch(() => null),
          fetchAdminCorreioApi(token).catch(() => null),
          fetchAdminAlphabetApi(token).catch(() => null),
          fetchAdminGeneralRankingApi(token).catch(() => null),
        ]);
        if (aQuiz) setAdminQuizState(aQuiz);
        if (aPhotos) setAdminPhotosState(aPhotos);
        if (aCorreio) setAdminCorreioState(aCorreio);
        if (aAlphabet) setAdminAlphabetState(aAlphabet);
        if (aGeneralRanking) setAdminGeneralRankingState(aGeneralRanking);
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
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      const msg = err instanceof Error ? err.message : '';
      if (status === 404 || msg.includes('404')) {
        setBackendError(
          'Servidor ao vivo dos jogos não respondeu neste link (404). Se você acabou de atualizar o app, republique o link compartilhado e abra o organizador e os jogadores no mesmo link.',
        );
      } else {
        setBackendError(
          'Sem conexão com o servidor ao vivo dos jogos. Verifique sua internet ou tente reconectar.',
        );
      }
    } finally {
      setInitialSyncDone(true);
    }
  }, [useLocalBingoFallback]);

  // Firestore real-time mode (works across all browsers & Shared App URLs!)
  useEffect(() => {
    if (!isFirebaseConfigured || typeof window === 'undefined') return;

    setBackendError(null);
    const unsubscribe = subscribeAllGamesFirestore({
      participantId,
      isAdmin: Boolean(adminToken),
      onQuizUpdate: (pub, admin) => {
        setQuizState(pub);
        if (admin) setAdminQuizState(admin);
      },
      onPhotosUpdate: (pub, admin) => {
        setPhotosState(pub);
        if (admin) setAdminPhotosState(admin);
      },
      onCorreioUpdate: (pub, admin) => {
        setCorreioState(pub);
        if (admin) setAdminCorreioState(admin);
      },
      onAlphabetUpdate: (pub, admin) => {
        setAlphabetState(pub);
        if (admin) setAdminAlphabetState(admin);
      },
      onGeneralRankingUpdate: (pub, admin) => {
        setGeneralRankingState(pub);
        if (admin) setAdminGeneralRankingState(admin);
      },
      onClockOffset: (offsetMs) => setClockOffsetMs(offsetMs),
      onReady: () => {
        setWsConnected(true);
        setBackendError(null);
        setInitialSyncDone(true);
      },
      onPermissionDenied: () => {
        setInitialSyncDone(true);
        onPermissionDeniedRef.current?.();
      },
      onError: (err) => {
        setInitialSyncDone(true);
        setBackendError(err.message || 'Erro ao sincronizar com o Firebase Firestore.');
      },
    });

    return () => {
      unsubscribe();
    };
  }, [participantId, adminToken]);

  // Express HTTP + WS fallback when Firebase is NOT configured
  useEffect(() => {
    if (isFirebaseConfigured) return;
    refreshHttpFallback();
  }, [refreshHttpFallback, participantId, adminToken]);

  useEffect(() => {
    if (isFirebaseConfigured || typeof window === 'undefined') return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let backoffMs = 1000;

    function connect() {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const connectParticipantId = participantIdRef.current;
      const connectAdminToken = adminTokenRef.current;
      const params = new URLSearchParams();
      if (connectParticipantId) params.set('p', connectParticipantId);
      if (connectAdminToken) params.set('adminToken', connectAdminToken);
      const wsUrl = `${proto}//${window.location.host}/ws?${params.toString()}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        backoffMs = 1000;
        setWsConnected(true);
        setBackendError(null);

        if (
          participantIdRef.current !== connectParticipantId ||
          adminTokenRef.current !== connectAdminToken
        ) {
          ws.send(
            JSON.stringify({
              type: 'identity:update',
              participantId: participantIdRef.current,
              adminToken: adminTokenRef.current,
            }),
          );
        }

        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            quiz?: PublicQuizState;
            photos?: PublicPhotosState;
            correio?: PublicCorreioState;
            alphabet?: PublicAlphabetState;
            generalRanking?: PublicGeneralRankingState;
            bingo?: { gameState: PublicGameState; participant: Participant | null };
            adminQuiz?: AdminQuizState;
            adminPhotos?: AdminPhotosState;
            adminCorreio?: AdminCorreioState;
            adminAlphabet?: AdminAlphabetState;
            adminGeneralRanking?: AdminGeneralRankingState;
            adminBingoParticipants?: Participant[];
            data?: unknown;
            adminData?: unknown;
            participant?: Participant | null;
            adminParticipants?: Participant[];
          };

          if (msg.type === 'pong') return;
          setBackendError(null);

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
            if (msg.generalRanking) setGeneralRankingState(msg.generalRanking);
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
            if (msg.adminGeneralRanking) setAdminGeneralRankingState(msg.adminGeneralRanking);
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
          } else if (msg.type === 'general-ranking:update' && msg.data) {
            setGeneralRankingState(msg.data as PublicGeneralRankingState);
            if (msg.adminData) setAdminGeneralRankingState(msg.adminData as AdminGeneralRankingState);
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
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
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
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  // Push identity updates over existing WS without reconnecting
  useEffect(() => {
    if (isFirebaseConfigured) return;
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

  // Refresh immediately when returning to the tab or waking up mobile screen
  useEffect(() => {
    if (isFirebaseConfigured || typeof window === 'undefined') return;
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        refreshHttpFallback();
      }
    };
    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [refreshHttpFallback]);

  // Polling: fast fallback when WS is down, gentle safety-net sync even when WS is open
  useEffect(() => {
    if (isFirebaseConfigured) return;
    const intervalMs = wsConnected ? 10000 : 2500;
    const id = window.setInterval(() => {
      if (!wsConnected || document.visibilityState === 'visible') {
        refreshHttpFallback();
      }
    }, intervalMs);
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
    generalRankingState,
    setGeneralRankingState,
    adminGeneralRankingState,
    setAdminGeneralRankingState,
    localBingo,
    setLocalBingo,
    clockOffsetMs,
    wsConnected,
    initialSyncDone,
    backendError,
    refreshHttpFallback,
  };
}


