import React, { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  Check,
  Edit3,
  Heart,
  Mail,
  QrCode,
  Send,
  ShieldCheck,
  Star,
  Trophy,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  editCorreioMessageApi,
  submitCorreioMessageApi,
  voteOnCorreioApi,
} from '../services/gamesApi';
import type { Participant } from '../shared/bingo';
import type { PublicCorreioState } from '../shared/games';
import { playBingoFanfare, playTapSound } from '../utils/sound';
import { RetroBrandMark } from './RetroBrandMark';

interface CorreioViewProps {
  participant: Participant;
  correioState: PublicCorreioState;
  onCorreioStateUpdate: (next: PublicCorreioState) => void;
  onBackToHub: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
}

export const CorreioView: React.FC<CorreioViewProps> = ({
  participant,
  correioState,
  onCorreioStateUpdate,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
}) => {
  const [subTab, setSubTab] = useState<'gallery' | 'ranking'>('gallery');
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [votingMessageId, setVotingMessageId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const celebratedRef = useRef<string | null>(null);

  const { settings, myMessage, winnerDeclaration } = correioState;
  const canSubmit = settings.status === 'open' && settings.submissionsOpen && !myMessage;
  const canEdit = settings.status === 'open' && Boolean(myMessage?.canEdit);
  const canVote = settings.status === 'open' && settings.votingOpen;

  useEffect(() => {
    if (winnerDeclaration && celebratedRef.current !== winnerDeclaration.declaredAt) {
      celebratedRef.current = winnerDeclaration.declaredAt;
      playBingoFanfare();
      try {
        confetti({
          particleCount: 150,
          spread: 95,
          origin: { y: 0.55 },
          colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
        });
      } catch {
        // Optional
      }
    }
  }, [winnerDeclaration]);

  async function handleSubmitMessage(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const clean = draft.trim();
    if (clean.length < 3 || clean.length > 500) {
      setError('Escreva uma mensagem entre 3 e 500 caracteres.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = canEdit
        ? await editCorreioMessageApi(participant.id, clean)
        : await submitCorreioMessageApi(participant.id, clean);
      onCorreioStateUpdate(res.state);
      setComposerOpen(false);
      setFeedback(
        canEdit
          ? 'Sua mensagem foi atualizada!'
          : 'Mensagem enviada! Agora você precisa convencer os outros de que ela merece nota 10.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVote(messageId: string, score: number) {
    if (!canVote || votingMessageId) return;
    setVotingMessageId(messageId);
    setError(null);
    try {
      playTapSound(true);
      const res = await voteOnCorreioApi(participant.id, messageId, score);
      onCorreioStateUpdate(res.state);
      setFeedback(`Nota ${score}/10 registrada!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao registrar avaliação.');
    } finally {
      setVotingMessageId(null);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col pb-14">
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

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Top Banner */}
        <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
              {participant.name} · {correioState.totalMessagesCount} mensagens no mural · {correioState.totalVotesCount} avaliações
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828]">
              CORREIO ELEGANTE DO CAOS 💌
            </h1>
            <p className="text-sm sm:text-base font-semibold text-[#2B1215] italic">
              “Uma declaração de amor, uma homenagem ou uma ameaça de amizade eterna.”
            </p>
            <p className="text-xs sm:text-sm font-bold text-[#6E474B] pt-1">
              {myMessage
                ? 'Sua participação: Mensagem enviada (limite de 1 por pessoa).'
                : 'Sua participação: Você ainda não enviou sua mensagem.'}
            </p>
          </div>

          <div className="shrink-0">
            {canSubmit && (
              <button
                type="button"
                onClick={() => {
                  setDraft('');
                  setError(null);
                  setComposerOpen((prev) => !prev);
                }}
                className="retro-btn min-h-[52px] px-6 py-3 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Mail className="w-5 h-5" />
                <span>ESCREVER MINHA MENSAGEM</span>
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setDraft(myMessage?.content || '');
                  setError(null);
                  setComposerOpen(true);
                }}
                className="retro-btn min-h-[52px] px-6 py-3 rounded-2xl bg-[#FF9EB5] text-[#2B1215] font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Edit3 className="w-5 h-5" />
                <span>EDITAR MINHA MENSAGEM</span>
              </button>
            )}
          </div>
        </section>

        {/* Winner Celebration Banner */}
        {winnerDeclaration && winnerDeclaration.winners.length > 0 && (
          <motion.section
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#FFE3EA] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-8 retro-shadow-lg text-center space-y-4"
          >
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] retro-shadow-sm">
              <Heart className="w-7 h-7 fill-current" />
            </div>
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828]">
                💌 CORREIO ELEGANTE DO CAOS {winnerDeclaration.isTie ? '· EMPATE OFICIAL!' : ''}
              </h2>
              <p className="mt-1 text-sm sm:text-base font-semibold text-[#2B1215] italic">
                “Essa mensagem conquistou a banca, o público e possivelmente a aniversariante.”
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl mx-auto">
              {winnerDeclaration.winners.map((w) => (
                <div
                  key={w.messageId}
                  className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-5 text-left space-y-3"
                >
                  <p className="text-base sm:text-lg font-bold text-[#2B1215] leading-relaxed">
                    “{w.content}”
                  </p>
                  <div className="pt-2 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2">
                    <span className="font-display font-extrabold text-base text-[#D62828]">
                      — {w.authorName}
                    </span>
                    <span className="font-mono text-sm font-extrabold text-[#2B1215] tabular-nums">
                      {w.totalScore} pts · {w.voteCount} votos
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </motion.section>
        )}

        {/* Composer Form */}
        {composerOpen && (canSubmit || canEdit) && (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-md">
            <form onSubmit={handleSubmitMessage} className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                  {canEdit ? 'Editar sua mensagem autorizada' : 'Sua mensagem para a Alyne'}
                </h2>
                <span className="font-mono text-xs font-bold text-[#6E474B] tabular-nums">
                  {draft.length}/500
                </span>
              </div>

              <textarea
                rows={4}
                maxLength={500}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Escreva algo carinhoso, engraçado, criativo ou simplesmente prove que sua amizade vale alguma coisa..."
                className="w-full p-4 rounded-2xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm sm:text-base font-medium text-[#2B1215]"
              />

              <p className="text-xs text-[#6E474B]">
                Aviso: sua mensagem aparecerá no mural da festa para os outros convidados avaliarem. Apenas uma mensagem por pessoa!
              </p>

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="retro-btn min-h-[48px] px-6 py-2.5 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{submitting ? 'Enviando...' : canEdit ? 'Salvar edição' : 'Enviar mensagem'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#FDF5EA] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </section>
        )}

        {(error || feedback) && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl border-2 text-sm font-bold flex items-center justify-between gap-2 ${
              error
                ? 'bg-[#FFE3EA] border-[#D62828] text-[#2B1215]'
                : 'bg-[#FFFDF9] border-[#4A0D12] text-[#2B1215]'
            }`}
          >
            <span>{error || feedback}</span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setFeedback(null);
              }}
              className="text-xs underline cursor-pointer shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Sub-navigation Tabs */}
        {correioState.ranking !== null && (
          <div className="inline-flex gap-2 p-1.5 bg-[#F6E7D3] border-2 border-[#4A0D12] rounded-2xl">
            <button
              type="button"
              onClick={() => setSubTab('gallery')}
              className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                subTab === 'gallery'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              Mural de mensagens ({correioState.messages.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('ranking')}
              className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                subTab === 'ranking'
                  ? 'bg-[#D62828] text-white'
                  : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
              }`}
            >
              Ranking ({correioState.ranking.length})
            </button>
          </div>
        )}

        {/* MESSAGES GALLERY */}
        {subTab === 'gallery' && (
          <>
            {correioState.messages.length === 0 ? (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-8 text-center space-y-2">
                <p className="font-display text-xl font-extrabold text-[#2B1215]">
                  O correio ainda está vazio!
                </p>
                <p className="text-sm text-[#6E474B]">
                  Clique em “ESCREVER MINHA MENSAGEM” para inaugurar o mural da Alyne.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {correioState.messages.map((msg) => (
                  <article
                    key={msg.id}
                    className={`bg-[#FFFDF9] border-2 rounded-3xl p-5 retro-shadow-sm flex flex-col justify-between gap-4 ${
                      msg.isMine ? 'border-[#D62828]' : 'border-[#4A0D12]'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#6E474B]">
                          {msg.isMine
                            ? 'Sua mensagem'
                            : msg.authorName
                              ? `De ${msg.authorName}`
                              : 'Correio anônimo (autor revelado no fim)'}
                        </span>
                        {msg.totalScore !== null && (
                          <span className="font-mono text-xs font-extrabold text-[#D62828] tabular-nums">
                            {msg.totalScore} pts · {msg.voteCount} votos
                          </span>
                        )}
                      </div>

                      <p className="text-sm sm:text-base font-semibold text-[#2B1215] leading-relaxed break-words">
                        “{msg.content}”
                      </p>
                    </div>

                    {msg.isMine ? (
                      <div className="px-3 py-2 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] text-xs font-semibold text-[#6E474B]">
                        Você não pode avaliar a própria mensagem.
                      </div>
                    ) : (
                      <div className="space-y-2 pt-3 border-t border-[#E4A59F]/60">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-[#2B1215] flex items-center gap-1">
                            <Star className="w-3.5 h-3.5 text-[#F59E0B] fill-current" />
                            <span>
                              {msg.myVote !== null
                                ? `Sua nota: ${msg.myVote}/10`
                                : 'Dê uma nota de 1 a 10'}
                            </span>
                          </span>
                          {msg.myVote !== null && (
                            <span className="text-[#D62828] inline-flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" />
                              <span>Avaliada</span>
                            </span>
                          )}
                        </div>

                        {canVote && (msg.myVote === null || settings.allowVoteEdit) && (
                          <div className="grid grid-cols-5 gap-1.5">
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                              <button
                                key={num}
                                type="button"
                                disabled={votingMessageId === msg.id}
                                onClick={() => handleVote(msg.id, num)}
                                className={`min-h-[38px] rounded-lg border font-mono text-xs font-extrabold transition-colors cursor-pointer ${
                                  msg.myVote === num
                                    ? 'bg-[#D62828] text-white border-[#4A0D12]'
                                    : 'bg-[#FDF5EA] hover:bg-[#FFE3EA] text-[#2B1215] border-[#E4A59F]'
                                }`}
                              >
                                {num}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {/* RANKING VIEW */}
        {subTab === 'ranking' && correioState.ranking && (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
            <h2 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#D62828]" />
              <span>Ranking do Correio Elegante do Caos</span>
            </h2>

            {correioState.ranking.length === 0 ? (
              <p className="text-sm text-[#6E474B]">Nenhuma mensagem enviada ainda.</p>
            ) : (
              <div className="divide-y divide-[#E4A59F]/60">
                {correioState.ranking.map((entry) => (
                  <div key={entry.messageId} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-8 font-mono text-base font-extrabold text-[#D62828] tabular-nums shrink-0">
                        {entry.rank}º
                      </span>
                      <div className="min-w-0">
                        <p className="font-display font-extrabold text-sm text-[#2B1215]">
                          {entry.authorName ?? 'Autor oculto durante a votação'}
                        </p>
                        <p className="mt-1 text-sm text-[#6E474B] break-words">“{entry.content}”</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="font-mono text-base font-extrabold text-[#2B1215]">
                        {entry.totalScore} pts
                      </p>
                      <p className="text-xs font-semibold text-[#6E474B]">
                        {entry.voteCount} avaliações
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
