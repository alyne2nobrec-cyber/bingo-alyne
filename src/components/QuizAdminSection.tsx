import React, { useEffect, useState } from 'react';
import {
  Check,
  Edit3,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  Square,
  Trash2,
  Trophy,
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
import type { AdminQuizState, QuizQuestion, QuizTimerDuration } from '../shared/games';

interface QuizAdminSectionProps {
  adminToken: string;
  adminQuizState: AdminQuizState | null;
  onAdminQuizUpdate: (next: AdminQuizState) => void;
  onFeedback: (msg: string) => void;
}

const LETTERS = ['A', 'B', 'C', 'D'] as const;

export const QuizAdminSection: React.FC<QuizAdminSectionProps> = ({
  adminToken,
  adminQuizState,
  onAdminQuizUpdate,
  onFeedback,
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
      .catch(() => {});
  }, [adminToken]);

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (successMsg) onFeedback(successMsg);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Erro ao executar ação do Quiz.');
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
        Carregando painel do Quiz ao vivo...
      </div>
    );
  }

  const currentQ = adminQuizState.questions[adminQuizState.currentQuestionIndex] || null;
  const phaseLabel =
    adminQuizState.phase === 'waiting'
      ? 'Sala de espera'
      : adminQuizState.phase === 'question_live'
        ? 'Pergunta ao vivo'
        : adminQuizState.phase === 'question_revealed'
          ? 'Resposta revelada'
          : adminQuizState.phase === 'paused'
            ? 'Pausado'
            : 'Competição encerrada';

  return (
    <div className="space-y-6">
      {/* Live Control & Settings Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Host Live Controller */}
        <div className="lg:col-span-7 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                Status: <span className="text-[#D62828]">{phaseLabel}</span> · Pergunta{' '}
                {adminQuizState.currentQuestionIndex + 1} de {adminQuizState.questions.length}
              </p>
              <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                Controle ao Vivo do Quiz
              </h2>
            </div>

            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2B1215] tabular-nums">
              <Users className="w-4 h-4 text-[#D62828]" />
              <span>{adminQuizState.connectedCount} conectados</span>
            </div>
          </div>

          {currentQ && (
            <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4 space-y-2.5">
              <p className="font-display font-extrabold text-base text-[#2B1215]">
                {currentQ.prompt}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {currentQ.options.map((opt, idx) => {
                  const count = adminQuizState.questionStats.countsByOption[idx] ?? 0;
                  const isCorrect = currentQ.correctIndex === idx;
                  return (
                    <div
                      key={idx}
                      className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                        isCorrect
                          ? 'bg-[#FFE3EA] border-[#D62828] font-bold text-[#2B1215]'
                          : 'bg-[#FFFDF9] border-[#E4A59F] text-[#6E474B]'
                      }`}
                    >
                      <span className="truncate">
                        {LETTERS[idx]}. {opt}
                      </span>
                      <span className="font-mono font-extrabold tabular-nums shrink-0">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                Total de respostas recebidas nesta pergunta: {adminQuizState.questionStats.totalAnswers}
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2.5">
            {adminQuizState.phase === 'waiting' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'start_quiz');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Quiz iniciado! Pergunta 1 enviada para todos os celulares.')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Iniciar Quiz (Pergunta 1)</span>
              </button>
            )}

            {adminQuizState.phase === 'question_live' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'end_question');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Pergunta encerrada e resposta revelada!')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4" />
                <span>Encerrar pergunta agora</span>
              </button>
            )}

            {(adminQuizState.phase === 'question_revealed' ||
              adminQuizState.phase === 'waiting') && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'next_question');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Avançado para a próxima pergunta!')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#FF9EB5] text-[#2B1215] font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>
                  {adminQuizState.currentQuestionIndex + 1 >= adminQuizState.questions.length
                    ? 'Ir para o Pódio Final'
                    : 'Avançar para próxima'}
                </span>
              </button>
            )}

            {adminQuizState.phase !== 'paused' && adminQuizState.phase !== 'finished' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'pause');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Quiz pausado.')
                }
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center gap-2 cursor-pointer"
              >
                <Pause className="w-4 h-4" />
                <span>Pausar</span>
              </button>
            )}

            {adminQuizState.phase === 'paused' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'resume');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Quiz retomado!')
                }
                className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Retomar Quiz</span>
              </button>
            )}

            {adminQuizState.phase !== 'finished' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await controlQuizApi(adminToken, 'finish');
                    onAdminQuizUpdate(res.adminState);
                  }, 'Competição encerrada! Pódio exibido para todos.')
                }
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-sm text-[#D62828] inline-flex items-center gap-2 cursor-pointer"
              >
                <Trophy className="w-4 h-4" />
                <span>Encerrar competição</span>
              </button>
            )}
          </div>
        </div>

        {/* Quiz Settings & Reset */}
        <div className="lg:col-span-5 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
            Configurações do Quiz
          </h3>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#6E474B]">Cronômetro por pergunta</p>
            <div className="grid grid-cols-4 gap-2">
              {([10, 15, 20, 30] as QuizTimerDuration[]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      await updateQuizSettingsApi(adminToken, { timerSeconds: sec });
                      onAdminQuizUpdate(await fetchAdminQuizApi(adminToken));
                    }, `Cronômetro definido para ${sec} segundos.`)
                  }
                  className={`min-h-[44px] rounded-xl border-2 font-mono font-extrabold text-sm cursor-pointer ${
                    adminQuizState.settings.timerSeconds === sec
                      ? 'bg-[#D62828] text-white border-[#4A0D12]'
                      : 'bg-[#FDF5EA] text-[#2B1215] border-[#E4A59F]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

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
                  await updateQuizSettingsApi(adminToken, { speedBonusEnabled: e.target.checked });
                  onAdminQuizUpdate(await fetchAdminQuizApi(adminToken));
                })
              }
              className="w-5 h-5 accent-[#D62828]"
            />
          </label>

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
                  Isso apaga respostas e placar atual e volta para a sala de espera (as perguntas continuam salvas).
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
      </div>

      {/* Connected Participants + Ranking */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
            Participantes conectados ({adminQuizState.connectedParticipants.length})
          </h3>
          {adminQuizState.connectedParticipants.length === 0 ? (
            <p className="text-sm text-[#6E474B]">Nenhum convidado conectado no momento.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {adminQuizState.connectedParticipants.map((cp) => (
                <span
                  key={cp.id}
                  className="text-xs font-bold text-[#2B1215] bg-[#FDF5EA] border border-[#E4A59F] rounded-lg px-2.5 py-1"
                >
                  {cp.name} ({cp.recoveryCode})
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 space-y-3">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
            Ranking do Quiz ({adminQuizState.ranking.length})
          </h3>
          {adminQuizState.ranking.length === 0 ? (
            <p className="text-sm text-[#6E474B]">Nenhuma pontuação registrada ainda.</p>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-[#E4A59F]/60">
              {adminQuizState.ranking.map((r) => (
                <div key={r.participantId} className="py-2 flex items-center justify-between text-sm">
                  <span className="font-bold text-[#2B1215]">
                    {r.rank}º {r.name}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#D62828]">
                    {r.score} pts · {r.correctCount} acertos
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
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
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2B1215] mb-1">
                Curiosidade exibida após revelar (opcional)
              </label>
              <input
                type="text"
                maxLength={200}
                value={funFact}
                onChange={(e) => setFunFact(e.target.value)}
                placeholder="Ex: Ela fala dessa história até hoje!"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] text-sm"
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
          {adminQuizState.questions.map((q, idx) => (
            <div key={q.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-bold text-[#6E474B] tabular-nums">
                  Pergunta {idx + 1} · Correta: {LETTERS[q.correctIndex]}
                  {q.isExample ? ' · Exemplo editável' : ''}
                  {idx === adminQuizState.currentQuestionIndex ? ' · Atual' : ''}
                </p>
                <p className="font-bold text-sm sm:text-base text-[#2B1215]">{q.prompt}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await controlQuizApi(adminToken, 'start_question', idx);
                      onAdminQuizUpdate(res.adminState);
                    }, `Pergunta ${idx + 1} iniciada ao vivo!`)
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FF9EB5] border border-[#4A0D12] text-xs font-extrabold text-[#2B1215] cursor-pointer"
                >
                  Lançar agora
                </button>
                <button
                  type="button"
                  onClick={() => openEditForm(q)}
                  aria-label="Editar pergunta"
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FDF5EA] border border-[#4A0D12] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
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
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border border-[#4A0D12] text-xs font-bold text-[#D62828] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
