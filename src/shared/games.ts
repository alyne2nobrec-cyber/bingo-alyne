export type GameModuleId = 'hub' | 'bingo' | 'quiz' | 'photos' | 'correio';

export interface SharedParticipant {
  id: string;
  name: string;
  recoveryCode: string;
  createdAt: string;
}

/* ============================================================================
 * QUIZ — QUEM CONHECE A ALYNE DE VERDADE?
 * ============================================================================ */

export type QuizCompetitionStatus = 'open' | 'closed';
export type QuizTimerDuration = 0 | 10 | 15 | 20 | 30;

export interface QuizQuestion {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  isExample?: boolean;
  funFact?: string;
}

export interface PublicQuizQuestion {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  isExample?: boolean;
  funFact?: string;
  correctIndex?: 0 | 1 | 2 | 3;
}

export interface QuizSettings {
  status: QuizCompetitionStatus;
  timerSeconds: QuizTimerDuration;
  speedBonusEnabled: boolean;
  revealAnswersImmediately: boolean;
  showRanking: boolean;
}

export interface QuizAnswerSummary {
  questionId: string;
  selectedIndex: number;
  isCorrect: boolean | null;
  pointsEarned: number | null;
  answeredAtMs: number;
}

export interface QuizRankingEntry {
  rank: number;
  participantId: string;
  name: string;
  score: number;
  correctCount: number;
  answeredCount: number;
}

export interface QuizQuestionAdminStats {
  questionId: string;
  totalAnswers: number;
  correctCount: number;
  countsByOption: [number, number, number, number];
}

export interface QuizParticipantReviewItem {
  question: PublicQuizQuestion;
  answer: QuizAnswerSummary | null;
}

export interface PublicQuizState {
  status: QuizCompetitionStatus;
  settings: QuizSettings;
  totalQuestions: number;
  hasStarted: boolean;
  isCompleted: boolean;
  answeredCount: number;
  correctCount: number | null;
  myScore: number | null;
  myRank: number | null;
  currentQuestionIndex: number;
  currentQuestion: PublicQuizQuestion | null;
  currentQuestionAnswer: QuizAnswerSummary | null;
  questionStartedAt: number | null;
  questionEndsAt: number | null;
  serverNow: number;
  participantsStartedCount: number;
  participantsCompletedCount: number;
  ranking: QuizRankingEntry[] | null;
  reviewItems: QuizParticipantReviewItem[];
}

export interface AdminQuizState {
  status: QuizCompetitionStatus;
  settings: QuizSettings;
  totalQuestions: number;
  questions: QuizQuestion[];
  questionStats: Record<string, QuizQuestionAdminStats>;
  ranking: QuizRankingEntry[];
  participantsStartedCount: number;
  participantsCompletedCount: number;
  connectedCount: number;
}

export const INITIAL_QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: 'q-ex-01',
    prompt: '[Exemplo editável] Em qual universidade a Alyne se formou em Engenharia?',
    options: ['UFF', 'UFRJ', 'UERJ', 'PUC-Rio'],
    correctIndex: 0,
    isExample: true,
    funFact: 'Pergunta de exemplo sobre a trajetória acadêmica — edite no painel se quiser ajustar!',
  },
  {
    id: 'q-ex-02',
    prompt: '[Exemplo editável] Qual dessas atividades faz a Alyne falar com empolgação por 20 minutos seguidos?',
    options: ['Corrida e treinos para maratona', 'Colecionar selos', 'Pesca em alto mar', 'Xadrez competitivo'],
    correctIndex: 0,
    isExample: true,
    funFact: 'Exemplo sobre corrida — personalize como quiser no painel administrativo.',
  },
  {
    id: 'q-ex-03',
    prompt: '[Exemplo editável] O que quase sempre acompanha as mensagens da Alyne no WhatsApp?',
    options: [
      'Um áudio bem longo cheio de detalhes',
      'Apenas figurinha de bom dia',
      'Resposta com uma única palavra',
      'Link de planilha financeira',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-04',
    prompt: '[Exemplo editável] Qual tema costuma aparecer com frequência nas conversas mais sérias da Alyne?',
    options: [
      'Fé, Deus e propósito de vida',
      'Crítica de cinema francês',
      'Astros e horóscopo semanal',
      'Culinária molecular',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-05',
    prompt: '[Exemplo editável] Quando a Alyne abraça um novo projeto pessoal ou no trabalho, como ela age?',
    options: [
      'Entra de cabeça, organiza tudo e defende suas ideias',
      'Esquece no dia seguinte',
      'Deixa tudo para a última hora sem avisar',
      'Pede para outra pessoa decidir tudo',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-06',
    prompt: '[Exemplo editável] Qual é a marca registrada de um debate ou conversa animada com a Alyne?',
    options: [
      'Falar gesticulando com muita convicção',
      'Ficar em silêncio absoluto',
      'Concordar com tudo sem questionar',
      'Mudar de assunto a cada 5 segundos',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-07',
    prompt: '[Exemplo editável] O que estamos comemorando hoje além do aniversário da Alyne?',
    options: [
      'O Chá de Casa Nova da Alyne!',
      'A abertura de uma cafeteria',
      'O lançamento de um livro de receitas',
      'A formatura do ensino médio',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-08',
    prompt: '[Exemplo editável] Qual frase você tem MAIS chance de ouvir da Alyne durante uma semana corrida?',
    options: [
      '"Eu preciso descansar!" (enquanto planeja mais três coisas)',
      '"Não tenho nada na agenda esse mês"',
      '"Nunca mais vou trabalhar na vida"',
      '"Hoje acordei sem nenhuma opinião"',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-09',
    prompt: '[Exemplo editável] Quando a Alyne volta de uma viagem, o que ela mais gosta de compartilhar?',
    options: [
      'Os perrengues engraçados e as histórias do passeio',
      'Apenas a previsão do tempo',
      'O código do voo',
      'Nada, guarda segredo absoluto',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-10',
    prompt: '[Exemplo editável] Se você pedir uma indicação para a Alyne (restaurante, livro, lugar ou serviço), o que acontece?',
    options: [
      'Ela manda recomendação completa com review sincero',
      'Ela diz que não conhece nada',
      'Responde só depois de seis meses',
      'Indica um lugar que nunca foi',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-11',
    prompt: '[Exemplo editável] Qual é o papel da Alyne quando a turma tenta organizar um rolê ou evento?',
    options: [
      'Tenta organizar tudo para dar certo (mesmo no caos)',
      'Só aparece no final sem saber o endereço',
      'Cancela o grupo cinco minutos antes',
      'Finge que não leu as mensagens',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-12',
    prompt: '[Exemplo editável] Na igreja ou nos encontros com amigos, qual qualidade da Alyne mais se destaca?',
    options: [
      'Dedicação, acolhimento e presença marcante',
      'Timidez extrema para conversar',
      'Nunca lembrar o nome de ninguém',
      'Chegar sempre depois da sobremesa',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-13',
    prompt: '[Exemplo editável] Se um assunto aleatório surgir no grupo à noite, qual a reação típica da Alyne?',
    options: [
      'Entra na discussão com argumentos e memes prontos',
      'Silencia o celular por uma semana',
      'Responde só com um ponto final',
      'Sai do grupo imediatamente',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-14',
    prompt: '[Exemplo editável] Como a Alyne costuma reagir quando um amigo precisa de conselho?',
    options: [
      'Ouve com atenção e dá um conselho direto e sincero',
      'Muda de assunto rapidamente',
      'Cobra consulta por hora',
      'Responde com um enigma filosófico',
    ],
    correctIndex: 0,
    isExample: true,
  },
  {
    id: 'q-ex-15',
    prompt: '[Exemplo editável] Qual é o verdadeiro objetivo desta festa da Alyne?',
    options: [
      'Celebrar a vida, a casa nova, comer bem e competir com os amigos!',
      'Ficar olhando para a parede em silêncio',
      'Fazer prova surpresa de matemática',
      'Ir embora antes do parabéns',
    ],
    correctIndex: 0,
    isExample: true,
  },
];

/* ============================================================================
 * CLICK & AWARDS — COMPETIÇÃO DE FOTOS
 * ============================================================================ */

export type CompetitionStatus = 'open' | 'closed';

export interface PhotoCompetitionSettings {
  status: CompetitionStatus;
  uploadsOpen: boolean;
  votingOpen: boolean;
  maxPhotosPerParticipant: number;
  showAuthors: boolean;
  showRanking: boolean;
  allowVoteEdit: boolean;
}

export interface PhotoEntryPublic {
  id: string;
  participantId: string;
  authorName: string | null;
  cloudinaryPublicId?: string | null;
  imageUrl: string;
  caption: string;
  createdAt: string;
  totalScore: number | null;
  voteCount: number | null;
  myVote: number | null;
  isMine: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface PhotoRankingEntry {
  rank: number;
  participantId: string;
  participantName: string;
  photoCount: number;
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

export interface PhotoWinnerDeclaration {
  isTie: boolean;
  tieBreakerRule: 'none' | 'highest_single_photo' | 'highest_average' | 'manual';
  winners: Array<{
    participantId: string;
    participantName: string;
    totalScore: number;
    totalVotes: number;
    topPhotoUrl: string;
    topPhotoCaption: string;
    topPhotoScore: number;
  }>;
  declaredAt: string;
}

export interface PublicPhotosState {
  settings: PhotoCompetitionSettings;
  photos: PhotoEntryPublic[];
  myPhotoCount: number;
  totalPhotosCount: number;
  totalVotesCount: number;
  ranking: PhotoRankingEntry[] | null;
  winnerDeclaration: PhotoWinnerDeclaration | null;
}

export interface AdminPhotosState extends Omit<PublicPhotosState, 'ranking'> {
  ranking: PhotoRankingEntry[];
}

/* ============================================================================
 * CORREIO ELEGANTE DO CAOS — COMPETIÇÃO DE MENSAGENS
 * ============================================================================ */

export interface CorreioSettings {
  status: CompetitionStatus;
  submissionsOpen: boolean;
  votingOpen: boolean;
  showAuthors: boolean;
  showRanking: boolean;
  allowVoteEdit: boolean;
}

export interface CorreioMessagePublic {
  id: string;
  participantId: string;
  authorName: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete?: boolean;
  totalScore: number | null;
  voteCount: number | null;
  myVote: number | null;
  isMine: boolean;
}

export interface CorreioRankingEntry {
  rank: number;
  messageId: string;
  participantId: string;
  authorName: string | null;
  content: string;
  totalScore: number;
  voteCount: number;
}

export interface CorreioWinnerDeclaration {
  isTie: boolean;
  tieBreakerRule: 'none' | 'most_votes' | 'manual';
  winners: Array<{
    messageId: string;
    participantId: string;
    authorName: string;
    content: string;
    totalScore: number;
    voteCount: number;
  }>;
  declaredAt: string;
}

export interface PublicCorreioState {
  settings: CorreioSettings;
  messages: CorreioMessagePublic[];
  myMessage: CorreioMessagePublic | null;
  totalMessagesCount: number;
  totalVotesCount: number;
  ranking: CorreioRankingEntry[] | null;
  winnerDeclaration: CorreioWinnerDeclaration | null;
}

export interface AdminCorreioState extends Omit<PublicCorreioState, 'ranking'> {
  ranking: CorreioRankingEntry[];
  editAuthorizedParticipantIds: string[];
  participantsCount: number;
}
