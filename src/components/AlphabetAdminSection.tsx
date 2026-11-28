import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Clock,
  Dices,
  Merge,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Undo2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  endAlphabetRoundApi,
  fetchAdminAlphabetApi,
  nextAlphabetRoundApi,
  publishAlphabetRoundApi,
  resetAlphabetGameApi,
  reviewAlphabetRoundApi,
  startAlphabetRoundApi,
  suggestAlphabetAiReviewApi,
  updateAlphabetLettersApi,
  updateAlphabetSettingsApi,
} from '../services/gamesApi';
import {
  ALPHABET_SCORING_CONFIG,
  type AdminAlphabetState,
  type AlphabetAiSuggestion,
} from '../shared/games';

interface AlphabetAdminSectionProps {
  adminToken: string;
  adminAlphabetState: AdminAlphabetState | null;
  clockOffsetMs: number;
  onAdminAlphabetUpdate: (next: AdminAlphabetState) => void;
  onFeedback: (msg: string) => void;
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AlphabetAdminSection: React.FC<AlphabetAdminSectionProps> = ({
  adminToken,
  adminAlphabetState,
  clockOffsetMs,
  onAdminAlphabetUpdate,
  onFeedback,
}) => {
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<Record<string, AlphabetAiSuggestion>>({});
  const [durationDraft, setDurationDraft] = useState<number>(
    ALPHABET_SCORING_CONFIG.defaultRoundMinutes,
  );
  const [lettersDraft, setLettersDraft] = useState<string[]>(['A', 'B', 'C', 'D', 'E']);
  const [lettersDirty, setLettersDirty] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [rankingTab, setRankingTab] = useState<'round' | 'cumulative'>('round');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    fetchAdminAlphabetApi(adminToken)
      .then(onAdminAlphabetUpdate)
      .catch(() => {});
  }, [adminToken]);

  useEffect(() => {
    if (!adminAlphabetState) return;
    setDurationDraft(adminAlphabetState.durationMinutes);
    if (!lettersDirty) {
      setLettersDraft(adminAlphabetState.letters);
    }
  }, [adminAlphabetState?.roundNumber, adminAlphabetState?.letters.join(','), adminAlphabetState?.durationMinutes]);

  useEffect(() => {
    setLettersDirty(false);
    setAiSuggestions({});
    setMergeTargets({});
  }, [adminAlphabetState?.roundNumber]);

  const isRunning =
    adminAlphabetState?.status === 'running' && adminAlphabetState.endsAt !== null;

  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [isRunning]);

  const remainingMs = useMemo(() => {
    if (!isRunning || !adminAlphabetState?.endsAt) return 0;
    const serverEst = nowMs + clockOffsetMs;
    return Math.max(0, adminAlphabetState.endsAt - serverEst);
  }, [isRunning, adminAlphabetState?.endsAt, nowMs, clockOffsetMs]);

  async function runAction(fn: () => Promise<void>, successMsg?: string) {
    setBusy(true);
    try {
      await fn();
      if (successMsg) onFeedback(successMsg);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Erro ao atualizar Corrida do Alfabeto.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAiSuggest() {
    setAiBusy(true);
    try {
      const res = await suggestAlphabetAiReviewApi(adminToken);
      const map: Record<string, AlphabetAiSuggestion> = {};
      for (const s of res.suggestions) {
        map[`${s.letter.toUpperCase()}:${s.word.toLowerCase()}`] = s;
      }
      setAiSuggestions(map);
      const flagged = res.suggestions.filter((s) => !s.isHouseholdItem).length;
      onFeedback(
        flagged > 0
          ? `IA analisou as respostas e sinalizou ${flagged} palavra(s) suspeita(s) para sua conferência.`
          : 'IA analisou as respostas: todas parecem itens de casa válidos!',
      );
    } catch (err) {
      onFeedback(
        err instanceof Error ? err.message : 'Não foi possível consultar as sugestões de IA.',
      );
    } finally {
      setAiBusy(false);
    }
  }

  if (!adminAlphabetState) {
    return (
      <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-6 text-center text-sm font-semibold text-[#6E474B]">
        Carregando painel da Corrida do Alfabeto...
      </div>
    );
  }

  const statusLabel =
    adminAlphabetState.status === 'waiting'
      ? 'Aguardando início'
      : adminAlphabetState.status === 'running'
        ? 'Rodada em andamento'
        : adminAlphabetState.status === 'closed'
          ? 'Encerrada · Em revisão'
          : 'Resultado publicado';

  return (
    <div className="space-y-6">
      {/* Top Round Control & Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Status, Letters & Lifecycle Controls */}
        <section className="lg:col-span-7 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#D62828] tabular-nums">
                Rodada {adminAlphabetState.roundNumber} · {statusLabel}
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#2B1215]">
                Corrida do Alfabeto (Ao Vivo)
              </h2>
            </div>

            <div className="flex items-center gap-4 text-xs sm:text-sm font-bold text-[#2B1215] tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#D62828]" />
                <span>{adminAlphabetState.connectedCount} online</span>
              </span>
              {isRunning && (
                <span className="inline-flex items-center gap-1.5 font-mono text-lg text-[#D62828]">
                  <Clock className="w-4 h-4" />
                  <span>{formatCountdown(remainingMs)}</span>
                </span>
              )}
            </div>
          </div>

          {/* 5 Letters Config */}
          <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs sm:text-sm font-extrabold text-[#2B1215]">
                Letras da rodada {adminAlphabetState.roundNumber}
              </p>
              {adminAlphabetState.status === 'waiting' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await updateAlphabetLettersApi(adminToken, { reroll: true });
                      setLettersDirty(false);
                      onAdminAlphabetUpdate(res.adminState);
                    }, 'Novas 5 letras sorteadas!')
                  }
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs font-extrabold text-[#2B1215] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Dices className="w-4 h-4 text-[#D62828]" />
                  <span>Sortear de novo</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {lettersDraft.map((letter, idx) => (
                <input
                  key={idx}
                  type="text"
                  maxLength={1}
                  disabled={adminAlphabetState.status !== 'waiting' || busy}
                  value={letter}
                  aria-label={`Letra ${idx + 1}`}
                  onChange={(e) => {
                    const val = e.target.value
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .replace(/[^a-zA-Z]/g, '')
                      .toUpperCase()
                      .slice(0, 1);
                    setLettersDirty(true);
                    setLettersDraft((prev) => prev.map((item, i) => (i === idx ? val : item)));
                  }}
                  className="h-14 sm:h-16 text-center rounded-2xl bg-[#FFFDF9] border-2 border-[#4A0D12] font-display text-2xl sm:text-3xl font-extrabold text-[#D62828] focus:border-[#D62828] focus:outline-none disabled:bg-[#F6E7D3] disabled:text-[#2B1215]"
                />
              ))}
            </div>

            {adminAlphabetState.status === 'waiting' && lettersDirty && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setLettersDraft(adminAlphabetState.letters);
                    setLettersDirty(false);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                >
                  Cancelar edição
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await updateAlphabetLettersApi(adminToken, {
                        letters: lettersDraft,
                        durationMinutes: durationDraft,
                      });
                      setLettersDirty(false);
                      onAdminAlphabetUpdate(res.adminState);
                    }, 'Letras da rodada salvas!')
                  }
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Salvar letras</span>
                </button>
              </div>
            )}
          </div>

          {/* Duration & Strict Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5 space-y-1.5">
              <label
                htmlFor="alphabet-duration"
                className="block text-xs font-extrabold text-[#2B1215]"
              >
                Duração da rodada (1 a 20 min)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="alphabet-duration"
                  type="number"
                  min={ALPHABET_SCORING_CONFIG.minRoundMinutes}
                  max={ALPHABET_SCORING_CONFIG.maxRoundMinutes}
                  disabled={adminAlphabetState.status !== 'waiting' || busy}
                  value={durationDraft}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    setDurationDraft(num);
                  }}
                  onBlur={() => {
                    if (
                      adminAlphabetState.status === 'waiting' &&
                      durationDraft !== adminAlphabetState.durationMinutes &&
                      durationDraft >= ALPHABET_SCORING_CONFIG.minRoundMinutes &&
                      durationDraft <= ALPHABET_SCORING_CONFIG.maxRoundMinutes
                    ) {
                      runAction(async () => {
                        const res = await updateAlphabetSettingsApi(adminToken, {
                          durationMinutes: durationDraft,
                        });
                        onAdminAlphabetUpdate(res.adminState);
                      });
                    }
                  }}
                  className="w-24 min-h-[44px] px-3 rounded-xl bg-[#FFFDF9] border-2 border-[#4A0D12] font-mono font-extrabold text-base text-center disabled:opacity-65"
                />
                <span className="text-xs font-semibold text-[#6E474B]">minutos</span>
              </div>
            </div>

            <div className="bg-[#FDF5EA] border border-[#E4A59F] rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#2B1215]">Modo estrito</p>
                <p className="text-[11px] text-[#6E474B] leading-snug">
                  {adminAlphabetState.strictMode
                    ? 'Ligado: rejeita direto o que não está no dicionário.'
                    : 'Desligado: permite enviar fora do dicionário para sua revisão.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={adminAlphabetState.strictMode}
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await updateAlphabetSettingsApi(adminToken, {
                      strictMode: !adminAlphabetState.strictMode,
                    });
                    onAdminAlphabetUpdate(res.adminState);
                  }, !adminAlphabetState.strictMode ? 'Modo estrito ativado!' : 'Modo estrito desativado!')
                }
                className={`min-h-[44px] min-w-[68px] px-3 rounded-xl border-2 border-[#4A0D12] font-display font-extrabold text-xs cursor-pointer shrink-0 transition-colors ${
                  adminAlphabetState.strictMode
                    ? 'bg-[#D62828] text-white'
                    : 'bg-[#FFFDF9] text-[#2B1215]'
                }`}
              >
                {adminAlphabetState.strictMode ? 'Ligado' : 'Desligado'}
              </button>
            </div>
          </div>

          {/* Primary Lifecycle Buttons */}
          <div className="flex flex-wrap gap-2.5 pt-1">
            {adminAlphabetState.status === 'waiting' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    if (lettersDirty) {
                      await updateAlphabetLettersApi(adminToken, {
                        letters: lettersDraft,
                        durationMinutes: durationDraft,
                      });
                      setLettersDirty(false);
                    }
                    const res = await startAlphabetRoundApi(adminToken, durationDraft);
                    onAdminAlphabetUpdate(res.adminState);
                  }, `Rodada ${adminAlphabetState.roundNumber} iniciada!`)
                }
                className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5" />
                <span>Iniciar rodada</span>
              </button>
            )}

            {adminAlphabetState.status === 'running' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await endAlphabetRoundApi(adminToken);
                    onAdminAlphabetUpdate(res.adminState);
                  }, 'Rodada encerrada! Revise as respostas abaixo antes de publicar.')
                }
                className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Encerrar agora</span>
              </button>
            )}

            {adminAlphabetState.status === 'closed' && (
              <>
                <a
                  href="#alphabet-review-section"
                  className="min-h-[50px] px-4 py-3 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-display font-extrabold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2"
                >
                  <span>Revisar respostas</span>
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      const res = await publishAlphabetRoundApi(adminToken);
                      onAdminAlphabetUpdate(res.adminState);
                    }, `Resultado da Rodada ${adminAlphabetState.roundNumber} publicado!`)
                  }
                  className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trophy className="w-5 h-5" />
                  <span>Publicar resultado</span>
                </button>
              </>
            )}

            {adminAlphabetState.status === 'published' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    const res = await nextAlphabetRoundApi(adminToken);
                    onAdminAlphabetUpdate(res.adminState);
                  }, 'Nova rodada preparada com 5 novas letras!')
                }
                className="retro-btn flex-1 min-h-[50px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-sm sm:text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                <span>Nova rodada</span>
              </button>
            )}

            {!confirmReset ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmReset(true)}
                className="min-h-[50px] px-4 py-3 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-xs sm:text-sm text-[#D62828] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Zerar jogo</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-[#FFE3EA] border-2 border-[#D62828] rounded-xl px-3 py-1.5">
                <span className="text-xs font-bold text-[#2B1215]">Zerar tudo?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmReset(false);
                    runAction(async () => {
                      const res = await resetAlphabetGameApi(adminToken);
                      setLettersDirty(false);
                      onAdminAlphabetUpdate(res.adminState);
                    }, 'Corrida do Alfabeto zerada para a Rodada 1.');
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#D62828] text-white text-xs font-extrabold cursor-pointer"
                >
                  Sim
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold cursor-pointer"
                >
                  Não
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right: Live Monitor */}
        <aside className="lg:col-span-5 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-extrabold text-[#2B1215]">
              Monitor ao vivo
            </h3>
            <span className="text-xs font-bold text-[#6E474B] tabular-nums">
              {adminAlphabetState.totalAnswersCount} respostas enviadas
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#6E474B]">Envios por letra</p>
            <div className="grid grid-cols-5 gap-2">
              {adminAlphabetState.letterProgress.map((item) => (
                <div
                  key={item.letter}
                  className="rounded-xl bg-[#FDF5EA] border border-[#E4A59F] p-2.5 text-center tabular-nums"
                >
                  <p className="font-display text-lg font-extrabold text-[#D62828]">
                    {item.letter}
                  </p>
                  <p className="font-mono text-xs font-bold text-[#2B1215]">
                    {item.count}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-2 border-t border-[#E4A59F]/60 space-y-2">
            <p className="text-xs font-bold text-[#6E474B] tabular-nums">
              Completaram as 5 letras ({adminAlphabetState.completedPlayers.length})
            </p>
            {adminAlphabetState.completedPlayers.length === 0 ? (
              <p className="text-xs text-[#6E474B]">Ninguém completou a cartela ainda.</p>
            ) : (
              <ul className="max-h-40 overflow-y-auto divide-y divide-[#E4A59F]/50 text-xs">
                {adminAlphabetState.completedPlayers.map((player, idx) => (
                  <li
                    key={player.participantId}
                    className="py-1.5 flex items-center justify-between gap-2 tabular-nums"
                  >
                    <span className="font-bold text-[#2B1215] truncate">
                      {idx + 1}º {player.name}
                    </span>
                    <span className="font-mono text-[#6E474B] shrink-0">
                      {Math.round(player.elapsedMs / 1000)}s
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* Review Section (for closed / published rounds) */}
      {adminAlphabetState.status !== 'waiting' && (
        <section
          id="alphabet-review-section"
          className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-extrabold text-[#2B1215]">
                Revisão e Agrupamento por Letra (Rodada {adminAlphabetState.roundNumber})
              </h3>
              <p className="text-xs sm:text-sm text-[#6E474B]">
                Aprove palavras fora do dicionário, invalide o que não for item de casa ou mescle variações (ex.: “tv” + “televisão”). Os pontos recalculam na hora!
              </p>
            </div>

            <button
              type="button"
              disabled={aiBusy || adminAlphabetState.totalAnswersCount === 0}
              onClick={handleAiSuggest}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFE3EA] hover:bg-[#FF9EB5]/50 disabled:opacity-50 border-2 border-[#4A0D12] font-display font-extrabold text-xs sm:text-sm text-[#2B1215] inline-flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Sparkles className="w-4 h-4 text-[#D62828]" />
              <span>{aiBusy ? 'Consultando IA...' : 'Sugerir validação com IA'}</span>
            </button>
          </div>

          <div className="space-y-4">
            {adminAlphabetState.reviewByLetter.map((letterSection) => {
              const otherGroups = letterSection.groups;

              return (
                <div
                  key={letterSection.letter}
                  className="bg-[#FDF5EA]/70 border-2 border-[#4A0D12]/30 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-10 h-10 rounded-xl bg-[#D62828] text-white border-2 border-[#4A0D12] font-display text-xl font-extrabold flex items-center justify-center shrink-0">
                        {letterSection.letter}
                      </span>
                      <div>
                        <p className="font-display font-extrabold text-base text-[#2B1215]">
                          Letra {letterSection.letter}
                        </p>
                        <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                          {letterSection.submittedCount} enviadas · {letterSection.validCount} válidas na pontuação
                        </p>
                      </div>
                    </div>
                  </div>

                  {letterSection.groups.length === 0 ? (
                    <p className="text-xs sm:text-sm text-[#6E474B]">
                      Nenhuma resposta enviada para a letra {letterSection.letter}.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {letterSection.groups.map((group) => {
                        const mergeSelectKey = `${letterSection.letter}:${group.groupKey}`;
                        const mergeChoices = otherGroups.filter(
                          (g) => g.groupKey !== group.groupKey,
                        );
                        const selectedTarget =
                          mergeTargets[mergeSelectKey] || mergeChoices[0]?.groupKey || '';

                        return (
                          <div
                            key={group.groupKey}
                            className="bg-[#FFFDF9] border border-[#E4A59F] rounded-xl p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="font-display text-base sm:text-lg font-extrabold text-[#2B1215]">
                                  {group.displayWord}
                                </span>
                                <span className="text-xs font-mono font-bold text-[#D62828] tabular-nums">
                                  ({group.count}x)
                                </span>
                                {group.hasUnverified && (
                                  <span className="inline-flex items-center gap-1 text-xs font-bold text-[#92400E] bg-[#FEF3C7] border border-[#F59E0B] rounded-md px-2 py-0.5">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    <span>⚠ fora do dicionário</span>
                                  </span>
                                )}
                                {group.hasMergedVariations && (
                                  <span className="text-xs font-semibold text-[#6E474B]">
                                    Variações: {group.variations.join(', ')}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {mergeChoices.length > 0 && (
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      aria-label={`Mesclar ${group.displayWord} com outra palavra`}
                                      value={selectedTarget}
                                      onChange={(e) =>
                                        setMergeTargets((prev) => ({
                                          ...prev,
                                          [mergeSelectKey]: e.target.value,
                                        }))
                                      }
                                      className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#FDF5EA] border border-[#4A0D12] text-xs font-semibold text-[#2B1215]"
                                    >
                                      {mergeChoices.map((choice) => (
                                        <option key={choice.groupKey} value={choice.groupKey}>
                                          Mesclar com “{choice.displayWord}”
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={busy || !selectedTarget}
                                      onClick={() =>
                                        runAction(async () => {
                                          const res = await reviewAlphabetRoundApi(adminToken, {
                                            action: 'merge',
                                            letter: letterSection.letter,
                                            sourceKey: group.groupKey,
                                            targetKey: selectedTarget,
                                          });
                                          onAdminAlphabetUpdate(res.adminState);
                                        }, 'Variações mescladas!')
                                      }
                                      className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#FDF5EA] hover:bg-[#FFE3EA] border border-[#4A0D12] text-xs font-bold text-[#2B1215] inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Merge className="w-3.5 h-3.5 text-[#D62828]" />
                                      <span>Mesclar</span>
                                    </button>
                                  </div>
                                )}

                                {group.hasMergedVariations && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      runAction(async () => {
                                        // Unmerge all variations pointing to this groupKey
                                        const mergedSources = Object.entries(
                                          adminAlphabetState.merges[letterSection.letter] || {},
                                        )
                                          .filter(([, target]) => target === group.groupKey)
                                          .map(([source]) => source);
                                        for (const sourceKey of mergedSources) {
                                          const res = await reviewAlphabetRoundApi(adminToken, {
                                            action: 'unmerge',
                                            letter: letterSection.letter,
                                            sourceKey,
                                          });
                                          onAdminAlphabetUpdate(res.adminState);
                                        }
                                      }, 'Mesclagem desfeita.')
                                    }
                                    className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#FFFDF9] border border-[#E4A59F] text-xs font-bold text-[#6E474B] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Undo2 className="w-3.5 h-3.5" />
                                    <span>Separar</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Individual Players in Group */}
                            <div className="divide-y divide-[#E4A59F]/50 pt-1">
                              {group.answers.map((item) => {
                                const aiTip =
                                  aiSuggestions[
                                    `${letterSection.letter.toUpperCase()}:${item.word.toLowerCase()}`
                                  ];

                                return (
                                  <div
                                    key={item.id}
                                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                                  >
                                    <div className="min-w-0 space-y-0.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-bold text-[#2B1215]">
                                          {item.participantName}
                                        </span>
                                        <span className="text-[#6E474B]">→</span>
                                        <span className="font-semibold text-[#2B1215]">
                                          “{item.word}”
                                        </span>
                                        {item.dictionaryStatus === 'unverified' && (
                                          <span
                                            className={`text-[11px] font-bold px-1.5 py-0.5 rounded border ${
                                              item.adminApproved
                                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                                : item.invalidatedByAdmin
                                                  ? 'bg-red-50 text-red-800 border-red-300'
                                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                                            }`}
                                          >
                                            {item.adminApproved
                                              ? '⚠ fora do dicionário (aprovada)'
                                              : item.invalidatedByAdmin
                                                ? 'Invalidada'
                                                : '⚠ fora do dicionário'}
                                          </span>
                                        )}
                                        {item.dictionaryStatus === 'verified' &&
                                          item.invalidatedByAdmin && (
                                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded border bg-red-50 text-red-800 border-red-300">
                                              Invalidada
                                            </span>
                                          )}
                                      </div>

                                      <p className="text-xs text-[#6E474B] tabular-nums">
                                        {item.isValidForScoring
                                          ? `Chegada #${item.speedPosition} · Raridade ${item.rarityPoints} + Velocidade ${item.speedPoints} = ${item.totalPoints} pts`
                                          : item.invalidatedByAdmin
                                            ? '0 pts — marcada como inválida'
                                            : '0 pts — aguarda aprovação (fora do dicionário)'}
                                      </p>

                                      {aiTip && (
                                        <p
                                          className={`text-xs font-semibold ${
                                            aiTip.isHouseholdItem
                                              ? 'text-emerald-800'
                                              : 'text-[#D62828]'
                                          }`}
                                        >
                                          IA sugere:{' '}
                                          {aiTip.isHouseholdItem
                                            ? 'Parece item de casa'
                                            : 'Não parece item de casa'}{' '}
                                          ({aiTip.reason})
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {item.dictionaryStatus === 'unverified' &&
                                        !item.adminApproved &&
                                        !item.invalidatedByAdmin && (
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                              runAction(async () => {
                                                const res = await reviewAlphabetRoundApi(
                                                  adminToken,
                                                  { action: 'approve', answerId: item.id },
                                                );
                                                onAdminAlphabetUpdate(res.adminState);
                                              }, `"${item.word}" aprovada!`)
                                            }
                                            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#15803D] text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                          >
                                            <Check className="w-3.5 h-3.5" />
                                            <span>Aprovar</span>
                                          </button>
                                        )}

                                      {!item.invalidatedByAdmin ? (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            runAction(async () => {
                                              const res = await reviewAlphabetRoundApi(adminToken, {
                                                action: 'invalidate',
                                                answerId: item.id,
                                              });
                                              onAdminAlphabetUpdate(res.adminState);
                                            }, `"${item.word}" marcada como inválida.`)
                                          }
                                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#FFFDF9] hover:bg-[#FFE3EA] border border-[#D62828] text-xs font-bold text-[#D62828] inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <XCircle className="w-3.5 h-3.5" />
                                          <span>Invalidar</span>
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            runAction(async () => {
                                              const res = await reviewAlphabetRoundApi(adminToken, {
                                                action: 'restore',
                                                answerId: item.id,
                                              });
                                              onAdminAlphabetUpdate(res.adminState);
                                            }, `"${item.word}" restaurada!`)
                                          }
                                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#FDF5EA] border border-[#4A0D12] text-xs font-bold text-[#2B1215] inline-flex items-center gap-1 cursor-pointer"
                                        >
                                          <Undo2 className="w-3.5 h-3.5" />
                                          <span>Restaurar</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Live Preview Rankings */}
      <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-extrabold text-[#2B1215] flex items-center gap-2">
            <Award className="w-5 h-5 text-[#D62828]" />
            <span>
              {adminAlphabetState.status === 'published'
                ? 'Placar oficial'
                : 'Prévia da pontuação em tempo real'}
            </span>
          </h3>

          <div className="inline-flex gap-1.5 p-1 bg-[#F6E7D3] border border-[#4A0D12] rounded-xl">
            <button
              type="button"
              onClick={() => setRankingTab('round')}
              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                rankingTab === 'round'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              Rodada {adminAlphabetState.roundNumber}
            </button>
            <button
              type="button"
              onClick={() => setRankingTab('cumulative')}
              className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                rankingTab === 'cumulative'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              Acumulado ({adminAlphabetState.publishedRoundsCount})
            </button>
          </div>
        </div>

        {rankingTab === 'round' ? (
          adminAlphabetState.roundRanking.length === 0 ? (
            <p className="text-sm text-[#6E474B]">Nenhuma resposta na rodada atual ainda.</p>
          ) : (
            <div className="divide-y divide-[#E4A59F]/60">
              {adminAlphabetState.roundRanking.map((entry) => (
                <div
                  key={entry.participantId}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm tabular-nums"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-7 font-mono font-extrabold text-[#D62828] shrink-0">
                      {entry.rank}º
                    </span>
                    <div className="min-w-0">
                      <p className="font-bold text-[#2B1215] truncate">{entry.name}</p>
                      <p className="text-xs text-[#6E474B]">
                        {entry.validCount} válidas · melhor letra {entry.bestLetterScore} pts
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-extrabold text-[#2B1215] shrink-0">
                    {entry.roundScore} pts
                  </span>
                </div>
              ))}
            </div>
          )
        ) : adminAlphabetState.cumulativeRanking.length === 0 ? (
          <p className="text-sm text-[#6E474B]">
            Nenhuma rodada publicada ainda para o ranking acumulado.
          </p>
        ) : (
          <div className="divide-y divide-[#E4A59F]/60">
            {adminAlphabetState.cumulativeRanking.map((entry) => (
              <div
                key={entry.participantId}
                className="py-2.5 flex items-center justify-between gap-3 text-sm tabular-nums"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 font-mono font-extrabold text-[#D62828] shrink-0">
                    {entry.rank}º
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-[#2B1215] truncate">{entry.name}</p>
                    <p className="text-xs text-[#6E474B]">
                      {entry.roundsPlayed} {entry.roundsPlayed === 1 ? 'rodada' : 'rodadas'} · melhor letra {entry.bestLetterScore} pts
                    </p>
                  </div>
                </div>
                <span className="font-mono font-extrabold text-[#2B1215] shrink-0">
                  {entry.totalScore} pts
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
