import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  ChevronDown,
  ChevronUp,
  Dices,
  LogOut,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  BINGO_PHRASES,
  GRID_SIZE,
  MARKABLE_CELLS_COUNT,
  findWinningLines,
  getBestAlmostLineCount,
  type Participant,
  type PublicGameState,
  type WinningLine,
} from '../shared/bingo';
import { BingoCardGrid } from './BingoCardGrid';
import { RetroBrandMark } from './RetroBrandMark';

interface GameViewProps {
  participant: Participant;
  gameState: PublicGameState;
  onToggleCell: (index: number) => void;
  onShoutBingo: () => void;
  onReopenClaimScreen: () => void;
  onBackToHub?: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
  onOpenWinners: () => void;
  onSwitchPlayer: () => void;
}

export const GameView: React.FC<GameViewProps> = ({
  participant,
  gameState,
  onToggleCell,
  onShoutBingo,
  onReopenClaimScreen,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
  onOpenWinners,
  onSwitchPlayer,
}) => {
  const [showDrawnHistory, setShowDrawnHistory] = useState(false);

  const winningLines: WinningLine[] = findWinningLines(participant.marked);
  const hasBingo = winningLines.length > 0;
  const bestLineCount = getBestAlmostLineCount(participant.marked);
  const progressPercent = Math.round((participant.markedCount / MARKABLE_CELLS_COUNT) * 100);
  const isClosed = gameState.status === 'closed';
  const drawnPhrases = gameState.drawnPhrases ?? [];
  const latestDrawnPhrase = drawnPhrases.length > 0 ? drawnPhrases[drawnPhrases.length - 1] : null;

  return (
    <div className="min-h-[100dvh] flex flex-col pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-10">
      {/* Compact single-row top bar (< 9% mobile viewport height) */}
      <header className="sticky top-0 z-30 border-b border-[#E4A59F]/70 bg-[#FDF5EA]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {onBackToHub && (
              <button
                type="button"
                onClick={onBackToHub}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#2B1215] hover:text-[#D62828] min-h-[44px] pr-2 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span>Jogos</span>
              </button>
            )}
            <div className={onBackToHub ? 'hidden sm:block' : ''}>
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

      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 pt-4 sm:pt-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Primary Bingo Card Column */}
          <section className="lg:col-span-8 w-full">
            {/* Player Info + Progress Header */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 retro-shadow-sm mb-3.5 sm:mb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                    Rodada {gameState.roundNumber} · Código{' '}
                    <span className="font-mono font-bold text-[#2B1215]">
                      {participant.recoveryCode}
                    </span>
                  </p>
                  <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#2B1215] truncate">
                    Cartela de {participant.name}
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={onSwitchPlayer}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E474B] hover:text-[#D62828] min-h-[40px] px-2 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Trocar jogador</span>
                </button>
              </div>

              {/* Progress Bar */}
              <div className="mt-3">
                <div className="flex items-center justify-between text-xs sm:text-sm font-bold text-[#2B1215] mb-1.5 tabular-nums">
                  <span>
                    Você marcou {participant.markedCount} de {MARKABLE_CELLS_COUNT} casas!
                  </span>
                  <span className="text-[#D62828]">{progressPercent}%</span>
                </div>
                <div
                  className="w-full h-3 rounded-full bg-[#F6E7D3] border border-[#4A0D12] overflow-hidden"
                  role="progressbar"
                  aria-valuenow={participant.markedCount}
                  aria-valuemin={0}
                  aria-valuemax={MARKABLE_CELLS_COUNT}
                >
                  <div
                    className="h-full bg-[#D62828] transition-all duration-200 ease-out"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Status notices */}
              {isClosed && (
                <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#F6E7D3] border border-[#4A0D12] text-xs sm:text-sm font-bold text-[#2B1215]">
                  Rodada encerrada pela organização. Aguarde uma nova rodada!
                </div>
              )}

              {!isClosed && participant.claimStatus === 'rejected' && (
                <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#FFE3EA] border border-[#D62828] text-xs sm:text-sm font-semibold text-[#2B1215]">
                  A organizadora pediu para conferir a cartela novamente. Continue marcando suas casas!
                </div>
              )}

              {!isClosed && participant.claimStatus === 'pending' && (
                <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#FFE3EA] border border-[#D62828] flex items-center justify-between gap-3">
                  <span className="text-xs sm:text-sm font-bold text-[#2B1215]">
                    Você gritou Bingo! Aguardando validação da organizadora.
                  </span>
                  <button
                    type="button"
                    onClick={onReopenClaimScreen}
                    className="text-xs sm:text-sm font-extrabold text-[#D62828] underline shrink-0 cursor-pointer"
                  >
                    Mostrar tela
                  </button>
                </div>
              )}
            </div>

            {latestDrawnPhrase && (
              <div className="bg-[#FFE3EA]/75 border-2 border-[#4A0D12] rounded-2xl p-3.5 sm:p-4 retro-shadow-sm mb-3.5 sm:mb-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-[#D62828] flex items-center gap-1.5 tabular-nums">
                      <Dices className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Última frase sorteada (#{drawnPhrases.length} de {BINGO_PHRASES.length})
                      </span>
                    </p>
                    <p className="mt-1 font-display text-base sm:text-lg font-extrabold text-[#2B1215] leading-snug">
                      {latestDrawnPhrase}
                    </p>
                  </div>
                  {drawnPhrases.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowDrawnHistory((prev) => !prev)}
                      className="min-h-[36px] px-2.5 py-1 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold text-[#2B1215] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <span>Ver todas ({drawnPhrases.length})</span>
                      {showDrawnHistory ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {showDrawnHistory && drawnPhrases.length > 1 && (
                  <ul className="max-h-40 overflow-y-auto divide-y divide-[#E4A59F]/60 rounded-xl bg-[#FFFDF9] border border-[#4A0D12]/30">
                    {[...drawnPhrases]
                      .map((phrase, idx) => ({ phrase, order: idx + 1 }))
                      .reverse()
                      .map((item) => (
                        <li
                          key={item.phrase}
                          className="px-3 py-1.5 flex items-start gap-2 text-xs text-[#2B1215]"
                        >
                          <span className="font-mono font-bold text-[#D62828] tabular-nums shrink-0">
                            #{item.order}
                          </span>
                          <span className="font-semibold">{item.phrase}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            )}

            {/* 5x5 Interactive Grid */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl sm:rounded-3xl p-2.5 sm:p-4 retro-shadow-md">
              <BingoCardGrid
                cells={participant.card}
                marked={participant.marked}
                winningLines={winningLines}
                interactive={!isClosed}
                onToggleCell={onToggleCell}
              />
            </div>

            {/* Desktop inline Shout Bingo CTA */}
            {hasBingo && !isClosed && (
              <div className="hidden lg:block mt-5">
                {participant.claimStatus === 'pending' ? (
                  <button
                    type="button"
                    onClick={onReopenClaimScreen}
                    className="retro-btn w-full min-h-[58px] px-6 py-4 rounded-2xl bg-[#FF9EB5] hover:bg-[#ff8aa6] text-[#2B1215] font-display text-xl font-extrabold border-2 border-[#4A0D12] retro-shadow-md flex items-center justify-center gap-3 cursor-pointer"
                  >
                    <Trophy className="w-6 h-6 text-[#D62828]" />
                    <span>APRESENTAR CARTELA PARA A ORGANIZADORA</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onShoutBingo}
                    className="retro-btn w-full min-h-[58px] px-6 py-4 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display text-xl font-extrabold border-2 border-[#4A0D12] retro-shadow-md flex items-center justify-center gap-3 cursor-pointer"
                  >
                    <span>GRITEI BINGO! 🏆</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Secondary Info Column */}
          <aside className="lg:col-span-4 w-full space-y-4">
            {/* Radar / How close to Bingo */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 retro-shadow-sm">
              <h2 className="font-display text-base font-extrabold text-[#2B1215] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#D62828]" />
                <span>Sua situação no jogo</span>
              </h2>

              <div className="mt-3 space-y-2 text-sm text-[#6E474B]">
                {hasBingo ? (
                  <p className="font-bold text-[#D62828]">
                    Você completou {winningLines.map((l) => l.label).join(', ')}! Já pode gritar Bingo!
                  </p>
                ) : (
                  <p className="tabular-nums">
                    Melhor linha atual:{' '}
                    <strong className="text-[#2B1215]">
                      {bestLineCount} de {GRID_SIZE} casas
                    </strong>
                    . Faltam{' '}
                    <strong className="text-[#D62828]">{GRID_SIZE - bestLineCount}</strong> para
                    você fazer Bingo!
                  </p>
                )}
                <p className="text-xs leading-relaxed">
                  Seu progresso é salvo automaticamente no servidor. Se atualizar a página, sua cartela continua igual.
                </p>
              </div>
            </div>

            {/* Winners History Card */}
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 retro-shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-extrabold text-[#2B1215] flex items-center gap-2">
                  <Award className="w-4 h-4 text-[#D62828]" />
                  <span>Vencedores da festa</span>
                </h2>
                {gameState.winners.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenWinners}
                    className="text-xs font-bold text-[#D62828] hover:underline cursor-pointer"
                  >
                    Abrir tela
                  </button>
                )}
              </div>

              {gameState.winners.length === 0 ? (
                <p className="mt-2.5 text-sm text-[#6E474B]">
                  Nenhum vencedor validado ainda. O troféu pode ser seu!
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-[#E4A59F]/60">
                  {gameState.winners.map((w) => (
                    <li key={w.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                      <span className="font-bold text-[#2B1215] truncate">{w.participantName}</span>
                      <span className="text-xs font-semibold text-[#6E474B] shrink-0 tabular-nums">
                        Rodada {w.roundNumber} · {w.winningLineLabel}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Party QR Share Card */}
            <div className="bg-[#FFE3EA]/65 border-2 border-[#4A0D12] rounded-2xl p-5">
              <h2 className="font-display text-base font-extrabold text-[#2B1215]">
                Alguém chegou agora?
              </h2>
              <p className="mt-1 text-sm text-[#6E474B]">
                Mostre o QR Code para quem ainda não gerou sua cartela entrar na brincadeira.
              </p>
              <button
                type="button"
                onClick={onOpenQr}
                className="mt-3 w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FDF5EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <QrCode className="w-4 h-4 text-[#D62828]" />
                <span>Mostrar QR Code da festa</span>
              </button>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bottom CTA only when Bingo is achieved (compact, <= 12% viewport height) */}
      {hasBingo && !isClosed && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-[#FDF5EA] via-[#FDF5EA] to-[#FDF5EA]/85 border-t border-[#E4A59F]">
          {participant.claimStatus === 'pending' ? (
            <button
              type="button"
              onClick={onReopenClaimScreen}
              className="retro-btn w-full h-12 px-5 rounded-xl bg-[#FF9EB5] text-[#2B1215] font-display text-base font-extrabold border-2 border-[#4A0D12] retro-shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Trophy className="w-5 h-5 text-[#D62828]" />
              <span>APRESENTAR CARTELA</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onShoutBingo}
              className="retro-btn w-full h-12 px-5 rounded-xl bg-[#D62828] text-white font-display text-lg font-extrabold border-2 border-[#4A0D12] retro-shadow-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>GRITEI BINGO! 🏆</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
