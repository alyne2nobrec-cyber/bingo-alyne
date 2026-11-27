import React, { useState } from 'react';
import { Check, Star } from 'lucide-react';
import { FREE_CELL_INDEX, type WinningLine } from '../shared/bingo';

interface BingoCardGridProps {
  cells: string[];
  marked: number[];
  winningLines?: WinningLine[];
  highlightedIndices?: number[];
  interactive?: boolean;
  compactPreview?: boolean;
  onToggleCell?: (index: number) => void;
}

const BINGO_LETTERS = ['B', 'I', 'N', 'G', 'O'] as const;

export const BingoCardGrid: React.FC<BingoCardGridProps> = ({
  cells,
  marked,
  winningLines = [],
  highlightedIndices,
  interactive = true,
  compactPreview = false,
  onToggleCell,
}) => {
  const [lastFocusedPhrase, setLastFocusedPhrase] = useState<string | null>(null);
  const markedSet = new Set(marked);

  const highlightSet = new Set<number>(
    highlightedIndices ?? winningLines.flatMap((line) => line.indices),
  );

  return (
    <div className="w-full">
      {/* Column headers B-I-N-G-O */}
      <div
        className={`grid grid-cols-5 ${compactPreview ? 'gap-1 mb-1' : 'gap-1.5 sm:gap-2.5 mb-1.5 sm:mb-2'}`}
        aria-hidden="true"
      >
        {BINGO_LETTERS.map((letter) => (
          <div
            key={letter}
            className={`flex items-center justify-center rounded-lg bg-[#4A0D12] text-[#FDF5EA] font-display font-extrabold ${
              compactPreview ? 'h-6 text-xs' : 'h-7 sm:h-9 text-sm sm:text-base'
            }`}
          >
            {letter}
          </div>
        ))}
      </div>

      {/* 5x5 Grid */}
      <div
        className={`grid grid-cols-5 ${compactPreview ? 'gap-1' : 'gap-1.5 sm:gap-2.5'}`}
        role="grid"
        aria-label="Cartela de Bingo 5 por 5"
      >
        {cells.map((phrase, index) => {
          const isFree = index === FREE_CELL_INDEX;
          const isMarked = isFree || markedSet.has(index);
          const isWinningCell = highlightSet.has(index);

          if (isFree) {
            return (
              <div
                key={index}
                role="gridcell"
                aria-label="Espaço central livre"
                className={`relative min-w-0 overflow-hidden flex flex-col items-center justify-center text-center rounded-xl border-2 select-none transition-transform duration-150 ${
                  compactPreview
                    ? 'min-h-[48px] p-1 border-[#4A0D12]'
                    : 'min-h-[76px] sm:min-h-[100px] md:min-h-[112px] p-1.5 sm:p-2 border-[#4A0D12]'
                } ${
                  isWinningCell
                    ? 'bg-[#D62828] ring-3 ring-[#F59E0B] text-white'
                    : 'bg-[#D62828] text-white'
                }`}
              >
                <div className="flex items-center gap-0.5 text-[#FF9EB5] mb-0.5" aria-hidden="true">
                  <Star className={compactPreview ? 'w-2.5 h-2.5 fill-current' : 'w-3 h-3 fill-current'} />
                  <Star className={compactPreview ? 'w-3 h-3 fill-current' : 'w-3.5 h-3.5 fill-current'} />
                  <Star className={compactPreview ? 'w-2.5 h-2.5 fill-current' : 'w-3 h-3 fill-current'} />
                </div>
                <span
                  className={`font-display font-extrabold tracking-tight leading-tight ${
                    compactPreview ? 'text-[10px]' : 'text-xs sm:text-sm md:text-base'
                  }`}
                >
                  {phrase}
                </span>
                {!compactPreview && (
                  <span className="mt-0.5 text-[9px] sm:text-[10px] font-medium text-[#FFE3EA] leading-tight hidden sm:block">
                    Hoje é dia de celebrar!
                  </span>
                )}
              </div>
            );
          }

          const baseClasses = isWinningCell
            ? 'bg-[#D62828] border-[#F59E0B] text-white ring-2 sm:ring-3 ring-[#F59E0B] shadow-md'
            : isMarked
              ? 'bg-[#D62828] border-[#4A0D12] text-white'
              : 'bg-[#FFFDF9] border-[#E4A59F] text-[#2B1215] hover:border-[#D62828] hover:bg-[#FFF5F6]';

          return (
            <button
              key={index}
              type="button"
              disabled={!interactive}
              aria-pressed={isMarked}
              onClick={() => {
                setLastFocusedPhrase(phrase);
                if (interactive && onToggleCell) {
                  onToggleCell(index);
                }
              }}
              className={`group relative min-w-0 overflow-hidden flex flex-col items-center justify-center text-center rounded-xl border-2 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A0D12] ${
                interactive ? 'cursor-pointer active:scale-[0.95]' : 'cursor-default'
              } ${
                compactPreview
                  ? 'min-h-[48px] p-1'
                  : 'min-h-[76px] sm:min-h-[100px] md:min-h-[112px] p-1.5 sm:p-2'
              } ${baseClasses}`}
            >
              {isMarked && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1 right-1 flex items-center justify-center rounded-full ${
                    isWinningCell
                      ? 'bg-[#F59E0B] text-[#2B1215]'
                      : 'bg-[#FFFDF9] text-[#D62828]'
                  } ${compactPreview ? 'w-3.5 h-3.5' : 'w-4 h-4 sm:w-5 sm:h-5'}`}
                >
                  <Check className={compactPreview ? 'w-2.5 h-2.5 stroke-[3]' : 'w-3 h-3 stroke-[3]'} />
                </span>
              )}

              <span
                className={`font-medium break-words hyphens-auto ${
                  compactPreview
                    ? 'text-[9px] leading-[1.12]'
                    : 'text-[10.5px] sm:text-xs md:text-[13px] leading-[1.18] sm:leading-snug'
                } ${isMarked ? 'font-semibold pr-1' : ''}`}
              >
                {phrase}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tactile reading helper for small mobile screens */}
      {interactive && !compactPreview && lastFocusedPhrase && (
        <div className="mt-2.5 px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E4A59F] text-xs sm:text-sm text-[#2B1215] flex items-center justify-between gap-2 sm:hidden">
          <span className="text-[#6E474B] shrink-0 font-medium">Casa selecionada:</span>
          <span className="font-semibold text-right truncate">{lastFocusedPhrase}</span>
        </div>
      )}
    </div>
  );
};
