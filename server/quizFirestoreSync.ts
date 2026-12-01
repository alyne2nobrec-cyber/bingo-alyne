import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore/lite';
import type { QuizQuestion, QuizSettings, QuizTimerDuration } from '../src/shared/games.ts';
import { serverDb } from './firebaseClient.ts';

const VALID_TIMERS: QuizTimerDuration[] = [0, 10, 15, 20, 30];

let syncQueue: Promise<void> = Promise.resolve();

function sanitizeQuizSettings(raw: Partial<QuizSettings> | undefined): QuizSettings {
  const timer = Number(raw?.timerSeconds);
  return {
    status: raw?.status === 'closed' ? 'closed' : 'open',
    timerSeconds: (VALID_TIMERS.includes(timer as QuizTimerDuration)
      ? timer
      : 0) as QuizTimerDuration,
    speedBonusEnabled: Boolean(raw?.speedBonusEnabled),
    revealAnswersImmediately:
      typeof raw?.revealAnswersImmediately === 'boolean' ? raw.revealAnswersImmediately : true,
    showRanking: typeof raw?.showRanking === 'boolean' ? raw.showRanking : true,
  };
}

function sanitizeQuestionsList(questions: QuizQuestion[]): Record<string, unknown>[] {
  return questions.slice(0, 100).map((q) => {
    const item: Record<string, unknown> = {
      id: q.id,
      prompt: q.prompt.trim().slice(0, 260),
      options: q.options.map((o) => String(o || '').trim().slice(0, 160)),
      correctIndex: Math.trunc(q.correctIndex),
      isExample: Boolean(q.isExample),
    };
    if (q.funFact && q.funFact.trim().length > 0) {
      item.funFact = q.funFact.trim().slice(0, 200);
    }
    return item;
  });
}

function buildQuestionDocPayload(q: QuizQuestion, order: number): Record<string, unknown> {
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

function mapRawQuestion(raw: DocumentData): QuizQuestion | null {
  const id = String(raw.id || '').trim();
  const prompt = String(raw.prompt || '').trim();
  const options = Array.isArray(raw.options) && raw.options.length === 4
    ? (raw.options.map((o: unknown) => String(o || '').trim()) as [string, string, string, string])
    : null;
  const correctIdx = Number(raw.correctIndex);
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
  const funFact = typeof raw.funFact === 'string' && raw.funFact.trim() ? raw.funFact.trim() : undefined;
  return {
    id,
    prompt,
    options,
    correctIndex: correctIdx as 0 | 1 | 2 | 3,
    isExample: Boolean(raw.isExample),
    ...(funFact ? { funFact } : {}),
  };
}

export async function syncQuizStateToFirestore(
  settings: QuizSettings,
  questions: QuizQuestion[],
): Promise<boolean> {
  if (!serverDb) return false;
  const db = serverDb;

  const cleanSettings = sanitizeQuizSettings(settings);
  const cleanQuestions = questions.slice(0, 100);

  const task = syncQueue.then(async () => {
    try {
      await setDoc(doc(db, 'games', 'quiz'), {
        settings: cleanSettings,
        questions: sanitizeQuestionsList(cleanQuestions),
        updatedAt: serverTimestamp(),
      });

      const existingSnap = await getDocs(collection(db, 'quiz_questions'));
      const keepIds = new Set(cleanQuestions.map((q) => q.id));
      const batch = writeBatch(db);
      cleanQuestions.forEach((q, idx) => {
        batch.set(doc(db, 'quiz_questions', q.id), buildQuestionDocPayload(q, idx));
      });
      existingSnap.forEach((docSnap) => {
        if (!keepIds.has(docSnap.id)) {
          batch.delete(docSnap.ref);
        }
      });
      await batch.commit();
    } catch (err) {
      console.warn('Firestore quiz sync fell back to local store:', err);
    }
  });

  syncQueue = task.catch(() => {});
  await task;
  return true;
}

export async function fetchQuizStateFromFirestore(): Promise<{
  settings: QuizSettings;
  questions: QuizQuestion[];
  hasRemoteQuizDoc: boolean;
  hasRemoteQuestionsCollection: boolean;
} | null> {
  if (!serverDb) return null;
  try {
    const [quizSnap, questionsSnap] = await Promise.all([
      getDoc(doc(serverDb, 'games', 'quiz')),
      getDocs(collection(serverDb, 'quiz_questions')),
    ]);

    const orderedCollectionQuestions = questionsSnap.docs
      .map((d) => {
        const data = d.data();
        const mapped = mapRawQuestion(data);
        if (!mapped) return null;
        const order = typeof data.order === 'number' && Number.isInteger(data.order) ? data.order : 9999;
        return { order, question: mapped };
      })
      .filter((item): item is { order: number; question: QuizQuestion } => item !== null)
      .sort((a, b) => a.order - b.order)
      .map((item) => item.question);

    if (!quizSnap.exists() && orderedCollectionQuestions.length === 0) {
      return null;
    }

    const docData = quizSnap.exists() ? quizSnap.data() : undefined;
    const settings = sanitizeQuizSettings(docData?.settings as Partial<QuizSettings> | undefined);
    const docQuestions = Array.isArray(docData?.questions)
      ? docData.questions
          .map((q: DocumentData) => mapRawQuestion(q))
          .filter((q: QuizQuestion | null): q is QuizQuestion => q !== null)
      : [];

    const questions =
      docQuestions.length > 0 ? docQuestions : orderedCollectionQuestions;

    if (questions.length === 0) {
      return null;
    }

    return {
      settings,
      questions,
      hasRemoteQuizDoc: quizSnap.exists(),
      hasRemoteQuestionsCollection: orderedCollectionQuestions.length > 0,
    };
  } catch (err) {
    console.warn('Could not hydrate Quiz from Firestore:', err);
    return null;
  }
}
