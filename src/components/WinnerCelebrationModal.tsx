import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Award, Crown, Lock, Trophy, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { PublicGeneralRankingState } from '../shared/games';
import { playBingoFanfare } from '../utils/sound';

interface WinnerCelebrationModalProps {
  generalRankingState: PublicGeneralRankingState;
  currentParticipantId?: string | null;
  onOpenFullRanking?: () => void;
  onClose: () => void;
}

function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

export const WinnerCelebrationModal: React.FC<WinnerCelebrationModalProps> = ({
  generalRankingState,
  currentParticipantId,
  onOpenFullRanking,
  onClose,
}) => {
  const declaration = generalRankingState.winnerDeclaration;
  const isVisible = Boolean(generalRankingState.published || declaration);
  const rankingList = declaration
    ? declaration.rankingSnapshot
    : generalRankingState.ranking ?? [];

  const featuredWinners = declaration
    ? declaration.winners
    : rankingList.filter((entry) => entry.rank === 1);

  const featuredLead = featuredWinners[0] ?? rankingList[0] ?? null;
  const isTieAtTop = featuredWinners.length > 1;
  const isPartial = declaration ? declaration.isPartial : generalRankingState.isPartial;

  useEffect(() => {
    if (!isVisible || rankingList.length === 0) return;
    playBingoFanfare();
    try {
      confetti({
        particleCount: 120,
        spread: 85,
        origin: { y: 0.55 },
        colors: ['#D62828', '#F59E0B', '#FF9EB5', '#FFFDF9'],
      });
    } catch {
      // Confetti is optional
    }
  }, [isVisible, declaration?.declaredAt, featuredLead?.participantId, rankingList.length]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1215]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="winner-modal-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-lg bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar ranking geral"
          className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] hover:bg-[#F6E7D3] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#F59E0B] text-[#2B1215] border-2 border-[#4A0D12] retro-shadow-sm mb-4">
          {declaration ? <Crown className="w-8 h-8" /> : <Trophy className="w-8 h-8" />}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-1.5">
          {isVisible ? (
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border border-[#4A0D12] ${
                isPartial ? 'bg-[#FDE68A] text-[#2B1215]' : 'bg-[#D1FAE5] text-[#065F46]'
              }`}
            >
              {isPartial ? 'PLACAR PARCIAL' : 'PLACAR OFICIAL'}
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border border-[#4A0D12] bg-[#FFE3EA] text-[#4A0D12]">
              AGUARDANDO REVELAÇÃO
            </span>
          )}
        </div>

        <h2
          id="winner-modal-title"
          className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] tracking-tight"
        >
          {declaration
            ? isTieAtTop
              ? '🏆 EMPATE NO RANKING GERAL!'
              : '🏆 VENCEDOR GERAL DA FESTA!'
            : '🏆 RANKING GERAL DA FESTA'}
        </h2>

        {isVisible ? (
          <>
            {featuredLead ? (
              <div className="mt-4 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl px-5 py-4 retro-shadow-sm">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828]">
                  {declaration
                    ? isTieAtTop
                      ? 'Co-vencedores oficiais'
                      : 'Grande campeão oficial'
                    : isTieAtTop
                      ? 'Empate na liderança'
                      : 'Líder do placar consolidado'}
                </p>
                <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] break-words">
                  {featuredWinners.map((w) => w.name).join(' & ')}
                </p>
                <p className="mt-2 text-sm font-bold text-[#D62828] tabular-nums">
                  {formatPoints(featuredLead.total)} pontos gerais · {featuredLead.firstPlaces}× 1º lugar ·{' '}
                  {featuredLead.podiums} pódios
                </p>
              </div>
            ) : (
              <div className="mt-4 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl px-5 py-5 retro-shadow-sm text-sm font-semibold text-[#6E474B]">
                Nenhum participante pontuou nos jogos ainda.
              </div>
            )}

            {rankingList.length > 0 && (
              <div className="mt-4 text-left bg-[#FFFDF9] border border-[#E4A59F] rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="font-display text-sm font-extrabold text-[#2B1215] flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#D62828]" />
                    <span>Classificação Geral</span>
                  </h3>
                  <span className="text-xs font-semibold text-[#6E474B] tabular-nums">
                    {rankingList.length} participantes
                  </span>
                </div>
                <ul className="divide-y divide-[#E4A59F]/50 max-h-52 overflow-y-auto pr-1">
                  {rankingList.map((entry) => {
                    const isMe = Boolean(currentParticipantId && entry.participantId === currentParticipantId);
                    const medal =
                      entry.rank === 1
                        ? '🥇'
                        : entry.rank === 2
                          ? '🥈'
                          : entry.rank === 3
                            ? '🥉'
                            : `${entry.rank}º`;
                    return (
                      <li
                        key={entry.participantId}
                        className={`py-2 px-2 rounded-lg flex items-center justify-between gap-2 text-sm ${
                          isMe ? 'bg-[#FFE3EA]/70' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 text-center font-display font-extrabold text-[#2B1215] shrink-0 tabular-nums">
                            {medal}
                          </span>
                          <span className="font-bold text-[#2B1215] truncate">{entry.name}</span>
                          {isMe && (
                            <span className="px-1.5 py-0.5 rounded bg-[#D62828] text-white text-[10px] font-extrabold shrink-0">
                              Você
                            </span>
                          )}
                        </div>
                        <span className="font-display font-extrabold text-[#D62828] shrink-0 tabular-nums">
                          {formatPoints(entry.total)} pts
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {isPartial && (
              <p className="mt-3 text-xs font-semibold text-[#6E474B]">
                Alguns jogos ainda estão em andamento; as pontuações podem mudar até o encerramento.
              </p>
            )}
          </>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl px-5 py-5 retro-shadow-sm space-y-2">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-[#FFE3EA] border border-[#4A0D12] text-[#D62828]">
                <Lock className="w-5 h-5" />
              </div>
              <p className="font-display text-lg font-extrabold text-[#2B1215]">
                Ranking geral será revelado pelo organizador
              </p>
              <p className="text-xs sm:text-sm text-[#6E474B] leading-relaxed">
                O placar consolidado soma seu desempenho nos 5 jogos da festa (Bingo, Quiz, Click &amp; Awards, Correio Elegante e Corrida do Alfabeto).
              </p>
            </div>

            <div className="text-left bg-[#FFFDF9] border border-[#E4A59F] rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold text-[#6E474B] uppercase tracking-wider">
                <span>Andamento dos jogos</span>
                <span className="tabular-nums">{generalRankingState.totalParticipantsCount} na gincana</span>
              </div>
              <ul className="divide-y divide-[#E4A59F]/40">
                {generalRankingState.games
                  .filter((g) => g.included)
                  .map((g) => (
                    <li
                      key={g.key}
                      className="py-1.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <span className="font-bold text-[#2B1215]">{g.label}</span>
                      <span
                        className={`font-bold ${
                          g.status === 'finished' ? 'text-[#065F46]' : 'text-[#D62828]'
                        }`}
                      >
                        {g.statusLabel}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
          {onOpenFullRanking && (
            <button
              type="button"
              onClick={onOpenFullRanking}
              className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] text-[#2B1215] font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
            >
              Ver detalhamento completo
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
          >
            Continuar na festa
          </button>
        </div>
      </motion.div>
    </div>
  );
};
