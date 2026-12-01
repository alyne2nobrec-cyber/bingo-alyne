import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Award,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Dices,
  Download,
  Eye,
  HelpCircle,
  Lock,
  Mail,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  Type,
  Undo2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { isFirebaseConfigured } from '../firebase';
import {
  rejectClaimInFirestore,
  resetAllGameInFirestore,
  setGameStatusInFirestore,
  startNewRoundInFirestore,
  subscribeAdminParticipants,
  validateWinnerInFirestore,
} from '../services/bingoFirestore';
import { adminBingoActionLocalApi } from '../services/gamesApi';
import {
  FIRESTORE_ADMIN_SESSION_TOKEN,
  claimAdminPinFirestore,
  clearBingoDrawsFirestore,
  drawBingoPhraseFirestore,
  getAdminAuthStatusFirestore,
  isFirestorePermissionError,
  loginAdminPinFirestore,
  undoBingoDrawFirestore,
} from '../services/gamesFirestore';
import {
  BINGO_PHRASES,
  FREE_CELL_TEXT,
  MARKABLE_CELLS_COUNT,
  findWinningLines,
  getRemainingBingoPhrases,
  type Participant,
  type PublicGameState,
} from '../shared/bingo';
import type {
  AdminAlphabetState,
  AdminCorreioState,
  AdminGeneralRankingState,
  AdminPhotosState,
  AdminQuizState,
} from '../shared/games';
import { playBingoFanfare } from '../utils/sound';
import { AlphabetAdminSection } from './AlphabetAdminSection';
import { BingoCardGrid } from './BingoCardGrid';
import { CorreioAdminSection } from './CorreioAdminSection';
import { GeneralRankingAdminSection } from './GeneralRankingAdminSection';
import { PhotosAdminSection } from './PhotosAdminSection';
import { QuizAdminSection } from './QuizAdminSection';
import { RetroBrandMark } from './RetroBrandMark';

interface OrganizerPanelProps {
  gameState: PublicGameState;
  localBingoParticipants?: Participant[];
  onLocalBingoGameStateUpdate?: (next: PublicGameState) => void;
  adminQuizState: AdminQuizState | null;
  onAdminQuizUpdate: (next: AdminQuizState) => void;
  adminPhotosState: AdminPhotosState | null;
  onAdminPhotosUpdate: (next: AdminPhotosState) => void;
  adminCorreioState: AdminCorreioState | null;
  onAdminCorreioUpdate: (next: AdminCorreioState) => void;
  adminAlphabetState: AdminAlphabetState | null;
  onAdminAlphabetUpdate: (next: AdminAlphabetState) => void;
  adminGeneralRankingState: AdminGeneralRankingState | null;
  onAdminGeneralRankingUpdate: (next: AdminGeneralRankingState) => void;
  clockOffsetMs: number;
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  onBackToGame: () => void;
  onPermissionDenied?: () => void;
}

type AdminTab =
  | 'claims'
  | 'participants'
  | 'winners'
  | 'quiz'
  | 'photos'
  | 'correio'
  | 'alphabet'
  | 'ranking'
  | 'qrcode';

export const OrganizerPanel: React.FC<OrganizerPanelProps> = ({
  gameState,
  localBingoParticipants = [],
  onLocalBingoGameStateUpdate,
  adminQuizState,
  onAdminQuizUpdate,
  adminPhotosState,
  onAdminPhotosUpdate,
  adminCorreioState,
  onAdminCorreioUpdate,
  adminAlphabetState,
  onAdminAlphabetUpdate,
  adminGeneralRankingState,
  onAdminGeneralRankingUpdate,
  clockOffsetMs,
  adminToken,
  onAdminTokenChange,
  onBackToGame,
  onPermissionDenied,
}) => {
  const [authStatus, setAuthStatus] = useState<{
    configured: boolean;
    mode: 'env' | 'claimed' | 'unconfigured';
  } | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('claims');
  const [firestoreParticipants, setFirestoreParticipants] = useState<Participant[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const [drawTab, setDrawTab] = useState<'drawn' | 'remaining'>('drawn');
  const [drawListOpen, setDrawListOpen] = useState(true);
  const [drawSearchQuery, setDrawSearchQuery] = useState('');
  const [confirmClearDraws, setConfirmClearDraws] = useState(false);

  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const partyUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    let cancelled = false;
    async function loadAuthStatus() {
      try {
        const res = await fetch('/api/admin/auth-status');
        const data = (await res.json().catch(() => null)) as {
          configured?: boolean;
          mode?: 'env' | 'claimed' | 'unconfigured';
          error?: string;
        } | null;
        if (res.ok && data && typeof data.configured === 'boolean') {
          if (!data.configured && isFirebaseConfigured) {
            const fsStatus = await getAdminAuthStatusFirestore().catch(() => null);
            if (!cancelled && fsStatus) {
              setAuthStatus(fsStatus);
              return;
            }
          }
          if (!cancelled) {
            setAuthStatus({
              configured: data.configured,
              mode: data.mode || (data.configured ? 'claimed' : 'unconfigured'),
            });
          }
          return;
        }
      } catch {
        // Fall through to Firestore check
      }

      if (isFirebaseConfigured) {
        try {
          const fsStatus = await getAdminAuthStatusFirestore();
          if (!cancelled) {
            setAuthStatus(fsStatus);
          }
          return;
        } catch (err) {
          if (!cancelled) {
            if (isFirestorePermissionError(err)) {
              onPermissionDenied?.();
              setAuthError('Publique as regras atualizadas do Firestore no Console do Firebase.');
            } else {
              setAuthError('Não foi possível consultar a configuração do painel no Firebase.');
            }
          }
          return;
        }
      }

      if (!cancelled) {
        setAuthError(
          'Não foi possível conectar ao servidor da API. Recarregue a página ou use o link compartilhado atualizado.',
        );
      }
    }
    loadAuthStatus();
    return () => {
      cancelled = true;
    };
  }, [onPermissionDenied]);

  useEffect(() => {
    if (!partyUrl) return;
    QRCode.toDataURL(partyUrl, {
      width: 600,
      margin: 2,
      color: { dark: '#4A0D12', light: '#FFFDF9' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [partyUrl]);

  useEffect(() => {
    if (!adminToken || !isFirebaseConfigured) return;
    const unsub = subscribeAdminParticipants(
      gameState.roundNumber,
      (list) => setFirestoreParticipants(list),
      (err) => setFeedback(err.message),
    );
    return () => unsub();
  }, [adminToken, gameState.roundNumber]);

  const participants = isFirebaseConfigured ? firestoreParticipants : localBingoParticipants;
  const selectedParticipant =
    participants.find((p) => p.id === selectedParticipantId) || null;
  const winners = gameState.winners;

  async function handleClaimPin(e: React.FormEvent) {
    e.preventDefault();
    const clean = pinInput.trim();
    if (clean.length < 4) {
      setAuthError('Escolha um PIN com pelo menos 4 caracteres.');
      return;
    }
    if (clean !== pinConfirmInput.trim()) {
      setAuthError('Os dois PINs não coincidem.');
      return;
    }

    setAuthLoading(true);
    setAuthError(null);
    try {
      let apiReachable = false;
      try {
        const res = await fetch('/api/admin/claim-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: clean }),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.status !== 404 && res.status < 500 && ct.includes('application/json')) {
          apiReachable = true;
          const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
          if (!res.ok || !data.token) {
            setAuthError(data.error || `Erro ao configurar PIN (${res.status}).`);
            return;
          }
          setAuthStatus({ configured: true, mode: 'claimed' });
          onAdminTokenChange(data.token);
          setPinInput('');
          setPinConfirmInput('');
          return;
        }
      } catch {
        apiReachable = false;
      }

      if (!apiReachable && isFirebaseConfigured) {
        const token = await claimAdminPinFirestore(clean);
        setAuthStatus({ configured: true, mode: 'claimed' });
        onAdminTokenChange(token);
        setPinInput('');
        setPinConfirmInput('');
        return;
      }

      setAuthError('Servidor da API indisponível (404). Recarregue a página e tente novamente.');
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        onPermissionDenied?.();
        setAuthError('Publique as regras atualizadas do Firestore no Console do Firebase.');
      } else {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Erro de conexão ao salvar o PIN. Recarregue a página e tente novamente.',
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const clean = pinInput.trim();
    if (!clean) {
      setAuthError('Digite o PIN da organização.');
      return;
    }
    setAuthLoading(true);
    setAuthError(null);
    try {
      let apiReachable = false;
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: clean }),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.status !== 404 && res.status < 500 && ct.includes('application/json')) {
          apiReachable = true;
          const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
          if (!res.ok || !data.token) {
            setAuthError(
              data.error ||
                (res.status === 401
                  ? 'PIN incorreto. Tente novamente.'
                  : `Erro ao validar PIN (${res.status}).`),
            );
            return;
          }
          onAdminTokenChange(data.token);
          setPinInput('');
          return;
        }
      } catch {
        apiReachable = false;
      }

      if (!apiReachable && isFirebaseConfigured) {
        const token = await loginAdminPinFirestore(clean);
        onAdminTokenChange(token);
        setPinInput('');
        return;
      }

      setAuthError(
        'Erro de conexão ao entrar no painel. Recarregue a página ou tente novamente.',
      );
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        onPermissionDenied?.();
        setAuthError('Publique as regras atualizadas do Firestore no Console do Firebase.');
      } else {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Erro de conexão ao entrar no painel. Recarregue a página e tente novamente.',
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }

  async function verifySessionAndRun(
    fn: () => Promise<string | void>,
    fallbackSuccessMsg: string,
  ) {
    if (!adminToken) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      if (adminToken !== FIRESTORE_ADMIN_SESSION_TOKEN) {
        try {
          const verifyRes = await fetch('/api/admin/verify', {
            headers: { Authorization: `Bearer ${adminToken}` },
          });
          if (verifyRes.status === 401) {
            onAdminTokenChange(null);
            return;
          }
        } catch {
          if (!isFirebaseConfigured) {
            throw new Error('Sem conexão com o servidor para validar a sessão.');
          }
        }
      }
      const customMsg = await fn();
      setFeedback(typeof customMsg === 'string' && customMsg ? customMsg : fallbackSuccessMsg);
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        onPermissionDenied?.();
      }
      const msg = err instanceof Error ? err.message : '';
      setFeedback(msg || 'Não foi possível concluir a ação.');
    } finally {
      setActionBusy(false);
    }
  }

  const drawnPhrases = gameState.drawnPhrases ?? [];
  const drawnPhrasesSet = new Set(drawnPhrases);
  const remainingPhrases = getRemainingBingoPhrases(drawnPhrases);
  const latestDrawnPhrase = drawnPhrases.length > 0 ? drawnPhrases[drawnPhrases.length - 1] : null;
  const normalizedDrawSearch = drawSearchQuery.trim().toLowerCase();
  const drawnHistoryItems = drawnPhrases
    .map((phrase, idx) => ({ phrase, order: idx + 1 }))
    .reverse()
    .filter((item) =>
      normalizedDrawSearch ? item.phrase.toLowerCase().includes(normalizedDrawSearch) : true,
    );
  const filteredRemainingPhrases = remainingPhrases.filter((phrase) =>
    normalizedDrawSearch ? phrase.toLowerCase().includes(normalizedDrawSearch) : true,
  );

  const pendingClaims = participants.filter((p) => p.claimStatus === 'pending');
  const filteredParticipants = participants.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.recoveryCode.toLowerCase().includes(q);
  });

  if (!adminToken) {
    const isUnconfigured = authStatus && !authStatus.configured;

    return (
      <div className="min-h-[100dvh] flex flex-col">
        <header className="border-b border-[#E4A59F]/70 bg-[#FDF5EA]">
          <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
            <RetroBrandMark compact />
            <button
              type="button"
              onClick={onBackToGame}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-[#2B1215] hover:text-[#D62828] min-h-[44px] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar ao jogo</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] mb-4">
              <Lock className="w-6 h-6" />
            </div>

            {isUnconfigured ? (
              <form onSubmit={handleClaimPin} className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-[#2B1215]">
                    Configurar PIN da Organizadora
                  </h1>
                  <p className="mt-1 text-sm text-[#6E474B]">
                    Primeiro acesso! Defina um PIN ou senha simples para proteger o painel da festa.
                  </p>
                </div>

                <div>
                  <label htmlFor="setup-pin" className="block text-sm font-bold text-[#2B1215] mb-1">
                    Novo PIN (mínimo 4 dígitos/caracteres)
                  </label>
                  <input
                    id="setup-pin"
                    type="password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Ex: 2026"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-base font-semibold"
                  />
                </div>

                <div>
                  <label htmlFor="confirm-pin" className="block text-sm font-bold text-[#2B1215] mb-1">
                    Confirmar PIN
                  </label>
                  <input
                    id="confirm-pin"
                    type="password"
                    value={pinConfirmInput}
                    onChange={(e) => setPinConfirmInput(e.target.value)}
                    placeholder="Repita o PIN"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-base font-semibold"
                  />
                </div>

                {authError && (
                  <p role="alert" className="text-sm font-semibold text-[#D62828]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="retro-btn w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
                >
                  {authLoading ? 'Salvando...' : 'Definir PIN e entrar'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl font-extrabold text-[#2B1215]">
                    Painel da Organizadora
                  </h1>
                  <p className="mt-1 text-sm text-[#6E474B]">
                    Digite o PIN da organização para validar vencedores, ver participantes e controlar as rodadas.
                  </p>
                </div>

                <div>
                  <label htmlFor="admin-pin" className="block text-sm font-bold text-[#2B1215] mb-1">
                    PIN de acesso
                  </label>
                  <input
                    id="admin-pin"
                    type="password"
                    autoFocus
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Digite o PIN"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-base font-semibold"
                  />
                </div>

                {authError && (
                  <p role="alert" className="text-sm font-semibold text-[#D62828]">
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authLoading}
                  className="retro-btn w-full min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
                >
                  {authLoading ? 'Verificando...' : 'Entrar no painel'}
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col pb-12">
      <header className="sticky top-0 z-30 border-b border-[#E4A59F]/70 bg-[#FDF5EA]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <RetroBrandMark compact />
            <span className="hidden sm:inline text-sm font-bold text-[#6E474B]">
              · Painel da Organizadora
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onBackToGame}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#2B1215] hover:text-[#D62828] min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar ao jogo</span>
            </button>
            <button
              type="button"
              onClick={() => onAdminTokenChange(null)}
              className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#6E474B] hover:text-[#D62828] min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 pt-5 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4">
            <p className="text-xs font-semibold text-[#6E474B]">Participantes</p>
            <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] tabular-nums">
              {participants.length}
            </p>
          </div>
          <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4">
            <p className="text-xs font-semibold text-[#6E474B]">Aguardando validação</p>
            <p
              className={`mt-1 font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${
                pendingClaims.length > 0 ? 'text-[#D62828]' : 'text-[#2B1215]'
              }`}
            >
              {pendingClaims.length}
            </p>
          </div>
          <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4">
            <p className="text-xs font-semibold text-[#6E474B]">Vencedores validados</p>
            <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] tabular-nums">
              {winners.length}
            </p>
          </div>
          <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4">
            <p className="text-xs font-semibold text-[#6E474B]">Rodada e status</p>
            <p className="mt-1 font-display text-xl sm:text-2xl font-extrabold text-[#2B1215] tabular-nums">
              Rodada {gameState.roundNumber} ·{' '}
              <span className={gameState.status === 'closed' ? 'text-[#6E474B]' : 'text-[#D62828]'}>
                {gameState.status === 'closed' ? 'Encerrado' : 'Ativo'}
              </span>
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Seções do painel"
          className="flex flex-wrap gap-1.5 p-1.5 bg-[#F6E7D3] border-2 border-[#4A0D12] rounded-2xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'claims'}
            onClick={() => setTab('claims')}
            className={`min-h-[44px] flex-1 min-w-[125px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'claims'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Trophy className="w-4 h-4 shrink-0" />
            <span>Bingo ({pendingClaims.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'quiz'}
            onClick={() => setTab('quiz')}
            className={`min-h-[44px] flex-1 min-w-[110px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'quiz'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>Quiz</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'photos'}
            onClick={() => setTab('photos')}
            className={`min-h-[44px] flex-1 min-w-[135px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'photos'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>Click &amp; Awards</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'correio'}
            onClick={() => setTab('correio')}
            className={`min-h-[44px] flex-1 min-w-[135px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'correio'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Mail className="w-4 h-4 shrink-0" />
            <span>Correio do Caos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'alphabet'}
            onClick={() => setTab('alphabet')}
            className={`min-h-[44px] flex-1 min-w-[115px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'alphabet'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Type className="w-4 h-4 shrink-0" />
            <span>Alfabeto</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ranking'}
            onClick={() => setTab('ranking')}
            className={`min-h-[44px] flex-1 min-w-[135px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'ranking'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Crown className="w-4 h-4 shrink-0" />
            <span>Ranking Geral</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'participants'}
            onClick={() => setTab('participants')}
            className={`min-h-[44px] flex-1 min-w-[145px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'participants'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>Participantes ({participants.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'winners'}
            onClick={() => setTab('winners')}
            className={`min-h-[44px] flex-1 min-w-[135px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'winners'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span>Vencedores ({winners.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'qrcode'}
            onClick={() => setTab('qrcode')}
            className={`min-h-[44px] flex-1 min-w-[110px] sm:min-w-0 px-3 py-2 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'qrcode'
                ? 'bg-[#D62828] text-white'
                : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
            }`}
          >
            <QrCode className="w-4 h-4 shrink-0" />
            <span>QR Code</span>
          </button>
        </div>

        {feedback && (
          <div className="px-4 py-3 rounded-xl bg-[#FFE3EA] border-2 border-[#4A0D12] text-sm font-bold text-[#2B1215] flex items-center justify-between gap-2">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {tab === 'claims' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-6">
              {/* Sorteio do Bingo */}
              <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-4 sm:p-6 retro-shadow-md space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                      <Dices className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                        Sorteio do Bingo
                      </h2>
                      <p className="text-xs sm:text-sm font-semibold text-[#6E474B] tabular-nums">
                        {drawnPhrases.length} de {BINGO_PHRASES.length} sorteadas ·{' '}
                        {remainingPhrases.length} restantes
                      </p>
                    </div>
                  </div>
                </div>

                {latestDrawnPhrase ? (
                  <div className="bg-[#FFE3EA]/70 border-2 border-[#D62828] rounded-2xl p-4 sm:p-5 space-y-1.5">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828] tabular-nums">
                      Frase sorteada #{drawnPhrases.length}
                    </p>
                    <p className="font-display text-lg sm:text-2xl font-extrabold text-[#2B1215] leading-snug">
                      {latestDrawnPhrase}
                    </p>
                    {remainingPhrases.length === 0 && (
                      <p className="text-xs font-bold text-[#6E474B] pt-1">
                        Todas as 40 frases já foram sorteadas nesta rodada!
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#FDF5EA] border-2 border-dashed border-[#E4A59F] rounded-2xl p-4 sm:p-5 text-sm text-[#6E474B]">
                    Nenhuma frase sorteada nesta rodada ainda. Toque em{' '}
                    <strong className="text-[#2B1215]">Sortear próxima frase</strong> para começar o
                    sorteio da rodada {gameState.roundNumber}.
                  </div>
                )}

                {gameState.status === 'closed' && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-[#F6E7D3] border border-[#4A0D12] text-xs font-bold text-[#2B1215]">
                    A rodada atual está encerrada. Reabra a rodada ao lado para continuar sorteando.
                  </div>
                )}

                <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
                  <button
                    type="button"
                    disabled={
                      actionBusy || remainingPhrases.length === 0 || gameState.status === 'closed'
                    }
                    onClick={() =>
                      verifySessionAndRun(async () => {
                        if (isFirebaseConfigured) {
                          const res = await drawBingoPhraseFirestore();
                          playBingoFanfare();
                          setConfirmClearDraws(false);
                          return `Frase #${res.drawnPhrases.length} sorteada: "${res.drawnPhrase}"`;
                        }
                        const res = await adminBingoActionLocalApi(adminToken, 'draw');
                        if (res.gameState) {
                          onLocalBingoGameStateUpdate?.(res.gameState);
                        }
                        playBingoFanfare();
                        setConfirmClearDraws(false);
                        const order = res.drawnPhrases?.length ?? drawnPhrases.length + 1;
                        return `Frase #${order} sorteada: "${res.drawnPhrase ?? ''}"`;
                      }, 'Nova frase sorteada!')
                    }
                    className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-50 disabled:cursor-not-allowed text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Dices className="w-5 h-5 shrink-0" />
                    <span>
                      {remainingPhrases.length === 0
                        ? 'Todas as frases sorteadas'
                        : 'Sortear próxima frase'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={actionBusy || drawnPhrases.length === 0}
                    onClick={() =>
                      verifySessionAndRun(async () => {
                        if (isFirebaseConfigured) {
                          const res = await undoBingoDrawFirestore();
                          setConfirmClearDraws(false);
                          return res.removedPhrase
                            ? `Última frase desfeita: "${res.removedPhrase}"`
                            : 'Último sorteio desfeito.';
                        }
                        const res = await adminBingoActionLocalApi(adminToken, 'undo-draw');
                        if (res.gameState) {
                          onLocalBingoGameStateUpdate?.(res.gameState);
                        }
                        setConfirmClearDraws(false);
                        return res.removedPhrase
                          ? `Última frase desfeita: "${res.removedPhrase}"`
                          : 'Último sorteio desfeito.';
                      }, 'Último sorteio desfeito.')
                    }
                    className="min-h-[50px] px-4 py-3 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] disabled:opacity-50 disabled:cursor-not-allowed border-2 border-[#4A0D12] font-bold text-xs sm:text-sm text-[#2B1215] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4 text-[#D62828]" />
                    <span>Desfazer última</span>
                  </button>

                  {!confirmClearDraws ? (
                    <button
                      type="button"
                      disabled={actionBusy || drawnPhrases.length === 0}
                      onClick={() => setConfirmClearDraws(true)}
                      className="min-h-[50px] px-4 py-3 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] disabled:opacity-50 disabled:cursor-not-allowed border-2 border-[#4A0D12] font-bold text-xs sm:text-sm text-[#D62828] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Limpar sorteio</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 bg-[#FFE3EA] border-2 border-[#D62828] rounded-xl px-3 py-1.5">
                      <span className="text-xs font-bold text-[#2B1215]">Limpar tudo?</span>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => {
                          setConfirmClearDraws(false);
                          verifySessionAndRun(async () => {
                            if (isFirebaseConfigured) {
                              await clearBingoDrawsFirestore();
                              return 'Lista de frases sorteadas limpa.';
                            }
                            const res = await adminBingoActionLocalApi(adminToken, 'clear-draws');
                            if (res.gameState) {
                              onLocalBingoGameStateUpdate?.(res.gameState);
                            }
                            return 'Lista de frases sorteadas limpa.';
                          }, 'Sorteio limpo.');
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-[#D62828] text-white text-xs font-bold cursor-pointer"
                      >
                        Sim
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearDraws(false)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                      >
                        Não
                      </button>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[#E4A59F]/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-xl bg-[#F6E7D3] border border-[#4A0D12] p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawTab('drawn');
                          setDrawListOpen(true);
                        }}
                        className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                          drawTab === 'drawn'
                            ? 'bg-[#D62828] text-white'
                            : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
                        }`}
                      >
                        Já sorteadas ({drawnPhrases.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawTab('remaining');
                          setDrawListOpen(true);
                        }}
                        className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                          drawTab === 'remaining'
                            ? 'bg-[#D62828] text-white'
                            : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
                        }`}
                      >
                        Faltam sortear ({remainingPhrases.length})
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setDrawListOpen((prev) => !prev)}
                      className="min-h-[36px] px-2.5 text-xs font-bold text-[#6E474B] hover:text-[#2B1215] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{drawListOpen ? 'Ocultar lista' : 'Mostrar lista'}</span>
                      {drawListOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  {drawListOpen && (
                    <div className="space-y-2.5">
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#6E474B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={drawSearchQuery}
                          onChange={(e) => setDrawSearchQuery(e.target.value)}
                          placeholder={
                            drawTab === 'drawn'
                              ? 'Filtrar frases já sorteadas...'
                              : 'Procurar nas frases restantes...'
                          }
                          className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-xs sm:text-sm font-medium"
                        />
                      </div>

                      {drawTab === 'drawn' ? (
                        drawnHistoryItems.length === 0 ? (
                          <p className="text-xs sm:text-sm text-[#6E474B] py-2">
                            {drawnPhrases.length === 0
                              ? 'Nenhuma frase foi sorteada ainda.'
                              : 'Nenhuma frase sorteada corresponde à busca.'}
                          </p>
                        ) : (
                          <ul className="max-h-56 overflow-y-auto divide-y divide-[#E4A59F]/50 rounded-xl border border-[#E4A59F]/80 bg-[#FDF5EA]/60">
                            {drawnHistoryItems.map((item) => (
                              <li
                                key={item.phrase}
                                className="px-3 py-2 flex items-start justify-between gap-2 text-xs sm:text-sm"
                              >
                                <div className="flex items-start gap-2 min-w-0">
                                  <span className="font-mono font-bold text-[#D62828] shrink-0 tabular-nums">
                                    #{item.order}
                                  </span>
                                  <span className="font-semibold text-[#2B1215]">
                                    {item.phrase}
                                  </span>
                                </div>
                                {item.order === drawnPhrases.length && (
                                  <span className="shrink-0 text-[11px] font-extrabold text-[#D62828] bg-[#FFE3EA] border border-[#D62828]/40 rounded-md px-1.5 py-0.5">
                                    Atual
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )
                      ) : filteredRemainingPhrases.length === 0 ? (
                        <p className="text-xs sm:text-sm text-[#6E474B] py-2">
                          {remainingPhrases.length === 0
                            ? 'Todas as frases já foram sorteadas!'
                            : 'Nenhuma frase restante corresponde à busca.'}
                        </p>
                      ) : (
                        <ul className="max-h-56 overflow-y-auto divide-y divide-[#E4A59F]/50 rounded-xl border border-[#E4A59F]/80 bg-[#FDF5EA]/60">
                          {filteredRemainingPhrases.map((phrase) => (
                            <li
                              key={phrase}
                              className="px-3 py-2 text-xs sm:text-sm font-medium text-[#2B1215]"
                            >
                              {phrase}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <div className="space-y-4">
                <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                  Solicitações de Bingo
                </h2>

                {pendingClaims.length === 0 ? (
                  <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center">
                    <p className="font-bold text-[#2B1215]">
                      Nenhuma solicitação de Bingo aguardando conferência no momento.
                    </p>
                    <p className="mt-1 text-sm text-[#6E474B]">
                      Quando um convidado tocar em “GRITEI BINGO! 🏆”, a cartela dele aparecerá aqui
                      automaticamente.
                    </p>
                  </div>
                ) : (
                  pendingClaims.map((claim) => {
                    const lines = findWinningLines(claim.marked);
                    const activeLine = claim.winningLine || lines[0] || null;
                    return (
                      <div
                        key={claim.id}
                        className="bg-[#FFFDF9] border-2 border-[#D62828] rounded-3xl p-5 retro-shadow-md space-y-4"
                      >
                        <div>
                          <h3 className="font-display text-2xl font-extrabold text-[#2B1215]">
                            {claim.name}
                          </h3>
                          <p className="text-sm font-semibold text-[#6E474B] tabular-nums">
                            Código {claim.recoveryCode} · {activeLine?.label ?? 'Linha completa'} ·{' '}
                            {claim.markedCount} de {MARKABLE_CELLS_COUNT} casas
                          </p>
                        </div>

                        <BingoCardGrid
                          cells={claim.card}
                          marked={claim.marked}
                          highlightedIndices={activeLine?.indices}
                          interactive={false}
                          compactPreview
                        />

                        {activeLine && (
                          <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-xl p-3 text-xs sm:text-sm text-[#2B1215]">
                            <p className="font-bold mb-1">Frases marcadas na sequência:</p>
                            <ul className="list-disc pl-5 space-y-1">
                              {activeLine.indices.map((idx) => {
                                const phrase = claim.card[idx];
                                const isFree = phrase === FREE_CELL_TEXT;
                                const wasDrawn = drawnPhrasesSet.has(phrase);
                                return (
                                  <li key={idx}>
                                    <span>{phrase}</span>
                                    {drawnPhrases.length > 0 && !isFree && (
                                      <span
                                        className={`ml-2 inline-block text-[11px] font-bold px-1.5 py-0.5 rounded border ${
                                          wasDrawn
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                            : 'bg-amber-50 text-amber-800 border-amber-300'
                                        }`}
                                      >
                                        {wasDrawn ? 'Sorteada ✓' : 'Não sorteada'}
                                      </span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              verifySessionAndRun(
                                () =>
                                  isFirebaseConfigured
                                    ? validateWinnerInFirestore(claim)
                                    : adminBingoActionLocalApi(adminToken, 'validate', {
                                        participantId: claim.id,
                                      }).then(() => {}),
                                `Bingo de ${claim.name} validado com sucesso!`,
                              )
                            }
                            className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Check className="w-5 h-5" />
                            <span>Validar vencedor</span>
                          </button>

                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() =>
                              verifySessionAndRun(
                                () =>
                                  isFirebaseConfigured
                                    ? rejectClaimInFirestore(claim.id)
                                    : adminBingoActionLocalApi(adminToken, 'reject', {
                                        participantId: claim.id,
                                      }).then(() => {}),
                                `Solicitação de ${claim.name} devolvida para conferência.`,
                              )
                            }
                            className="min-h-[50px] px-5 py-3 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <XCircle className="w-5 h-5 text-[#D62828]" />
                            <span>Rejeitar</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <aside className="lg:col-span-4 space-y-4">
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-lg font-extrabold text-[#2B1215]">
                  Controles da festa
                </h2>

                {gameState.status === 'active' ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      verifySessionAndRun(
                        () =>
                          isFirebaseConfigured
                            ? setGameStatusInFirestore('closed')
                            : adminBingoActionLocalApi(adminToken, 'status', {
                                status: 'closed',
                              }).then(() => {}),
                        'Bingo encerrado.',
                      )
                    }
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Power className="w-4 h-4 text-[#D62828]" />
                    <span>Encerrar bingo</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      verifySessionAndRun(
                        () =>
                          isFirebaseConfigured
                            ? setGameStatusInFirestore('active')
                            : adminBingoActionLocalApi(adminToken, 'status', {
                                status: 'active',
                              }).then(() => {}),
                        'Bingo reaberto!',
                      )
                    }
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Power className="w-4 h-4" />
                    <span>Reabrir rodada atual</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() =>
                    verifySessionAndRun(async () => {
                      if (isFirebaseConfigured) {
                        await startNewRoundInFirestore(gameState.roundNumber);
                        if (adminToken !== FIRESTORE_ADMIN_SESSION_TOKEN) {
                          await adminBingoActionLocalApi(adminToken, 'clear-draws').catch(() => {});
                        }
                      } else {
                        await adminBingoActionLocalApi(adminToken, 'new-round');
                      }
                    }, 'Nova rodada iniciada! Novas cartelas foram distribuídas.')
                  }
                  className="retro-btn w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FF9EB5] hover:bg-[#ff8aa6] border-2 border-[#4A0D12] font-display font-extrabold text-sm text-[#2B1215] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Iniciar nova rodada</span>
                </button>
                <p className="text-xs text-[#6E474B]">
                  Gera cartelas novas para todos os convidados mantendo o histórico de vencedores e
                  limpando o sorteio da rodada.
                </p>

                <div className="pt-3 border-t border-[#E4A59F]/60">
                  {!confirmResetAll ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(true)}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold text-[#D62828] hover:bg-[#FFE3EA] inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Reiniciar bingo do zero</span>
                    </button>
                  ) : (
                    <div className="space-y-2 bg-[#FFE3EA] border border-[#D62828] rounded-xl p-3">
                      <p className="text-xs font-bold text-[#2B1215]">
                        Tem certeza? Isso apaga participantes e vencedores e volta para a Rodada 1.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => {
                            setConfirmResetAll(false);
                            verifySessionAndRun(async () => {
                              if (isFirebaseConfigured) {
                                await resetAllGameInFirestore();
                                if (adminToken !== FIRESTORE_ADMIN_SESSION_TOKEN) {
                                  await adminBingoActionLocalApi(adminToken, 'clear-draws').catch(
                                    () => {},
                                  );
                                }
                              } else {
                                await adminBingoActionLocalApi(adminToken, 'reset');
                              }
                            }, 'Bingo reiniciado do zero!');
                          }}
                          className="flex-1 min-h-[40px] rounded-lg bg-[#D62828] text-white text-xs font-bold cursor-pointer"
                        >
                          Sim, reiniciar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetAll(false)}
                          className="flex-1 min-h-[40px] rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}

        {tab === 'participants' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                Participantes da Rodada {gameState.roundNumber}
              </h2>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#6E474B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar por nome ou código..."
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm font-medium"
                />
              </div>
            </div>

            {filteredParticipants.length === 0 ? (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm text-[#6E474B]">
                Nenhum participante encontrado.
              </div>
            ) : (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl overflow-hidden divide-y divide-[#E4A59F]/60">
                {filteredParticipants.map((p) => {
                  const pWinningLines = findWinningLines(p.marked);
                  return (
                    <div
                      key={p.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="font-display font-extrabold text-base text-[#2B1215]">
                            {p.name}
                          </span>
                          <span className="font-mono text-xs font-semibold text-[#6E474B]">
                            {p.recoveryCode}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-[#6E474B] tabular-nums">
                          {p.markedCount} de {MARKABLE_CELLS_COUNT} casas marcadas
                          {p.claimStatus === 'pending' && ' · Solicitou validação!'}
                          {p.claimStatus === 'validated' && ' · Vencedor validado 🏆'}
                          {p.claimStatus === 'none' &&
                            pWinningLines.length > 0 &&
                            ' · Linha completa (não gritou ainda)'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedParticipantId(p.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs sm:text-sm font-bold text-[#2B1215] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <Eye className="w-4 h-4 text-[#D62828]" />
                        <span>Ver cartela</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'quiz' && (
          <QuizAdminSection
            adminToken={adminToken}
            adminQuizState={adminQuizState}
            onAdminQuizUpdate={onAdminQuizUpdate}
            onFeedback={setFeedback}
            onPermissionDenied={onPermissionDenied}
          />
        )}

        {tab === 'photos' && (
          <PhotosAdminSection
            adminToken={adminToken}
            adminPhotosState={adminPhotosState}
            onAdminPhotosUpdate={onAdminPhotosUpdate}
            onFeedback={setFeedback}
          />
        )}

        {tab === 'correio' && (
          <CorreioAdminSection
            adminToken={adminToken}
            adminCorreioState={adminCorreioState}
            onAdminCorreioUpdate={onAdminCorreioUpdate}
            onFeedback={setFeedback}
          />
        )}

        {tab === 'alphabet' && (
          <AlphabetAdminSection
            adminToken={adminToken}
            adminAlphabetState={adminAlphabetState}
            clockOffsetMs={clockOffsetMs}
            onAdminAlphabetUpdate={onAdminAlphabetUpdate}
            onFeedback={setFeedback}
          />
        )}

        {tab === 'ranking' && (
          <GeneralRankingAdminSection
            adminToken={adminToken}
            adminGeneralRankingState={adminGeneralRankingState}
            onAdminGeneralRankingUpdate={onAdminGeneralRankingUpdate}
            onFeedback={setFeedback}
          />
        )}

        {tab === 'winners' && (
          <div className="space-y-4">
            <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
              Histórico de Vencedores
            </h2>
            {winners.length === 0 ? (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm text-[#6E474B]">
                Ainda não há vencedores validados nesta festa.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {winners.map((w) => (
                  <div
                    key={w.id}
                    className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#D62828] tabular-nums">
                          Rodada {w.roundNumber} · {w.winningLineLabel}
                        </p>
                        <h3 className="font-display text-xl font-extrabold text-[#2B1215]">
                          🏆 {w.participantName}
                        </h3>
                      </div>
                      <span className="text-xs font-medium text-[#6E474B] tabular-nums">
                        {new Date(w.validatedAt).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <BingoCardGrid
                      cells={w.card}
                      marked={w.marked}
                      highlightedIndices={w.winningLineIndices}
                      interactive={false}
                      compactPreview
                      allowLegacy5x5
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'qrcode' && (
          <div className="max-w-md mx-auto bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 text-center retro-shadow-md">
            <h2 className="font-display text-2xl font-extrabold text-[#D62828]">
              QR Code para os convidados
            </h2>
            <p className="mt-1 text-sm text-[#6E474B]">
              Imprima ou exiba na tela da festa para os convidados entrarem direto pelo celular.
            </p>

            <div className="mt-5 inline-flex bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-2xl p-4">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="QR Code do Bingo da Alyne"
                  className="w-60 h-60 rounded-lg"
                />
              )}
            </div>

            <p className="mt-3 text-xs font-mono text-[#6E474B] break-all">{partyUrl}</p>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(partyUrl);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  } catch {
                    // Ignore
                  }
                }}
                className="retro-btn w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedLink ? 'Link copiado!' : 'Copiar link da festa'}</span>
              </button>

              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download="qrcode-bingo-da-alyne.png"
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Baixar QR Code em alta resolução</span>
                </a>
              )}
            </div>
          </div>
        )}
      </main>

      {selectedParticipant && (
        <div
          className="fixed inset-0 z-50 bg-[#2B1215]/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-lg bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-lg my-auto space-y-4">
            <button
              type="button"
              onClick={() => setSelectedParticipantId(null)}
              aria-label="Fechar cartela"
              className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h3 className="font-display text-2xl font-extrabold text-[#2B1215]">
                {selectedParticipant.name}
              </h3>
              <p className="text-sm font-semibold text-[#6E474B] tabular-nums">
                Código {selectedParticipant.recoveryCode} · {selectedParticipant.markedCount} de{' '}
                {MARKABLE_CELLS_COUNT} casas marcadas
              </p>
            </div>

            <BingoCardGrid
              cells={selectedParticipant.card}
              marked={selectedParticipant.marked}
              winningLines={findWinningLines(selectedParticipant.marked)}
              interactive={false}
              compactPreview
            />

            {findWinningLines(selectedParticipant.marked).length > 0 &&
              selectedParticipant.claimStatus !== 'validated' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() =>
                    verifySessionAndRun(
                      () =>
                        isFirebaseConfigured
                          ? validateWinnerInFirestore(selectedParticipant)
                          : adminBingoActionLocalApi(adminToken, 'validate', {
                              participantId: selectedParticipant.id,
                            }).then(() => {}),
                      `Bingo de ${selectedParticipant.name} validado!`,
                    )
                  }
                  className="retro-btn w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
                >
                  Validar como vencedor
                </button>
              )}
          </div>
        </div>
      )}
    </div>
  );
};
