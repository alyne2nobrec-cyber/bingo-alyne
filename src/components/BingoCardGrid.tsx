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
  allowLegacy5x5?: boolean;
  onToggleCell?: (index: number) => void;
}

const BINGO_LETTERS_3X3 = ['A', 'L', 'Y'] as const;
const BINGO_LETTERS_5X5 = ['B', 'I', 'N', 'G', 'O'] as const;

export const BingoCardGrid: React.FC<BingoCardGridProps> = ({
  cells,
  marked,
  winningLines = [],
  highlightedIndices,
  interactive = true,
  compactPreview = false,
  allowLegacy5x5 = false,
  onToggleCell,
}) => {
  const [lastFocusedPhrase, setLastFocusedPhrase] = useState<string | null>(null);
  const isLegacy5x5 = allowLegacy5x5 && cells.length === 25;
  const displayCells = isLegacy5x5 ? cells : cells.slice(0, 9);
  const freeIndex = isLegacy5x5 ? 12 : FREE_CELL_INDEX;
  const headers = isLegacy5x5 ? BINGO_LETTERS_5X5 : BINGO_LETTERS_3X3;
  const markedSet = new Set(marked);

  const highlightSet = new Set<number>(
    highlightedIndices ?? winningLines.flatMap((line) => line.indices),
  );

  return (
    <div className="w-full">
      {/* Column headers */}
      <div
        className={`grid ${isLegacy5x5 ? 'grid-cols-5' : 'grid-cols-3'} ${
          compactPreview ? 'gap-1 mb-1' : 'gap-2 sm:gap-3 mb-2 sm:mb-2.5'
        }`}
        aria-hidden="true"
      >
        {headers.map((letter) => (
          <div
            key={letter}
            className={`flex items-center justify-center rounded-lg bg-[#4A0D12] text-[#FDF5EA] font-display font-extrabold ${
              compactPreview ? 'h-6 text-xs' : 'h-8 sm:h-10 text-sm sm:text-base'
            }`}
          >
            {letter}
          </div>
        ))}
      </div>

      {/* 3x3 Grid */}
      <div
        className={`grid ${isLegacy5x5 ? 'grid-cols-5' : 'grid-cols-3'} ${
          compactPreview ? 'gap-1.5' : 'gap-2 sm:gap-3'
        }`}
        role="grid"
        aria-label={isLegacy5x5 ? 'Cartela de Bingo 5 por 5' : 'Cartela de Bingo 3 por 3'}
      >
        {displayCells.map((phrase, index) => {
          const isFree = index === freeIndex;
          const isMarked = isFree || markedSet.has(index);
          const isWinningCell = highlightSet.has(index);

          if (isFree) {
            return (
              <div
                key={index}
                role="gridcell"
                aria-label="Espaço central livre"
                className={`relative min-w-0 overflow-hidden flex flex-col items-center justify-center text-center rounded-xl sm:rounded-2xl border-2 select-none transition-transform duration-150 ${
                  compactPreview
                    ? isLegacy5x5
                      ? 'min-h-[48px] p-1 border-[#4A0D12]'
                      : 'min-h-[68px] p-1.5 border-[#4A0D12]'
                    : isLegacy5x5
                      ? 'min-h-[76px] sm:min-h-[100px] md:min-h-[112px] p-1.5 sm:p-2 border-[#4A0D12]'
                      : 'min-h-[104px] sm:min-h-[130px] md:min-h-[144px] p-2.5 sm:p-3.5 border-[#4A0D12]'
                } ${
                  isWinningCell
                    ? 'bg-[#D62828] ring-3 ring-[#F59E0B] text-white'
                    : 'bg-[#D62828] text-white'
                }`}
              >
                <div className="flex items-center gap-0.5 text-[#FF9EB5] mb-1" aria-hidden="true">
                  <Star className={compactPreview ? 'w-2.5 h-2.5 fill-current' : 'w-3.5 h-3.5 fill-current'} />
                  <Star className={compactPreview ? 'w-3 h-3 fill-current' : 'w-4 h-4 fill-current'} />
                  <Star className={compactPreview ? 'w-2.5 h-2.5 fill-current' : 'w-3.5 h-3.5 fill-current'} />
                </div>
                <span
                  className={`font-display font-extrabold tracking-tight leading-tight ${
                    compactPreview
                      ? isLegacy5x5
                        ? 'text-[10px]'
                        : 'text-xs'
                      : 'text-sm sm:text-base md:text-lg'
                  }`}
                >
                  {phrase}
                </span>
                {!compactPreview && (
                  <span className="mt-1 text-[10px] sm:text-xs font-medium text-[#FFE3EA] leading-tight hidden sm:block">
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
              className={`group relative min-w-0 overflow-hidden flex flex-col items-center justify-center text-center rounded-xl sm:rounded-2xl border-2 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A0D12] ${
                interactive ? 'cursor-pointer active:scale-[0.95]' : 'cursor-default'
              } ${
                compactPreview
                  ? isLegacy5x5
                    ? 'min-h-[48px] p-1'
                    : 'min-h-[68px] p-1.5'
                  : isLegacy5x5
                    ? 'min-h-[76px] sm:min-h-[100px] md:min-h-[112px] p-1.5 sm:p-2'
                    : 'min-h-[104px] sm:min-h-[130px] md:min-h-[144px] p-2.5 sm:p-3.5'
              } ${baseClasses}`}
            >
              {isMarked && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1.5 right-1.5 flex items-center justify-center rounded-full ${
                    isWinningCell
                      ? 'bg-[#F59E0B] text-[#2B1215]'
                      : 'bg-[#FFFDF9] text-[#D62828]'
                  } ${compactPreview ? 'w-3.5 h-3.5' : 'w-5 h-5 sm:w-6 sm:h-6'}`}
                >
                  <Check className={compactPreview ? 'w-2.5 h-2.5 stroke-[3]' : 'w-3.5 h-3.5 stroke-[3]'} />
                </span>
              )}

              <span
                className={`font-medium break-words hyphens-auto ${
                  compactPreview
                    ? isLegacy5x5
                      ? 'text-[9px] leading-[1.12]'
                      : 'text-[10.5px] leading-tight'
                    : isLegacy5x5
                      ? 'text-[10.5px] sm:text-xs md:text-[13px] leading-[1.18] sm:leading-snug'
                      : 'text-xs sm:text-sm md:text-[15px] leading-snug'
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
