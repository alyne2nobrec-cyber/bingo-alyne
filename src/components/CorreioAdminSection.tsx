import React, { useEffect, useState } from 'react';
import { Download, Edit3, Power, Trash2, Trophy } from 'lucide-react';
import {
  authorizeCorreioEditApi,
  declareCorreioWinnerApi,
  deleteCorreioAdminApi,
  exportCorreioResultsApi,
  fetchAdminCorreioApi,
  updateCorreioSettingsApi,
} from '../services/gamesApi';
import type { AdminCorreioState, CorreioSettings } from '../shared/games';

interface CorreioAdminSectionProps {
  adminToken: string;
  adminCorreioState: AdminCorreioState | null;
  onAdminCorreioUpdate: (next: AdminCorreioState) => void;
  onFeedback: (msg: string) => void;
}

export const CorreioAdminSection: React.FC<CorreioAdminSectionProps> = ({
  adminToken,
  adminCorreioState,
  onAdminCorreioUpdate,
  onFeedback,
}) => {
  const [busy, setBusy] = useState(false);
  const [tieRule, setTieRule] = useState<'none' | 'most_votes' | 'manual'>('none');
  const [manualWinners, setManualWinners] = useState<string[]>([]);

  useEffect(() => {
    fetchAdminCorreioApi(adminToken)
      .then(onAdminCorreioUpdate)
      .catch(() => {});
  }, [adminToken]);

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (successMsg) onFeedback(successMsg);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Erro ao atualizar Correio Elegante.');
    } finally {
      setBusy(false);
    }
  }

  async function patchSettings(partial: Partial<CorreioSettings>, msg?: string) {
    await runAction(async () => {
      const res = await updateCorreioSettingsApi(adminToken, partial);
      onAdminCorreioUpdate(res.adminState);
    }, msg);
  }

  async function handleExport() {
    await runAction(async () => {
      const data = await exportCorreioResultsApi(adminToken);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resultados-correio-do-caos-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }, 'Resultados exportados!');
  }

  if (!adminCorreioState) {
    return (
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm font-semibold text-[#6E474B]">
        Carregando painel do Correio Elegante do Caos...
      </div>
    );
  }

  const { settings, ranking } = adminCorreioState;
  const maxScore = ranking.length > 0 ? ranking[0].totalScore : 0;
  const tiedLeaders = ranking.filter((r) => r.totalScore === maxScore && maxScore > 0);
  const hasTie = tiedLeaders.length > 1;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Settings */}
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
              Configurações · Correio do Caos
            </h2>
            <span className="text-xs font-bold text-[#D62828] tabular-nums">
              {adminCorreioState.totalMessagesCount} msgs · {adminCorreioState.totalVotesCount} votos
            </span>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              patchSettings(
                { status: settings.status === 'open' ? 'closed' : 'open' },
                settings.status === 'open' ? 'Competição fechada.' : 'Competição aberta!',
              )
            }
            className={`w-full min-h-[46px] px-4 py-2 rounded-xl border-2 border-[#4A0D12] font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer ${
              settings.status === 'open' ? 'bg-[#D62828] text-white' : 'bg-[#FDF5EA] text-[#2B1215]'
            }`}
          >
            <Power className="w-4 h-4" />
            <span>{settings.status === 'open' ? 'Competição Aberta' : 'Competição Fechada'}</span>
          </button>

          <div className="space-y-2">
            {[
              {
                key: 'submissionsOpen' as const,
                label: 'Permitir envio de novas mensagens',
                val: settings.submissionsOpen,
              },
              {
                key: 'votingOpen' as const,
                label: 'Permitir votação (notas de 1 a 10)',
                val: settings.votingOpen,
              },
              {
                key: 'showAuthors' as const,
                label: 'Identificar autores durante a votação',
                val: settings.showAuthors,
              },
              {
                key: 'showRanking' as const,
                label: 'Exibir ranking e notas durante a competição',
                val: settings.showRanking,
              },
              {
                key: 'allowVoteEdit' as const,
                label: 'Permitir alterar nota antes do encerramento',
                val: settings.allowVoteEdit,
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] text-sm font-semibold text-[#2B1215] cursor-pointer"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.val}
                  disabled={busy}
                  onChange={(e) => patchSettings({ [item.key]: e.target.checked })}
                  className="w-5 h-5 accent-[#D62828]"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Winner & Export */}
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
          <h3 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#D62828]" />
            <span>Encerrar Votação &amp; Premiação</span>
          </h3>

          {hasTie && (
            <div className="bg-[#FFE3EA] border-2 border-[#D62828] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-extrabold text-[#D62828]">
                Empate detectado no 1º lugar ({maxScore} pts):{' '}
                {tiedLeaders.map((t) => t.authorName).join(', ')}
              </p>
              <select
                value={tieRule}
                onChange={(e) => setTieRule(e.target.value as 'none' | 'most_votes' | 'manual')}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] text-sm font-bold"
              >
                <option value="none">Declarar empate oficial</option>
                <option value="most_votes">Desempatar por maior quantidade de avaliações</option>
                <option value="manual">Escolher vencedor manualmente</option>
              </select>

              {tieRule === 'manual' && (
                <div className="flex flex-wrap gap-2">
                  {tiedLeaders.map((t) => {
                    const checked = manualWinners.includes(t.participantId);
                    return (
                      <label
                        key={t.participantId}
                        className="inline-flex items-center gap-1.5 text-xs font-bold bg-[#FFFDF9] border border-[#4A0D12] rounded-lg px-2.5 py-1.5 cursor-pointer"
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
                        <span>{t.authorName}</span>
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
              disabled={busy || adminCorreioState.messages.length === 0}
              onClick={() =>
                runAction(async () => {
                  const res = await declareCorreioWinnerApi(adminToken, tieRule, manualWinners);
                  onAdminCorreioUpdate(res.adminState);
                }, 'Vencedor do Correio Elegante do Caos declarado!')
              }
              className="retro-btn flex-1 min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D62828] disabled:opacity-50 text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Trophy className="w-4 h-4" />
              <span>Encerrar votação e declarar vencedor</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleExport}
              className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar resultados</span>
            </button>
          </div>

          {ranking.length > 0 && (
            <div className="pt-2 border-t border-[#E4A59F]/60 space-y-2 max-h-56 overflow-y-auto">
              <p className="text-xs font-bold text-[#6E474B]">Ranking atual</p>
              {ranking.map((r) => (
                <div key={r.messageId} className="flex items-center justify-between text-sm gap-2">
                  <span className="font-bold text-[#2B1215] truncate">
                    {r.rank}º {r.authorName}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#D62828] shrink-0">
                    {r.totalScore} pts ({r.voteCount} votos)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Messages Moderation List */}
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
        <h3 className="font-display text-xl font-extrabold text-[#2B1215]">
          Moderação de Mensagens ({adminCorreioState.messages.length})
        </h3>

        {adminCorreioState.messages.length === 0 ? (
          <p className="text-sm text-[#6E474B]">Nenhuma mensagem enviada até o momento.</p>
        ) : (
          <div className="divide-y divide-[#E4A59F]/60">
            {adminCorreioState.messages.map((msg) => (
              <div
                key={msg.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                    {msg.authorName} · {msg.totalScore ?? 0} pts ({msg.voteCount ?? 0} avaliações)
                  </p>
                  <p className="text-sm sm:text-base font-semibold text-[#2B1215] break-words">
                    “{msg.content}”
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const res = await authorizeCorreioEditApi(
                          adminToken,
                          msg.participantId,
                          !msg.canEdit,
                        );
                        onAdminCorreioUpdate(res.adminState);
                      }, msg.canEdit ? 'Permissão de edição removida.' : 'Edição autorizada para este participante!')
                    }
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl border border-[#4A0D12] text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                      msg.canEdit ? 'bg-[#FF9EB5] text-[#2B1215]' : 'bg-[#FDF5EA] text-[#2B1215]'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{msg.canEdit ? 'Edição liberada' : 'Autorizar edição'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(async () => {
                        const res = await deleteCorreioAdminApi(adminToken, msg.id);
                        onAdminCorreioUpdate(res.adminState);
                      }, 'Mensagem removida pela moderação.')
                    }
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border border-[#4A0D12] text-xs font-bold text-[#D62828] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remover</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
