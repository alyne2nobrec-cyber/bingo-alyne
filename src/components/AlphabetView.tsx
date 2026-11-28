import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Check,
  Clock,
  Hourglass,
  Lock,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { submitAlphabetAnswerApi } from '../services/gamesApi';
import { validateAlphabetWordInput } from '../shared/alphabet';
import type { Participant } from '../shared/bingo';
import { ALPHABET_SCORING_CONFIG, type PublicAlphabetState } from '../shared/games';
import { playBingoFanfare, playTapSound } from '../utils/sound';
import { RetroBrandMark } from './RetroBrandMark';

interface AlphabetViewProps {
  participant: Participant;
  alphabetState: PublicAlphabetState;
  clockOffsetMs: number;
  backendError?: string | null;
  onRetrySync?: () => void;
  onAlphabetStateUpdate: (next: PublicAlphabetState) => void;
  onBackToHub: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AlphabetView: React.FC<AlphabetViewProps> = ({
  participant,
  alphabetState,
  clockOffsetMs,
  backendError,
  onRetrySync,
  onAlphabetStateUpdate,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
}) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmingLetter, setConfirmingLetter] = useState<string | null>(null);
  const [unverifiedPrompt, setUnverifiedPrompt] = useState<{
    letter: string;
    word: string;
  } | null>(null);
  const [letterErrors, setLetterErrors] = useState<Record<string, string>>({});
  const [submittingLetter, setSubmittingLetter] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [rankingTab, setRankingTab] = useState<'round' | 'cumulative'>('round');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastCelebratedRoundRef = useRef<number | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const isRunning = alphabetState.status === 'running' && alphabetState.endsAt !== null;

  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [isRunning]);

  // Clear local drafts/prompts whenever the round changes or resets to waiting
  useEffect(() => {
    setDrafts({});
    setConfirmingLetter(null);
    setUnverifiedPrompt(null);
    setLetterErrors({});
    setGlobalError(null);
  }, [alphabetState.roundNumber, alphabetState.status === 'waiting']);

  // Confetti celebration on published results
  useEffect(() => {
    if (
      alphabetState.status === 'published' &&
      lastCelebratedRoundRef.current !== alphabetState.roundNumber
    ) {
      lastCelebratedRoundRef.current = alphabetState.roundNumber;
      playBingoFanfare();
      try {
        confetti({
          particleCount: 120,
          spread: 85,
          origin: { y: 0.55 },
          colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
        });
      } catch {
        // Optional animation
      }
    }
  }, [alphabetState.status, alphabetState.roundNumber]);

  const timeMetrics = useMemo(() => {
    if (!isRunning || alphabetState.endsAt === null || alphabetState.startedAt === null) {
      return { remainingMs: 0, progressPct: 0, expired: false };
    }
    const serverEstimate = nowMs + clockOffsetMs;
    const remainingMs = Math.max(0, alphabetState.endsAt - serverEstimate);
    const totalMs = Math.max(1000, alphabetState.endsAt - alphabetState.startedAt);
    return {
      remainingMs,
      progressPct: Math.min(100, Math.max(0, (remainingMs / totalMs) * 100)),
      expired: remainingMs <= 0,
    };
  }, [isRunning, alphabetState.endsAt, alphabetState.startedAt, nowMs, clockOffsetMs]);

  const myAnswersByLetter = useMemo(() => {
    const map = new Map(alphabetState.myAnswers.map((a) => [a.letter, a]));
    return map;
  }, [alphabetState.myAnswers]);

  function handleRequestSubmit(letter: string) {
    if (submittingLetter || timeMetrics.expired || alphabetState.status !== 'running') return;
    const raw = drafts[letter] || '';
    const check = validateAlphabetWordInput(letter, raw);
    if (!check.ok) {
      setLetterErrors((prev) => ({ ...prev, [letter]: check.error || 'Palavra inválida.' }));
      return;
    }
    setLetterErrors((prev) => {
      const next = { ...prev };
      delete next[letter];
      return next;
    });
    setUnverifiedPrompt(null);
    setConfirmingLetter(letter);
  }

  async function handleConfirmSend(letter: string, forceUnverified = false) {
    if (submittingLetter || alphabetState.status !== 'running') return;
    const wordToSend =
      forceUnverified && unverifiedPrompt?.letter === letter
        ? unverifiedPrompt.word
        : drafts[letter] || '';

    const check = validateAlphabetWordInput(letter, wordToSend);
    if (!check.ok) {
      setLetterErrors((prev) => ({ ...prev, [letter]: check.error || 'Palavra inválida.' }));
      setConfirmingLetter(null);
      return;
    }

    setSubmittingLetter(letter);
    setGlobalError(null);
    try {
      const res = await submitAlphabetAnswerApi(
        participant.id,
        letter,
        check.cleanedWord,
        forceUnverified,
      );
      onAlphabetStateUpdate(res.state);

      if (res.needsUnverifiedConfirmation) {
        setConfirmingLetter(null);
        setUnverifiedPrompt({
          letter,
          word: res.cleanedWord || check.cleanedWord,
        });
        return;
      }

      playTapSound(true);
      setConfirmingLetter(null);
      setUnverifiedPrompt(null);
      setLetterErrors((prev) => {
        const next = { ...prev };
        delete next[letter];
        return next;
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar resposta.';
      setConfirmingLetter(null);
      setUnverifiedPrompt(null);
      if (msg.includes('dicionário') || msg.includes('começar') || msg.includes('Use apenas') || msg.includes('caracteres') || msg.includes('letras') || msg.includes('hífen')) {
        setLetterErrors((prev) => ({ ...prev, [letter]: msg }));
      } else {
        setGlobalError(msg);
      }
    } finally {
      setSubmittingLetter(null);
    }
  }

  const totalLetters =
    alphabetState.letters.length > 0
      ? alphabetState.letters.length
      : ALPHABET_SCORING_CONFIG.lettersPerRound;
  const progressPct = Math.round((alphabetState.mySubmittedCount / totalLetters) * 100);
  const isUrgent = isRunning && timeMetrics.remainingMs <= 30_000;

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
        {/* Top Identity & Timer Card */}
        <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 retro-shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
              Corrida do Alfabeto · Rodada {alphabetState.roundNumber} · {participant.name} (
              {participant.recoveryCode})
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#D62828] text-balance">
              Itens de Casa — Adedonha ao Vivo
            </h1>
          </div>

          {isRunning ? (
            <div className="flex items-center gap-4 shrink-0 tabular-nums">
              <div className="text-right">
                <p className="text-[11px] font-semibold text-[#6E474B]">Enviadas</p>
                <p className="font-display text-xl font-extrabold text-[#2B1215]">
                  {alphabetState.mySubmittedCount}/{totalLetters}
                </p>
              </div>
              <div
                className={`pl-4 border-l border-[#E4A59F] flex items-center gap-2 font-mono text-2xl font-extrabold ${
                  isUrgent ? 'text-[#D62828]' : 'text-[#2B1215]'
                }`}
              >
                <Clock className="w-5 h-5" />
                <span>{formatCountdown(timeMetrics.remainingMs)}</span>
              </div>
            </div>
          ) : alphabetState.status === 'published' && alphabetState.myRoundScore !== null ? (
            <div className="flex items-center gap-4 shrink-0 tabular-nums">
              <div className="text-right">
                <p className="text-[11px] font-semibold text-[#6E474B]">Pontos na rodada</p>
                <p className="font-display text-xl font-extrabold text-[#2B1215]">
                  {alphabetState.myRoundScore} pts
                </p>
              </div>
              {alphabetState.myRoundRank !== null && (
                <div className="text-right pl-4 border-l border-[#E4A59F]">
                  <p className="text-[11px] font-semibold text-[#6E474B]">Posição</p>
                  <p className="font-display text-xl font-extrabold text-[#D62828]">
                    {alphabetState.myRoundRank}º
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#6E474B] tabular-nums">
              <Users className="w-4 h-4 text-[#D62828]" />
              <span>{alphabetState.connectedCount} online</span>
            </div>
          )}
        </section>

        {backendError && (
          <div
            role="alert"
            className="px-4 py-3.5 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-xs sm:text-sm font-bold text-[#2B1215] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
              <span>{backendError}</span>
            </div>
            {onRetrySync && (
              <button
                type="button"
                onClick={onRetrySync}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FDF5EA] border-2 border-[#4A0D12] text-xs font-extrabold text-[#2B1215] shrink-0 cursor-pointer"
              >
                Tentar reconectar
              </button>
            )}
          </div>
        )}

        {globalError && (
          <div
            role="alert"
            className="px-4 py-3 rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] text-sm font-bold text-[#2B1215] flex items-center justify-between gap-2"
          >
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-xs underline cursor-pointer shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* STATE 1: WAITING ROOM */}
        {alphabetState.status === 'waiting' && (
          <div className="space-y-5">
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-9 retro-shadow-lg text-center space-y-5"
            >
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#FF9EB5] text-[#2B1215] border-2 border-[#4A0D12] retro-shadow-sm">
                <Hourglass className="w-8 h-8 text-[#D62828]" />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828] tabular-nums">
                  Rodada {alphabetState.roundNumber} · Duração: {alphabetState.durationMinutes} min
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] text-balance">
                  Aguardando o organizador iniciar a rodada…
                </h2>
                <p className="text-sm sm:text-base text-[#6E474B] max-w-lg mx-auto">
                  Assim que a rodada começar, todos recebem as mesmas 5 letras ao mesmo tempo. As letras só aparecem depois do start!
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left pt-1">
                <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                  <p className="font-display font-extrabold text-sm text-[#D62828]">
                    Tema: Itens de Casa
                  </p>
                  <p className="text-xs text-[#6E474B] mt-0.5">
                    Vale objetos, móveis, utensílios de cozinha e eletrodomésticos (ex.: C → colher).
                  </p>
                </div>
                <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                  <p className="font-display font-extrabold text-sm text-[#D62828] tabular-nums">
                    Raridade: {ALPHABET_SCORING_CONFIG.allSameWordMinPoints} a{' '}
                    {ALPHABET_SCORING_CONFIG.uniqueWordPoints} pts
                  </p>
                  <p className="text-xs text-[#6E474B] mt-0.5">
                    Palavra única vale {ALPHABET_SCORING_CONFIG.uniqueWordPoints} pts! Quanto menos gente repetir, maior sua pontuação.
                  </p>
                </div>
                <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4">
                  <p className="font-display font-extrabold text-sm text-[#D62828] tabular-nums">
                    Velocidade: até +{ALPHABET_SCORING_CONFIG.firstSpeedBonus} pts
                  </p>
                  <p className="text-xs text-[#6E474B] mt-0.5">
                    Cada letra é enviada separadamente e trava na hora. Quem enviar antes garante mais bônus!
                  </p>
                </div>
              </div>

              <p className="inline-flex items-center gap-2 text-xs font-bold text-[#6E474B] tabular-nums">
                <Users className="w-4 h-4 text-[#D62828]" />
                <span>
                  {alphabetState.connectedCount}{' '}
                  {alphabetState.connectedCount === 1
                    ? 'jogador conectado na festa'
                    : 'jogadores conectados na festa'}
                </span>
              </p>
            </motion.section>

            {alphabetState.cumulativeRanking.length > 0 && (
              <CumulativeRankingCard
                ranking={alphabetState.cumulativeRanking}
                publishedRoundsCount={alphabetState.publishedRoundsCount}
                myParticipantId={participant.id}
              />
            )}
          </div>
        )}

        {/* STATE 2: RUNNING */}
        {alphabetState.status === 'running' && (
          <section className="space-y-4">
            {/* Progress & Timer Strip */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 retro-shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-[#2B1215] tabular-nums">
                <span>
                  Progresso da cartela: {alphabetState.mySubmittedCount} de {totalLetters} enviadas
                </span>
                <span className={isUrgent ? 'text-[#D62828]' : 'text-[#6E474B]'}>
                  {timeMetrics.expired
                    ? 'Tempo esgotado!'
                    : `Restam ${formatCountdown(timeMetrics.remainingMs)}`}
                </span>
              </div>

              {/* Submitted progress bar */}
              <div
                className="w-full h-3 rounded-full bg-[#F6E7D3] border border-[#4A0D12] overflow-hidden"
                role="progressbar"
                aria-valuenow={alphabetState.mySubmittedCount}
                aria-valuemin={0}
                aria-valuemax={totalLetters}
              >
                <div
                  className="h-full bg-[#D62828] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              {/* Countdown bar */}
              <div className="w-full h-2 rounded-full bg-[#F6E7D3] border border-[#4A0D12]/40 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    isUrgent ? 'bg-[#D62828]' : 'bg-[#F59E0B]'
                  }`}
                  style={{ width: `${timeMetrics.progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E474B]">
                <span>
                  Escreva um <strong className="text-[#2B1215]">item de casa</strong> para cada letra. Enviou, travou!
                </span>
                {alphabetState.strictMode && (
                  <span className="font-bold text-[#D62828]">
                    Modo estrito ativo (somente palavras do dicionário)
                  </span>
                )}
              </div>
            </div>

            {/* 5 Letter Cards */}
            <div className="space-y-3.5">
              {alphabetState.letters.map((letter) => {
                const lockedAnswer = myAnswersByLetter.get(letter);
                const draft = drafts[letter] || '';
                const errorMsg = letterErrors[letter];
                const isConfirming = confirmingLetter === letter;
                const isUnverifiedPrompt = unverifiedPrompt?.letter === letter;
                const isBusy = submittingLetter === letter;

                return (
                  <div
                    key={letter}
                    className={`bg-[#FFFDF9] border-2 rounded-2xl p-4 sm:p-5 transition-colors ${
                      lockedAnswer
                        ? 'border-[#4A0D12] bg-[#FDF5EA]/70'
                        : 'border-[#4A0D12] retro-shadow-sm'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                      {/* Large Letter Tile */}
                      <div className="flex items-center gap-3 shrink-0">
                        <div
                          className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 border-[#4A0D12] flex items-center justify-center font-display text-3xl sm:text-4xl font-extrabold shrink-0 ${
                            lockedAnswer
                              ? 'bg-[#4A0D12] text-[#FDF5EA]'
                              : 'bg-[#D62828] text-white retro-shadow-sm'
                          }`}
                        >
                          {letter}
                        </div>
                        <div className="sm:hidden">
                          <p className="text-xs font-bold text-[#6E474B]">
                            Item de casa com a letra {letter}
                          </p>
                          {lockedAnswer && (
                            <p className="text-xs font-extrabold text-[#15803D] inline-flex items-center gap-1 mt-0.5">
                              <Lock className="w-3.5 h-3.5" />
                              <span>Resposta travada</span>
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Input / Locked Content */}
                      <div className="flex-1 min-w-0 space-y-2.5">
                        {lockedAnswer ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="hidden sm:block text-xs font-semibold text-[#6E474B]">
                                Letra {letter} · Resposta enviada e travada
                              </p>
                              <p className="font-display text-xl sm:text-2xl font-extrabold text-[#2B1215] break-words">
                                {lockedAnswer.word}
                              </p>
                              {lockedAnswer.dictionaryStatus === 'unverified' && (
                                <p className="text-xs font-semibold text-[#92400E] mt-0.5">
                                  Enviada fora do dicionário — passará pela conferência do organizador
                                </p>
                              )}
                            </div>

                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#15803D] shrink-0">
                              <Check className="w-4 h-4" />
                              <span>Travada</span>
                            </span>
                          </div>
                        ) : (
                          <>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleRequestSubmit(letter);
                              }}
                              className="flex flex-col sm:flex-row gap-2.5"
                            >
                              <input
                                ref={(el) => {
                                  inputRefs.current[letter] = el;
                                }}
                                type="text"
                                value={draft}
                                disabled={isBusy || timeMetrics.expired || isConfirming || isUnverifiedPrompt}
                                maxLength={ALPHABET_SCORING_CONFIG.maxWordLength}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDrafts((prev) => ({ ...prev, [letter]: val }));
                                  if (letterErrors[letter]) {
                                    setLetterErrors((prev) => {
                                      const next = { ...prev };
                                      delete next[letter];
                                      return next;
                                    });
                                  }
                                }}
                                placeholder={`Ex: item de casa com ${letter}...`}
                                aria-label={`Item de casa com a letra ${letter}`}
                                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-base font-semibold text-[#2B1215] disabled:opacity-65"
                              />
                              <button
                                type="submit"
                                disabled={
                                  isBusy ||
                                  timeMetrics.expired ||
                                  isConfirming ||
                                  isUnverifiedPrompt ||
                                  draft.trim().length === 0
                                }
                                className="retro-btn min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-50 disabled:cursor-not-allowed text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
                              >
                                <Send className="w-4 h-4" />
                                <span>Enviar</span>
                              </button>
                            </form>

                            {errorMsg && (
                              <p role="alert" className="text-xs sm:text-sm font-bold text-[#D62828]">
                                {errorMsg}
                              </p>
                            )}

                            {/* Pre-send confirmation ("Confirmar? Não dá para editar") */}
                            {isConfirming && (
                              <div className="rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] p-3 flex flex-wrap items-center justify-between gap-2.5">
                                <p className="text-xs sm:text-sm font-bold text-[#2B1215]">
                                  Enviar <strong>“{draft.trim().replace(/\s+/g, ' ')}”</strong>? Confirmar? Não dá para editar.
                                </p>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => setConfirmingLetter(null)}
                                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold text-[#2B1215] cursor-pointer"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleConfirmSend(letter, false)}
                                    className="retro-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] text-xs font-extrabold cursor-pointer"
                                  >
                                    {isBusy ? 'Enviando...' : 'Confirmar e travar'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Unverified dictionary prompt */}
                            {isUnverifiedPrompt && (
                              <div className="rounded-xl bg-[#FEF3C7] border-2 border-[#D97706] p-3.5 space-y-2.5">
                                <div className="flex items-start gap-2 text-xs sm:text-sm font-bold text-[#2B1215]">
                                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                                  <span>
                                    Não encontrei <strong>“{unverifiedPrompt.word}”</strong> no dicionário. Enviar mesmo assim?
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setUnverifiedPrompt(null);
                                      window.setTimeout(() => inputRefs.current[letter]?.focus(), 30);
                                    }}
                                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#4A0D12] text-xs font-bold text-[#2B1215] cursor-pointer"
                                  >
                                    Corrigir
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleConfirmSend(letter, true)}
                                    className="retro-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] text-xs font-extrabold cursor-pointer"
                                  >
                                    {isBusy ? 'Enviando...' : 'Enviar assim mesmo'}
                                  </button>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* STATE 3: CLOSED (AWAITING ORGANIZER REVIEW) */}
        {alphabetState.status === 'closed' && (
          <section className="space-y-5">
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center space-y-3">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#FF9EB5] text-[#2B1215] border-2 border-[#4A0D12]">
                <Lock className="w-7 h-7 text-[#D62828]" />
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215]">
                Rodada encerrada, aguarde o resultado do organizador
              </h2>
              <p className="text-sm text-[#6E474B] max-w-md mx-auto">
                As respostas estão travadas. Assim que a organização conferir as palavras e publicar, sua pontuação e o ranking aparecem aqui!
              </p>
            </div>

            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
                Suas respostas enviadas ({alphabetState.mySubmittedCount}/{totalLetters})
              </h3>
              <div className="divide-y divide-[#E4A59F]/60">
                {alphabetState.letters.map((letter) => {
                  const ans = myAnswersByLetter.get(letter);
                  return (
                    <div key={letter} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-[#4A0D12] text-[#FDF5EA] font-display font-extrabold flex items-center justify-center shrink-0">
                          {letter}
                        </span>
                        <span className={`font-bold truncate ${ans ? 'text-[#2B1215]' : 'text-[#6E474B] italic'}`}>
                          {ans ? ans.word : 'Sem resposta'}
                        </span>
                      </div>
                      {ans && (
                        <span className="text-xs font-semibold text-[#6E474B] shrink-0">
                          {ans.dictionaryStatus === 'unverified' ? 'Em conferência' : 'Registrada'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* STATE 4: PUBLISHED RESULTS */}
        {alphabetState.status === 'published' && (
          <motion.section
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-5"
          >
            {/* Podium Banner */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center space-y-5">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm">
                <Trophy className="w-8 h-8" />
              </div>

              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828]">
                  Resultado oficial · Rodada {alphabetState.roundNumber}
                </p>
                <h2 className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-[#2B1215]">
                  🏆 Pódio da Rodada {alphabetState.roundNumber}!
                </h2>
                {alphabetState.myRoundScore !== null && (
                  <p className="mt-1.5 text-sm sm:text-base font-bold text-[#D62828] tabular-nums">
                    Você somou {alphabetState.myRoundScore} pontos nesta rodada
                    {alphabetState.myRoundRank !== null ? ` (${alphabetState.myRoundRank}º lugar)` : ''}.
                  </p>
                )}
              </div>

              {!alphabetState.roundRanking || alphabetState.roundRanking.length === 0 ? (
                <p className="text-sm text-[#6E474B]">Nenhuma resposta registrada nesta rodada.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
                  {[
                    {
                      idx: 0,
                      title: '1º lugar da rodada',
                      bg: 'bg-[#D62828] text-white border-[#4A0D12]',
                      sub: 'text-[#FFE3EA]',
                    },
                    {
                      idx: 1,
                      title: '2º lugar da rodada',
                      bg: 'bg-[#FF9EB5] text-[#2B1215] border-[#4A0D12]',
                      sub: 'text-[#4A0D12]',
                    },
                    {
                      idx: 2,
                      title: '3º lugar da rodada',
                      bg: 'bg-[#FDF5EA] text-[#2B1215] border-[#4A0D12]',
                      sub: 'text-[#6E474B]',
                    },
                  ].map((slot) => {
                    const entry = alphabetState.roundRanking?.[slot.idx];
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
                          {entry.roundScore} pts · melhor letra {entry.bestLetterScore} pts
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Player's Letter-by-Letter Breakdown */}
            {alphabetState.letterResults && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-[#D62828]" />
                    <span>Suas palavras e pontuação por letra</span>
                  </h3>
                  <span className="font-mono text-base font-extrabold text-[#D62828] tabular-nums">
                    Total: {alphabetState.myRoundScore ?? 0} pts
                  </span>
                </div>

                <div className="divide-y divide-[#E4A59F]/60">
                  {alphabetState.letterResults.map((item) => (
                    <div
                      key={item.letter}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-11 h-11 rounded-xl bg-[#4A0D12] text-[#FDF5EA] font-display text-xl font-extrabold flex items-center justify-center shrink-0">
                          {item.letter}
                        </span>
                        <div className="min-w-0">
                          <p className="font-display text-lg font-extrabold text-[#2B1215] break-words">
                            {item.word ?? 'Sem resposta'}
                          </p>
                          {item.isValid ? (
                            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                              {item.repeatCount === 1
                                ? 'Palavra única nesta letra!'
                                : `Repetida por ${item.repeatCount} jogadores`}{' '}
                              · Chegou em {item.speedPosition}º de {item.totalValidForLetter}
                            </p>
                          ) : (
                            <p className="text-xs font-bold text-[#D62828] inline-flex items-center gap-1">
                              <X className="w-3.5 h-3.5" />
                              <span>
                                {item.invalidReason === 'empty'
                                  ? 'Não preenchida (0 pts)'
                                  : item.invalidReason === 'unapproved'
                                    ? 'Fora do dicionário e não aprovada (0 pts)'
                                    : 'Invalidada pela organização (0 pts)'}
                              </span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 tabular-nums">
                        <span className="font-mono text-base sm:text-lg font-extrabold text-[#2B1215]">
                          +{item.totalPoints} pts
                        </span>
                        <span className="text-xs font-semibold text-[#6E474B]">
                          Raridade {item.rarityPoints} · Velocidade +{item.speedPoints}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Rankings Toggle (Rodada vs Acumulado) */}
            <div className="space-y-3">
              <div className="inline-flex gap-2 p-1.5 bg-[#F6E7D3] border-2 border-[#4A0D12] rounded-2xl">
                <button
                  type="button"
                  onClick={() => setRankingTab('round')}
                  className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                    rankingTab === 'round'
                      ? 'bg-[#D62828] text-white'
                      : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
                  }`}
                >
                  Ranking da Rodada {alphabetState.roundNumber}
                </button>
                <button
                  type="button"
                  onClick={() => setRankingTab('cumulative')}
                  className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                    rankingTab === 'cumulative'
                      ? 'bg-[#D62828] text-white'
                      : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
                  }`}
                >
                  Ranking Acumulado ({alphabetState.publishedRoundsCount} rodadas)
                </button>
              </div>

              {rankingTab === 'round' && alphabetState.roundRanking && (
                <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 sm:p-6 retro-shadow-sm space-y-3">
                  <h3 className="font-display text-lg font-extrabold text-[#2B1215] flex items-center gap-2">
                    <Award className="w-5 h-5 text-[#D62828]" />
                    <span>Classificação da Rodada {alphabetState.roundNumber}</span>
                  </h3>
                  {alphabetState.roundRanking.length === 0 ? (
                    <p className="text-sm text-[#6E474B]">Nenhuma resposta nesta rodada.</p>
                  ) : (
                    <div className="divide-y divide-[#E4A59F]/60">
                      {alphabetState.roundRanking.map((entry) => {
                        const isMe = entry.participantId === participant.id;
                        return (
                          <div
                            key={entry.participantId}
                            className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-3 text-sm ${
                              isMe ? 'bg-[#FFE3EA]/65 font-extrabold' : ''
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-8 font-mono font-extrabold text-[#D62828] tabular-nums shrink-0">
                                {entry.rank}º
                              </span>
                              <div className="min-w-0">
                                <p className="font-bold text-[#2B1215] truncate">
                                  {entry.name} {isMe ? '(Você)' : ''}
                                </p>
                                <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                                  {entry.validCount} válidas · melhor letra {entry.bestLetterScore} pts
                                  {entry.completionElapsedMs !== null
                                    ? ` · completou em ${Math.round(entry.completionElapsedMs / 1000)}s`
                                    : ''}
                                </p>
                              </div>
                            </div>
                            <span className="font-mono font-extrabold text-base text-[#2B1215] tabular-nums shrink-0">
                              {entry.roundScore} pts
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {rankingTab === 'cumulative' && (
                <CumulativeRankingCard
                  ranking={alphabetState.cumulativeRanking}
                  publishedRoundsCount={alphabetState.publishedRoundsCount}
                  myParticipantId={participant.id}
                />
              )}
            </div>
          </motion.section>
        )}
      </main>
    </div>
  );
};

interface CumulativeRankingCardProps {
  ranking: PublicAlphabetState['cumulativeRanking'];
  publishedRoundsCount: number;
  myParticipantId: string;
}

const CumulativeRankingCard: React.FC<CumulativeRankingCardProps> = ({
  ranking,
  publishedRoundsCount,
  myParticipantId,
}) => {
  return (
    <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 sm:p-6 retro-shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-extrabold text-[#2B1215] flex items-center gap-2">
          <Trophy className="w-5 h-5 text-[#D62828]" />
          <span>Ranking Geral Acumulado</span>
        </h3>
        <span className="text-xs font-bold text-[#6E474B] tabular-nums">
          {publishedRoundsCount} {publishedRoundsCount === 1 ? 'rodada publicada' : 'rodadas publicadas'}
        </span>
      </div>

      {ranking.length === 0 ? (
        <p className="text-sm text-[#6E474B]">Nenhuma pontuação acumulada ainda.</p>
      ) : (
        <div className="divide-y divide-[#E4A59F]/60">
          {ranking.map((entry) => {
            const isMe = entry.participantId === myParticipantId;
            return (
              <div
                key={entry.participantId}
                className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-3 text-sm ${
                  isMe ? 'bg-[#FFE3EA]/65 font-extrabold' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 font-mono font-extrabold text-[#D62828] tabular-nums shrink-0">
                    {entry.rank}º
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-[#2B1215] truncate">
                      {entry.name} {isMe ? '(Você)' : ''}
                    </p>
                    <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                      {entry.roundsPlayed} {entry.roundsPlayed === 1 ? 'rodada' : 'rodadas'} · melhor letra {entry.bestLetterScore} pts
                    </p>
                  </div>
                </div>
                <span className="font-mono font-extrabold text-base text-[#2B1215] tabular-nums shrink-0">
                  {entry.totalScore} pts
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
