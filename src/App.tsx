import { useCallback, useEffect, useRef, useState } from 'react';
import { testFirestoreConnection } from './firebase';
import {
  claimParticipantBingo,
  subscribeGameAndWinners,
  subscribeParticipant,
  toggleParticipantCell,
} from './services/bingoFirestore';
import {
  FREE_CELL_INDEX,
  countMarkedNonFree,
  findWinningLines,
  normalizeMarked,
  type Participant,
  type PublicGameState,
  type WinnerRecord,
  type WinningLine,
} from './shared/bingo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirestoreSetupBanner } from './components/FirestoreSetupBanner';
import { GameView } from './components/GameView';
import { JoinScreen } from './components/JoinScreen';
import { OrganizerPanel } from './components/OrganizerPanel';
import { PossibleChampionModal } from './components/PossibleChampionModal';
import { QrCodeModal } from './components/QrCodeModal';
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
};

function getInitialRouteState(): { participantId: string | null; isAdmin: boolean } {
  if (typeof window === 'undefined') {
    return { participantId: null, isAdmin: false };
  }
  const url = new URL(window.location.href);
  const isAdmin = url.pathname === '/admin' || url.searchParams.get('admin') === '1';
  const urlPid = url.searchParams.get('p');
  const storedPid = window.localStorage.getItem(PARTICIPANT_STORAGE_KEY);
  return {
    participantId: urlPid || storedPid || null,
    isAdmin,
  };
}

export default function App() {
  const initial = getInitialRouteState();

  const [participantId, setParticipantId] = useState<string | null>(initial.participantId);
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [gameState, setGameState] = useState<PublicGameState>(INITIAL_GAME_STATE);
  const [bootstrapping, setBootstrapping] = useState<boolean>(Boolean(initial.participantId));

  const [viewMode, setViewMode] = useState<'guest' | 'admin'>(
    initial.isAdmin ? 'admin' : 'guest',
  );
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [showQrModal, setShowQrModal] = useState(false);
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimWinningLines, setClaimWinningLines] = useState<WinningLine[]>([]);
  const [celebratingWinner, setCelebratingWinner] = useState<WinnerRecord | null>(null);
  const [showWinnersModal, setShowWinnersModal] = useState(false);
  const [toastError, setToastError] = useState<string | null>(null);
  const [firestoreNeedsRules, setFirestoreNeedsRules] = useState(false);

  const seenWinnerIdsRef = useRef<Set<string> | null>(null);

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
    testFirestoreConnection();
  }, []);

  useEffect(() => {
    const unsub = subscribeGameAndWinners(
      (nextState) => {
        setFirestoreNeedsRules(false);
        setGameState(nextState);
        if (seenWinnerIdsRef.current === null) {
          seenWinnerIdsRef.current = new Set(nextState.winners.map((w) => w.id));
        } else if (nextState.latestWinner && !seenWinnerIdsRef.current.has(nextState.latestWinner.id)) {
          seenWinnerIdsRef.current.add(nextState.latestWinner.id);
          setShowClaimModal(false);
          setCelebratingWinner(nextState.latestWinner);
          setShowWinnersModal(true);
        }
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
    if (!participantId) {
      setParticipant(null);
      setBootstrapping(false);
      return;
    }

    setBootstrapping(true);
    const unsub = subscribeParticipant(
      participantId,
      (nextParticipant) => {
        setParticipant((prev) => {
          if (prev && prev.roundNumber !== nextParticipant.roundNumber) {
            setShowClaimModal(false);
            setShowWinnersModal(false);
          }
          if (prev && prev.claimStatus === 'pending' && nextParticipant.claimStatus === 'rejected') {
            setShowClaimModal(false);
          }
          return nextParticipant;
        });
        setBootstrapping(false);
      },
      () => {
        persistParticipantId(null);
        setParticipant(null);
        setShowClaimModal(false);
        setBootstrapping(false);
      },
      (err) => {
        setBootstrapping(false);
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
    persistParticipantId(newId);
  }

  async function handleToggleCell(index: number) {
    if (!participant || index === FREE_CELL_INDEX || gameState.status === 'closed') return;

    const prevParticipant = participant;
    const nextSet = new Set(participant.marked);
    const willMark = !nextSet.has(index);
    if (willMark) {
      nextSet.add(index);
    } else {
      nextSet.delete(index);
    }
    playTapSound(willMark);

    const nextMarked = normalizeMarked(Array.from(nextSet));
    setParticipant({
      ...participant,
      marked: nextMarked,
      markedCount: countMarkedNonFree(nextMarked),
      claimStatus: participant.claimStatus === 'rejected' ? 'none' : participant.claimStatus,
    });

    try {
      await toggleParticipantCell(prevParticipant, index, gameState.status);
    } catch (err) {
      setParticipant(prevParticipant);
      const msg = err instanceof Error ? err.message : '';
      setToastError(msg || 'Sem conexão com o Firebase Firestore. Tente novamente.');
    }
  }

  async function handleShoutBingo() {
    if (!participant) return;
    setToastError(null);
    try {
      const lines = await claimParticipantBingo(participant, gameState.status);
      setClaimWinningLines(lines);
      setShowClaimModal(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setToastError(msg || 'Erro ao enviar seu Bingo para o Firestore!');
    }
  }

  function handleSwitchPlayer() {
    setParticipant(null);
    persistParticipantId(null);
    setShowClaimModal(false);
  }

  if (bootstrapping) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <p className="font-display text-2xl font-extrabold text-[#D62828]">BINGO DA ALYNE</p>
          <p className="text-sm font-semibold text-[#6E474B]">Carregando cartela...</p>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      {firestoreNeedsRules && (
        <FirestoreSetupBanner onRetry={() => window.location.reload()} />
      )}
      {viewMode === 'admin' ? (
        <OrganizerPanel
          gameState={gameState}
          adminToken={adminToken}
          onAdminTokenChange={setAdminToken}
          onBackToGame={closeAdminView}
        />
      ) : participant ? (
        <GameView
          participant={participant}
          gameState={gameState}
          onToggleCell={handleToggleCell}
          onShoutBingo={handleShoutBingo}
          onReopenClaimScreen={() => {
            setClaimWinningLines(findWinningLines(participant.marked));
            setShowClaimModal(true);
          }}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onOpenWinners={() => {
            setCelebratingWinner(gameState.latestWinner);
            setShowWinnersModal(true);
          }}
          onSwitchPlayer={handleSwitchPlayer}
        />
      ) : (
        <JoinScreen
          gameState={gameState}
          onJoinSuccess={handleJoinSuccess}
          onOpenAdmin={openAdminView}
          onOpenQr={() => setShowQrModal(true)}
          onOpenWinners={() => {
            setCelebratingWinner(gameState.latestWinner);
            setShowWinnersModal(true);
          }}
        />
      )}

      {showClaimModal && participant && (
        <PossibleChampionModal
          participant={participant}
          winningLines={claimWinningLines}
          onCloseToCard={() => setShowClaimModal(false)}
        />
      )}

      {showWinnersModal && (
        <WinnerCelebrationModal
          winner={celebratingWinner || gameState.latestWinner}
          winners={gameState.winners}
          onClose={() => setShowWinnersModal(false)}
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
