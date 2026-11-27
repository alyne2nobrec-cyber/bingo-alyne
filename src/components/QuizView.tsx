import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Play,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { nextQuizQuestionApi, startQuizApi, submitQuizAnswerApi } from '../services/gamesApi';
import type { Participant } from '../shared/bingo';
import type { PublicQuizState } from '../shared/games';
import { playBingoFanfare, playQuizResultSound, playQuizTickSound, playTapSound } from '../utils/sound';
import { RetroBrandMark } from './RetroBrandMark';

interface QuizViewProps {
  participant: Participant;
  quizState: PublicQuizState;
  clockOffsetMs: number;
  onQuizStateUpdate: (next: PublicQuizState) => void;
  onBackToHub: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

const CORRECT_FUNNY_MESSAGES = [
  'Mandou bem! Amizade de milhões aprovada com louvor!',
  'Acertou em cheio! Você claramente presta atenção nos áudios longos!',
  'Ponto garantido! A Alyne ficaria orgulhosa dessa dedicação.',
  'Gabaritou! Já pode pedir um pedaço extra de bolo.',
];

const WRONG_FUNNY_MESSAGES = [
  'Eita... vai ter que pagar um café para a Alyne depois dessa!',
  'Passou longe, hein? Ainda bem que a festa tem comida boa!',
  'Essa amizade precisa de uma atualização de software urgente!',
  'Quase! Mas só quase mesmo...',
];

export const QuizView: React.FC<QuizViewProps> = ({
  participant,
  quizState,
  clockOffsetMs,
  onQuizStateUpdate,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
}) => {
  const [subTab, setSubTab] = useState<'play' | 'ranking'>('play');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastSoundKeyRef = useRef<string>('');
  const lastTickSecondRef = useRef<number | null>(null);

  const hasTimer =
    quizState.status === 'open' &&
    quizState.questionEndsAt !== null &&
    quizState.questionStartedAt !== null &&
    quizState.currentQuestionAnswer === null;

  useEffect(() => {
    if (!hasTimer) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [hasTimer]);

  const timeMetrics = useMemo(() => {
    if (!hasTimer || quizState.questionEndsAt === null || quizState.questionStartedAt === null) {
      return { secondsLeft: 0, progressPct: 0, expired: false };
    }
    const serverNowEstimate = nowMs + clockOffsetMs;
    const remainingMs = Math.max(0, quizState.questionEndsAt - serverNowEstimate);
    const totalMs = Math.max(1000, quizState.questionEndsAt - quizState.questionStartedAt);
    return {
      secondsLeft: Math.ceil(remainingMs / 1000),
      progressPct: Math.min(100, Math.max(0, (remainingMs / totalMs) * 100)),
      expired: remainingMs <= 0,
    };
  }, [hasTimer, quizState.questionEndsAt, quizState.questionStartedAt, nowMs, clockOffsetMs]);

  useEffect(() => {
    if (hasTimer) {
      if (timeMetrics.secondsLeft > 0 && timeMetrics.secondsLeft <= 5) {
        if (lastTickSecondRef.current !== timeMetrics.secondsLeft) {
          lastTickSecondRef.current = timeMetrics.secondsLeft;
          playQuizTickSound();
        }
      }
    } else {
      lastTickSecondRef.current = null;
    }
  }, [hasTimer, timeMetrics.secondsLeft]);

  useEffect(() => {
    if (quizState.status === 'closed') {
      const key = 'quiz-closed';
      if (lastSoundKeyRef.current !== key) {
        lastSoundKeyRef.current = key;
        playBingoFanfare();
        try {
          confetti({
            particleCount: 140,
            spread: 90,
            origin: { y: 0.55 },
            colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
          });
        } catch {
          // Optional
        }
      }
    } else if (quizState.isCompleted && quizState.hasStarted) {
      const key = `quiz-completed-${quizState.answeredCount}`;
      if (lastSoundKeyRef.current !== key) {
        lastSoundKeyRef.current = key;
        playBingoFanfare();
        try {
          confetti({
            particleCount: 90,
            spread: 75,
            origin: { y: 0.6 },
            colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
          });
        } catch {
          // Optional
        }
      }
    }
  }, [quizState.status, quizState.isCompleted, quizState.hasStarted, quizState.answeredCount]);

  async function handleStartQuiz() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      playTapSound(true);
      const res = await startQuizApi(participant.id);
      onQuizStateUpdate(res.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar o Quiz.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAnswer(optionIndex: number) {
    if (
      busy ||
      !quizState.currentQuestion ||
      quizState.currentQuestionAnswer ||
      timeMetrics.expired
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await submitQuizAnswerApi(
        participant.id,
        quizState.currentQuestion.id,
        optionIndex,
      );
      onQuizStateUpdate(res.state);
      if (res.state.currentQuestionAnswer?.isCorrect !== null && res.state.currentQuestionAnswer?.isCorrect !== undefined) {
        playQuizResultSound(res.state.currentQuestionAnswer.isCorrect);
      } else {
        playTapSound(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar sua resposta.');
    } finally {
      setBusy(false);
    }
  }

  async function handleNextQuestion() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      playTapSound(true);
      const res = await nextQuizQuestionApi(participant.id);
      onQuizStateUpdate(res.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível avançar para a próxima pergunta.');
    } finally {
      setBusy(false);
    }
  }

  const qIndex = quizState.currentQuestionIndex;
  const funnyCorrect = CORRECT_FUNNY_MESSAGES[qIndex % CORRECT_FUNNY_MESSAGES.length];
  const funnyWrong = WRONG_FUNNY_MESSAGES[qIndex % WRONG_FUNNY_MESSAGES.length];
  const showRankingTab = quizState.ranking !== null;

  return (
    <div className="min-h-[100dvh] flex flex-col pb-[calc(3rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 border-b border-[#E4A59F]/70 bg-[#FDF5EA]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToHub}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#2B1215] hover:text-[#D62828] min-h-[44px] pr-2 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Jogos</span>
            </button>
            <div className="hidden sm:block">
              <RetroBrandMark compact />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
            <button
              type="button"
              onClick={onOpenQr}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#6E474B] hover:text-[#D62828] min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              <span className="hidden sm:inline">QR Code</span>
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#6E474B] hover:text-[#D62828] min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Organização</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-5">
        {/* Top Quiz Identity Bar */}
        <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 retro-shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
              Quiz da festa · {participant.name} ({participant.recoveryCode})
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#D62828] text-balance">
              Quem conhece a Alyne de verdade?
            </h1>
          </div>

          <div className="flex items-center gap-4 text-sm font-bold tabular-nums">
            <div className="text-right">
              <p className="text-[11px] font-semibold text-[#6E474B]">Sua pontuação</p>
              <p className="font-display text-xl text-[#2B1215]">
                {quizState.myScore !== null ? `${quizState.myScore} pts` : `${quizState.answeredCount}/${quizState.totalQuestions}`}
              </p>
            </div>
            {quizState.myRank !== null && (
              <div className="text-right pl-4 border-l border-[#E4A59F]">
                <p className="text-[11px] font-semibold text-[#6E474B]">Posição</p>
                <p className="font-display text-xl text-[#D62828]">{quizState.myRank}º</p>
              </div>
            )}
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        {showRankingTab && quizState.status === 'open' && (
          <div className="inline-flex gap-2 p-1.5 bg-[#F6E7D3] border-2 border-[#4A0D12] rounded-2xl self-start">
            <button
              type="button"
              onClick={() => setSubTab('play')}
              className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                subTab === 'play'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              {quizState.isCompleted ? 'Meu Resultado' : 'Responder Quiz'}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ranking')}
              className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                subTab === 'ranking'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              Ranking ({quizState.ranking?.length ?? 0})
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="px-4 py-3 rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] text-sm font-bold text-[#2B1215]">
            {error}
          </div>
        )}

        {/* VIEW: CLOSED / OFFICIAL PODIUM */}
        {quizState.status === 'closed' && (
          <motion.section
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-5"
          >
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center space-y-5">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm">
                <Trophy className="w-8 h-8" />
              </div>

              <div>
                <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#D62828]">
                  🏆 PÓDIO FINAL DO QUIZ!
                </h2>
                <p className="mt-1.5 text-sm sm:text-base font-semibold text-[#6E474B] italic">
                  “Agora sabemos exatamente quem lê os áudios e quem só manda figurinha.”
                </p>
              </div>

              {!quizState.ranking || quizState.ranking.length === 0 ? (
                <p className="text-sm text-[#6E474B]">Nenhuma resposta registrada nesta edição.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                  {[
                    {
                      idx: 0,
                      title: '1º lugar — Campeão do Quiz',
                      bg: 'bg-[#D62828] text-white border-[#4A0D12]',
                      sub: 'text-[#FFE3EA]',
                    },
                    {
                      idx: 1,
                      title: '2º lugar — Vice-campeão',
                      bg: 'bg-[#FF9EB5] text-[#2B1215] border-[#4A0D12]',
                      sub: 'text-[#4A0D12]',
                    },
                    {
                      idx: 2,
                      title: '3º lugar — Terceiro colocado',
                      bg: 'bg-[#FDF5EA] text-[#2B1215] border-[#4A0D12]',
                      sub: 'text-[#6E474B]',
                    },
                  ].map((slot) => {
                    const entry = quizState.ranking?.[slot.idx];
                    if (!entry) return null;
                    return (
                      <div
                        key={slot.idx}
                        className={`rounded-2xl border-2 p-4 retro-shadow-sm ${slot.bg}`}
                      >
                        <p className={`text-xs font-extrabold ${slot.sub}`}>{slot.title}</p>
                        <p className="mt-1 font-display text-xl font-extrabold break-words">
                          {entry.name}
                        </p>
                        <p className="mt-2 font-mono text-sm font-bold tabular-nums">
                          {entry.score} pts · {entry.correctCount} acertos
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {quizState.ranking && quizState.ranking.length > 0 && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 sm:p-6 retro-shadow-sm">
                <h3 className="font-display text-lg font-extrabold text-[#2B1215] flex items-center gap-2 mb-3">
                  <Award className="w-5 h-5 text-[#D62828]" />
                  <span>Ranking completo</span>
                </h3>
                <div className="divide-y divide-[#E4A59F]/60">
                  {quizState.ranking.map((entry) => (
                    <div
                      key={entry.participantId}
                      className={`py-3 flex items-center justify-between gap-3 text-sm ${
                        entry.participantId === participant.id ? 'font-extrabold text-[#D62828]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 font-mono font-bold tabular-nums text-[#6E474B]">
                          {entry.rank}º
                        </span>
                        <span className="font-bold text-[#2B1215] truncate">
                          {entry.name}
                          {entry.participantId === participant.id ? ' (Você)' : ''}
                        </span>
                      </div>
                      <span className="font-mono font-bold tabular-nums shrink-0 text-[#2B1215]">
                        {entry.score} pts · {entry.correctCount}/{quizState.totalQuestions} acertos
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {quizState.reviewItems.length > 0 && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 sm:p-6 retro-shadow-sm space-y-3">
                <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
                  Gabarito e suas respostas
                </h3>
                <div className="divide-y divide-[#E4A59F]/60">
                  {quizState.reviewItems.map((item, idx) => (
                    <div key={item.question.id} className="py-3.5 space-y-1.5">
                      <p className="font-bold text-sm text-[#2B1215]">
                        {idx + 1}. {item.question.prompt}
                      </p>
                      <p className="text-xs font-semibold text-[#6E474B]">
                        Correta:{' '}
                        <span className="text-[#D62828] font-bold">
                          {item.question.correctIndex !== undefined
                            ? `${OPTION_LETTERS[item.question.correctIndex]}. ${item.question.options[item.question.correctIndex]}`
                            : '—'}
                        </span>
                      </p>
                      <p className="text-xs font-semibold text-[#2B1215]">
                        Sua resposta:{' '}
                        {item.answer && item.answer.selectedIndex >= 0
                          ? `${OPTION_LETTERS[item.answer.selectedIndex]}. ${item.question.options[item.answer.selectedIndex]} (${item.answer.isCorrect ? `+${item.answer.pointsEarned} pts` : '0 pts'})`
                          : 'Não respondida (0 pts)'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.section>
        )}

        {/* VIEW: RANKING TAB WHILE QUIZ IS OPEN */}
        {quizState.status === 'open' && subTab === 'ranking' && quizState.ranking && (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
                <Trophy className="w-5 h-5 text-[#D62828]" />
                <span>Placar do Quiz</span>
              </h2>
              <span className="text-xs font-bold text-[#6E474B] tabular-nums">
                {quizState.participantsCompletedCount} concluíram · {quizState.participantsStartedCount} participando
              </span>
            </div>

            {quizState.ranking.length === 0 ? (
              <p className="text-sm text-[#6E474B]">
                Ninguém respondeu ainda. Seja o primeiro a pontuar!
              </p>
            ) : (
              <div className="divide-y divide-[#E4A59F]/60">
                {quizState.ranking.map((entry) => {
                  const isMe = entry.participantId === participant.id;
                  return (
                    <div
                      key={entry.participantId}
                      className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-3 text-sm ${
                        isMe ? 'bg-[#FFE3EA]/65 font-extrabold' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 font-mono font-extrabold text-[#D62828] tabular-nums shrink-0">
                          {entry.rank}º
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-[#2B1215] truncate">
                            {entry.name} {isMe ? '(Você)' : ''}
                          </p>
                          <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                            {entry.answeredCount}/{quizState.totalQuestions} respondidas · {entry.correctCount} acertos
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-base font-extrabold text-[#2B1215] tabular-nums shrink-0">
                        {entry.score} pts
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* VIEW: PLAY TAB WHILE QUIZ IS OPEN */}
        {quizState.status === 'open' && subTab === 'play' && (
          <>
            {/* 1. START SCREEN */}
            {!quizState.hasStarted && (
              <motion.section
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-10 retro-shadow-lg text-center space-y-5"
              >
                <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#FF9EB5] text-[#2B1215] border-2 border-[#4A0D12] retro-shadow-sm">
                  <Sparkles className="w-8 h-8 text-[#D62828]" />
                </div>

                <div className="space-y-2">
                  <h2 className="font-display text-2xl sm:text-4xl font-extrabold text-[#2B1215] text-balance">
                    Prepare-se. Sua amizade será colocada à prova.
                  </h2>
                  <p className="text-sm sm:text-base text-[#6E474B] max-w-lg mx-auto">
                    Responda no seu ritmo durante a festa! Você não precisa esperar ninguém: cada pergunta vale pontos e constrói o placar oficial.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-1">
                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                    <p className="font-display font-extrabold text-sm text-[#D62828]">
                      {quizState.totalQuestions} perguntas
                    </p>
                    <p className="text-xs text-[#6E474B] mt-0.5">
                      Todas sobre a Alyne, histórias e momentos marcantes.
                    </p>
                  </div>
                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                    <p className="font-display font-extrabold text-sm text-[#D62828] tabular-nums">
                      {quizState.settings.timerSeconds > 0
                        ? `${quizState.settings.timerSeconds}s por pergunta`
                        : 'Sem limite de tempo'}
                    </p>
                    <p className="text-xs text-[#6E474B] mt-0.5">
                      {quizState.settings.timerSeconds > 0
                        ? 'O tempo conta individualmente a partir do momento em que você abre a pergunta.'
                        : 'Faça com calma enquanto curte a festa; só não pode mudar depois de marcar!'}
                    </p>
                  </div>
                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                    <p className="font-display font-extrabold text-sm text-[#D62828]">
                      100 pts{' '}
                      {quizState.settings.timerSeconds > 0 && quizState.settings.speedBonusEnabled
                        ? '+ bônus'
                        : 'por acerto'}
                    </p>
                    <p className="text-xs text-[#6E474B] mt-0.5">
                      {quizState.settings.timerSeconds > 0 && quizState.settings.speedBonusEnabled
                        ? 'Quem acerta mais rápido ganha bônus de velocidade!'
                        : 'Cada resposta certa soma 100 pontos no ranking da festa.'}
                    </p>
                  </div>
                </div>

                <div className="pt-2 flex flex-col items-center gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleStartQuiz}
                    className="retro-btn w-full sm:w-auto min-h-[54px] px-8 py-3.5 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display font-extrabold text-lg border-2 border-[#4A0D12] retro-shadow-md inline-flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <Play className="w-5 h-5" />
                    <span>{busy ? 'Abrindo...' : 'COMEÇAR MEU QUIZ'}</span>
                  </button>

                  <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6E474B] tabular-nums">
                    <Users className="w-4 h-4 text-[#D62828]" />
                    <span>
                      {quizState.participantsStartedCount}{' '}
                      {quizState.participantsStartedCount === 1
                        ? 'convidado já começou'
                        : 'convidados já começaram'}
                    </span>
                  </p>
                </div>
              </motion.section>
            )}

            {/* 2. COMPLETED ALL QUESTIONS */}
            {quizState.hasStarted && quizState.isCompleted && (
              <motion.section
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                className="space-y-5"
              >
                <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center space-y-4">
                  <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm">
                    <Trophy className="w-8 h-8" />
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215]">
                    Você completou o Quiz! 🎉
                  </h2>
                  {quizState.myScore !== null && quizState.correctCount !== null ? (
                    <p className="text-base sm:text-lg font-bold text-[#D62828] tabular-nums">
                      {quizState.myScore} pontos · {quizState.correctCount} de {quizState.totalQuestions} acertos
                      {quizState.myRank !== null ? ` · ${quizState.myRank}º lugar no momento` : ''}
                    </p>
                  ) : (
                    <p className="text-sm sm:text-base font-semibold text-[#6E474B]">
                      Todas as suas {quizState.answeredCount} respostas foram registradas com sucesso!
                    </p>
                  )}
                  <p className="text-xs sm:text-sm text-[#6E474B] max-w-md mx-auto">
                    O pódio oficial com os campeões será consagrado quando a organização encerrar o Quiz no fim da brincadeira.
                  </p>

                  {showRankingTab && (
                    <button
                      type="button"
                      onClick={() => setSubTab('ranking')}
                      className="retro-btn min-h-[48px] px-6 py-2.5 rounded-2xl bg-[#FF9EB5] text-[#2B1215] font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Trophy className="w-4 h-4 text-[#D62828]" />
                      <span>Ver Ranking Geral</span>
                    </button>
                  )}
                </div>

                {quizState.reviewItems.length > 0 && (
                  <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 sm:p-6 retro-shadow-sm space-y-3">
                    <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
                      Resumo das suas respostas
                    </h3>
                    <div className="divide-y divide-[#E4A59F]/60">
                      {quizState.reviewItems.map((item, idx) => (
                        <div key={item.question.id} className="py-3.5 space-y-1">
                          <p className="font-bold text-sm text-[#2B1215]">
                            {idx + 1}. {item.question.prompt}
                          </p>
                          <p className="text-xs font-semibold text-[#6E474B]">
                            Sua escolha:{' '}
                            {item.answer && item.answer.selectedIndex >= 0
                              ? `${OPTION_LETTERS[item.answer.selectedIndex]}. ${item.question.options[item.answer.selectedIndex]}`
                              : 'Tempo esgotado'}
                            {item.answer?.isCorrect !== null && item.answer?.isCorrect !== undefined && (
                              <span
                                className={`ml-2 font-extrabold ${
                                  item.answer.isCorrect ? 'text-[#15803D]' : 'text-[#D62828]'
                                }`}
                              >
                                {item.answer.isCorrect
                                  ? `✓ +${item.answer.pointsEarned} pts`
                                  : '✕ 0 pts'}
                              </span>
                            )}
                          </p>
                          {item.question.correctIndex !== undefined && item.answer?.isCorrect === false && (
                            <p className="text-xs font-bold text-[#D62828]">
                              Correta: {OPTION_LETTERS[item.question.correctIndex]}.{' '}
                              {item.question.options[item.question.correctIndex]}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.section>
            )}

            {/* 3. ACTIVE QUESTION (SELF-PACED) */}
            {quizState.hasStarted && !quizState.isCompleted && quizState.currentQuestion && (
              <section className="space-y-4">
                <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-lg space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs sm:text-sm font-bold text-[#6E474B] tabular-nums">
                      Pergunta {quizState.currentQuestionIndex + 1} de {quizState.totalQuestions}
                    </span>

                    {hasTimer ? (
                      <div
                        className={`inline-flex items-center gap-1.5 font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
                          timeMetrics.secondsLeft <= 5 ? 'text-[#D62828]' : 'text-[#2B1215]'
                        }`}
                      >
                        <Clock className="w-5 h-5" />
                        <span>{timeMetrics.secondsLeft}s</span>
                      </div>
                    ) : quizState.currentQuestionAnswer ? (
                      <span className="font-display text-sm font-extrabold text-[#D62828]">
                        {quizState.settings.revealAnswersImmediately
                          ? 'Resposta conferida!'
                          : 'Resposta salva!'}
                      </span>
                    ) : (
                      <span className="text-xs font-bold text-[#6E474B]">No seu ritmo</span>
                    )}
                  </div>

                  {/* Overall Question Progress */}
                  <div className="w-full h-2.5 rounded-full bg-[#F6E7D3] border border-[#4A0D12] overflow-hidden">
                    <div
                      className="h-full bg-[#D62828] transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((quizState.currentQuestionIndex +
                              (quizState.currentQuestionAnswer ? 1 : 0)) /
                              Math.max(1, quizState.totalQuestions)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>

                  {hasTimer && (
                    <div className="w-full h-2 rounded-full bg-[#F6E7D3] border border-[#4A0D12]/40 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          timeMetrics.secondsLeft <= 5 ? 'bg-[#D62828]' : 'bg-[#F59E0B]'
                        }`}
                        style={{ width: `${timeMetrics.progressPct}%` }}
                      />
                    </div>
                  )}

                  <h2 className="font-display text-xl sm:text-3xl font-extrabold text-[#2B1215] leading-snug text-balance">
                    {quizState.currentQuestion.prompt}
                  </h2>

                  {/* 4 Alternative Buttons */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {quizState.currentQuestion.options.map((optionText, idx) => {
                      const ans = quizState.currentQuestionAnswer;
                      const isSelected = ans?.selectedIndex === idx;
                      const isRevealed =
                        Boolean(ans) && quizState.settings.revealAnswersImmediately;
                      const isCorrect =
                        isRevealed && quizState.currentQuestion?.correctIndex === idx;
                      const isWrongSelection = isRevealed && isSelected && !isCorrect;
                      const disabled = Boolean(ans) || timeMetrics.expired || busy;

                      let cardClass =
                        'bg-[#FDF5EA] hover:bg-[#FFE3EA] border-[#4A0D12] text-[#2B1215]';
                      if (isRevealed) {
                        if (isCorrect) {
                          cardClass =
                            'bg-[#D62828] border-[#4A0D12] text-white ring-3 ring-[#F59E0B]';
                        } else if (isWrongSelection) {
                          cardClass = 'bg-[#FFE3EA] border-[#D62828] text-[#2B1215] opacity-95';
                        } else {
                          cardClass = 'bg-[#FFFDF9] border-[#E4A59F] text-[#6E474B] opacity-75';
                        }
                      } else if (isSelected) {
                        cardClass =
                          'bg-[#FF9EB5] border-[#4A0D12] text-[#2B1215] ring-2 ring-[#4A0D12]';
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={disabled}
                          onClick={() => handleAnswer(idx)}
                          className={`retro-btn min-h-[64px] p-4 rounded-2xl border-2 text-left flex items-center justify-between gap-3 transition-all ${
                            disabled ? 'cursor-default' : 'cursor-pointer'
                          } ${cardClass}`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-9 h-9 rounded-xl border-2 border-[#4A0D12] font-display font-extrabold text-base flex items-center justify-center shrink-0 ${
                                isRevealed && isCorrect
                                  ? 'bg-[#F59E0B] text-[#2B1215]'
                                  : isSelected
                                    ? 'bg-[#D62828] text-white'
                                    : 'bg-[#FFFDF9] text-[#2B1215]'
                              }`}
                            >
                              {OPTION_LETTERS[idx]}
                            </span>
                            <span className="font-semibold text-sm sm:text-base break-words">
                              {optionText}
                            </span>
                          </div>

                          {isRevealed && (
                            <div className="shrink-0">
                              {isCorrect && <CheckCircle2 className="w-5 h-5 text-[#F59E0B]" />}
                              {isWrongSelection && <XCircle className="w-5 h-5 text-[#D62828]" />}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Feedback & Next Button */}
                  {(quizState.currentQuestionAnswer || timeMetrics.expired) && (
                    <div className="space-y-3">
                      <div
                        className={`rounded-2xl border-2 p-4 sm:p-5 space-y-1.5 ${
                          quizState.currentQuestionAnswer?.isCorrect
                            ? 'bg-[#FFE3EA] border-[#D62828]'
                            : 'bg-[#F6E7D3] border-[#4A0D12]'
                        }`}
                      >
                        {quizState.currentQuestionAnswer ? (
                          !quizState.settings.revealAnswersImmediately ? (
                            <>
                              <p className="font-display text-lg font-extrabold text-[#2B1215]">
                                Resposta registrada!
                              </p>
                              <p className="text-xs sm:text-sm font-medium text-[#6E474B]">
                                O gabarito e a pontuação final serão revelados quando a organização encerrar o Quiz.
                              </p>
                            </>
                          ) : quizState.currentQuestionAnswer.selectedIndex === -1 ? (
                            <>
                              <p className="font-display text-lg font-extrabold text-[#2B1215]">
                                Tempo esgotado — 0 pontos!
                              </p>
                              <p className="text-xs sm:text-sm font-medium text-[#6E474B]">
                                A alternativa correta era a{' '}
                                <strong className="text-[#D62828]">
                                  {quizState.currentQuestion.correctIndex !== undefined
                                    ? OPTION_LETTERS[quizState.currentQuestion.correctIndex]
                                    : ''}
                                </strong>
                                .
                              </p>
                            </>
                          ) : quizState.currentQuestionAnswer.isCorrect ? (
                            <>
                              <p className="font-display text-lg font-extrabold text-[#D62828]">
                                +{quizState.currentQuestionAnswer.pointsEarned} pontos! {funnyCorrect}
                              </p>
                              <p className="text-xs sm:text-sm font-medium text-[#2B1215]">
                                Você marcou a alternativa{' '}
                                {OPTION_LETTERS[quizState.currentQuestionAnswer.selectedIndex]}.
                              </p>
                            </>
                          ) : (
                            <>
                              <p className="font-display text-lg font-extrabold text-[#2B1215]">
                                0 pontos nesta! {funnyWrong}
                              </p>
                              <p className="text-xs sm:text-sm font-medium text-[#6E474B]">
                                A alternativa correta era a{' '}
                                <strong className="text-[#D62828]">
                                  {quizState.currentQuestion.correctIndex !== undefined
                                    ? OPTION_LETTERS[quizState.currentQuestion.correctIndex]
                                    : ''}
                                </strong>
                                .
                              </p>
                            </>
                          )
                        ) : (
                          <>
                            <p className="font-display text-lg font-extrabold text-[#2B1215]">
                              Tempo esgotado — 0 pontos!
                            </p>
                            <p className="text-xs sm:text-sm font-medium text-[#6E474B]">
                              Clique abaixo para seguir para a próxima pergunta.
                            </p>
                          </>
                        )}

                        {quizState.settings.revealAnswersImmediately &&
                          quizState.currentQuestion.funFact && (
                            <p className="text-xs text-[#6E474B] italic pt-1">
                              {quizState.currentQuestion.funFact}
                            </p>
                          )}
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleNextQuestion}
                        className="retro-btn w-full min-h-[52px] px-6 py-3 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>
                          {quizState.currentQuestionIndex + 1 >= quizState.totalQuestions
                            ? 'Finalizar e ver meu resultado'
                            : 'Próxima pergunta'}
                        </span>
                        <ArrowRight className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
