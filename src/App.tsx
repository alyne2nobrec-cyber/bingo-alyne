import { useCallback, useEffect, useRef, useState } from 'react';
import { isFirebaseConfigured, testFirestoreConnection } from './firebase';
import {
  claimParticipantBingo,
  subscribeGameAndWinners,
  subscribeParticipant,
  toggleParticipantCell,
} from './services/bingoFirestore';
import {
  claimBingoLocalApi,
  syncParticipantWithServer,
  toggleBingoCellLocalApi,
  useAlyneRealtime,
} from './services/gamesApi';
import {
  FREE_CELL_INDEX,
  countMarkedNonFree,
  findWinningLines,
  normalizeMarked,
  type Participant,
  type PublicGameState,
  type WinningLine,
} from './shared/bingo';
import type { GameModuleId } from './shared/games';
import { AlphabetView } from './components/AlphabetView';
import { CorreioView } from './components/CorreioView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirestoreSetupBanner } from './components/FirestoreSetupBanner';
import { GameView } from './components/GameView';
import { GamesHub } from './components/GamesHub';
import { GeneralRankingView } from './components/GeneralRankingView';
import { GeneralWinnerCelebrationModal } from './components/GeneralWinnerCelebrationModal';
import { JoinScreen } from './components/JoinScreen';
import { OrganizerPanel } from './components/OrganizerPanel';
import { PhotoCompetitionView } from './components/PhotoCompetitionView';
import { PossibleChampionModal } from './components/PossibleChampionModal';
import { QrCodeModal } from './components/QrCodeModal';
import { QuizView } from './components/QuizView';
import { WinnerCelebrationModal } from './components/WinnerCelebrationModal';
import { playTapSound } from './utils/sound';

const PARTICIPANT_STORAGE_KEY = 'bingo_alyne_firestore_pid';

const INITIAL_GAME_STATE: PublicGameState = {
  roundNumber: 1,
  status: 'active',
  participantCount: 0,
  pendingClaimsCount: 0,
  winners: [],
  latestWinner: null,
  drawnPhrases: [],
};

function getInitialRouteState(): {
  participantId: string | null;
  isAdmin: boolean;
  initialGame: GameModuleId;
} {
  if (typeof window === 'undefined') {
    return { participantId: null, isAdmin: false, initialGame: 'hub' };
  }
  const url = new URL(window.location.href);
  const isAdmin = url.pathname === '/admin' || url.searchParams.get('admin') === '1';
  const urlPid = url.searchParams.get('p');
  const storedPid = window.localStorage.getItem(PARTICIPANT_STORAGE_KEY);
  const gameParam = url.searchParams.get('game');
  const validGames: GameModuleId[] = ['hub', 'bingo', 'quiz', 'photos', 'correio', 'alphabet', 'ranking'];
  const initialGame: GameModuleId =
    gameParam && validGames.includes(gameParam as GameModuleId)
      ? (gameParam as GameModuleId)
      : 'hub';
  return {
    participantId: urlPid || storedPid || null,
    isAdmin,
    initialGame,
  };
}

export default function App() {
  const initial = getInitialRouteState();

  const [participantId, setParticipantId] = useState<string | null>(initial.participantId);
  const [firestoreParticipant, setFirestoreParticipant] = useState<Participant | null>(null);
  const [firestoreGameState, setFirestoreGameState] =
    useState<PublicGameState>(INITIAL_GAME_STATE);
  const [firestoreBootstrapping, setFirestoreBootstrapping] = useState<boolean>(
    Boolean(initial.participantId) && isFirebaseConfigured,
  );

  const [viewMode, setViewMode] = useState<'guest' | 'admin'>(
    initial.isAdmin ? 'admin' : 'guest',
  );
  const [activeGame, setActiveGame] = useState<GameModuleId>(initial.initialGame);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimWinningLines, setClaimWinningLines] = useState<WinningLine[]>([]);
  const [showWinnersModal, setShowWinnersModal] = useState(false);
  const [showGeneralWinnerModal, setShowGeneralWinnerModal] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);
  const [firestoreNeedsRules, setFirestoreNeedsRules] = useState(false);

  const seenWinnerIdsRef = useRef<Set<string> | null>(null);
  const seenGeneralWinnerDeclaredAtRef = useRef<string | null | undefined>(undefined);
  const syncedParticipantKeyRef = useRef<string>('');
  const prevLocalParticipantRef = useRef<Participant | null>(null);

  const handlePermissionDenied = useCallback(() => {
    setFirestoreNeedsRules(true);
  }, []);

  const {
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
    adminGeneralRankingState,
    setAdminGeneralRankingState,
    localBingo,
    setLocalBingo,
    clockOffsetMs,
    wsConnected,
    initialSyncDone,
    backendError,
    refreshHttpFallback,
  } = useAlyneRealtime(participantId, adminToken, !isFirebaseConfigured, handlePermissionDenied);

  const persistParticipantId = useCallback((id: string | null) => {
    setParticipantId(id);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (id) {
      window.localStorage.setItem(PARTICIPANT_STORAGE_KEY, id);
      url.searchParams.set('p', id);
    } else {
      window.localStorage.removeItem(PARTICIPANT_STORAGE_KEY);
      url.searchParams.delete('p');
    }
    window.history.replaceState({}, '', url.toString());
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    testFirestoreConnection();
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsub = subscribeGameAndWinners(
      (nextState) => {
        setFirestoreNeedsRules(false);
        setFirestoreGameState(nextState);
      },
      (err) => {
        if (
          err.message.includes('permission') ||
          err.message.includes('PERMISSION_DENIED') ||
          err.message.includes('Missing or insufficient permissions') ||
          err.message.includes('não configurado')
        ) {
          setFirestoreNeedsRules(true);
        } else {
          setToastError('Erro ao sincronizar com o Firebase Firestore.');
        }
      },
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    if (!participantId) {
      setFirestoreParticipant(null);
      setFirestoreBootstrapping(false);
      return;
    }

    setFirestoreBootstrapping(true);
    const unsub = subscribeParticipant(
      participantId,
      (nextParticipant) => {
        setFirestoreParticipant((prev) => {
          if (prev && prev.roundNumber !== nextParticipant.roundNumber) {
            setShowClaimModal(false);
            setShowWinnersModal(false);
          }
          if (prev && prev.claimStatus === 'pending' && nextParticipant.claimStatus === 'rejected') {
            setShowClaimModal(false);
          }
          return nextParticipant;
        });
        setFirestoreBootstrapping(false);
      },
      () => {
        persistParticipantId(null);
        setFirestoreParticipant(null);
        setShowClaimModal(false);
        setFirestoreBootstrapping(false);
      },
      (err) => {
        setFirestoreBootstrapping(false);
        if (
          err.message.includes('permission') ||
          err.message.includes('PERMISSION_DENIED') ||
          err.message.includes('Missing or insufficient permissions') ||
          err.message.includes('não configurado')
        ) {
          setFirestoreNeedsRules(true);
        } else {
          setToastError('Erro ao carregar sua cartela no Firestore.');
        }
      },
    );

    return () => unsub();
  }, [participantId, persistParticipantId]);

  const effectiveGameState: PublicGameState = isFirebaseConfigured
    ? firestoreGameState
    : localBingo.gameState;
  const effectiveParticipant = isFirebaseConfigured
    ? firestoreParticipant
    : localBingo.participant;

  // Clear stale localStorage participantId if server fallback has no matching participant
  useEffect(() => {
    if (isFirebaseConfigured) return;
    if (initialSyncDone && participantId && !localBingo.participant) {
      persistParticipantId(null);
      setShowClaimModal(false);
    }
  }, [initialSyncDone, participantId, localBingo.participant, persistParticipantId]);

  // Keep reference clean when Firebase is disabled (local fallback syncs via WS/HTTP)
  useEffect(() => {
    if (isFirebaseConfigured || !firestoreParticipant) return;
    const syncKey = `${firestoreParticipant.id}:${firestoreParticipant.name}:${firestoreParticipant.recoveryCode}`;
    if (syncedParticipantKeyRef.current === syncKey) return;
    let cancelled = false;
    syncParticipantWithServer({
      id: firestoreParticipant.id,
      name: firestoreParticipant.name,
      recoveryCode: firestoreParticipant.recoveryCode,
      createdAt: firestoreParticipant.createdAt,
    })
      .then(() => {
        if (!cancelled) {
          syncedParticipantKeyRef.current = syncKey;
          refreshHttpFallback();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firestoreParticipant, wsConnected, refreshHttpFallback]);

  // Handle Bingo winner celebrations in both Firestore and server-backed modes
  useEffect(() => {
    if (seenWinnerIdsRef.current === null) {
      if (isFirebaseConfigured || initialSyncDone) {
        seenWinnerIdsRef.current = new Set(effectiveGameState.winners.map((w) => w.id));
      }
      return;
    }
    if (
      effectiveGameState.latestWinner &&
      !seenWinnerIdsRef.current.has(effectiveGameState.latestWinner.id)
    ) {
      seenWinnerIdsRef.current.add(effectiveGameState.latestWinner.id);
      setShowClaimModal(false);
      setShowWinnersModal(true);
    }
  }, [effectiveGameState, initialSyncDone]);

  // Disparar tela comemorativa automaticamente quando o Vencedor Geral for declarado ao vivo
  useEffect(() => {
    const currentDeclaredAt = generalRankingState.winnerDeclaration?.declaredAt ?? null;
    if (seenGeneralWinnerDeclaredAtRef.current === undefined) {
      if (isFirebaseConfigured || initialSyncDone) {
        seenGeneralWinnerDeclaredAtRef.current = currentDeclaredAt;
      }
      return;
    }
    if (!currentDeclaredAt) {
      seenGeneralWinnerDeclaredAtRef.current = null;
      setShowGeneralWinnerModal(false);
      return;
    }
    if (currentDeclaredAt !== seenGeneralWinnerDeclaredAtRef.current) {
      seenGeneralWinnerDeclaredAtRef.current = currentDeclaredAt;
      setShowGeneralWinnerModal(true);
    }
  }, [generalRankingState.winnerDeclaration?.declaredAt, initialSyncDone]);

  // Mirror round-change and claim-rejection modal cleanup for local server Bingo
  useEffect(() => {
    if (isFirebaseConfigured) return;
    const prev = prevLocalParticipantRef.current;
    const next = localBingo.participant;
    if (prev && next) {
      if (prev.roundNumber !== next.roundNumber) {
        setShowClaimModal(false);
        setShowWinnersModal(false);
      }
      if (prev.claimStatus === 'pending' && next.claimStatus === 'rejected') {
        setShowClaimModal(false);
      }
    }
    prevLocalParticipantRef.current = next;
  }, [localBingo.participant]);

  function openAdminView() {
    setViewMode('admin');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('admin', '1');
      window.history.replaceState({}, '', url.toString());
    }
  }

  function closeAdminView() {
    setViewMode('guest');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('admin');
      if (url.pathname === '/admin') {
        url.pathname = '/';
      }
      window.history.replaceState({}, '', url.toString());
    }
  }

  function handleJoinSuccess(newId: string) {
    setActiveGame('hub');
    persistParticipantId(newId);
    refreshHttpFallback();
  }

  async function handleToggleCell(index: number) {
    if (!effectiveParticipant || index === FREE_CELL_INDEX || effectiveGameState.status === 'closed') {
      return;
    }

    const prevParticipant = effectiveParticipant;
    const nextSet = new Set(effectiveParticipant.marked);
    const willMark = !nextSet.has(index);
    if (willMark) {
      nextSet.add(index);
    } else {
      nextSet.delete(index);
    }
    playTapSound(willMark);

    const nextMarked = normalizeMarked(Array.from(nextSet));
    const optimisticParticipant: Participant = {
      ...effectiveParticipant,
      marked: nextMarked,
      markedCount: countMarkedNonFree(nextMarked),
      claimStatus:
        effectiveParticipant.claimStatus === 'rejected'
          ? 'none'
          : effectiveParticipant.claimStatus,
    };

    if (isFirebaseConfigured) {
      setFirestoreParticipant(optimisticParticipant);
      try {
        await toggleParticipantCell(prevParticipant, index, effectiveGameState.status);
      } catch (err) {
        setFirestoreParticipant(prevParticipant);
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('permission') ||
          msg.includes('PERMISSION_DENIED') ||
          msg.includes('Missing or insufficient permissions')
        ) {
          setFirestoreNeedsRules(true);
          setToastError('Publique as regras atualizadas do arquivo firestore.rules no Console do Firebase.');
        } else {
          setToastError(msg || 'Sem conexão com o Firebase Firestore. Tente novamente.');
        }
      }
    } else {
      setLocalBingo((prev) => ({ ...prev, participant: optimisticParticipant }));
      try {
        const saved = await toggleBingoCellLocalApi(prevParticipant.id, index);
        setLocalBingo((prev) => ({ ...prev, participant: saved }));
      } catch (err) {
        setLocalBingo((prev) => ({ ...prev, participant: prevParticipant }));
        const msg = err instanceof Error ? err.message : '';
        setToastError(msg || 'Sem conexão com o servidor. Tente novamente.');
      }
    }
  }

  async function handleShoutBingo() {
    if (!effectiveParticipant) return;
    setToastError(null);
    try {
      if (isFirebaseConfigured) {
        const lines = await claimParticipantBingo(effectiveParticipant, effectiveGameState.status);
        setClaimWinningLines(lines);
        setShowClaimModal(true);
      } else {
        const res = await claimBingoLocalApi(effectiveParticipant.id);
        setLocalBingo((prev) => ({ ...prev, participant: res.participant }));
        setClaimWinningLines(res.winningLines);
        setShowClaimModal(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('permission') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('Missing or insufficient permissions')
      ) {
        setFirestoreNeedsRules(true);
        setToastError('Publique as regras atualizadas do arquivo firestore.rules no Console do Firebase.');
      } else {
        setToastError(msg || 'Erro ao enviar seu Bingo!');
      }
    }
  }

  function handleSwitchPlayer() {
    setFirestoreParticipant(null);
    setLocalBingo((prev) => ({ ...prev, participant: null }));
    persistParticipantId(null);
    setShowClaimModal(false);
    setActiveGame('hub');
  }

  const bootstrapping = isFirebaseConfigured
    ? firestoreBootstrapping
    : Boolean(participantId) && !initialSyncDone;

  if (bootstrapping) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-2xl font-extrabold text-[#D62828]">ALYNE GAMES</p>
          <p className="text-sm font-semibold text-[#6E474B]">Carregando sua sessão...</p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {isFirebaseConfigured && firestoreNeedsRules && (
        <FirestoreSetupBanner onRetry={() => window.location.reload()} />
      )}
      {viewMode === 'admin' ? (
        <OrganizerPanel
          gameState={effectiveGameState}
          localBingoParticipants={localBingo.adminParticipants}
          onLocalBingoGameStateUpdate={(nextGameState) =>
            setLocalBingo((prev) => ({ ...prev, gameState: nextGameState }))
          }
          adminQuizState={adminQuizState}
          onAdminQuizUpdate={setAdminQuizState}
          adminPhotosState={adminPhotosState}
          onAdminPhotosUpdate={setAdminPhotosState}
          adminCorreioState={adminCorreioState}
          onAdminCorreioUpdate={setAdminCorreioState}
          adminAlphabetState={adminAlphabetState}
          onAdminAlphabetUpdate={setAdminAlphabetState}
          adminGeneralRankingState={adminGeneralRankingState}
          onAdminGeneralRankingUpdate={setAdminGeneralRankingState}
          clockOffsetMs={clockOffsetMs}
          adminToken={adminToken}
          onAdminTokenChange={setAdminToken}
          onBackToGame={closeAdminView}
          onPermissionDenied={handlePermissionDenied}
        />
      ) : !effectiveParticipant ? (
        <JoinScreen
          gameState={effectiveGameState}
          generalRankingState={generalRankingState}
          onJoinSuccess={handleJoinSuccess}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onOpenWinners={() => {
            setShowWinnersModal(true);
          }}
        />
      ) : activeGame === 'hub' ? (
        <GamesHub
          participant={effectiveParticipant}
          bingoState={effectiveGameState}
          quizState={quizState}
          photosState={photosState}
          correioState={correioState}
          alphabetState={alphabetState}
          generalRankingState={generalRankingState}
          onSelectGame={setActiveGame}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onSwitchPlayer={handleSwitchPlayer}
        />
      ) : activeGame === 'bingo' ? (
        <GameView
          participant={effectiveParticipant}
          gameState={effectiveGameState}
          onToggleCell={handleToggleCell}
          onShoutBingo={handleShoutBingo}
          onReopenClaimScreen={() => {
            setClaimWinningLines(findWinningLines(effectiveParticipant.marked));
            setShowClaimModal(true);
          }}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onOpenWinners={() => {
            setShowWinnersModal(true);
          }}
          onSwitchPlayer={handleSwitchPlayer}
        />
      ) : activeGame === 'quiz' ? (
        <QuizView
          participant={effectiveParticipant}
          quizState={quizState}
          clockOffsetMs={clockOffsetMs}
          onQuizStateUpdate={setQuizState}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
        />
      ) : activeGame === 'photos' ? (
        <PhotoCompetitionView
          participant={effectiveParticipant}
          photosState={photosState}
          onPhotosStateUpdate={setPhotosState}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
        />
      ) : activeGame === 'alphabet' ? (
        <AlphabetView
          participant={effectiveParticipant}
          alphabetState={alphabetState}
          clockOffsetMs={clockOffsetMs}
          backendError={initialSyncDone ? backendError : null}
          onRetrySync={refreshHttpFallback}
          onAlphabetStateUpdate={setAlphabetState}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
        />
      ) : activeGame === 'ranking' ? (
        <GeneralRankingView
          participant={effectiveParticipant}
          generalRankingState={generalRankingState}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onOpenCelebration={() => setShowGeneralWinnerModal(true)}
        />
      ) : (
        <CorreioView
          participant={effectiveParticipant}
          correioState={correioState}
          onCorreioStateUpdate={setCorreioState}
          onBackToHub={() => setActiveGame('hub')}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
        />
      )}

      {showClaimModal && effectiveParticipant && activeGame === 'bingo' && (
        <PossibleChampionModal
          participant={effectiveParticipant}
          winningLines={claimWinningLines}
          onCloseToCard={() => setShowClaimModal(false)}
        />
      )}

      {showWinnersModal && (
        <WinnerCelebrationModal
          generalRankingState={generalRankingState}
          currentParticipantId={effectiveParticipant?.id}
          onOpenFullRanking={
            effectiveParticipant
              ? () => {
                  setShowWinnersModal(false);
                  setActiveGame('ranking');
                }
              : undefined
          }
          onClose={() => setShowWinnersModal(false)}
        />
      )}

      {showGeneralWinnerModal && (
        <GeneralWinnerCelebrationModal
          declaration={generalRankingState.winnerDeclaration}
          onClose={() => setShowGeneralWinnerModal(false)}
        />
      )}

      {showQrModal && <QrCodeModal onClose={() => setShowQrModal(false)} />}

      {toastError && (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[calc(100%-2rem)] bg-[#4A0D12] text-[#FDF5EA] px-4 py-3 rounded-xl shadow-lg flex items-center justify-between gap-3 text-sm font-semibold"
        >
          <span>{toastError}</span>
          <button
            type="button"
            onClick={() => setToastError(null)}
            className="underline text-xs shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      )}
    </ErrorBoundary>
  );
}
