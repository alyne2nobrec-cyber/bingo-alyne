import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Crown,
  Download,
  Eye,
  EyeOff,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
} from 'lucide-react';
import {
  declareGeneralWinnerApi,
  exportGeneralRankingApi,
  fetchAdminGeneralRankingApi,
  publishGeneralRankingApi,
  reopenGeneralRankingApi,
  updateGeneralRankingSettingsApi,
} from '../services/gamesApi';
import {
  GENERAL_RANKING_GAME_KEYS,
  GENERAL_RANKING_GAME_LABELS,
  type AdminGeneralRankingState,
  type GeneralRankingGameKey,
  type GeneralRankingMethod,
  type GeneralRankingSettings,
  type GeneralRankingTieBreakerRule,
} from '../shared/games';

interface GeneralRankingAdminSectionProps {
  adminToken: string;
  adminGeneralRankingState: AdminGeneralRankingState | null;
  onAdminGeneralRankingUpdate: (next: AdminGeneralRankingState) => void;
  onFeedback: (msg: string) => void;
}

const WEIGHT_OPTIONS = [0, 0.5, 1, 1.5, 2, 2.5, 3];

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

export const GeneralRankingAdminSection: React.FC<GeneralRankingAdminSectionProps> = ({
  adminToken,
  adminGeneralRankingState,
  onAdminGeneralRankingUpdate,
  onFeedback,
}) => {
  const [busy, setBusy] = useState(false);
  const [bingoPointsDraft, setBingoPointsDraft] = useState<string>('100');
  const [tieRule, setTieRule] = useState<GeneralRankingTieBreakerRule>('none');
  const [manualWinners, setManualWinners] = useState<string[]>([]);
  const [confirmReopen, setConfirmReopen] = useState(false);

  useEffect(() => {
    fetchAdminGeneralRankingApi(adminToken)
      .then((state) => {
        onAdminGeneralRankingUpdate(state);
        setBingoPointsDraft(String(state.settings.bingoPointsPerWin));
      })
      .catch(() => {});
  }, [adminToken]);

  useEffect(() => {
    if (adminGeneralRankingState) {
      setBingoPointsDraft(String(adminGeneralRankingState.settings.bingoPointsPerWin));
    }
  }, [adminGeneralRankingState?.settings.bingoPointsPerWin]);

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (successMsg) onFeedback(successMsg);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Erro ao atualizar Ranking Geral.');
    } finally {
      setBusy(false);
    }
  }

  async function patchSettings(partial: Partial<GeneralRankingSettings>, msg?: string) {
    await runAction(async () => {
      const res = await updateGeneralRankingSettingsApi(adminToken, partial);
      onAdminGeneralRankingUpdate(res.adminState);
    }, msg);
  }

  async function handleExportCsv() {
    await runAction(async () => {
      const data = await exportGeneralRankingApi(adminToken);
      const blob = new Blob([data.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename || `ranking-geral-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'CSV do Ranking Geral exportado!');
  }

  if (!adminGeneralRankingState) {
    return (
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm font-semibold text-[#6E474B]">
        Carregando placar consolidado do Ranking Geral...
      </div>
    );
  }

  const {
    settings,
    isPartial,
    games,
    ranking,
    tiedFirstPlaceIds,
    hasAutomaticTieAtFirst,
    winnerDeclaration,
  } = adminGeneralRankingState;

  const tiedLeaders = ranking.filter((entry) => tiedFirstPlaceIds.includes(entry.participantId));
  const topScore = ranking.length > 0 ? ranking[0].total : 0;
  const enabledGames = games.filter((g) => g.included);
  const isFrozenByDeclaration = winnerDeclaration !== null;

  return (
    <div className="space-y-6">
      {isPartial && (
        <div className="px-4 py-3.5 rounded-2xl bg-[#FEF3C7] border-2 border-[#D97706] text-xs sm:text-sm font-bold text-[#78350F] flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
          <span>
            Existem jogos habilitados ainda <strong>em andamento</strong>. O placar abaixo é{' '}
            <strong>PARCIAL</strong> até que todas as modalidades selecionadas sejam encerradas.
          </span>
        </div>
      )}

      {winnerDeclaration && (
        <div className="bg-gradient-to-r from-[#FFE3EA] to-[#FEF3C7] border-2 border-[#4A0D12] rounded-3xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828] flex items-center gap-1.5">
              <Crown className="w-4 h-4" />
              <span>
                {winnerDeclaration.isTie
                  ? 'Empate Oficial Declarado (Snapshot Salvo)'
                  : 'Vencedor Geral Declarado (Snapshot Salvo)'}
              </span>
            </p>
            <h3 className="font-display text-xl sm:text-2xl font-extrabold text-[#2B1215] break-words">
              🏆 {winnerDeclaration.winners.map((w) => w.name).join(' & ')} (
              {formatScore(winnerDeclaration.winners[0]?.total ?? 0)} pts)
            </h3>
            <p className="text-xs font-semibold text-[#6E474B]">
              Alterações futuras nos jogos não mudam este resultado oficial até você reabrir e recalcular.
            </p>
          </div>

          <div className="shrink-0">
            {!confirmReopen ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmReopen(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs sm:text-sm font-extrabold text-[#D62828] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reabrir / recalcular</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-[#FFFDF9] border-2 border-[#D62828] rounded-xl px-3 py-2">
                <span className="text-xs font-bold text-[#2B1215]">Limpar vencedor declarado?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmReopen(false);
                    runAction(async () => {
                      const res = await reopenGeneralRankingApi(adminToken);
                      onAdminGeneralRankingUpdate(res.adminState);
                    }, 'Declaração limpa! Ranking Geral reaberto para recálculo.');
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-[#D62828] text-white text-xs font-bold cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReopen(false)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#FDF5EA] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Configurações e Pesos */}
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
              <SlidersHorizontal className="w-5 h-5 text-[#D62828]" />
              <span>Regras &amp; Pesos dos Jogos</span>
            </h2>
            <span className="text-xs font-bold text-[#6E474B] tabular-nums">
              {enabledGames.length}/5 ativos
            </span>
          </div>

          {/* Método de consolidação */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold uppercase tracking-wider text-[#6E474B]">
              Método de pontuação
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  {
                    value: 'normalized',
                    title: 'Normalizado (padrão)',
                    desc: '(pontos ÷ maior do jogo) × 100 × peso',
                  },
                  {
                    value: 'placement',
                    title: 'Por colocação',
                    desc: '1º=10, 2º=7, 3º=5, 4º=3, 5º=2, part.=1 × peso',
                  },
                ] as Array<{ value: GeneralRankingMethod; title: string; desc: string }>
              ).map((opt) => {
                const active = settings.method === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={busy || isFrozenByDeclaration}
                    onClick={() =>
                      patchSettings({ method: opt.value }, `Método alterado para ${opt.title}.`)
                    }
                    className={`min-h-[56px] text-left p-3 rounded-xl border-2 transition-colors cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'bg-[#FFE3EA] border-[#D62828] text-[#2B1215]'
                        : 'bg-[#FDF5EA] border-[#E4A59F] text-[#2B1215] hover:border-[#4A0D12]'
                    }`}
                  >
                    <p className="font-display font-extrabold text-sm">{opt.title}</p>
                    <p className="text-[11px] font-semibold text-[#6E474B] mt-0.5">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pontos por Bingo */}
          <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-[#2B1215]">Pontos por Bingo validado</p>
              <p className="text-xs text-[#6E474B]">
                Cada vitória validada no Bingo vale este valor bruto (padrão 100).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={10000}
                step={10}
                disabled={busy || isFrozenByDeclaration}
                value={bingoPointsDraft}
                onChange={(e) => setBingoPointsDraft(e.target.value)}
                aria-label="Pontos por vitória no Bingo"
                className="w-24 min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] border-2 border-[#4A0D12] font-mono font-bold text-sm text-center tabular-nums"
              />
              <button
                type="button"
                disabled={busy || isFrozenByDeclaration}
                onClick={() =>
                  patchSettings(
                    { bingoPointsPerWin: Number(bingoPointsDraft) || 0 },
                    'Valor por Bingo atualizado!',
                  )
                }
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#D62828] disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
              >
                Aplicar
              </button>
            </div>
          </div>

          {/* Pesos e inclusão por jogo */}
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#6E474B]">
              Jogos incluídos e pesos (0 a 3, passo 0,5)
            </p>
            {GENERAL_RANKING_GAME_KEYS.map((key) => {
              const gameStatus = games.find((g) => g.key === key);
              const included = settings.includedGames[key];
              const weight = settings.weights[key];
              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#FDF5EA] border border-[#E4A59F]"
                >
                  <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={included}
                      disabled={busy || isFrozenByDeclaration}
                      onChange={(e) =>
                        patchSettings({
                          includedGames: {
                            ...settings.includedGames,
                            [key]: e.target.checked,
                          },
                        })
                      }
                      className="w-5 h-5 accent-[#D62828] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#2B1215] truncate">
                        {GENERAL_RANKING_GAME_LABELS[key]}
                      </p>
                      <p
                        className={`text-[11px] font-bold ${
                          gameStatus?.status === 'finished' ? 'text-[#15803D]' : 'text-[#B45309]'
                        }`}
                      >
                        {gameStatus?.statusLabel} · máx bruto {formatScore(gameStatus?.maxRawScore ?? 0)}
                      </p>
                    </div>
                  </label>

                  <select
                    aria-label={`Peso de ${GENERAL_RANKING_GAME_LABELS[key]}`}
                    value={weight}
                    disabled={busy || isFrozenByDeclaration || !included}
                    onChange={(e) =>
                      patchSettings({
                        weights: {
                          ...settings.weights,
                          [key]: Number(e.target.value),
                        },
                      })
                    }
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] font-mono font-bold text-xs sm:text-sm tabular-nums disabled:opacity-50"
                  >
                    {WEIGHT_OPTIONS.map((w) => (
                      <option key={w} value={w}>
                        {w === 0 ? '0 (Excluir)' : `Peso ×${w}`}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </div>

        {/* Publicação, Declaração do Vencedor e CSV */}
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#D62828]" />
            <span>Publicação &amp; Vencedor Geral</span>
          </h3>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(async () => {
                const res = await publishGeneralRankingApi(adminToken, !settings.published);
                onAdminGeneralRankingUpdate(res.adminState);
              }, settings.published ? 'Ranking Geral ocultado dos convidados.' : 'Ranking Geral publicado para todos os convidados!')
            }
            className={`w-full min-h-[48px] px-4 py-2.5 rounded-xl border-2 border-[#4A0D12] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer ${
              settings.published
                ? 'bg-[#DCFCE7] text-[#166534]'
                : 'bg-[#FDF5EA] text-[#2B1215] hover:bg-[#FFE3EA]'
            }`}
          >
            {settings.published ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>
              {settings.published
                ? 'Visível para convidados (clique para ocultar)'
                : 'Oculto para convidados (clique para publicar)'}
            </span>
          </button>

          <p className="text-xs text-[#6E474B]">
            Antes da publicação, os jogadores veem apenas o aviso de que o Ranking Geral será revelado pelo organizador, sem vazar pontos ocultos de nenhum jogo.
          </p>

          {hasAutomaticTieAtFirst && !isFrozenByDeclaration && (
            <div className="bg-[#FFE3EA] border-2 border-[#D62828] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-extrabold text-[#D62828]">
                Empate técnico mantido após os critérios automáticos ({formatScore(topScore)} pts):{' '}
                {tiedLeaders.map((t) => t.name).join(', ')}
              </p>

              <select
                value={tieRule}
                onChange={(e) => setTieRule(e.target.value as GeneralRankingTieBreakerRule)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] text-sm font-bold"
              >
                <option value="none">Declarar empate oficial (co-campeões)</option>
                <option value="manual">Escolher vencedor manualmente</option>
              </select>

              {tieRule === 'manual' && (
                <div className="flex flex-wrap gap-2">
                  {tiedLeaders.map((t) => {
                    const checked = manualWinners.includes(t.participantId);
                    return (
                      <label
                        key={t.participantId}
                        className="inline-flex items-center gap-1.5 text-xs font-bold bg-[#FFFDF9] border border-[#4A0D12] rounded-lg px-2.5 py-2 cursor-pointer min-h-[40px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setManualWinners((prev) =>
                              e.target.checked
                                ? [...prev, t.participantId]
                                : prev.filter((id) => id !== t.participantId),
                            )
                          }
                          className="accent-[#D62828]"
                        />
                        <span>{t.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={busy || isFrozenByDeclaration || topScore <= 0}
              onClick={() =>
                runAction(async () => {
                  const res = await declareGeneralWinnerApi(
                    adminToken,
                    hasAutomaticTieAtFirst ? tieRule : 'auto',
                    manualWinners,
                  );
                  onAdminGeneralRankingUpdate(res.adminState);
                }, 'Vencedor Geral declarado oficialmente com snapshot salvo!')
              }
              className="retro-btn flex-1 min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D62828] disabled:opacity-50 text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Crown className="w-4 h-4" />
              <span>
                {isFrozenByDeclaration ? 'Vencedor já declarado' : 'Declarar Vencedor Geral'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy || ranking.length === 0}
              onClick={handleExportCsv}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] disabled:opacity-50 border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tabela ao vivo completa */}
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-xl font-extrabold text-[#2B1215]">
            Prévia Ao Vivo · Todos os Participantes ({ranking.length})
          </h3>
          <span className="text-xs font-semibold text-[#6E474B]">
            Exibe pontos ponderados e brutos por modalidade
          </span>
        </div>

        {ranking.length === 0 ? (
          <p className="text-sm text-[#6E474B]">Nenhum participante registrado ainda.</p>
        ) : (
          <>
            {/* Mobile view */}
            <div className="space-y-2.5 md:hidden">
              {ranking.map((entry) => (
                <div
                  key={entry.participantId}
                  className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-extrabold text-sm text-[#2B1215] truncate">
                      {entry.rank}º {entry.name}
                    </span>
                    <span className="font-mono font-extrabold text-sm text-[#D62828] tabular-nums shrink-0">
                      {formatScore(entry.total)} pts
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
                    {GENERAL_RANKING_GAME_KEYS.map((key) => {
                      const b = entry.perGame[key];
                      const enabled = settings.includedGames[key] && settings.weights[key] > 0;
                      return (
                        <div
                          key={key}
                          className={`px-2 py-1 rounded-lg bg-[#FFFDF9] border border-[#E4A59F]/60 ${
                            enabled ? '' : 'opacity-50'
                          }`}
                        >
                          <span className="font-bold text-[#6E474B]">{SHORT_GAME_LABELS[key]}: </span>
                          <span className="font-bold text-[#2B1215]">{formatScore(b?.points ?? 0)}</span>
                          <span className="text-[#6E474B]"> ({formatScore(b?.raw ?? 0)})</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-[#4A0D12] text-xs font-extrabold text-[#6E474B]">
                    <th className="py-2 pr-3">Pos.</th>
                    <th className="py-2 px-3">Participante</th>
                    {GENERAL_RANKING_GAME_KEYS.map((key) => {
                      const enabled = settings.includedGames[key] && settings.weights[key] > 0;
                      return (
                        <th
                          key={key}
                          className={`py-2 px-2 text-right whitespace-nowrap ${
                            enabled ? '' : 'opacity-45 line-through'
                          }`}
                        >
                          {SHORT_GAME_LABELS[key]} (×{settings.weights[key]})
                        </th>
                      );
                    })}
                    <th className="py-2 px-2 text-right whitespace-nowrap">1ºs / Pódios</th>
                    <th className="py-2 pl-3 text-right whitespace-nowrap">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4A59F]/60 text-sm">
                  {ranking.map((entry) => (
                    <tr key={entry.participantId}>
                      <td className="py-2.5 pr-3 font-display font-extrabold text-[#D62828] tabular-nums">
                        {entry.rank}º
                      </td>
                      <td className="py-2.5 px-3 font-bold text-[#2B1215]">{entry.name}</td>
                      {GENERAL_RANKING_GAME_KEYS.map((key) => {
                        const b = entry.perGame[key];
                        const enabled = settings.includedGames[key] && settings.weights[key] > 0;
                        return (
                          <td
                            key={key}
                            className={`py-2.5 px-2 text-right tabular-nums ${
                              enabled ? '' : 'opacity-40'
                            }`}
                          >
                            <div className="font-bold text-[#2B1215]">
                              {formatScore(b?.points ?? 0)}
                            </div>
                            <div className="text-[11px] text-[#6E474B]">
                              bruto {formatScore(b?.raw ?? 0)}
                              {b?.gameRank ? ` · ${b.gameRank}º` : ''}
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-2 text-right text-xs font-bold text-[#6E474B] tabular-nums">
                        {entry.firstPlaces} / {entry.podiums}
                      </td>
                      <td className="py-2.5 pl-3 text-right font-display font-extrabold text-base text-[#D62828] tabular-nums">
                        {formatScore(entry.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
