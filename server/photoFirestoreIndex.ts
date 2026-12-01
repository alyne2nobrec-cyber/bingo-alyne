import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore/lite';
import { serverDb } from './firebaseClient.ts';

export interface IndexedPhotoDoc {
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

function normalizeOwnerName(name: string): string {
  const trimmed = name.trim().slice(0, 40);
  return trimmed.length >= 2 ? trimmed : 'Convidado';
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

export async function createPhotoIndexInFirestore(input: {
  id: string;
  cloudinaryPublicId: string;
  imageUrl: string;
  participantId: string;
  ownerName: string;
  caption: string;
}): Promise<boolean> {
  if (!serverDb) return false;
  try {
    await setDoc(doc(serverDb, 'photos', input.id), {
      id: input.id,
      cloudinaryPublicId: input.cloudinaryPublicId.slice(0, 256),
      imageUrl: input.imageUrl.slice(0, 1000),
      participantId: input.participantId,
      ownerName: normalizeOwnerName(input.ownerName),
      caption: input.caption.trim().slice(0, 140),
      totalScore: 0,
      voteCount: 0,
      votes: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    console.warn('Firestore photo index create fell back to local store:', err);
    return false;
  }
}

export async function updatePhotoScoreInFirestore(
  photoId: string,
  votes: Record<string, number>,
): Promise<boolean> {
  if (!serverDb) return false;
  try {
    const cleanVotes: Record<string, number> = {};
    let totalScore = 0;
    let voteCount = 0;
    for (const [voterId, score] of Object.entries(votes)) {
      if (Number.isInteger(score) && score >= 1 && score <= 10) {
        cleanVotes[voterId] = score;
        totalScore += score;
        voteCount += 1;
      }
    }

    await updateDoc(doc(serverDb, 'photos', photoId), {
      totalScore,
      voteCount,
      votes: cleanVotes,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    console.warn('Firestore photo score update fell back to local store:', err);
    return false;
  }
}

export async function updatePhotoMetadataInFirestore(
  photoId: string,
  input: {
    cloudinaryPublicId: string;
    imageUrl: string;
    caption: string;
  },
): Promise<boolean> {
  if (!serverDb) return false;
  try {
    await updateDoc(doc(serverDb, 'photos', photoId), {
      cloudinaryPublicId: input.cloudinaryPublicId.slice(0, 256),
      imageUrl: input.imageUrl.slice(0, 1000),
      caption: input.caption.trim().slice(0, 140),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    console.warn('Firestore photo metadata update fell back to local store:', err);
    return false;
  }
}

export async function deletePhotoIndexInFirestore(photoId: string): Promise<boolean> {
  if (!serverDb) return false;
  try {
    await deleteDoc(doc(serverDb, 'photos', photoId));
    return true;
  } catch (err) {
    console.warn('Firestore photo index delete fell back to local store:', err);
    return false;
  }
}

export async function fetchAllPhotoIndexesFromFirestore(): Promise<IndexedPhotoDoc[]> {
  if (!serverDb) return [];
  try {
    const snap = await getDocs(collection(serverDb, 'photos'));
    const list: IndexedPhotoDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      if (
        typeof data.id === 'string' &&
        typeof data.imageUrl === 'string' &&
        typeof data.participantId === 'string'
      ) {
        const rawVotes =
          data.votes && typeof data.votes === 'object' ? (data.votes as Record<string, unknown>) : {};
        const votes: Record<string, number> = {};
        for (const [voterId, val] of Object.entries(rawVotes)) {
          const num = Number(val);
          if (Number.isInteger(num) && num >= 1 && num <= 10) {
            votes[voterId] = num;
          }
        }
        const values = Object.values(votes);
        list.push({
          id: data.id,
          cloudinaryPublicId:
            typeof data.cloudinaryPublicId === 'string' ? data.cloudinaryPublicId : `local:${data.id}`,
          imageUrl: data.imageUrl,
          participantId: data.participantId,
          ownerName:
            typeof data.ownerName === 'string' && data.ownerName.trim().length >= 2
              ? data.ownerName.trim()
              : 'Convidado',
          caption: typeof data.caption === 'string' ? data.caption : '',
          totalScore: values.reduce((a, b) => a + b, 0),
          voteCount: values.length,
          votes,
          createdAt: timestampToIso(data.createdAt),
        });
      }
    });
    return list;
  } catch (err) {
    console.warn('Could not hydrate photos from Firestore:', err);
    return [];
  }
}
