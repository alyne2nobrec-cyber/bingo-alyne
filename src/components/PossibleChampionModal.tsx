import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, CheckCircle2, Eye, Sparkles, Trophy } from 'lucide-react';
import { motion } from 'motion/react';
import type { Participant, WinningLine } from '../shared/bingo';
import { playBingoFanfare } from '../utils/sound';
import { BingoCardGrid } from './BingoCardGrid';

interface PossibleChampionModalProps {
  participant: Participant;
  winningLines: WinningLine[];
  onCloseToCard: () => void;
}

export const PossibleChampionModal: React.FC<PossibleChampionModalProps> = ({
  participant,
  winningLines,
  onCloseToCard,
}) => {
  const [presentationMode, setPresentationMode] = useState(false);

  useEffect(() => {
    playBingoFanfare();
    try {
      confetti({
        particleCount: 90,
        spread: 75,
        origin: { y: 0.6 },
        colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
      });
    } catch {
      // Confetti is optional in headless browsers
    }
  }, []);

  const primaryLine = participant.winningLine || winningLines[0] || null;
  const highlightIndices = primaryLine ? primaryLine.indices : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1215]/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="champion-title"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-xl bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-lg my-auto"
      >
        {/* Header Banner */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm mb-3">
            <Trophy className="w-7 h-7" />
          </div>

          <h2
            id="champion-title"
            className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] tracking-tight text-balance"
          >
            TEMOS UM POSSÍVEL CAMPEÃO!
          </h2>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm text-[#6E474B] font-semibold">
            <span className="text-base font-extrabold text-[#2B1215]">{participant.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-xs sm:text-sm">Código {participant.recoveryCode}</span>
            {primaryLine && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D62828] font-bold">{primaryLine.label}</span>
              </>
            )}
          </div>
        </div>

        {presentationMode ? (
          <div className="mt-5 space-y-4">
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-[#6E474B]">
                Mostre esta tela para a organizadora
              </p>
              <p className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-[#2B1215]">
                {participant.name}
              </p>
              <p className="mt-1 font-mono text-base font-bold text-[#D62828] tabular-nums">
                {participant.recoveryCode} · {primaryLine?.label ?? 'Bingo completo'}
              </p>
              {primaryLine && (
                <div className="mt-4 pt-3 border-t border-[#E4A59F]/60 text-left space-y-1.5">
                  <p className="text-xs font-bold text-[#6E474B]">
                    Frases da sequência vencedora:
                  </p>
                  <ul className="space-y-1 text-sm font-semibold text-[#2B1215]">
                    {primaryLine.indices.map((idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#D62828] shrink-0 mt-0.5" />
                        <span>{participant.card[idx]}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="bg-[#FFE3EA] border-2 border-[#4A0D12] rounded-2xl p-3.5 text-center text-sm font-semibold text-[#2B1215]">
              Aguardando validação da organizadora no painel oficial. Assim que ela confirmar, a comemoração aparece aqui!
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setPresentationMode(false)}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FFFDF9] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] cursor-pointer"
              >
                Ver cartela completa
              </button>
              <button
                type="button"
                onClick={onCloseToCard}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] font-semibold text-sm text-[#6E474B] cursor-pointer"
              >
                Voltar para a cartela
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-3 sm:p-4">
              <BingoCardGrid
                cells={participant.card}
                marked={participant.marked}
                highlightedIndices={highlightIndices}
                interactive={false}
                compactPreview
              />
            </div>

            <div className="bg-[#FFE3EA] border border-[#D62828]/40 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold text-[#2B1215] flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-[#D62828] shrink-0" />
              <span>
                Sua solicitação já foi enviada para a organizadora! Apresente a cartela para validação oficial.
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => setPresentationMode(true)}
                className="retro-btn flex-1 min-h-[52px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Eye className="w-5 h-5" />
                <span>Apresentar cartela ao organizador</span>
              </button>
              <button
                type="button"
                onClick={onCloseToCard}
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FFFDF9] hover:bg-[#F6E7D3] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar</span>
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};
