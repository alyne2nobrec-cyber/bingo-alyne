import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Crown,
  Lock,
  Medal,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import type { Participant } from '../shared/bingo';
import {
  GENERAL_RANKING_GAME_KEYS,
  type GeneralRankingEntry,
  type GeneralRankingGameKey,
  type PublicGeneralRankingState,
} from '../shared/games';
import { RetroBrandMark } from './RetroBrandMark';

interface GeneralRankingViewProps {
  participant: Participant;
  generalRankingState: PublicGeneralRankingState;
  onBackToHub: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
  onOpenCelebration?: () => void;
}

const SHORT_GAME_LABELS: Record<GeneralRankingGameKey, string> = {
  bingo: 'Bingo',
  quiz: 'Quiz',
  photos: 'Fotos',
  correio: 'Correio',
  alphabet: 'Alfabeto',
};

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

function getBestGameForEntry(
  entry: GeneralRankingEntry,
  enabledKeys: GeneralRankingGameKey[],
): { key: GeneralRankingGameKey; label: string; points: number } | null {
  let best: { key: GeneralRankingGameKey; label: string; points: number } | null = null;
  for (const key of enabledKeys) {
    const breakdown = entry.perGame[key];
    if (!breakdown || breakdown.points <= 0) continue;
    if (!best || breakdown.points > best.points) {
      best = {
        key,
        label: SHORT_GAME_LABELS[key],
        points: breakdown.points,
      };
    }
  }
  return best;
}

export const GeneralRankingView: React.FC<GeneralRankingViewProps> = ({
  participant,
  generalRankingState,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
  onOpenCelebration,
}) => {
  const {
    settings,
    published,
    isPartial,
    games,
    ranking,
    myEntry,
    totalParticipantsCount,
    winnerDeclaration,
  } = generalRankingState;

  const isVisible = (published || winnerDeclaration !== null) && ranking !== null;
  const enabledGames = games.filter((g) => g.included);
  const enabledKeys = enabledGames.map((g) => g.key);

  const methodLabel =
    (winnerDeclaration?.method ?? settings.method) === 'placement'
      ? 'Por colocação (10, 7, 5, 3, 2, 1 × peso)'
      : 'Normalizado (0–100 × peso)';

  // Diferença de pontos para a posição imediatamente acima no placar
  let gapToAbove: number | null = null;
  let aboveTargetName: string | null = null;
  if (ranking && myEntry && myEntry.rank > 1) {
    const strictlyAbove = ranking.filter((e) => e.rank < myEntry.rank);
    if (strictlyAbove.length > 0) {
      const closestAbove = strictlyAbove[strictlyAbove.length - 1];
      gapToAbove = Math.max(0, Math.round((closestAbove.total - myEntry.total) * 100) / 100);
      aboveTargetName = closestAbove.name;
    }
  }

  const myBestGame = myEntry ? getBestGameForEntry(myEntry, enabledKeys) : null;

  // Máximo de pontos possíveis por jogo (para barra de progresso relativa)
  const maxPointsPerGame: Record<GeneralRankingGameKey, number> = {
    bingo: 0,
    quiz: 0,
    photos: 0,
    correio: 0,
    alphabet: 0,
  };
  if (ranking) {
    for (const key of GENERAL_RANKING_GAME_KEYS) {
      maxPointsPerGame[key] = ranking.reduce(
        (max, entry) => Math.max(max, entry.perGame[key]?.points ?? 0),
        0,
      );
    }
  }

  const podiumEntries = ranking ? ranking.slice(0, 3) : [];

  return (
    <div className="min-h-[100dvh] flex flex-col pb-12">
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

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-5">
        {/* Cabeçalho do Módulo */}
        <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
              Placar Consolidado da Festa · {participant.name} ({participant.recoveryCode})
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] text-balance">
                Ranking Geral
              </h1>
              {isVisible && (
                <span
                  className={`text-xs font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-lg border ${
                    isPartial
                      ? 'bg-[#FEF3C7] text-[#92400E] border-[#D97706]'
                      : 'bg-[#DCFCE7] text-[#166534] border-[#16A34A]'
                  }`}
                >
                  {isPartial ? 'PARCIAL' : 'OFICIAL'}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#6E474B]">
              Critério: <strong className="text-[#2B1215]">{methodLabel}</strong> ·{' '}
              <span className="tabular-nums">{totalParticipantsCount} participantes na festa</span>
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-[#6E474B] shrink-0">
            <Users className="w-4 h-4 text-[#D62828]" />
            <span className="tabular-nums">{enabledGames.length} jogos somando pontos</span>
          </div>
        </section>

        {/* Status dos Jogos */}
        <section
          aria-label="Status das modalidades"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5"
        >
          {games.map((g) => (
            <div
              key={g.key}
              className={`rounded-2xl border-2 px-3.5 py-3 flex flex-col justify-between gap-1 ${
                g.included
                  ? 'bg-[#FFFDF9] border-[#4A0D12]'
                  : 'bg-[#F6E7D3]/60 border-[#E4A59F] opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-display font-extrabold text-xs sm:text-sm text-[#2B1215] truncate">
                  {SHORT_GAME_LABELS[g.key]}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#6E474B] tabular-nums shrink-0">
                  {g.included ? `×${g.weight}` : 'OFF'}
                </span>
              </div>
              <p
                className={`text-[11px] font-extrabold ${
                  !g.included
                    ? 'text-[#6E474B]'
                    : g.status === 'finished'
                      ? 'text-[#15803D]'
                      : 'text-[#B45309]'
                }`}
              >
                {!g.included ? 'Excluído' : g.statusLabel}
              </p>
            </div>
          ))}
        </section>

        {!isVisible ? (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-8 sm:p-10 retro-shadow-md text-center space-y-4">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-[#FFE3EA] text-[#D62828] border-2 border-[#4A0D12] retro-shadow-sm">
              <Lock className="w-8 h-8" />
            </div>
            <div className="max-w-md mx-auto space-y-2">
              <h2 className="font-display text-2xl font-extrabold text-[#2B1215]">
                Ranking geral será revelado pelo organizador
              </h2>
              <p className="text-sm text-[#6E474B] leading-relaxed">
                Enquanto as competições acontecem, o placar consolidado fica guardado nos bastidores para manter o suspense da grande final!
              </p>
            </div>
          </section>
        ) : (
          <>
            {isPartial && (
              <div className="px-4 py-3.5 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-xs sm:text-sm font-bold text-[#78350F] flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                <span>
                  Placar <strong>PARCIAL</strong>: alguns jogos incluídos ainda estão em andamento e podem alterar as posições finais.
                </span>
              </div>
            )}

            {/* Banner do Vencedor Geral Oficial */}
            {winnerDeclaration && (
              <section className="bg-gradient-to-br from-[#FFE3EA] via-[#FFFDF9] to-[#FEF3C7] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-[#F59E0B] text-[#2B1215] border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                    <Crown className="w-6 h-6" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828]">
                      {winnerDeclaration.isTie
                        ? 'Empate Oficial no 1º Lugar Geral'
                        : 'Vencedor Geral Declarado'}
                    </p>
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] break-words">
                      🏆 {winnerDeclaration.winners.map((w) => w.name).join(' & ')}
                    </h2>
                    <p className="text-xs sm:text-sm font-bold text-[#6E474B] tabular-nums">
                      {formatScore(winnerDeclaration.winners[0]?.total ?? 0)} pontos gerais · Declarado em{' '}
                      {new Date(winnerDeclaration.declaredAt).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>

                {onOpenCelebration && (
                  <button
                    type="button"
                    onClick={onOpenCelebration}
                    className="retro-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Ver celebração</span>
                  </button>
                )}
              </section>
            )}

            {/* Card "Sua posição" */}
            {myEntry && (
              <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828]">
                      Sua posição no ranking geral
                    </p>
                    <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#2B1215]">
                      {myEntry.rank}º lugar · {myEntry.name}
                    </h2>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-xs font-semibold text-[#6E474B]">Total geral</p>
                    <p className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828]">
                      {formatScore(myEntry.total)} pts
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5">
                    <p className="text-xs font-semibold text-[#6E474B]">Conquistas</p>
                    <p className="mt-0.5 font-display font-extrabold text-base text-[#2B1215] tabular-nums">
                      {myEntry.firstPlaces} 1º lugar(es) · {myEntry.podiums} pódio(s)
                    </p>
                  </div>

                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5">
                    <p className="text-xs font-semibold text-[#6E474B]">Seu melhor jogo</p>
                    <p className="mt-0.5 font-display font-extrabold text-base text-[#2B1215] tabular-nums">
                      {myBestGame
                        ? `${myBestGame.label} (${formatScore(myBestGame.points)} pts)`
                        : 'Ainda sem pontos'}
                    </p>
                  </div>

                  <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5">
                    <p className="text-xs font-semibold text-[#6E474B]">
                      {myEntry.rank === 1 ? 'Liderança' : 'Para subir de posição'}
                    </p>
                    <p className="mt-0.5 font-display font-extrabold text-base text-[#2B1215] tabular-nums">
                      {myEntry.rank === 1
                        ? 'Você está no topo!'
                        : gapToAbove !== null && gapToAbove > 0
                          ? `Faltam ${formatScore(gapToAbove)} pts para ${aboveTargetName}`
                          : 'Empatado em pontos (desempate técnico)'}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Top 3 Pódio */}
            {podiumEntries.length > 0 && (
              <section aria-label="Pódio Top 3" className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {podiumEntries.map((entry, idx) => {
                  const isFirst = entry.rank === 1;
                  const medalColor =
                    entry.rank === 1
                      ? 'bg-[#F59E0B] text-[#2B1215]'
                      : entry.rank === 2
                        ? 'bg-[#E5E7EB] text-[#2B1215]'
                        : 'bg-[#FDBA74] text-[#2B1215]';

                  return (
                    <div
                      key={entry.participantId}
                      className={`rounded-3xl border-2 border-[#4A0D12] p-5 flex flex-col justify-between gap-3 ${
                        isFirst
                          ? 'bg-[#FFE3EA]/65 retro-shadow-md sm:order-none'
                          : 'bg-[#FFFDF9] retro-shadow-sm'
                      } ${idx === 0 ? '' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border-2 border-[#4A0D12] font-display font-extrabold text-sm tabular-nums ${medalColor}`}
                        >
                          {entry.rank === 1 ? (
                            <Trophy className="w-4 h-4" />
                          ) : (
                            <Medal className="w-4 h-4" />
                          )}
                          <span>{entry.rank}º lugar</span>
                        </span>
                        <span className="font-mono text-xs font-bold text-[#6E474B] tabular-nums">
                          {entry.firstPlaces}× 1º · {entry.podiums} pódios
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display text-xl font-extrabold text-[#2B1215] truncate">
                          {entry.name}
                        </h3>
                        <p className="font-display text-2xl font-extrabold text-[#D62828] tabular-nums mt-0.5">
                          {formatScore(entry.total)} pts
                        </p>
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Placar Completo (Desktop + Mobile) */}
            <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-4 sm:p-6 retro-shadow-md space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
                  <Award className="w-5 h-5 text-[#D62828]" />
                  <span>Classificação Completa</span>
                </h2>
                <span className="text-xs font-semibold text-[#6E474B] tabular-nums">
                  {ranking.length} participantes
                </span>
              </div>

              {ranking.length === 0 ? (
                <p className="text-sm text-[#6E474B] py-4 text-center">
                  Nenhum participante registrado até o momento.
                </p>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="space-y-3 md:hidden">
                    {ranking.map((entry) => {
                      const isMe = entry.participantId === participant.id;
                      return (
                        <div
                          key={entry.participantId}
                          className={`rounded-2xl border-2 p-4 space-y-3 ${
                            isMe
                              ? 'bg-[#FFE3EA]/60 border-[#D62828]'
                              : 'bg-[#FDF5EA]/70 border-[#4A0D12]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-display font-extrabold text-lg text-[#D62828] tabular-nums shrink-0">
                                {entry.rank}º
                              </span>
                              <span className="font-display font-extrabold text-base text-[#2B1215] truncate">
                                {entry.name}
                                {isMe ? ' (você)' : ''}
                              </span>
                            </div>
                            <span className="font-display font-extrabold text-lg text-[#2B1215] tabular-nums shrink-0">
                              {formatScore(entry.total)} pts
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2">
                            {enabledGames.map((g) => {
                              const b = entry.perGame[g.key];
                              const maxPts = maxPointsPerGame[g.key];
                              const pct =
                                maxPts > 0 && b ? Math.min(100, Math.round((b.points / maxPts) * 100)) : 0;
                              return (
                                <div key={g.key} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs tabular-nums">
                                    <span className="font-bold text-[#6E474B]">
                                      {SHORT_GAME_LABELS[g.key]}
                                      {b?.gameRank ? ` (${b.gameRank}º)` : ''}
                                    </span>
                                    <span className="font-bold text-[#2B1215]">
                                      {formatScore(b?.points ?? 0)} pts{' '}
                                      <span className="font-normal text-[#6E474B]">
                                        (bruto {formatScore(b?.raw ?? 0)})
                                      </span>
                                    </span>
                                  </div>
                                  <div className="h-2 w-full rounded-full bg-[#F6E7D3] overflow-hidden border border-[#E4A59F]/60">
                                    <div
                                      className="h-full bg-[#D62828] rounded-full transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b-2 border-[#4A0D12] text-xs font-extrabold text-[#6E474B]">
                          <th className="py-2.5 pr-3">Pos.</th>
                          <th className="py-2.5 px-3">Participante</th>
                          {enabledGames.map((g) => (
                            <th key={g.key} className="py-2.5 px-2.5 text-right whitespace-nowrap">
                              {SHORT_GAME_LABELS[g.key]} (×{g.weight})
                            </th>
                          ))}
                          <th className="py-2.5 px-2.5 text-right whitespace-nowrap">1ºs / Pódios</th>
                          <th className="py-2.5 pl-3 text-right whitespace-nowrap">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4A59F]/60 text-sm">
                        {ranking.map((entry) => {
                          const isMe = entry.participantId === participant.id;
                          return (
                            <tr
                              key={entry.participantId}
                              className={isMe ? 'bg-[#FFE3EA]/55 font-bold' : ''}
                            >
                              <td className="py-3 pr-3 font-display font-extrabold text-[#D62828] tabular-nums">
                                {entry.rank}º
                              </td>
                              <td className="py-3 px-3 font-bold text-[#2B1215]">
                                {entry.name}
                                {isMe && (
                                  <span className="ml-1.5 text-xs font-extrabold text-[#D62828]">
                                    (você)
                                  </span>
                                )}
                              </td>
                              {enabledGames.map((g) => {
                                const b = entry.perGame[g.key];
                                const maxPts = maxPointsPerGame[g.key];
                                const pct =
                                  maxPts > 0 && b
                                    ? Math.min(100, Math.round((b.points / maxPts) * 100))
                                    : 0;
                                return (
                                  <td key={g.key} className="py-3 px-2.5 text-right tabular-nums">
                                    <div className="inline-flex flex-col items-end min-w-[76px] gap-1">
                                      <span className="font-bold text-[#2B1215]">
                                        {formatScore(b?.points ?? 0)}
                                      </span>
                                      <div className="w-16 h-1.5 rounded-full bg-[#F6E7D3] overflow-hidden">
                                        <div
                                          className="h-full bg-[#D62828] rounded-full"
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                      <span className="text-[11px] font-medium text-[#6E474B]">
                                        bruto {formatScore(b?.raw ?? 0)}
                                      </span>
                                    </div>
                                  </td>
                                );
                              })}
                              <td className="py-3 px-2.5 text-right text-xs font-bold text-[#6E474B] tabular-nums">
                                {entry.firstPlaces} / {entry.podiums}
                              </td>
                              <td className="py-3 pl-3 text-right font-display font-extrabold text-base text-[#D62828] tabular-nums">
                                {formatScore(entry.total)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
};
