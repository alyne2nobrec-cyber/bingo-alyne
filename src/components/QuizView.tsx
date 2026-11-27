import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  PauseCircle,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { submitQuizAnswerApi } from '../services/gamesApi';
import type { Participant } from '../shared/bingo';
import type { PublicQuizState } from '../shared/games';
import { playBingoFanfare, playQuizResultSound, playQuizTickSound } from '../utils/sound';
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
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastSoundKeyRef = useRef<string>('');
  const lastTickSecondRef = useRef<number | null>(null);

  useEffect(() => {
    if (quizState.phase !== 'question_live') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [quizState.phase]);

  const timeMetrics = useMemo(() => {
    if (
      quizState.phase !== 'question_live' ||
      quizState.questionEndsAt === null ||
      quizState.questionStartedAt === null
    ) {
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
  }, [quizState.phase, quizState.questionEndsAt, quizState.questionStartedAt, nowMs, clockOffsetMs]);

  useEffect(() => {
    if (quizState.phase === 'question_live') {
      if (timeMetrics.secondsLeft > 0 && timeMetrics.secondsLeft <= 5) {
        if (lastTickSecondRef.current !== timeMetrics.secondsLeft) {
          lastTickSecondRef.current = timeMetrics.secondsLeft;
          playQuizTickSound();
        }
      }
    } else {
      lastTickSecondRef.current = null;
    }
  }, [quizState.phase, timeMetrics.secondsLeft]);

  useEffect(() => {
    if (quizState.phase === 'question_revealed' && quizState.currentQuestion) {
      const key = `reveal-${quizState.currentQuestion.id}`;
      if (lastSoundKeyRef.current !== key) {
        lastSoundKeyRef.current = key;
        if (quizState.myAnswer) {
          playQuizResultSound(quizState.myAnswer.isCorrect);
        }
      }
    }
    if (quizState.phase === 'finished') {
      const key = 'quiz-finished';
      if (lastSoundKeyRef.current !== key) {
        lastSoundKeyRef.current = key;
        playBingoFanfare();
        try {
          confetti({
            particleCount: 150,
            spread: 95,
            origin: { y: 0.55 },
            colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
          });
        } catch {
          // Optional confetti
        }
      }
    }
  }, [quizState.phase, quizState.currentQuestion?.id, quizState.myAnswer?.isCorrect]);

  async function handleAnswer(optionIndex: number) {
    if (submitting || quizState.myAnswer || timeMetrics.expired) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await submitQuizAnswerApi(participant.id, optionIndex);
      onQuizStateUpdate(res.state);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar sua resposta.');
    } finally {
      setSubmitting(false);
    }
  }

  const myRankEntry = quizState.ranking.find((r) => r.participantId === participant.id) ?? null;
  const qIndex = quizState.currentQuestionIndex;
  const funnyCorrect = CORRECT_FUNNY_MESSAGES[qIndex % CORRECT_FUNNY_MESSAGES.length];
  const funnyWrong = WRONG_FUNNY_MESSAGES[qIndex % WRONG_FUNNY_MESSAGES.length];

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
              Quiz ao vivo · {participant.name} ({participant.recoveryCode})
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#D62828] text-balance">
              Quem conhece a Alyne de verdade?
            </h1>
          </div>

          <div className="flex items-center gap-4 text-sm font-bold tabular-nums">
            <div className="text-right">
              <p className="text-[11px] font-semibold text-[#6E474B]">Sua pontuação</p>
              <p className="font-display text-xl text-[#2B1215]">
                {myRankEntry ? myRankEntry.score : 0} pts
              </p>
            </div>
            {myRankEntry && (
              <div className="text-right pl-4 border-l border-[#E4A59F]">
                <p className="text-[11px] font-semibold text-[#6E474B]">Posição</p>
                <p className="font-display text-xl text-[#D62828]">{myRankEntry.rank}º</p>
              </div>
            )}
          </div>
        </div>

        {error && (
          <div role="alert" className="px-4 py-3 rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] text-sm font-bold text-[#2B1215]">
            {error}
          </div>
        )}

        {/* PHASE: WAITING ROOM */}
        {quizState.phase === 'waiting' && (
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
                A anfitriã vai iniciar a primeira pergunta em instantes. Quando começar, responda rápido no seu celular!
              </p>
            </div>

            <div className="inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-[#FDF5EA] border-2 border-[#4A0D12] font-display font-extrabold text-base text-[#2B1215] tabular-nums">
              <Users className="w-5 h-5 text-[#D62828]" />
              <span>
                {quizState.connectedCount}{' '}
                {quizState.connectedCount === 1
                  ? 'participante conectado'
                  : 'participantes conectados'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-2">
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
                  {quizState.settings.timerSeconds}s por rodada
                </p>
                <p className="text-xs text-[#6E474B] mt-0.5">
                  Após enviar ou acabar o tempo, a resposta fica travada.
                </p>
              </div>
              <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                <p className="font-display font-extrabold text-sm text-[#D62828]">
                  100 pts {quizState.settings.speedBonusEnabled ? '+ bônus' : 'fixos'}
                </p>
                <p className="text-xs text-[#6E474B] mt-0.5">
                  {quizState.settings.speedBonusEnabled
                    ? 'Quem acerta mais rápido ganha bônus de velocidade!'
                    : 'Cada acerto vale 100 pontos no placar.'}
                </p>
              </div>
            </div>
          </motion.section>
        )}

        {/* PHASE: PAUSED */}
        {quizState.phase === 'paused' && (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-10 retro-shadow-lg text-center space-y-4">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#F6E7D3] border-2 border-[#4A0D12]">
              <PauseCircle className="w-8 h-8 text-[#D62828]" />
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215]">
              Quiz pausado pela anfitriã
            </h2>
            <p className="text-sm sm:text-base text-[#6E474B]">
              Hora de respirar, pegar mais um salgado ou comentar a última pergunta. Já voltamos!
            </p>
          </section>
        )}

        {/* PHASE: LIVE QUESTION OR REVEALED */}
        {(quizState.phase === 'question_live' || quizState.phase === 'question_revealed') &&
          quizState.currentQuestion && (
            <section className="space-y-4">
              {/* Timer + Question Counter */}
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-lg space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-bold text-[#6E474B] tabular-nums">
                    Pergunta {quizState.currentQuestionIndex + 1} de {quizState.totalQuestions}
                    {' · '}
                    {quizState.questionStats.totalAnswers} respostas enviadas
                  </span>

                  {quizState.phase === 'question_live' ? (
                    <div
                      className={`inline-flex items-center gap-1.5 font-mono text-lg sm:text-xl font-extrabold tabular-nums ${
                        timeMetrics.secondsLeft <= 5 ? 'text-[#D62828]' : 'text-[#2B1215]'
                      }`}
                    >
                      <Clock className="w-5 h-5" />
                      <span>{timeMetrics.secondsLeft}s</span>
                    </div>
                  ) : (
                    <span className="font-display text-sm font-extrabold text-[#D62828]">
                      Resposta revelada!
                    </span>
                  )}
                </div>

                {quizState.phase === 'question_live' && (
                  <div className="w-full h-3 rounded-full bg-[#F6E7D3] border border-[#4A0D12] overflow-hidden">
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
                    const isSelected = quizState.myAnswer?.selectedIndex === idx;
                    const isRevealed = quizState.phase === 'question_revealed';
                    const isCorrect =
                      isRevealed && quizState.currentQuestion?.correctIndex === idx;
                    const isWrongSelection = isRevealed && isSelected && !isCorrect;
                    const disabled =
                      quizState.phase !== 'question_live' ||
                      Boolean(quizState.myAnswer) ||
                      timeMetrics.expired ||
                      submitting;

                    let cardClass =
                      'bg-[#FDF5EA] hover:bg-[#FFE3EA] border-[#4A0D12] text-[#2B1215]';
                    if (isRevealed) {
                      if (isCorrect) {
                        cardClass =
                          'bg-[#D62828] border-[#4A0D12] text-white ring-3 ring-[#F59E0B]';
                      } else if (isWrongSelection) {
                        cardClass = 'bg-[#FFE3EA] border-[#D62828] text-[#2B1215] opacity-90';
                      } else {
                        cardClass = 'bg-[#FFFDF9] border-[#E4A59F] text-[#6E474B] opacity-75';
                      }
                    } else if (isSelected) {
                      cardClass = 'bg-[#FF9EB5] border-[#4A0D12] text-[#2B1215] ring-2 ring-[#4A0D12]';
                    }

                    const votesCount = quizState.questionStats.countsByOption[idx] ?? 0;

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
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs font-mono font-bold tabular-nums">
                              {votesCount}
                            </span>
                            {isCorrect && <CheckCircle2 className="w-5 h-5 text-[#F59E0B]" />}
                            {isWrongSelection && <XCircle className="w-5 h-5 text-[#D62828]" />}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Live / Revealed Feedback */}
                {quizState.phase === 'question_live' && quizState.myAnswer && (
                  <div className="px-4 py-3 rounded-2xl bg-[#FFE3EA] border-2 border-[#4A0D12] text-sm font-bold text-[#2B1215] text-center">
                    Resposta {OPTION_LETTERS[quizState.myAnswer.selectedIndex]} registrada! Aguardando o cronômetro terminar para revelar o resultado.
                  </div>
                )}

                {quizState.phase === 'question_live' && !quizState.myAnswer && timeMetrics.expired && (
                  <div className="px-4 py-3 rounded-2xl bg-[#F6E7D3] border-2 border-[#4A0D12] text-sm font-bold text-[#6E474B] text-center">
                    Tempo esgotado! Aguardando a anfitriã revelar a resposta...
                  </div>
                )}

                {quizState.phase === 'question_revealed' && (
                  <div
                    className={`rounded-2xl border-2 p-4 sm:p-5 space-y-1.5 ${
                      quizState.myAnswer?.isCorrect
                        ? 'bg-[#FFE3EA] border-[#D62828]'
                        : 'bg-[#F6E7D3] border-[#4A0D12]'
                    }`}
                  >
                    {quizState.myAnswer ? (
                      quizState.myAnswer.isCorrect ? (
                        <>
                          <p className="font-display text-lg font-extrabold text-[#D62828]">
                            +{quizState.myAnswer.pointsEarned} pontos! {funnyCorrect}
                          </p>
                          <p className="text-xs sm:text-sm font-medium text-[#2B1215]">
                            Você marcou a alternativa {OPTION_LETTERS[quizState.myAnswer.selectedIndex]}.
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
                          Fica ligado(a) na próxima pergunta para recuperar no ranking!
                        </p>
                      </>
                    )}
                    {quizState.currentQuestion.funFact && (
                      <p className="text-xs text-[#6E474B] italic pt-1">
                        {quizState.currentQuestion.funFact}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Mini Ranking */}
              {quizState.ranking.length > 0 && (
                <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 retro-shadow-sm">
                  <h3 className="font-display text-base font-extrabold text-[#2B1215] flex items-center gap-2 mb-3">
                    <Trophy className="w-4 h-4 text-[#D62828]" />
                    <span>Placar ao vivo (Top 5)</span>
                  </h3>
                  <ul className="divide-y divide-[#E4A59F]/60">
                    {quizState.ranking.slice(0, 5).map((entry) => (
                      <li
                        key={entry.participantId}
                        className={`py-2.5 flex items-center justify-between gap-3 text-sm ${
                          entry.participantId === participant.id ? 'font-extrabold text-[#D62828]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 text-center font-mono font-bold tabular-nums">
                            {entry.rank}º
                          </span>
                          <span className="truncate font-bold text-[#2B1215]">{entry.name}</span>
                        </div>
                        <div className="text-right shrink-0 tabular-nums font-mono text-xs sm:text-sm font-bold">
                          {entry.score} pts · {entry.correctCount} acertos
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

        {/* PHASE: FINISHED / PODIUM CELEBRATION */}
        {quizState.phase === 'finished' && (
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

              {quizState.ranking.length === 0 ? (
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
                    const entry = quizState.ranking[slot.idx];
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

            {quizState.ranking.length > 0 && (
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
                        <span className="font-bold text-[#2B1215] truncate">{entry.name}</span>
                      </div>
                      <span className="font-mono font-bold tabular-nums shrink-0 text-[#2B1215]">
                        {entry.score} pts · {entry.correctCount}/{quizState.totalQuestions} acertos
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.section>
        )}
      </main>
    </div>
  );
};
