import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Award, Crown, Sparkles, Trophy, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { GeneralWinnerDeclaration } from '../shared/games';
import { playBingoFanfare } from '../utils/sound';

interface GeneralWinnerCelebrationModalProps {
  declaration: GeneralWinnerDeclaration | null;
  onClose: () => void;
}

function formatPoints(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

export const GeneralWinnerCelebrationModal: React.FC<GeneralWinnerCelebrationModalProps> = ({
  declaration,
  onClose,
}) => {
  useEffect(() => {
    if (!declaration) return;
    playBingoFanfare();
    try {
      confetti({
        particleCount: 160,
        spread: 100,
        origin: { y: 0.55 },
        colors: ['#D62828', '#F59E0B', '#FF9EB5', '#FFFDF9'],
      });
    } catch {
      // Confetti is optional
    }
  }, [declaration?.declaredAt]);

  if (!declaration || declaration.winners.length === 0) return null;

  const isTie = declaration.isTie && declaration.winners.length > 1;
  const topPodium = declaration.rankingSnapshot.slice(0, 3);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1215]/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="general-winner-modal-title"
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
          aria-label="Fechar comemoração"
          className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] hover:bg-[#F6E7D3] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#F59E0B] text-[#2B1215] border-2 border-[#4A0D12] retro-shadow-sm mb-4">
          <Crown className="w-8 h-8" />
        </div>

        <h2
          id="general-winner-modal-title"
          className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] tracking-tight"
        >
          {isTie ? '🏆 EMPATE NO 1º LUGAR GERAL!' : '🏆 CAMPEÃO GERAL DA FESTA!'}
        </h2>

        {declaration.isPartial && (
          <p className="mt-1.5 text-xs font-extrabold uppercase tracking-wider text-[#B45309]">
            Resultado declarado com jogos parciais
          </p>
        )}

        <div className="mt-4 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl px-5 py-5 retro-shadow-sm space-y-2">
          {declaration.winners.map((winner) => (
            <div key={winner.participantId} className="space-y-1">
              <p className="font-display text-3xl sm:text-4xl font-extrabold text-[#2B1215] break-words">
                {winner.name}
              </p>
              <p className="text-sm font-extrabold text-[#D62828] tabular-nums">
                {formatPoints(winner.total)} pts gerais · {winner.firstPlaces} 1º lugar(es) ·{' '}
                {winner.podiums} pódio(s)
              </p>
            </div>
          ))}

          <p className="pt-1 text-xs sm:text-sm font-semibold text-[#6E474B] italic flex items-center justify-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#F59E0B] shrink-0" />
            <span>
              {isTie
                ? 'Vitória dividida no placar consolidado da Alyne Games!'
                : 'Performance lendária em todas as brincadeiras da festa!'}
            </span>
          </p>
        </div>

        {topPodium.length > 0 && (
          <div className="mt-5 text-left bg-[#FFFDF9] border border-[#E4A59F] rounded-2xl p-4">
            <h3 className="font-display text-sm font-extrabold text-[#2B1215] flex items-center gap-2 mb-2.5">
              <Award className="w-4 h-4 text-[#D62828]" />
              <span>Pódio Oficial Consolidado</span>
            </h3>
            <ul className="divide-y divide-[#E4A59F]/50">
              {topPodium.map((entry) => (
                <li
                  key={entry.participantId}
                  className="py-2 flex items-center justify-between gap-2 text-sm"
                >
                  <span className="font-bold text-[#2B1215] truncate">
                    {entry.rank}º {entry.name}
                  </span>
                  <span className="font-mono text-xs font-extrabold text-[#D62828] shrink-0 tabular-nums">
                    {formatPoints(entry.total)} pts
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="retro-btn mt-6 w-full min-h-[50px] px-6 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Trophy className="w-5 h-5" />
          <span>Ver Ranking Geral</span>
        </button>
      </motion.div>
    </div>
  );
};
