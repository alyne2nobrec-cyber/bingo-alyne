import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore/lite';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { isCloudinaryConfigured } from './server/cloudinary.ts';
import { checkWord, initDictionary } from './server/dictionary.ts';
import { isServerFirebaseConfigured, serverDb } from './server/firebaseClient.ts';
import {
  UPLOADS_DIR,
  advanceParticipantQuiz,
  authorizeCorreioEdit,
  claimLocalBingo,
  clearLocalBingoDraws,
  controlQuiz,
  createQuizQuestion,
  declareCorreioWinner,
  declareGeneralWinner,
  declarePhotoWinner,
  deleteCorreioMessageByOwner,
  deletePhotoEntryByOwner,
  deleteQuizQuestion,
  drawLocalBingoPhrase,
  editCorreioMessage,
  editPhotoEntry,
  endAlphabetRoundNow,
  ensureParticipantLoaded,
  exportGeneralRankingCsv,
  flushPersistSync,
  getAdminAlphabetState,
  getAdminCorreioState,
  getAdminGeneralRankingState,
  getAdminPhotosState,
  getAdminQuizState,
  getLocalAdminPin,
  getLocalBingoParticipant,
  getLocalPublicGameState,
  getParticipantById,
  getPublicAlphabetState,
  getPublicCorreioState,
  getPublicGeneralRankingState,
  getPublicPhotosState,
  getPublicQuizState,
  hydratePhotosFromFirestore,
  hydrateQuizFromFirestore,
  joinLocalParticipant,
  listLocalBingoParticipants,
  lookupLocalParticipantByCode,
  nextAlphabetRound,
  publishAlphabetRound,
  registerAlphabetTimerHandler,
  rejectLocalBingoClaim,
  removeCorreioMessageByAdmin,
  removePhotoByAdmin,
  reopenGeneralRanking,
  resetAlphabetGame,
  resetLocalBingo,
  reviewAlphabetRoundAction,
  setGeneralRankingPublished,
  setLocalAdminPin,
  setLocalBingoStatus,
  startAlphabetRound,
  startLocalNewRound,
  startParticipantQuiz,
  store,
  submitAlphabetAnswer,
  submitCorreioMessage,
  submitQuizAnswer,
  syncParticipantRecord,
  toggleLocalBingoCell,
  undoLocalBingoDraw,
  updateAlphabetRoundLetters,
  updateAlphabetSettings,
  updateCorreioSettings,
  updateGeneralRankingSettings,
  updatePhotoSettings,
  updateQuizQuestion,
  updateQuizSettings,
  uploadPhotoEntry,
  validateLocalBingoWinner,
  voteOnCorreioMessage,
  voteOnPhoto,
} from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

interface AdminPinDoc {
  hash: string;
  salt: string;
}

async function getStoredAdminPin(): Promise<AdminPinDoc | null> {
  if (serverDb) {
    try {
      const snap = await getDoc(doc(serverDb, 'config', 'admin'));
      if (snap.exists()) {
        const data = snap.data();
        if (typeof data.hash === 'string' && typeof data.salt === 'string') {
          return { hash: data.hash, salt: data.salt };
        }
      }
    } catch {
      // Fall back to local store if Firestore rules block or offline
    }
  }
  return getLocalAdminPin();
}

async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  mode: 'env' | 'claimed' | 'unconfigured';
}> {
  const envPin = process.env.ORGANIZER_PIN?.trim();
  if (envPin) {
    return { configured: true, mode: 'env' };
  }
  const stored = await getStoredAdminPin();
  if (stored) {
    return { configured: true, mode: 'claimed' };
  }
  return { configured: false, mode: 'unconfigured' };
}

function verifySecretEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function verifyOrganizerPin(pin: string): Promise<boolean> {
  const envPin = process.env.ORGANIZER_PIN?.trim();
  if (envPin) {
    return verifySecretEqual(pin, envPin);
  }
  const stored = await getStoredAdminPin();
  if (!stored) return false;
  const derived = crypto.scryptSync(pin, stored.salt, 64);
  const saved = Buffer.from(stored.hash, 'hex');
  if (derived.length !== saved.length) return false;
  return crypto.timingSafeEqual(derived, saved);
}

function createAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'organizer',
      exp: Date.now() + 24 * 60 * 60 * 1000,
      jti: crypto.randomUUID(),
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'organizer' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Acesso restrito à organização.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  if (!verifyAdminToken(token)) {
    res.status(401).json({ error: 'Sessão da organização expirada ou inválida.' });
    return;
  }
  next();
}

const app = express();
const largePhotoJsonParser = express.json({ limit: '12mb' });
const defaultJsonParser = express.json({ limit: '64kb' });
app.use((req, res, next) => {
  const isPhotoUpload = req.method === 'POST' && req.path === '/api/photos/upload';
  const isPhotoEdit = req.method === 'PUT' && /^\/api\/photos\/[^/]+$/.test(req.path);
  if (isPhotoUpload || isPhotoEdit) {
    largePhotoJsonParser(req, res, next);
  } else {
    defaultJsonParser(req, res, next);
  }
});

/* ============================================================================
 * WEBSOCKET REAL-TIME LAYER (SAME PORT 3000)
 * ============================================================================ */

interface ClientMeta {
  ws: WebSocket;
  participantId: string | null;
  isAdmin: boolean;
}

const wsClients = new Set<ClientMeta>();

function getConnectedParticipantIds(): Set<string> {
  const ids = new Set<string>();
  for (const client of wsClients) {
    if (client.participantId && getParticipantById(client.participantId)) {
      ids.add(client.participantId);
    }
  }
  return ids;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastGeneralRankingUpdate(): void {
  const adminGeneralRanking = getAdminGeneralRankingState();
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'general-ranking:update',
      data: getPublicGeneralRankingState(client.participantId),
      ...(client.isAdmin ? { adminData: adminGeneralRanking } : {}),
    });
  }
}

function broadcastQuizUpdate(): void {
  const connectedIds = getConnectedParticipantIds();
  const adminQuiz = getAdminQuizState(connectedIds);
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'quiz:update',
      data: getPublicQuizState(client.participantId, connectedIds),
      ...(client.isAdmin ? { adminData: adminQuiz } : {}),
    });
  }
  broadcastGeneralRankingUpdate();
}

function broadcastPhotosUpdate(): void {
  const adminPhotos = getAdminPhotosState();
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'photos:update',
      data: getPublicPhotosState(client.participantId),
      ...(client.isAdmin ? { adminData: adminPhotos } : {}),
    });
  }
  broadcastGeneralRankingUpdate();
}

function broadcastCorreioUpdate(): void {
  const adminCorreio = getAdminCorreioState();
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'correio:update',
      data: getPublicCorreioState(client.participantId),
      ...(client.isAdmin ? { adminData: adminCorreio } : {}),
    });
  }
  broadcastGeneralRankingUpdate();
}

function broadcastBingoUpdate(): void {
  const publicBingo = getLocalPublicGameState();
  const adminParticipants = listLocalBingoParticipants();
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'bingo:update',
      data: publicBingo,
      participant: client.participantId ? getLocalBingoParticipant(client.participantId) : null,
      ...(client.isAdmin ? { adminParticipants } : {}),
    });
  }
  broadcastGeneralRankingUpdate();
}

function broadcastAlphabetUpdate(): void {
  const connectedIds = getConnectedParticipantIds();
  const adminAlphabet = getAdminAlphabetState(connectedIds);
  for (const client of wsClients) {
    sendJson(client.ws, {
      type: 'alphabet:update',
      data: getPublicAlphabetState(client.participantId, connectedIds),
      ...(client.isAdmin ? { adminData: adminAlphabet } : {}),
    });
  }
  broadcastGeneralRankingUpdate();
}

/* ============================================================================
 * HEALTH & ADMIN AUTH ROUTES
 * ============================================================================ */

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    database: isServerFirebaseConfigured ? 'firebase-firestore' : 'server-persistent-store',
    firebaseConfigured: isServerFirebaseConfigured,
    photoStorage: isCloudinaryConfigured() ? 'cloudinary' : 'local-fallback',
  });
});

app.get('/api/admin/auth-status', async (_req, res) => {
  try {
    res.json(await getAdminAuthStatus());
  } catch {
    res.status(500).json({ error: 'Erro ao consultar configuração do PIN.' });
  }
});

app.post('/api/admin/claim-pin', async (req, res) => {
  try {
    const envPin = process.env.ORGANIZER_PIN?.trim();
    if (envPin) {
      res.status(403).json({
        error: 'O PIN da organização já está configurado nas variáveis de ambiente.',
      });
      return;
    }

    const existing = await getStoredAdminPin();
    if (existing) {
      res.status(409).json({ error: 'O PIN da organização já foi configurado.' });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 64) {
      res.status(400).json({ error: 'Escolha um PIN ou senha com 4 a 64 caracteres.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pin, salt, 64).toString('hex');

    if (serverDb) {
      try {
        await setDoc(doc(serverDb, 'config', 'admin'), {
          hash,
          salt,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Firestore admin PIN save fell back to local store:', err);
      }
    }
    setLocalAdminPin(hash, salt);

    res.status(201).json({ token: createAdminToken() });
  } catch (error) {
    console.error('Failed to claim admin PIN:', error);
    res.status(500).json({ error: 'Não foi possível salvar o PIN da organização.' });
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const status = await getAdminAuthStatus();
    if (!status.configured) {
      res.status(409).json({ error: 'Configure o PIN inicial da organização primeiro.' });
      return;
    }

    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!pin || !(await verifyOrganizerPin(pin))) {
      res.status(401).json({ error: 'PIN incorreto. Tente novamente.' });
      return;
    }

    res.json({ token: createAdminToken() });
  } catch (error) {
    console.error('Failed to verify admin PIN:', error);
    res.status(500).json({ error: 'Erro ao validar PIN da organização.' });
  }
});

app.get('/api/admin/verify', requireAdmin, (_req, res) => {
  res.json({ ok: true });
});

/* ============================================================================
 * SHARED PARTICIPANTS & SERVER-BACKED BINGO FALLBACK
 * ============================================================================ */

app.post('/api/participants/sync', (req, res) => {
  try {
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const recoveryCode = typeof req.body?.recoveryCode === 'string' ? req.body.recoveryCode : '';
    const createdAt = typeof req.body?.createdAt === 'string' ? req.body.createdAt : undefined;
    const synced = syncParticipantRecord({ id, name, recoveryCode, createdAt });
    broadcastQuizUpdate();
    broadcastAlphabetUpdate();
    res.json({ participant: synced });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Dados inválidos.' });
  }
});

app.post('/api/participants/join', (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const forceNew = Boolean(req.body?.forceNew);
    const result = joinLocalParticipant(name, forceNew);
    if (result.participant) {
      broadcastBingoUpdate();
      broadcastQuizUpdate();
      broadcastAlphabetUpdate();
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao entrar.' });
  }
});

app.post('/api/participants/recover', (req, res) => {
  try {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const participant = lookupLocalParticipantByCode(code);
    res.json({ participant });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Código não encontrado.' });
  }
});

app.get('/api/bingo/state', (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  res.json({
    gameState: getLocalPublicGameState(),
    participant: participantId ? getLocalBingoParticipant(participantId) : null,
  });
});

app.post('/api/bingo/toggle', (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const index = Number(req.body?.index);
    const participant = toggleLocalBingoCell(participantId, index);
    broadcastBingoUpdate();
    res.json({ participant });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao marcar casa.' });
  }
});

app.post('/api/bingo/claim', (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const result = claimLocalBingo(participantId);
    broadcastBingoUpdate();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao gritar Bingo.' });
  }
});

app.get('/api/admin/bingo/participants', requireAdmin, (_req, res) => {
  res.json({
    gameState: getLocalPublicGameState(),
    participants: listLocalBingoParticipants(),
  });
});

app.post('/api/admin/bingo/validate', requireAdmin, (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const winner = validateLocalBingoWinner(participantId);
    broadcastBingoUpdate();
    res.json({ winner });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao validar.' });
  }
});

app.post('/api/admin/bingo/reject', requireAdmin, (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    rejectLocalBingoClaim(participantId);
    broadcastBingoUpdate();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao rejeitar.' });
  }
});

app.post('/api/admin/bingo/status', requireAdmin, (req, res) => {
  try {
    const status = req.body?.status === 'closed' ? 'closed' : 'active';
    setLocalBingoStatus(status);
    broadcastBingoUpdate();
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao alterar status.' });
  }
});

app.post('/api/admin/bingo/new-round', requireAdmin, (_req, res) => {
  startLocalNewRound();
  broadcastBingoUpdate();
  res.json({ ok: true });
});

app.post('/api/admin/bingo/reset', requireAdmin, (_req, res) => {
  resetLocalBingo();
  broadcastBingoUpdate();
  res.json({ ok: true });
});

app.post('/api/admin/bingo/draw', requireAdmin, (_req, res) => {
  try {
    const result = drawLocalBingoPhrase();
    broadcastBingoUpdate();
    res.json({
      ...result,
      gameState: getLocalPublicGameState(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao sortear frase.' });
  }
});

app.post('/api/admin/bingo/undo-draw', requireAdmin, (_req, res) => {
  try {
    const result = undoLocalBingoDraw();
    broadcastBingoUpdate();
    res.json({
      ...result,
      gameState: getLocalPublicGameState(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao desfazer sorteio.' });
  }
});

app.post('/api/admin/bingo/clear-draws', requireAdmin, (_req, res) => {
  try {
    const result = clearLocalBingoDraws();
    broadcastBingoUpdate();
    res.json({
      ...result,
      gameState: getLocalPublicGameState(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao limpar sorteio.' });
  }
});

/* ============================================================================
 * QUIZ ROUTES (INDIVIDUAL / NO SEU RITMO)
 * ============================================================================ */

app.get('/api/quiz/state', async (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  if (participantId) await ensureParticipantLoaded(participantId);
  res.json(getPublicQuizState(participantId, getConnectedParticipantIds()));
});

app.post('/api/quiz/start', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    if (participantId) await ensureParticipantLoaded(participantId);
    startParticipantQuiz(participantId);
    broadcastQuizUpdate();
    res.json({
      state: getPublicQuizState(participantId, getConnectedParticipantIds()),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao iniciar Quiz.';
    const statusCode = msg.includes('Identifique-se') ? 401 : 400;
    res.status(statusCode).json({ error: msg });
  }
});

app.post('/api/quiz/answer', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId : '';
    const selectedIndex = Number(req.body?.selectedIndex);
    if (participantId) await ensureParticipantLoaded(participantId);
    const answer = submitQuizAnswer(participantId, questionId, selectedIndex);
    broadcastQuizUpdate();
    res.json({
      answer,
      state: getPublicQuizState(participantId, getConnectedParticipantIds()),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao enviar resposta.';
    const statusCode = msg.includes('já respondeu') ? 409 : msg.includes('Identifique-se') ? 401 : 400;
    res.status(statusCode).json({ error: msg });
  }
});

app.post('/api/quiz/next', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    if (participantId) await ensureParticipantLoaded(participantId);
    advanceParticipantQuiz(participantId);
    broadcastQuizUpdate();
    res.json({
      state: getPublicQuizState(participantId, getConnectedParticipantIds()),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao avançar no Quiz.';
    const statusCode = msg.includes('Identifique-se') ? 401 : 400;
    res.status(statusCode).json({ error: msg });
  }
});

app.get('/api/admin/quiz/state', requireAdmin, (_req, res) => {
  res.json(getAdminQuizState(getConnectedParticipantIds()));
});

app.put('/api/admin/quiz/settings', requireAdmin, (req, res) => {
  try {
    const settings = updateQuizSettings({
      status: req.body?.status === 'open' || req.body?.status === 'closed' ? req.body.status : undefined,
      timerSeconds:
        req.body?.timerSeconds !== undefined
          ? (Number(req.body.timerSeconds) as 0 | 10 | 15 | 20 | 30)
          : undefined,
      speedBonusEnabled:
        typeof req.body?.speedBonusEnabled === 'boolean' ? req.body.speedBonusEnabled : undefined,
      revealAnswersImmediately:
        typeof req.body?.revealAnswersImmediately === 'boolean'
          ? req.body.revealAnswersImmediately
          : undefined,
      showRanking:
        typeof req.body?.showRanking === 'boolean' ? req.body.showRanking : undefined,
    });
    broadcastQuizUpdate();
    res.json({ settings, adminState: getAdminQuizState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro nas configurações.' });
  }
});

app.post('/api/admin/quiz/questions', requireAdmin, (req, res) => {
  try {
    const question = createQuizQuestion({
      prompt: typeof req.body?.prompt === 'string' ? req.body.prompt : '',
      options: Array.isArray(req.body?.options)
        ? (req.body.options as [string, string, string, string])
        : ['', '', '', ''],
      correctIndex: Number(req.body?.correctIndex),
      funFact: typeof req.body?.funFact === 'string' ? req.body.funFact : undefined,
    });
    broadcastQuizUpdate();
    res.status(201).json({ question, adminState: getAdminQuizState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao criar pergunta.' });
  }
});

app.put('/api/admin/quiz/questions/:id', requireAdmin, (req, res) => {
  try {
    const question = updateQuizQuestion(req.params.id, {
      prompt: typeof req.body?.prompt === 'string' ? req.body.prompt : '',
      options: Array.isArray(req.body?.options)
        ? (req.body.options as [string, string, string, string])
        : ['', '', '', ''],
      correctIndex: Number(req.body?.correctIndex),
      funFact: typeof req.body?.funFact === 'string' ? req.body.funFact : undefined,
    });
    broadcastQuizUpdate();
    res.json({ question, adminState: getAdminQuizState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao editar pergunta.' });
  }
});

app.delete('/api/admin/quiz/questions/:id', requireAdmin, (req, res) => {
  try {
    deleteQuizQuestion(req.params.id);
    broadcastQuizUpdate();
    res.json({ adminState: getAdminQuizState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao excluir pergunta.' });
  }
});

app.post('/api/admin/quiz/control', requireAdmin, (req, res) => {
  try {
    const action = req.body?.action;
    const allowed = ['finish', 'reopen', 'reset'];
    if (!allowed.includes(action)) {
      res.status(400).json({ error: 'Ação de controle inválida.' });
      return;
    }
    controlQuiz(action);
    broadcastQuizUpdate();
    res.json({ adminState: getAdminQuizState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao controlar Quiz.' });
  }
});

/* ============================================================================
 * CLICK & AWARDS (FOTOS) ROUTES
 * ============================================================================ */

app.get('/api/photos/state', async (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  if (participantId) await ensureParticipantLoaded(participantId);
  res.json(getPublicPhotosState(participantId));
});

app.post('/api/photos/upload', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const imageDataBase64 =
      typeof req.body?.imageDataBase64 === 'string' ? req.body.imageDataBase64 : '';
    const caption = typeof req.body?.caption === 'string' ? req.body.caption : '';

    if (participantId) await ensureParticipantLoaded(participantId);
    const entry = await uploadPhotoEntry({ participantId, imageDataBase64, caption });
    broadcastPhotosUpdate();
    res.status(201).json({
      entry,
      state: getPublicPhotosState(participantId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao enviar foto.';
    const code = msg.includes('limite') || msg.includes('bloqueado') ? 403 : msg.includes('Identifique-se') ? 401 : 400;
    res.status(code).json({ error: msg });
  }
});

app.put('/api/photos/:id', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const imageDataBase64 =
      typeof req.body?.imageDataBase64 === 'string' ? req.body.imageDataBase64 : undefined;
    const caption = typeof req.body?.caption === 'string' ? req.body.caption : undefined;

    const entry = await editPhotoEntry({
      participantId,
      photoId: req.params.id,
      imageDataBase64,
      caption,
    });
    broadcastPhotosUpdate();
    res.json({
      entry,
      state: getPublicPhotosState(participantId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao editar foto.';
    const code = msg.includes('recebeu avaliações') || msg.includes('recebeu uma avaliação')
      ? 409
      : msg.includes('próprias fotos') || msg.includes('bloqueada')
        ? 403
        : msg.includes('Identifique-se')
          ? 401
          : msg.includes('não encontrada')
            ? 404
            : 400;
    res.status(code).json({ error: msg });
  }
});

app.delete('/api/photos/:id', async (req, res) => {
  try {
    const participantId =
      typeof req.body?.participantId === 'string'
        ? req.body.participantId
        : typeof req.query.participantId === 'string'
          ? req.query.participantId
          : '';
    await deletePhotoEntryByOwner(participantId, req.params.id);
    broadcastPhotosUpdate();
    res.json({ state: getPublicPhotosState(participantId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao excluir foto.';
    const code = msg.includes('recebeu avaliações')
      ? 409
      : msg.includes('próprias fotos') || msg.includes('bloqueada')
        ? 403
        : msg.includes('Identifique-se')
          ? 401
          : msg.includes('não encontrada')
            ? 404
            : 400;
    res.status(code).json({ error: msg });
  }
});

app.post('/api/photos/vote', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const photoId = typeof req.body?.photoId === 'string' ? req.body.photoId : '';
    const score = Number(req.body?.score);
    if (participantId) await ensureParticipantLoaded(participantId);
    await voteOnPhoto(participantId, photoId, score);
    broadcastPhotosUpdate();
    res.json({ state: getPublicPhotosState(participantId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao registrar voto.';
    const code = msg.includes('própria foto')
      ? 403
      : msg.includes('já votou')
        ? 409
        : msg.includes('Identifique-se')
          ? 401
          : 400;
    res.status(code).json({ error: msg });
  }
});

app.get('/api/photos/image/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) {
    res.status(400).send('Invalid filename');
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).send('Image not found');
    return;
  }
  const ext = path.extname(filename).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

app.get('/api/admin/photos/state', requireAdmin, (_req, res) => {
  res.json(getAdminPhotosState());
});

app.put('/api/admin/photos/settings', requireAdmin, (req, res) => {
  try {
    updatePhotoSettings(req.body || {});
    broadcastPhotosUpdate();
    res.json({ adminState: getAdminPhotosState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro nas configurações.' });
  }
});

app.delete('/api/admin/photos/:id', requireAdmin, async (req, res) => {
  try {
    await removePhotoByAdmin(req.params.id);
    broadcastPhotosUpdate();
    res.json({ adminState: getAdminPhotosState() });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Foto não encontrada.' });
  }
});

app.post('/api/admin/photos/declare-winner', requireAdmin, (req, res) => {
  try {
    const rule = req.body?.tieBreakerRule || 'none';
    const manualIds = Array.isArray(req.body?.manualParticipantIds)
      ? req.body.manualParticipantIds.filter((x: unknown): x is string => typeof x === 'string')
      : undefined;
    const declaration = declarePhotoWinner(rule, manualIds);
    broadcastPhotosUpdate();
    res.json({ declaration, adminState: getAdminPhotosState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao declarar vencedor.' });
  }
});

app.get('/api/admin/photos/export', requireAdmin, (_req, res) => {
  const adminState = getAdminPhotosState();
  res.json({
    exportedAt: new Date().toISOString(),
    competition: 'Click & Awards',
    settings: adminState.settings,
    photos: adminState.photos.map((photo) => ({
      id: photo.id,
      cloudinaryPublicId: photo.cloudinaryPublicId ?? null,
      ownerName: photo.authorName,
      participantId: photo.participantId,
      imageUrl: photo.imageUrl,
      caption: photo.caption,
      totalScore: photo.totalScore,
      voteCount: photo.voteCount,
      createdAt: photo.createdAt,
    })),
    ranking: adminState.ranking,
    winnerDeclaration: adminState.winnerDeclaration,
  });
});

/* ============================================================================
 * CORREIO ELEGANTE DO CAOS ROUTES
 * ============================================================================ */

app.get('/api/correio/state', async (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  if (participantId) await ensureParticipantLoaded(participantId);
  res.json(getPublicCorreioState(participantId));
});

app.post('/api/correio/message', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (participantId) await ensureParticipantLoaded(participantId);
    const message = submitCorreioMessage(participantId, content);
    broadcastCorreioUpdate();
    res.status(201).json({
      message,
      state: getPublicCorreioState(participantId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao enviar mensagem.';
    const code = msg.includes('já enviou')
      ? 409
      : msg.includes('bloqueado')
        ? 403
        : msg.includes('Identifique-se')
          ? 401
          : 400;
    res.status(code).json({ error: msg });
  }
});

app.put('/api/correio/message', (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    const message = editCorreioMessage(participantId, content);
    broadcastCorreioUpdate();
    res.json({
      message,
      state: getPublicCorreioState(participantId),
    });
  } catch (err) {
    res.status(403).json({ error: err instanceof Error ? err.message : 'Erro ao editar mensagem.' });
  }
});

function handleDeleteCorreioMessage(req: Request, res: Response, messageId?: string) {
  try {
    const participantId =
      typeof req.body?.participantId === 'string'
        ? req.body.participantId
        : typeof req.query.participantId === 'string'
          ? req.query.participantId
          : '';
    deleteCorreioMessageByOwner(participantId, messageId);
    broadcastCorreioUpdate();
    res.json({ state: getPublicCorreioState(participantId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao excluir mensagem.';
    const code = msg.includes('recebeu avaliações')
      ? 409
      : msg.includes('própria mensagem') || msg.includes('bloqueada')
        ? 403
        : msg.includes('Identifique-se')
          ? 401
          : msg.includes('não encontrada')
            ? 404
            : 400;
    res.status(code).json({ error: msg });
  }
}

app.delete('/api/correio/message', (req, res) => {
  handleDeleteCorreioMessage(req, res);
});

app.delete('/api/correio/message/:id', (req, res) => {
  handleDeleteCorreioMessage(req, res, req.params.id);
});

app.post('/api/correio/vote', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId : '';
    const score = Number(req.body?.score);
    if (participantId) await ensureParticipantLoaded(participantId);
    voteOnCorreioMessage(participantId, messageId, score);
    broadcastCorreioUpdate();
    res.json({ state: getPublicCorreioState(participantId) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao registrar avaliação.';
    const code = msg.includes('própria mensagem')
      ? 403
      : msg.includes('já avaliou')
        ? 409
        : msg.includes('Identifique-se')
          ? 401
          : 400;
    res.status(code).json({ error: msg });
  }
});

app.get('/api/admin/correio/state', requireAdmin, (_req, res) => {
  res.json(getAdminCorreioState());
});

app.put('/api/admin/correio/settings', requireAdmin, (req, res) => {
  try {
    updateCorreioSettings(req.body || {});
    broadcastCorreioUpdate();
    res.json({ adminState: getAdminCorreioState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro nas configurações.' });
  }
});

app.post('/api/admin/correio/authorize-edit', requireAdmin, (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const allow = Boolean(req.body?.allow);
    authorizeCorreioEdit(participantId, allow);
    broadcastCorreioUpdate();
    res.json({ adminState: getAdminCorreioState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao autorizar edição.' });
  }
});

app.delete('/api/admin/correio/:id', requireAdmin, (req, res) => {
  try {
    removeCorreioMessageByAdmin(req.params.id);
    broadcastCorreioUpdate();
    res.json({ adminState: getAdminCorreioState() });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Mensagem não encontrada.' });
  }
});

app.post('/api/admin/correio/declare-winner', requireAdmin, (req, res) => {
  try {
    const rule = req.body?.tieBreakerRule || 'none';
    const manualIds = Array.isArray(req.body?.manualParticipantIds)
      ? req.body.manualParticipantIds.filter((x: unknown): x is string => typeof x === 'string')
      : undefined;
    const declaration = declareCorreioWinner(rule, manualIds);
    broadcastCorreioUpdate();
    res.json({ declaration, adminState: getAdminCorreioState() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao declarar vencedor.' });
  }
});

app.get('/api/admin/correio/export', requireAdmin, (_req, res) => {
  const adminState = getAdminCorreioState();
  res.json({
    exportedAt: new Date().toISOString(),
    competition: 'Correio Elegante do Caos',
    settings: adminState.settings,
    ranking: adminState.ranking,
    winnerDeclaration: adminState.winnerDeclaration,
  });
});

/* ============================================================================
 * CORRIDA DO ALFABETO ROUTES
 * ============================================================================ */

app.get('/api/alphabet/state', async (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  if (participantId) await ensureParticipantLoaded(participantId);
  res.json(getPublicAlphabetState(participantId, getConnectedParticipantIds()));
});

app.post('/api/alphabet/answer', async (req, res) => {
  try {
    const participantId = typeof req.body?.participantId === 'string' ? req.body.participantId : '';
    const letter = typeof req.body?.letter === 'string' ? req.body.letter : '';
    const word = typeof req.body?.word === 'string' ? req.body.word : '';
    const forceUnverified = Boolean(req.body?.forceUnverified);

    if (participantId) await ensureParticipantLoaded(participantId);
    const outcome = await submitAlphabetAnswer({
      participantId,
      letter,
      word,
      forceUnverified,
    });

    const connectedIds = getConnectedParticipantIds();
    if (outcome.status === 'strict_rejected') {
      res.status(422).json({
        error: `A palavra "${outcome.cleanedWord}" não foi encontrada no dicionário e o Modo estrito está ativado.`,
        dictionaryStatus: outcome.dictionaryStatus,
        strictRejected: true,
        state: getPublicAlphabetState(participantId, connectedIds),
      });
      return;
    }

    if (outcome.status === 'needs_confirmation') {
      res.status(200).json({
        needsUnverifiedConfirmation: true,
        dictionaryStatus: outcome.dictionaryStatus,
        cleanedWord: outcome.cleanedWord,
        state: getPublicAlphabetState(participantId, connectedIds),
      });
      return;
    }

    broadcastAlphabetUpdate();
    res.status(outcome.status === 'already_answered' ? 200 : 201).json({
      saved: true,
      alreadyAnswered: outcome.status === 'already_answered',
      autoClosed: outcome.autoClosed,
      answer: {
        id: outcome.answer.id,
        letter: outcome.answer.letter,
        word: outcome.answer.word,
        dictionaryStatus: outcome.answer.dictionaryStatus,
        submittedAtMs: outcome.answer.submittedAtMs,
      },
      state: getPublicAlphabetState(participantId, connectedIds),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao enviar resposta.';
    const code = msg.includes('Identifique-se')
      ? 401
      : msg.includes('andamento') || msg.includes('acabou')
        ? 409
        : 400;
    res.status(code).json({ error: msg });
  }
});

app.get('/api/alphabet/check-word', async (req, res) => {
  const word = typeof req.query.word === 'string' ? req.query.word.trim() : '';
  if (!word) {
    res.json({ dictionaryStatus: 'verified' });
    return;
  }
  try {
    const dictionaryStatus = await checkWord(word);
    res.json({ dictionaryStatus });
  } catch {
    res.json({ dictionaryStatus: 'verified' });
  }
});

app.get('/api/admin/alphabet/state', requireAdmin, (_req, res) => {
  res.json(getAdminAlphabetState(getConnectedParticipantIds()));
});

app.put('/api/admin/alphabet/settings', requireAdmin, (req, res) => {
  try {
    updateAlphabetSettings({
      strictMode: typeof req.body?.strictMode === 'boolean' ? req.body.strictMode : undefined,
      durationMinutes:
        req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : undefined,
    });
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro nas configurações.' });
  }
});

function handleAdminAlphabetLetters(req: Request, res: Response) {
  try {
    updateAlphabetRoundLetters({
      reroll: Boolean(req.body?.reroll),
      letters: Array.isArray(req.body?.letters)
        ? req.body.letters.map((x: unknown) => String(x || ''))
        : undefined,
      durationMinutes:
        req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : undefined,
    });
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar letras.' });
  }
}

app.post('/api/admin/alphabet/letters', requireAdmin, handleAdminAlphabetLetters);
app.put('/api/admin/alphabet/letters', requireAdmin, handleAdminAlphabetLetters);

app.post('/api/admin/alphabet/start', requireAdmin, (req, res) => {
  try {
    const durationMinutes =
      req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : undefined;
    startAlphabetRound(durationMinutes);
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao iniciar rodada.' });
  }
});

app.post('/api/admin/alphabet/end', requireAdmin, (_req, res) => {
  try {
    endAlphabetRoundNow();
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao encerrar rodada.' });
  }
});

app.post('/api/admin/alphabet/review', requireAdmin, (req, res) => {
  try {
    const action = req.body?.action;
    if (!['approve', 'invalidate', 'restore', 'merge', 'unmerge'].includes(action)) {
      res.status(400).json({ error: 'Ação de revisão inválida.' });
      return;
    }
    reviewAlphabetRoundAction({
      action,
      answerId: typeof req.body?.answerId === 'string' ? req.body.answerId : undefined,
      letter: typeof req.body?.letter === 'string' ? req.body.letter : undefined,
      groupKey: typeof req.body?.groupKey === 'string' ? req.body.groupKey : undefined,
      sourceKey: typeof req.body?.sourceKey === 'string' ? req.body.sourceKey : undefined,
      targetKey: typeof req.body?.targetKey === 'string' ? req.body.targetKey : undefined,
    });
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao revisar respostas.' });
  }
});

app.post('/api/admin/alphabet/publish', requireAdmin, (_req, res) => {
  try {
    publishAlphabetRound();
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao publicar resultado.' });
  }
});

app.post('/api/admin/alphabet/next-round', requireAdmin, (_req, res) => {
  try {
    nextAlphabetRound();
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao preparar próxima rodada.' });
  }
});

app.post('/api/admin/alphabet/reset', requireAdmin, (_req, res) => {
  try {
    resetAlphabetGame();
    broadcastAlphabetUpdate();
    res.json({ adminState: getAdminAlphabetState(getConnectedParticipantIds()) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao zerar jogo.' });
  }
});

app.post('/api/admin/alphabet/ai-suggest', requireAdmin, async (_req, res) => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      error: 'Chave GEMINI_API_KEY não configurada no servidor para sugestões com IA.',
    });
    return;
  }

  const adminState = getAdminAlphabetState(getConnectedParticipantIds());
  const candidates: Array<{ letter: string; word: string }> = [];
  for (const letterSummary of adminState.reviewByLetter) {
    for (const group of letterSummary.groups) {
      for (const item of group.answers) {
        if (!item.invalidatedByAdmin) {
          candidates.push({ letter: letterSummary.letter, word: item.word });
        }
      }
    }
  }

  const uniqueCandidates = Array.from(
    new Map(candidates.map((c) => [`${c.letter}:${c.word.toLowerCase()}`, c])).values(),
  );
  if (uniqueCandidates.length === 0) {
    res.json({ suggestions: [] });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        'Avalie a lista de palavras em português enviadas na brincadeira Corrida do Alfabeto (tema: "item de casa" — objetos, utensílios, móveis, eletrodomésticos, produtos domésticos, marcas comuns de cozinha/limpeza como tupperware, airfryer ou bombril). ' +
        'Para cada item, informe se ele PODE ser considerado um item de casa (isHouseholdItem: true/false) e dê uma justificativa bem curta em português (máximo 10 palavras).\n\n' +
        JSON.stringify(uniqueCandidates),
      config: {
        systemInstruction:
          'Você é um assistente de revisão para um jogo de festa chamado Corrida do Alfabeto (tema: itens de casa). Seja justo com marcas domésticas populares e objetos reais de casa, e marque como false apenas o que claramente não pertence a uma casa (ex: animais selvagens, verbos, países, nomes próprios, palavras sem sentido).',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              letter: { type: Type.STRING },
              word: { type: Type.STRING },
              isHouseholdItem: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
            },
          },
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
      letter?: string;
      word?: string;
      isHouseholdItem?: boolean;
      reason?: string;
    }>;

    const suggestions = Array.isArray(parsed)
      ? parsed.map((item) => ({
          letter: String(item.letter || ''),
          word: String(item.word || ''),
          isHouseholdItem: Boolean(item.isHouseholdItem),
          reason: String(item.reason || ''),
        }))
      : [];

    res.json({ suggestions });
  } catch (err) {
    console.error('Gemini Alphabet suggestion error:', err);
    res.status(502).json({
      error: 'Não foi possível consultar a IA agora. Você pode continuar revisando manualmente.',
    });
  }
});

/* ============================================================================
 * RANKING GERAL ROUTES (PLACAR CONSOLIDADO DA FESTA)
 * ============================================================================ */

app.get('/api/general-ranking/state', async (req, res) => {
  const participantId = typeof req.query.participantId === 'string' ? req.query.participantId : null;
  if (participantId) await ensureParticipantLoaded(participantId);
  res.json(getPublicGeneralRankingState(participantId));
});

app.get('/api/admin/general-ranking/state', requireAdmin, (_req, res) => {
  res.json(getAdminGeneralRankingState());
});

app.put('/api/admin/general-ranking/settings', requireAdmin, (req, res) => {
  try {
    const adminState = updateGeneralRankingSettings(req.body || {});
    broadcastGeneralRankingUpdate();
    res.json({ adminState });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao salvar configurações.' });
  }
});

app.post('/api/admin/general-ranking/publish', requireAdmin, (req, res) => {
  try {
    const published = Boolean(req.body?.published);
    const adminState = setGeneralRankingPublished(published);
    broadcastGeneralRankingUpdate();
    res.json({ adminState });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao atualizar publicação.' });
  }
});

app.post('/api/admin/general-ranking/declare-winner', requireAdmin, (req, res) => {
  try {
    const rule = req.body?.tieBreakerRule || 'none';
    const manualIds = Array.isArray(req.body?.manualParticipantIds)
      ? req.body.manualParticipantIds.filter((x: unknown): x is string => typeof x === 'string')
      : undefined;
    const result = declareGeneralWinner(rule, manualIds);
    broadcastGeneralRankingUpdate();
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao declarar vencedor geral.' });
  }
});

app.post('/api/admin/general-ranking/reopen', requireAdmin, (_req, res) => {
  try {
    const adminState = reopenGeneralRanking();
    broadcastGeneralRankingUpdate();
    res.json({ adminState });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao reabrir ranking geral.' });
  }
});

app.get('/api/admin/general-ranking/export', requireAdmin, (_req, res) => {
  res.json(exportGeneralRankingCsv());
});

/* ============================================================================
 * HTTP + WEBSOCKET SERVER BOOTSTRAP
 * ============================================================================ */

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    const participantId = url.searchParams.get('p') || null;
    const adminToken = url.searchParams.get('adminToken') || '';
    const isAdmin = adminToken ? verifyAdminToken(adminToken) : false;

    const meta: ClientMeta = { ws, participantId, isAdmin };
    wsClients.add(meta);

    const sendSnapshotToClient = () => {
      const connectedIds = getConnectedParticipantIds();
      sendJson(ws, {
        type: 'state:init',
        quiz: getPublicQuizState(meta.participantId, connectedIds),
        photos: getPublicPhotosState(meta.participantId),
        correio: getPublicCorreioState(meta.participantId),
        alphabet: getPublicAlphabetState(meta.participantId, connectedIds),
        generalRanking: getPublicGeneralRankingState(meta.participantId),
        bingo: {
          gameState: getLocalPublicGameState(),
          participant: meta.participantId ? getLocalBingoParticipant(meta.participantId) : null,
        },
        ...(meta.isAdmin
          ? {
              adminQuiz: getAdminQuizState(connectedIds),
              adminPhotos: getAdminPhotosState(),
              adminCorreio: getAdminCorreioState(),
              adminAlphabet: getAdminAlphabetState(connectedIds),
              adminGeneralRanking: getAdminGeneralRankingState(),
              adminBingoParticipants: listLocalBingoParticipants(),
            }
          : {}),
      });
    };

    sendSnapshotToClient();
    broadcastQuizUpdate();
    broadcastAlphabetUpdate();

    if (participantId && !getParticipantById(participantId)) {
      ensureParticipantLoaded(participantId)
        .then((loaded) => {
          if (loaded && ws.readyState === WebSocket.OPEN) {
            sendSnapshotToClient();
            broadcastQuizUpdate();
            broadcastAlphabetUpdate();
          }
        })
        .catch(() => {});
    }

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as {
          type?: string;
          participantId?: string | null;
          adminToken?: string | null;
        };
        if (msg.type === 'ping') {
          sendJson(ws, { type: 'pong', serverNow: Date.now() });
          return;
        }
        if (msg.type === 'identity:update') {
          meta.participantId = typeof msg.participantId === 'string' ? msg.participantId : null;
          meta.isAdmin =
            typeof msg.adminToken === 'string' && msg.adminToken.length > 0
              ? verifyAdminToken(msg.adminToken)
              : false;
          sendSnapshotToClient();
          broadcastQuizUpdate();
          broadcastAlphabetUpdate();

          if (meta.participantId && !getParticipantById(meta.participantId)) {
            const targetPid = meta.participantId;
            ensureParticipantLoaded(targetPid)
              .then((loaded) => {
                if (loaded && ws.readyState === WebSocket.OPEN && meta.participantId === targetPid) {
                  sendSnapshotToClient();
                  broadcastQuizUpdate();
                  broadcastAlphabetUpdate();
                }
              })
              .catch(() => {});
          }
        }
      } catch {
        // Ignore malformed WS packets
      }
    });

    ws.on('close', () => {
      wsClients.delete(meta);
      broadcastQuizUpdate();
      broadcastAlphabetUpdate();
    });
  });
});

async function startServer() {
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Rota da API não encontrada.' });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  registerAlphabetTimerHandler(() => {
    broadcastAlphabetUpdate();
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Alyne Games server listening on http://0.0.0.0:${PORT}`);
  });

  initDictionary().catch((err) => {
    console.warn('Initial dictionary preload skipped:', err);
  });

  hydratePhotosFromFirestore()
    .then((hydrated) => {
      if (hydrated > 0) {
        broadcastPhotosUpdate();
      }
    })
    .catch((err) => {
      console.warn('Initial Firestore photo hydration skipped:', err);
    });

  hydrateQuizFromFirestore()
    .then((hydrated) => {
      if (hydrated) {
        broadcastQuizUpdate();
      }
    })
    .catch((err) => {
      console.warn('Initial Firestore quiz hydration skipped:', err);
    });
  process.on('SIGTERM', () => {
    flushPersistSync();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    flushPersistSync();
    process.exit(0);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
