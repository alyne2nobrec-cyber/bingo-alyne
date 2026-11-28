import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { db } from '../firebase';
function requireDb(): Firestore {
  if (!db) {
    throw new Error(
      'Firebase Firestore não configurado. Defina as variáveis VITE_FIREBASE_* no ambiente.',
    );
  }
  return db;
}
import {
  FREE_CELL_INDEX,
  FREE_CELL_TEXT,
  GRID_SIZE,
  LEGACY_5X5_TO_3X3_INDICES,
  TOTAL_CELLS,
  countMarkedNonFree,
  findWinningLines,
  generateUniqueCard,
  normalizeDrawnPhrases,
  normalizeMarked,
  projectCardTo3x3,
  type ClaimStatus,
  type GameStatus,
  type Participant,
  type PublicGameState,
  type RecoveryCandidate,
  type WinnerRecord,
  type WinningLine,
} from '../shared/bingo';

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;

export type OperationType = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    operationType,
    path,
  };
  if (message.includes('Missing or insufficient permissions') || message.includes('permission-denied')) {
    console.warn('Firestore permission check:', JSON.stringify(errInfo));
  } else {
    console.error('Firestore Error:', JSON.stringify(errInfo));
  }
  throw new Error(JSON.stringify(errInfo));
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return new Date().toISOString();
}

function normalizeGuestName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function mapParticipantDoc(data: DocumentData): Participant {
  const rawCard = Array.isArray(data.card) ? (data.card as string[]) : [];
  const rawMarked = Array.isArray(data.marked) ? (data.marked as number[]) : [FREE_CELL_INDEX];
  const projected = projectCardTo3x3(rawCard, rawMarked);
  const rawWinningLine = data.winningLine ? (data.winningLine as WinningLine) : null;
  const winningLine =
    rawWinningLine && Array.isArray(rawWinningLine.indices) && rawWinningLine.indices.length === GRID_SIZE
      ? rawWinningLine
      : null;

  return {
    id: String(data.id),
    roundNumber: Number(data.roundNumber || 1),
    name: String(data.name || ''),
    recoveryCode: String(data.recoveryCode || ''),
    card: projected.card,
    marked: projected.marked,
    markedCount: countMarkedNonFree(projected.marked),
    claimStatus: projected.isLegacy25 && data.claimStatus === 'pending' ? 'none' : ((data.claimStatus as ClaimStatus) || 'none'),
    winningLine,
    claimAt: data.claimAt ? timestampToIso(data.claimAt) : null,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapWinnerDoc(data: DocumentData): WinnerRecord {
  return {
    id: String(data.id),
    roundNumber: Number(data.roundNumber || 1),
    participantId: String(data.participantId || ''),
    participantName: String(data.participantName || ''),
    winningLineLabel: String(data.winningLineLabel || ''),
    winningLineIndices: Array.isArray(data.winningLineIndices)
      ? (data.winningLineIndices as number[])
      : [],
    card: Array.isArray(data.card) ? (data.card as string[]) : [],
    marked: Array.isArray(data.marked) ? (data.marked as number[]) : [],
    validatedAt: timestampToIso(data.validatedAt),
  };
}

export async function ensureGameDoc(): Promise<{
  roundNumber: number;
  status: GameStatus;
  drawnPhrases: string[];
}> {
  const firestore = requireDb();
  const gameRef = doc(firestore, 'game', 'current');
  try {
    const snap = await getDoc(gameRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        roundNumber: Number(data.roundNumber || 1),
        status: (data.status as GameStatus) || 'active',
        drawnPhrases: normalizeDrawnPhrases(data.drawnPhrases),
      };
    }
    try {
      await setDoc(gameRef, {
        roundNumber: 1,
        status: 'active',
        drawnPhrases: [],
        updatedAt: serverTimestamp(),
      });
    } catch {
      await setDoc(gameRef, {
        roundNumber: 1,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
    return { roundNumber: 1, status: 'active', drawnPhrases: [] };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'game/current');
  }
}

export function subscribeGameAndWinners(
  onUpdate: (state: PublicGameState) => void,
  onError: (err: Error) => void,
): () => void {
  if (!db) {
    onError(new Error('Firebase Firestore não configurado. Defina as variáveis VITE_FIREBASE_* no ambiente.'));
    return () => {};
  }
  const firestore = db;
  let roundNumber = 1;
  let status: GameStatus = 'active';
  let drawnPhrases: string[] = [];
  let winners: WinnerRecord[] = [];
  let participantCount = 0;
  let pendingClaimsCount = 0;
  let unsubParticipants: (() => void) | null = null;

  const emit = () => {
    onUpdate({
      roundNumber,
      status,
      participantCount,
      pendingClaimsCount,
      winners,
      latestWinner: winners.length > 0 ? winners[0] : null,
      drawnPhrases,
    });
  };

  const subscribeRoundCounts = (round: number) => {
    if (unsubParticipants) {
      unsubParticipants();
    }
    const q = query(collection(firestore, 'participants'), where('roundNumber', '==', round));
    unsubParticipants = onSnapshot(
      q,
      (snap) => {
        participantCount = snap.size;
        let pending = 0;
        snap.forEach((d) => {
          if (d.data().claimStatus === 'pending') pending += 1;
        });
        pendingClaimsCount = pending;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'participants');
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      },
    );
  };

  const unsubGame = onSnapshot(
    doc(firestore, 'game', 'current'),
    (snap) => {
      if (!snap.exists()) {
        ensureGameDoc().catch((err) => onError(err instanceof Error ? err : new Error(String(err))));
        return;
      }
      const data = snap.data();
      const nextRound = Number(data.roundNumber || 1);
      const roundChanged = nextRound !== roundNumber || !unsubParticipants;
      roundNumber = nextRound;
      status = (data.status as GameStatus) || 'active';
      drawnPhrases = normalizeDrawnPhrases(data.drawnPhrases);
      if (roundChanged) {
        subscribeRoundCounts(roundNumber);
      }
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, 'game/current');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const winnersQuery = query(collection(firestore, 'winners'), orderBy('validatedAt', 'desc'));
  const unsubWinners = onSnapshot(
    winnersQuery,
    (snap) => {
      winners = snap.docs.map((d) => mapWinnerDoc(d.data()));
      emit();
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'winners');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  return () => {
    unsubGame();
    unsubWinners();
    if (unsubParticipants) unsubParticipants();
  };
}

export function subscribeParticipant(
  participantId: string,
  onData: (participant: Participant) => void,
  onMissing: () => void,
  onError: (err: Error) => void,
): () => void {
  if (!db) {
    onError(new Error('Firebase Firestore não configurado. Defina as variáveis VITE_FIREBASE_* no ambiente.'));
    return () => {};
  }
  const path = `participants/${participantId}`;
  return onSnapshot(
    doc(db, 'participants', participantId),
    (snap) => {
      if (!snap.exists()) {
        onMissing();
        return;
      }
      onData(mapParticipantDoc(snap.data()));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeAdminParticipants(
  roundNumber: number,
  onData: (participants: Participant[]) => void,
  onError: (err: Error) => void,
): () => void {
  if (!db) {
    onError(new Error('Firebase Firestore não configurado. Defina as variáveis VITE_FIREBASE_* no ambiente.'));
    return () => {};
  }
  const q = query(collection(db, 'participants'), where('roundNumber', '==', roundNumber));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapParticipantDoc(d.data()));
      const priority: Record<ClaimStatus, number> = {
        pending: 0,
        validated: 1,
        none: 2,
        rejected: 3,
      };
      list.sort((a, b) => {
        const diff = priority[a.claimStatus] - priority[b.claimStatus];
        if (diff !== 0) return diff;
        if (a.claimAt && b.claimAt) return b.claimAt.localeCompare(a.claimAt);
        return b.createdAt.localeCompare(a.createdAt);
      });
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'participants');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function joinParticipant(
  rawName: string,
  forceNew = false,
): Promise<{
  needsRecoveryConfirmation?: boolean;
  matches?: RecoveryCandidate[];
  participant?: Participant;
}> {
  const cleanName = rawName.trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 40) {
    throw new Error('Digite seu nome com pelo menos 2 letras (máximo 40 caracteres).');
  }

  const firestore = requireDb();
  const game = await ensureGameDoc();
  const normalized = normalizeGuestName(cleanName);

  try {
    const roundSnap = await getDocs(
      query(collection(firestore, 'participants'), where('roundNumber', '==', game.roundNumber)),
    );

    const existingSignatures = new Set<string>();
    const existingCodes = new Set<string>();
    const matches: RecoveryCandidate[] = [];

    roundSnap.forEach((docSnap) => {
      const data = docSnap.data();
      if (typeof data.cardSignature === 'string') {
        existingSignatures.add(data.cardSignature);
      }
      if (typeof data.recoveryCode === 'string') {
        existingCodes.add(data.recoveryCode);
      }
      if (!forceNew && data.nameNormalized === normalized) {
        const mapped = mapParticipantDoc(data);
        matches.push({
          id: mapped.id,
          name: mapped.name,
          recoveryCode: mapped.recoveryCode,
          markedCount: mapped.markedCount,
          createdAt: mapped.createdAt,
        });
      }
    });

    if (!forceNew && matches.length > 0) {
      matches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { needsRecoveryConfirmation: true, matches };
    }

    let recoveryCode = '';
    for (let i = 0; i < 50; i += 1) {
      const code = `ALY-${Math.floor(100 + Math.random() * 900)}`;
      if (!existingCodes.has(code)) {
        recoveryCode = code;
        break;
      }
    }
    if (!recoveryCode) {
      recoveryCode = `ALY-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    }

    const { cells, signature } = generateUniqueCard(existingSignatures);
    const id = createId();

    const payload = {
      id,
      roundNumber: game.roundNumber,
      name: cleanName,
      nameNormalized: normalized,
      recoveryCode,
      card: cells,
      cardSignature: signature,
      marked: [FREE_CELL_INDEX],
      claimStatus: 'none' as ClaimStatus,
      winningLine: null,
      claimAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(firestore, 'participants', id), payload);
    const createdSnap = await getDoc(doc(firestore, 'participants', id));
    if (!createdSnap.exists()) {
      throw new Error('Não foi possível confirmar a criação da cartela.');
    }
    return { participant: mapParticipantDoc(createdSnap.data()) };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('{')) throw error;
    handleFirestoreError(error, OperationType.WRITE, 'participants');
  }
}

export async function lookupParticipantByCode(code: string): Promise<Participant> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) {
    throw new Error('Informe o código da cartela.');
  }
  const firestore = requireDb();
  const game = await ensureGameDoc();

  try {
    const q = query(
      collection(firestore, 'participants'),
      where('roundNumber', '==', game.roundNumber),
      where('recoveryCode', '==', cleanCode),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      throw new Error('Nenhuma cartela encontrada com esse código nesta rodada.');
    }
    return mapParticipantDoc(snap.docs[0].data());
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.LIST, 'participants');
  }
}

export async function toggleParticipantCell(
  participant: Participant,
  index: number,
  gameStatus: GameStatus,
): Promise<void> {
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_CELLS || index === FREE_CELL_INDEX) {
    return;
  }
  if (gameStatus === 'closed') {
    throw new Error('Esta rodada do bingo já foi encerrada pela organização.');
  }

  const firestore = requireDb();
  const docRef = doc(firestore, 'participants', participant.id);
  const path = `participants/${participant.id}`;

  const nextSet = new Set(participant.marked);
  if (nextSet.has(index)) {
    nextSet.delete(index);
  } else {
    nextSet.add(index);
  }
  const updatedMarked = normalizeMarked(Array.from(nextSet));
  const winningLines = findWinningLines(updatedMarked);

  let nextClaimStatus: ClaimStatus = participant.claimStatus;
  let nextWinningLine: WinningLine | null = participant.winningLine;
  let clearClaimAt = false;

  if (participant.claimStatus === 'rejected') {
    nextClaimStatus = 'none';
    nextWinningLine = null;
    clearClaimAt = true;
  } else if (participant.claimStatus === 'pending' && winningLines.length === 0) {
    nextClaimStatus = 'none';
    nextWinningLine = null;
    clearClaimAt = true;
  }

  try {
    const existingSnap = await getDoc(docRef);
    const existingCard = existingSnap.exists() ? existingSnap.data().card : null;
    const isLegacy25Doc = Array.isArray(existingCard) && existingCard.length === 25;

    const updatePayload: Record<string, unknown> = {
      marked: updatedMarked,
      claimStatus: nextClaimStatus,
      winningLine: nextWinningLine,
      updatedAt: serverTimestamp(),
    };
    if (clearClaimAt) {
      updatePayload.claimAt = null;
    }

    if (isLegacy25Doc) {
      const card3x3 =
        participant.card.length === TOTAL_CELLS
          ? participant.card
          : projectCardTo3x3(existingCard as string[], []).card;
      const sig3x3 = card3x3.filter((c) => c !== FREE_CELL_TEXT).join('|');
      try {
        await updateDoc(docRef, {
          ...updatePayload,
          card: card3x3,
          cardSignature: sig3x3,
        });
      } catch (upgradeErr) {
        const msg = upgradeErr instanceof Error ? upgradeErr.message : String(upgradeErr);
        if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
          // Live manual rules still expect 25-item card: map 3x3 indices to inner 5x5 indices
          const legacyMarked = Array.from(
            new Set(updatedMarked.map((idx3) => LEGACY_5X5_TO_3X3_INDICES[idx3] ?? 12)),
          ).sort((a, b) => a - b);
          const legacyPayload: Record<string, unknown> = {
            marked: legacyMarked,
            claimStatus: nextClaimStatus,
            winningLine: null,
            updatedAt: serverTimestamp(),
          };
          if (clearClaimAt) {
            legacyPayload.claimAt = null;
          }
          await updateDoc(docRef, legacyPayload);
          return;
        }
        throw upgradeErr;
      }
      return;
    }

    await updateDoc(docRef, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimParticipantBingo(
  participant: Participant,
  gameStatus: GameStatus,
): Promise<WinningLine[]> {
  if (gameStatus === 'closed') {
    throw new Error('Esta rodada do bingo já foi encerrada.');
  }
  const winningLines = findWinningLines(participant.marked);
  if (winningLines.length === 0) {
    throw new Error('Complete uma linha, coluna ou diagonal antes de gritar Bingo!');
  }

  const firestore = requireDb();
  const chosenLine = winningLines[0];
  const path = `participants/${participant.id}`;
  try {
    await updateDoc(doc(firestore, 'participants', participant.id), {
      claimStatus: 'pending',
      winningLine: chosenLine,
      claimAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return winningLines;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function validateWinnerInFirestore(participant: Participant): Promise<void> {
  const winningLines = findWinningLines(participant.marked);
  const chosenLine = participant.winningLine || winningLines[0];
  if (!chosenLine) {
    throw new Error('Esta cartela ainda não possui uma linha, coluna ou diagonal completa.');
  }

  const firestore = requireDb();
  const winnerId = createId();
  const batch = writeBatch(firestore);

  batch.update(doc(firestore, 'participants', participant.id), {
    claimStatus: 'validated',
    winningLine: chosenLine,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(firestore, 'winners', winnerId), {
    id: winnerId,
    roundNumber: participant.roundNumber,
    participantId: participant.id,
    participantName: participant.name,
    winningLineLabel: chosenLine.label,
    winningLineIndices: chosenLine.indices,
    card: participant.card,
    marked: participant.marked,
    validatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `winners/${winnerId}`);
  }
}

export async function rejectClaimInFirestore(participantId: string): Promise<void> {
  const firestore = requireDb();
  const path = `participants/${participantId}`;
  try {
    await updateDoc(doc(firestore, 'participants', participantId), {
      claimStatus: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setGameStatusInFirestore(status: GameStatus): Promise<void> {
  const firestore = requireDb();
  try {
    await updateDoc(doc(firestore, 'game', 'current'), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'game/current');
  }
}

export async function syncDrawnPhrasesToFirestore(drawnPhrases: string[]): Promise<boolean> {
  if (!db) return false;
  try {
    await updateDoc(doc(db, 'game', 'current'), {
      drawnPhrases: normalizeDrawnPhrases(drawnPhrases),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    // Graceful fallback when live manual Firestore rules do not yet include drawnPhrases
    return false;
  }
}

export async function startNewRoundInFirestore(currentRound: number): Promise<void> {
  const firestore = requireDb();
  const nextRound = currentRound + 1;
  try {
    const snap = await getDocs(
      query(collection(firestore, 'participants'), where('roundNumber', '==', currentRound)),
    );

    const signatures = new Set<string>();
    const docs = snap.docs;

    for (let i = 0; i < docs.length; i += 400) {
      const chunk = docs.slice(i, i + 400);
      const batch = writeBatch(firestore);
      for (const docSnap of chunk) {
        const { cells, signature } = generateUniqueCard(signatures);
        signatures.add(signature);
        batch.update(docSnap.ref, {
          roundNumber: nextRound,
          card: cells,
          cardSignature: signature,
          marked: [FREE_CELL_INDEX],
          claimStatus: 'none',
          winningLine: null,
          claimAt: null,
          updatedAt: serverTimestamp(),
        });
      }
      if (i + 400 >= docs.length) {
        batch.set(doc(firestore, 'game', 'current'), {
          roundNumber: nextRound,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    if (docs.length === 0) {
      await setDoc(doc(firestore, 'game', 'current'), {
        roundNumber: nextRound,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }

    await syncDrawnPhrasesToFirestore([]);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'game/current');
  }
}

export async function resetAllGameInFirestore(): Promise<void> {
  const firestore = requireDb();
  try {
    const [pSnap, wSnap] = await Promise.all([
      getDocs(collection(firestore, 'participants')),
      getDocs(collection(firestore, 'winners')),
    ]);

    const allRefs = [...pSnap.docs.map((d) => d.ref), ...wSnap.docs.map((d) => d.ref)];
    for (let i = 0; i < allRefs.length; i += 400) {
      const batch = writeBatch(firestore);
      for (const ref of allRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await setDoc(doc(firestore, 'game', 'current'), {
      roundNumber: 1,
      status: 'active',
      updatedAt: serverTimestamp(),
    });

    await syncDrawnPhrasesToFirestore([]);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'game/current');
  }
}
