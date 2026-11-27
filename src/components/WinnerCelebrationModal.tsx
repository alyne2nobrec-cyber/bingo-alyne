import React, { useEffect } from 'react';
import confetti from 'canvas-confetti';
import { Award, Trophy, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { WinnerRecord } from '../shared/bingo';
import { playBingoFanfare } from '../utils/sound';

interface WinnerCelebrationModalProps {
  winner: WinnerRecord | null;
  winners: WinnerRecord[];
  onClose: () => void;
}

export const WinnerCelebrationModal: React.FC<WinnerCelebrationModalProps> = ({
  winner,
  winners,
  onClose,
}) => {
  const featured = winner || winners[0] || null;

  useEffect(() => {
    if (!featured) return;
    playBingoFanfare();
    try {
      confetti({
        particleCount: 130,
        spread: 90,
        origin: { y: 0.55 },
        colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
      });
    } catch {
      // Confetti is optional
    }
  }, [featured?.id]);

  if (!featured) return null;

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
          aria-label="Fechar comemoração"
          className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] hover:bg-[#F6E7D3] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm mb-4">
          <Trophy className="w-8 h-8" />
        </div>

        <h2
          id="winner-modal-title"
          className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] tracking-tight"
        >
          🏆 BINGO VALIDADO!
        </h2>

        <div className="mt-4 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl px-5 py-5 retro-shadow-sm">
          <p className="font-display text-3xl sm:text-4xl font-extrabold text-[#2B1215] break-words">
            {featured.participantName}
          </p>
          <p className="mt-2 text-sm sm:text-base font-semibold text-[#6E474B] italic">
            “Essa pessoa realmente veio preparada para competir.”
          </p>
          <p className="mt-3 text-xs font-bold text-[#D62828] tabular-nums">
            Rodada {featured.roundNumber} · {featured.winningLineLabel}
          </p>
        </div>

        {winners.length > 1 && (
          <div className="mt-5 text-left bg-[#FFFDF9] border border-[#E4A59F] rounded-2xl p-4">
            <h3 className="font-display text-sm font-extrabold text-[#2B1215] flex items-center gap-2 mb-2.5">
              <Award className="w-4 h-4 text-[#D62828]" />
              <span>Histórico de vencedores</span>
            </h3>
            <ul className="divide-y divide-[#E4A59F]/50 max-h-40 overflow-y-auto">
              {winners.map((w) => (
                <li
                  key={w.id}
                  className="py-2 flex items-center justify-between gap-2 text-sm"
                >
                  <span className="font-bold text-[#2B1215] truncate">{w.participantName}</span>
                  <span className="text-xs font-semibold text-[#6E474B] shrink-0 tabular-nums">
                    Rodada {w.roundNumber} · {w.winningLineLabel}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="retro-btn mt-6 w-full min-h-[50px] px-6 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
        >
          Continuar na festa
        </button>
      </motion.div>
    </div>
  );
};
