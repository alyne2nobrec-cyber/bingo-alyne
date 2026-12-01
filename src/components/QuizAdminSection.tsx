import React, { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  Trophy,
  Unlock,
  Users,
  Zap,
} from 'lucide-react';
import {
  controlQuizApi,
  createQuizQuestionApi,
  deleteQuizQuestionApi,
  fetchAdminQuizApi,
  updateQuizQuestionApi,
  updateQuizSettingsApi,
} from '../services/gamesApi';
import { isFirestorePermissionError } from '../services/gamesFirestore';
import type { AdminQuizState, QuizQuestion, QuizTimerDuration } from '../shared/games';

interface QuizAdminSectionProps {
  adminToken: string;
  adminQuizState: AdminQuizState | null;
  onAdminQuizUpdate: (next: AdminQuizState) => void;
  onFeedback: (msg: string) => void;
  onPermissionDenied?: () => void;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

export const QuizAdminSection: React.FC<QuizAdminSectionProps> = ({
  adminToken,
  adminQuizState,
  onAdminQuizUpdate,
  onFeedback,
  onPermissionDenied,
}) => {
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<[string, string, string, string]>(['', '', '', '']);
  const [correctIndex, setCorrectIndex] = useState<0 | 1 | 2 | 3>(0);
  const [funFact, setFunFact] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    fetchAdminQuizApi(adminToken)
      .then(onAdminQuizUpdate)
      .catch((err) => {
        if (isFirestorePermissionError(err)) {
          onPermissionDenied?.();
        }
      });
  }, [adminToken]);

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (successMsg) onFeedback(successMsg);
    } catch (err) {
      if (isFirestorePermissionError(err)) {
        onPermissionDenied?.();
        onFeedback(
          'Publique as regras atualizadas do Firestore no Console do Firebase para salvar as perguntas.',
        );
      } else {
        onFeedback(err instanceof Error ? err.message : 'Erro ao executar ação do Quiz.');
      }
    } finally {
      setBusy(false);
    }
  }

  function openNewForm() {
    setEditingId(null);
    setPrompt('');
    setOptions(['', '', '', '']);
    setCorrectIndex(0);
    setFunFact('');
    setShowForm(true);
  }

  function openEditForm(q: QuizQuestion) {
    setEditingId(q.id);
    setPrompt(q.prompt);
    setOptions([...q.options] as [string, string, string, string]);
    setCorrectIndex(q.correctIndex);
    setFunFact(q.funFact || '');
    setShowForm(true);
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    await runAction(async () => {
      if (editingId) {
        const res = await updateQuizQuestionApi(adminToken, editingId, {
          prompt,
          options,
          correctIndex,
          funFact,
        });
        onAdminQuizUpdate(res.adminState);
      } else {
        const res = await createQuizQuestionApi(adminToken, {
          prompt,
          options,
          correctIndex,
          funFact,
        });
        onAdminQuizUpdate(res.adminState);
      }
      setShowForm(false);
      setEditingId(null);
    }, editingId ? 'Pergunta atualizada!' : 'Nova pergunta adicionada ao Quiz!');
  }

  if (!adminQuizState) {
    return (
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm font-semibold text-[#6E474B]">
        Carregando painel do Quiz...
      </div>
    );
  }

  const isOpen = adminQuizState.status === 'open';

  return (
    <div className="space-y-6">
      {/* Overview + Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                Status:{' '}
                <span className="text-[#D62828]">
                  {isOpen ? 'Aberto durante o evento' : 'Encerrado · Pódio exibido'}
                </span>
              </p>
              <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                Controle do Quiz
              </h2>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2B1215] tabular-nums">
              <Users className="w-4 h-4 text-[#D62828]" />
              <span>
                {adminQuizState.participantsCompletedCount}/{adminQuizState.participantsStartedCount} concluíram
              </span>
            </div>
          </div>

          <p className="text-sm text-[#6E474B] leading-relaxed">
            Os convidados entram quando quiserem durante a festa e respondem às{' '}
            <strong className="text-[#2B1215]">{adminQuizState.totalQuestions} perguntas</strong> no
            próprio ritmo. Quando quiser consagrar os vencedores, clique em encerrar para travar novas
            respostas e mostrar o pódio oficial.
          </p>

          <div className="flex flex-wrap gap-2.5">
            {isOpen ? (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'finish');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Quiz encerrado! Pódio final exibido para todos os participantes.')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>Encerrar Quiz e Exibir Pódio</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'reopen');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Quiz reaberto! Convidados podem continuar respondendo.')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#FF9EB5] text-[#2B1215] font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Unlock className="w-4 h-4" />
                <span>Reabrir Quiz</span>
              </button>
            )}
          </div>

          <div className="pt-2 border-t border-[#E4A59F]/60">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl text-sm font-bold text-[#D62828] hover:bg-[#FFE3EA] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Reiniciar Quiz (zerar respostas e placar)</span>
              </button>
            ) : (
              <div className="bg-[#FFE3EA] border border-[#D62828] rounded-xl p-3 space-y-2">
                <p className="text-xs font-bold text-[#2B1215]">
                  Isso apaga todas as respostas e o placar atual e reabre o Quiz (as perguntas continuam salvas).
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmReset(false);
                      runAction(async () => {
                        const res = await controlQuizApi(adminToken, 'reset');
                        onAdminQuizUpdate(res.adminState);
                      }, 'Quiz reiniciado!');
                    }}
                    className="flex-1 min-h-[40px] rounded-lg bg-[#D62828] text-white text-xs font-bold cursor-pointer"
                  >
                    Sim, reiniciar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="flex-1 min-h-[40px] rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Settings */}
        <div className="lg:col-span-6 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
            Regras do Quiz
          </h3>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] cursor-pointer">
            <div className="flex items-center gap-2 text-sm font-bold text-[#2B1215]">
              <Eye className="w-4 h-4 text-[#D62828] shrink-0" />
              <span>Revelar resposta correta após cada pergunta</span>
            </div>
            <input
              type="checkbox"
              checked={adminQuizState.settings.revealAnswersImmediately}
              onChange={(e) =>
                runAction(async () => {
                  const res = await updateQuizSettingsApi(adminToken, {
                    revealAnswersImmediately: e.target.checked,
                  });
                  onAdminQuizUpdate(res.adminState);
                })
              }
              className="w-5 h-5 accent-[#D62828]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] cursor-pointer">
            <div className="flex items-center gap-2 text-sm font-bold text-[#2B1215]">
              <Trophy className="w-4 h-4 text-[#D62828] shrink-0" />
              <span>Mostrar ranking para os convidados durante o evento</span>
            </div>
            <input
              type="checkbox"
              checked={adminQuizState.settings.showRanking}
              onChange={(e) =>
                runAction(async () => {
                  const res = await updateQuizSettingsApi(adminToken, {
                    showRanking: e.target.checked,
                  });
                  onAdminQuizUpdate(res.adminState);
                })
              }
              className="w-5 h-5 accent-[#D62828]"
            />
          </label>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#6E474B]">
              Cronômetro individual por pergunta (opcional)
            </p>
            <div className="grid grid-cols-5 gap-2">
              {([0, 10, 15, 20, 30] as QuizTimerDuration[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await updateQuizSettingsApi(adminToken, { timerSeconds: sec });
                      onAdminQuizUpdate(res.adminState);
                    }, sec === 0 ? 'Cronômetro desativado (ritmo livre).' : `Cronômetro individual definido para ${sec}s.`)
                  }
                  className={`min-h-[44px] rounded-xl border-2 font-mono font-extrabold text-xs sm:text-sm cursor-pointer ${
                    adminQuizState.settings.timerSeconds === sec
                      ? 'bg-[#D62828] text-white border-[#4A0D12]'
                      : 'bg-[#FDF5EA] text-[#2B1215] border-[#E4A59F]'
                  }`}
                >
                  {sec === 0 ? 'Livre' : `${sec}s`}
                </button>
              ))}
            </div>
          </div>

          {adminQuizState.settings.timerSeconds > 0 && (
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] cursor-pointer">
              <div className="flex items-center gap-2 text-sm font-bold text-[#2B1215]">
                <Zap className="w-4 h-4 text-[#D62828]" />
                <span>Bônus de velocidade (até +50 pts)</span>
              </div>
              <input
                type="checkbox"
                checked={adminQuizState.settings.speedBonusEnabled}
                onChange={(e) =>
                  runAction(async () => {
                    const res = await updateQuizSettingsApi(adminToken, {
                      speedBonusEnabled: e.target.checked,
                    });
                    onAdminQuizUpdate(res.adminState);
                  })
                }
                className="w-5 h-5 accent-[#D62828]"
              />
            </label>
          )}
        </div>
      </div>

      {/* Ranking */}
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
            Ranking do Quiz ({adminQuizState.ranking.length})
          </h3>
          <span className="text-xs font-bold text-[#6E474B] tabular-nums">
            {adminQuizState.participantsStartedCount} iniciaram · {adminQuizState.participantsCompletedCount} concluíram
          </span>
        </div>
        {adminQuizState.ranking.length === 0 ? (
          <p className="text-sm text-[#6E474B]">Nenhuma pontuação registrada ainda.</p>
        ) : (
          <div className="max-h-64 overflow-y-auto divide-y divide-[#E4A59F]/60">
            {adminQuizState.ranking.map((r) => (
              <div key={r.participantId} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                <span className="font-bold text-[#2B1215] truncate">
                  {r.rank}º {r.name}{' '}
                  <span className="text-xs font-semibold text-[#6E474B]">
                    ({r.answeredCount}/{adminQuizState.totalQuestions})
                  </span>
                </span>
                <span className="font-mono font-bold tabular-nums text-[#D62828] shrink-0">
                  {r.score} pts · {r.correctCount} acertos
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Questions Bank Editor */}
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-xl font-extrabold text-[#2B1215]">
              Banco de Perguntas ({adminQuizState.questions.length})
            </h3>
            <p className="text-xs sm:text-sm text-[#6E474B]">
              As perguntas iniciais são exemplos editáveis. Personalize, adicione ou remova como quiser!
            </p>
          </div>
          <button
            type="button"
            onClick={openNewForm}
            className="retro-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova pergunta</span>
          </button>
        </div>

        {showForm && (
          <form
            onSubmit={handleSaveQuestion}
            className="bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <h4 className="font-display text-lg font-extrabold text-[#2B1215]">
              {editingId ? 'Editar pergunta' : 'Nova pergunta'}
            </h4>

            <div>
              <label className="block text-xs font-bold text-[#2B1215] mb-1">Enunciado</label>
              <input
                type="text"
                required
                maxLength={260}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ex: Qual lugar a Alyne sonha em visitar?"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {LETTERS.map((letter, idx) => (
                <div key={letter} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#2B1215]">
                      Alternativa {letter}
                    </label>
                    <label className="inline-flex items-center gap-1 text-xs font-bold text-[#D62828] cursor-pointer">
                      <input
                        type="radio"
                        name="correct-option"
                        checked={correctIndex === idx}
                        onChange={() => setCorrectIndex(idx as 0 | 1 | 2 | 3)}
                        className="accent-[#D62828]"
                      />
                      <span>Correta</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={options[idx]}
                    onChange={(e) => {
                      const next = [...options] as [string, string, string, string];
                      next[idx] = e.target.value;
                      setOptions(next);
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2B1215] mb-1">
                Curiosidade exibida após responder (opcional)
              </label>
              <input
                type="text"
                maxLength={200}
                value={funFact}
                onChange={(e) => setFunFact(e.target.value)}
                placeholder="Ex: Ela fala dessa história até hoje!"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] text-sm"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Salvar pergunta</span>
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#4A0D12] font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-[#E4A59F]/60">
          {adminQuizState.questions.map((q, idx) => {
            const stats = adminQuizState.questionStats[q.id];
            const totalAns = stats?.totalAnswers ?? 0;
            const correctAns = stats?.correctCount ?? 0;
            const pct = totalAns > 0 ? Math.round((correctAns / totalAns) * 100) : 0;
            return (
              <div key={q.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                    Pergunta {idx + 1} · Correta: {LETTERS[q.correctIndex]}
                    {q.isExample ? ' · Exemplo editável' : ''}
                    {totalAns > 0 ? ` · ${totalAns} respostas (${pct}% de acertos)` : ''}
                  </p>
                  <p className="font-bold text-sm sm:text-base text-[#2B1215]">{q.prompt}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditForm(q)}
                    aria-label="Editar pergunta"
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FDF5EA] border border-[#4A0D12] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || adminQuizState.questions.length <= 1}
                    onClick={() =>
                      runAction(async () => {
                        const res = await deleteQuizQuestionApi(adminToken, q.id);
                        onAdminQuizUpdate(res.adminState);
                      }, 'Pergunta excluída.')
                    }
                    aria-label="Excluir pergunta"
                    className="min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border border-[#4A0D12] text-xs font-bold text-[#D62828] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
