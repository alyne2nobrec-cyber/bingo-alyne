import React, { useState } from 'react';
import { ArrowRight, KeyRound, QrCode, ShieldCheck, Trophy } from 'lucide-react';
import { isFirebaseConfigured } from '../firebase';
import { joinParticipant, lookupParticipantByCode } from '../services/bingoFirestore';
import {
  joinParticipantLocalApi,
  lookupParticipantLocalApi,
  syncParticipantWithServer,
} from '../services/gamesApi';
import type { PublicGameState, RecoveryCandidate } from '../shared/bingo';
import { RetroBrandMark } from './RetroBrandMark';

interface JoinScreenProps {
  gameState: PublicGameState;
  onJoinSuccess: (participantId: string) => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
  onOpenWinners: () => void;
}

export const JoinScreen: React.FC<JoinScreenProps> = ({
  gameState,
  onJoinSuccess,
  onOpenAdmin,
  onOpenQr,
  onOpenWinners,
}) => {
  const [step, setStep] = useState<'welcome' | 'name'>('welcome');
  const [name, setName] = useState('');
  const [showCodeRecovery, setShowCodeRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryCandidates, setRecoveryCandidates] = useState<RecoveryCandidate[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoin(forceNew = false) {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Digite seu nome com pelo menos 2 letras para gerar sua cartela.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = isFirebaseConfigured
        ? await joinParticipant(trimmed, forceNew)
        : await joinParticipantLocalApi(trimmed, forceNew);
      if (result.needsRecoveryConfirmation && result.matches) {
        setRecoveryCandidates(result.matches);
        return;
      }
      if (result.participant?.id) {
        if (isFirebaseConfigured) {
          await syncParticipantWithServer({
            id: result.participant.id,
            name: result.participant.name,
            recoveryCode: result.participant.recoveryCode,
            createdAt: result.participant.createdAt,
          }).catch(() => {});
        }
        onJoinSuccess(result.participant.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setError('Sem permissão no Firestore. Publique o arquivo firestore.rules no Console do Firebase.');
      } else {
        setError(msg || 'Não foi possível entrar no jogo agora.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleCodeLookup(e: React.FormEvent) {
    e.preventDefault();
    const clean = recoveryCode.trim().toUpperCase();
    if (!clean) {
      setError('Digite o código da sua sessão (ex: ALY-482).');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const found = isFirebaseConfigured
        ? await lookupParticipantByCode(clean)
        : await lookupParticipantLocalApi(clean);
      if (isFirebaseConfigured) {
        await syncParticipantWithServer({
          id: found.id,
          name: found.name,
          recoveryCode: found.recoveryCode,
          createdAt: found.createdAt,
        }).catch(() => {});
      }
      onJoinSuccess(found.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setError('Sem permissão no Firestore. Publique o arquivo firestore.rules no Console do Firebase.');
      } else {
        setError(msg || 'Código não encontrado.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col">
      {/* Compact single-row top navigation */}
      <header className="w-full border-b border-[#E4A59F]/60 bg-[#FDF5EA]/90 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <RetroBrandMark compact />
          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={onOpenQr}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6E474B] hover:text-[#D62828] transition-colors min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              <span className="hidden sm:inline">QR Code</span>
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6E474B] hover:text-[#D62828] transition-colors min-h-[44px] px-2 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Organização</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left / Center Party Hero */}
          <div className="lg:col-span-7 flex flex-col items-center lg:items-start text-center lg:text-left">
            <RetroBrandMark />

            <p className="mt-5 max-w-xl text-lg sm:text-xl font-semibold text-[#2B1215] leading-relaxed text-balance">
              “Você veio para comer, beber e socializar. Mas aparentemente também veio competir.”
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center lg:justify-start gap-x-3 gap-y-1 text-sm text-[#6E474B] font-medium tabular-nums">
              <span>Rodada {gameState.roundNumber}</span>
              <span aria-hidden="true">·</span>
              <span>
                {gameState.participantCount}{' '}
                {gameState.participantCount === 1 ? 'pessoa jogando' : 'pessoas jogando'}
              </span>
              {gameState.winners.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onOpenWinners}
                    className="inline-flex items-center gap-1 text-[#D62828] font-bold hover:underline cursor-pointer"
                  >
                    <Trophy className="w-4 h-4" />
                    <span>Ver vencedores ({gameState.winners.length})</span>
                  </button>
                </>
              )}
            </div>

            {step === 'welcome' && !showCodeRecovery && (
              <div className="mt-8 w-full max-w-sm">
                <button
                  type="button"
                  onClick={() => setStep('name')}
                  className="retro-btn w-full min-h-[56px] px-6 py-4 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display text-xl font-extrabold tracking-wide border-2 border-[#4A0D12] retro-shadow-md flex items-center justify-center gap-3 cursor-pointer"
                >
                  <span>ENTRAR NO ALYNE GAMES</span>
                  <ArrowRight className="w-6 h-6" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCodeRecovery(true);
                    setError(null);
                  }}
                  className="mt-4 w-full min-h-[44px] inline-flex items-center justify-center gap-2 text-sm font-semibold text-[#6E474B] hover:text-[#2B1215] transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Já entrei antes (recuperar pelo código)</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Action Card or Mini Preview */}
          <div className="lg:col-span-5 w-full max-w-md mx-auto">
            {step === 'name' && !showCodeRecovery && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-7 retro-shadow-lg">
                {!recoveryCandidates ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleJoin(false);
                    }}
                    className="space-y-4"
                  >
                    <div>
                      <h2 className="font-display text-2xl font-extrabold text-[#2B1215]">
                        Qual é o seu nome?
                      </h2>
                      <p className="mt-1 text-sm text-[#6E474B]">
                        Sem senha e sem cadastro. É só digitar seu nome para jogar Bingo, Quiz, Click &amp; Awards e Correio do Caos.
                      </p>
                    </div>

                    <div>
                      <label htmlFor="guest-name" className="block text-sm font-bold text-[#2B1215] mb-1.5">
                        Seu nome ou apelido
                      </label>
                      <input
                        id="guest-name"
                        type="text"
                        autoFocus
                        maxLength={40}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex: Mariana Silva"
                        className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-base font-semibold text-[#2B1215] placeholder:text-[#6E474B]/50"
                      />
                    </div>

                    {error && (
                      <p role="alert" className="text-sm font-semibold text-[#D62828]">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="retro-btn w-full min-h-[52px] px-6 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display text-lg font-extrabold border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
                    >
                      {loading ? 'Entrando...' : 'Entrar nos jogos'}
                    </button>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStep('welcome');
                          setError(null);
                        }}
                        className="text-sm font-semibold text-[#6E474B] hover:text-[#2B1215] min-h-[44px] cursor-pointer"
                      >
                        Voltar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCodeRecovery(true);
                          setError(null);
                        }}
                        className="text-sm font-semibold text-[#D62828] hover:underline min-h-[44px] cursor-pointer"
                      >
                        Recuperar por código
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-4">
                    <h2 className="font-display text-xl font-extrabold text-[#2B1215]">
                      Já existe uma cartela com esse nome!
                    </h2>
                    <p className="text-sm text-[#6E474B]">
                      Se você atualizou a página ou mudou de navegador, toque na sua cartela abaixo para continuar de onde parou:
                    </p>

                    <div className="space-y-2.5">
                      {recoveryCandidates.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          onClick={() => onJoinSuccess(candidate.id)}
                          className="w-full min-h-[56px] p-3.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFE3EA] border-2 border-[#D62828] text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
                        >
                          <div>
                            <div className="font-bold text-[#2B1215]">{candidate.name}</div>
                            <div className="text-xs font-medium text-[#6E474B] tabular-nums">
                              Código {candidate.recoveryCode} · {candidate.markedCount} de 24 casas
                            </div>
                          </div>
                          <span className="font-display font-bold text-sm text-[#D62828] shrink-0">
                            Recuperar
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[#E4A59F]/60 flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleJoin(true)}
                        className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FDF5EA] border-2 border-[#4A0D12] text-sm font-bold text-[#2B1215] cursor-pointer"
                      >
                        Não sou eu — gerar cartela nova
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecoveryCandidates(null)}
                        className="text-sm font-semibold text-[#6E474B] hover:text-[#2B1215] min-h-[40px] cursor-pointer"
                      >
                        Digitar outro nome
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {showCodeRecovery && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 sm:p-7 retro-shadow-lg">
                <form onSubmit={handleCodeLookup} className="space-y-4">
                  <div>
                    <h2 className="font-display text-2xl font-extrabold text-[#2B1215]">
                      Recuperar cartela
                    </h2>
                    <p className="mt-1 text-sm text-[#6E474B]">
                      Digite o código que aparece no topo da sua cartela (exemplo: ALY-482).
                    </p>
                  </div>

                  <div>
                    <label htmlFor="recovery-code" className="block text-sm font-bold text-[#2B1215] mb-1.5">
                      Código da cartela
                    </label>
                    <input
                      id="recovery-code"
                      type="text"
                      autoFocus
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                      placeholder="ALY-123"
                      className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#FDF5EA] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none font-mono text-lg font-bold tracking-wider uppercase text-[#2B1215]"
                    />
                  </div>

                  {error && (
                    <p role="alert" className="text-sm font-semibold text-[#D62828]">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="retro-btn w-full min-h-[52px] px-6 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display text-lg font-extrabold border-2 border-[#4A0D12] retro-shadow-sm cursor-pointer"
                  >
                    {loading ? 'Buscando...' : 'Abrir minha cartela'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowCodeRecovery(false);
                      setError(null);
                    }}
                    className="w-full text-sm font-semibold text-[#6E474B] hover:text-[#2B1215] min-h-[44px] cursor-pointer"
                  >
                    Voltar
                  </button>
                </form>
              </div>
            )}

            {step === 'welcome' && !showCodeRecovery && (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-lg">
                <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#E4A59F]/60">
                  <span className="font-display font-extrabold text-base text-[#D62828]">
                    Como jogar na festa
                  </span>
                  <span className="text-xs font-semibold text-[#6E474B]">3 passos</span>
                </div>
                <ol className="space-y-3.5 text-sm text-[#2B1215]">
                  <li className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-[#FF9EB5] border-2 border-[#4A0D12] font-display font-extrabold flex items-center justify-center shrink-0">
                      1
                    </span>
                    <div>
                      <p className="font-bold">Digite apenas seu nome</p>
                      <p className="text-[#6E474B]">
                        Cada convidado ganha na hora uma cartela 5×5 única com 24 situações da Alyne e o centro livre.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-[#FF9EB5] border-2 border-[#4A0D12] font-display font-extrabold flex items-center justify-center shrink-0">
                      2
                    </span>
                    <div>
                      <p className="font-bold">Toque para marcar</p>
                      <p className="text-[#6E474B]">
                        Converse com a galera, ouça as situações anunciadas e marque sua cartela. Tudo fica salvo automaticamente.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="w-7 h-7 rounded-lg bg-[#D62828] text-white border-2 border-[#4A0D12] font-display font-extrabold flex items-center justify-center shrink-0">
                      3
                    </span>
                    <div>
                      <p className="font-bold">Grite Bingo!</p>
                      <p className="text-[#6E474B]">
                        Completou uma linha, coluna ou diagonal? Aperte “GRITEI BINGO! 🏆” e mostre sua cartela para a organizadora.
                      </p>
                    </div>
                  </li>
                </ol>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
