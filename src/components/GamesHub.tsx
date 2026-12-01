import React from 'react';
import {
  ArrowRight,
  Camera,
  Crown,
  Grid3X3,
  HelpCircle,
  LogOut,
  Mail,
  QrCode,
  ShieldCheck,
  Trophy,
  Type,
} from 'lucide-react';
import { MARKABLE_CELLS_COUNT, type Participant, type PublicGameState } from '../shared/bingo';
import type {
  GameModuleId,
  PublicAlphabetState,
  PublicCorreioState,
  PublicGeneralRankingState,
  PublicPhotosState,
  PublicQuizState,
} from '../shared/games';
import { RetroBrandMark } from './RetroBrandMark';

interface GamesHubProps {
  participant: Participant;
  bingoState: PublicGameState;
  quizState: PublicQuizState;
  photosState: PublicPhotosState;
  correioState: PublicCorreioState;
  alphabetState: PublicAlphabetState;
  generalRankingState: PublicGeneralRankingState;
  onSelectGame: (game: GameModuleId) => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
  onSwitchPlayer: () => void;
}

export const GamesHub: React.FC<GamesHubProps> = ({
  participant,
  bingoState,
  quizState,
  photosState,
  correioState,
  alphabetState,
  generalRankingState,
  onSelectGame,
  onOpenAdmin,
  onOpenQr,
  onSwitchPlayer,
}) => {
  const quizStatusText =
    quizState.status === 'closed'
      ? 'Quiz encerrado · Ver pódio'
      : quizState.isCompleted
        ? `Concluído (${quizState.answeredCount}/${quizState.totalQuestions}) · Ver placar`
        : quizState.answeredCount > 0
          ? `Em andamento · ${quizState.answeredCount}/${quizState.totalQuestions} respondidas`
          : `Aberto · Faça no seu ritmo`;

  const photosStatusText = photosState.winnerDeclaration
    ? 'Premiação encerrada · Ver vencedor'
    : `Você enviou ${photosState.myPhotoCount} de ${photosState.settings.maxPhotosPerParticipant} fotos · ${photosState.totalPhotosCount} na galeria`;

  const correioStatusText = correioState.winnerDeclaration
    ? 'Premiação encerrada · Ver vencedor'
    : correioState.myMessage
      ? `Mensagem enviada · ${correioState.totalMessagesCount} no mural`
      : `Ainda não enviou · ${correioState.totalMessagesCount} no mural`;

  const alphabetBadgeText =
    alphabetState.status === 'running'
      ? `Rodada ${alphabetState.roundNumber} · Ao vivo`
      : alphabetState.status === 'closed'
        ? `Rodada ${alphabetState.roundNumber} · Encerrada`
        : alphabetState.status === 'published'
          ? `Rodada ${alphabetState.roundNumber} · Resultado publicado`
          : `Rodada ${alphabetState.roundNumber} · Aguardando`;

  const alphabetStatusText =
    alphabetState.status === 'running'
      ? `${alphabetState.myAnswers.length} de ${alphabetState.letters.length} letras enviadas`
      : alphabetState.status === 'closed'
        ? 'Rodada encerrada · Aguardando resultado'
        : alphabetState.status === 'published'
          ? 'Resultado liberado · Confira sua pontuação e o pódio'
          : 'Aguardando o organizador iniciar a rodada';

  const rankingVisible = Boolean(generalRankingState.published || generalRankingState.winnerDeclaration);
  const rankingBadgeText = generalRankingState.winnerDeclaration
    ? 'Vencedor declarado'
    : !rankingVisible
      ? 'Aguardando revelação'
      : generalRankingState.isPartial
        ? 'Placar parcial'
        : 'Placar oficial';

  const rankingStatusText = generalRankingState.winnerDeclaration
    ? generalRankingState.winnerDeclaration.winners.length > 1
      ? `Empate oficial: ${generalRankingState.winnerDeclaration.winners.map((w) => w.name).join(' e ')}`
      : `Vencedor geral: ${generalRankingState.winnerDeclaration.winners[0]?.name ?? 'Declarado'}`
    : !rankingVisible
      ? 'Ranking geral será revelado pelo organizador'
      : generalRankingState.myEntry
        ? `Sua posição: ${generalRankingState.myEntry.rank}º lugar · ${
            Number.isInteger(generalRankingState.myEntry.total)
              ? generalRankingState.myEntry.total
              : generalRankingState.myEntry.total.toFixed(1).replace('.', ',')
          } pts`
        : `${generalRankingState.totalParticipantsCount} participantes no placar`;

  return (
    <div className="min-h-[100dvh] flex flex-col pb-12">
      <header className="sticky top-0 z-30 border-b border-[#E4A59F]/70 bg-[#FDF5EA]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-4">
          <RetroBrandMark compact />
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

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-6 sm:pt-9 space-y-6">
        {/* Player Welcome Strip */}
        <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-[#6E474B] tabular-nums">
              Alyne Games · Sessão ativa · Código{' '}
              <span className="font-mono font-bold text-[#D62828]">
                {participant.recoveryCode}
              </span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#2B1215] mt-0.5 text-balance">
              E aí, {participant.name}! Escolha sua competição
            </h1>
            <p className="mt-1 text-sm text-[#6E474B]">
              Sua identificação vale para todos os jogos da festa. Entre e saia de qualquer modalidade quando quiser.
            </p>
          </div>

          <button
            type="button"
            onClick={onSwitchPlayer}
            className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-bold text-[#6E474B] hover:text-[#D62828] min-h-[44px] px-3.5 rounded-xl border border-[#E4A59F] hover:border-[#D62828] bg-[#FDF5EA] cursor-pointer shrink-0 self-start sm:self-center"
          >
            <LogOut className="w-4 h-4" />
            <span>Trocar jogador</span>
          </button>
        </section>

        {/* 5 Games Grid */}
        <section aria-label="Jogos disponíveis" className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {/* 1. Bingo da Alyne */}
          <button
            type="button"
            onClick={() => onSelectGame('bingo')}
            className="retro-btn group text-left bg-[#FFFDF9] hover:bg-[#FFF9F2] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <Grid3X3 className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  Rodada {bingoState.roundNumber} · {bingoState.status === 'closed' ? 'Encerrada' : 'Ativa'}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Bingo da Alyne
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Cartela 3×3 interativa com histórias e manias clássicas da aniversariante. Complete uma linha e grite Bingo!
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums">
                {participant.markedCount} de {MARKABLE_CELLS_COUNT} casas marcadas
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828]">
                <span>Jogar</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>

          {/* 2. Quiz: Quem conhece a Alyne de verdade? */}
          <button
            type="button"
            onClick={() => onSelectGame('quiz')}
            className="retro-btn group text-left bg-[#FFFDF9] hover:bg-[#FFF9F2] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#FF9EB5] text-[#2B1215] border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <HelpCircle className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  {quizState.totalQuestions} perguntas
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Quiz: Quem conhece a Alyne de verdade?
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Responda no seu ritmo durante a festa, teste o quanto você conhece a aniversariante e dispute o pódio!
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums truncate">
                {quizStatusText}
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828] shrink-0">
                <span>Entrar</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>

          {/* 3. Click & Awards — Competição de Fotos */}
          <button
            type="button"
            onClick={() => onSelectGame('photos')}
            className="retro-btn group text-left bg-[#FFFDF9] hover:bg-[#FFF9F2] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#F59E0B] text-[#2B1215] border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <Camera className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  {photosState.settings.status === 'open' ? 'Votação aberta' : 'Encerrada'}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Click &amp; Awards 📸
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Não basta estar na festa. Tem que produzir conteúdo. Envie até {photosState.settings.maxPhotosPerParticipant} fotos e avalie os registros da galera de 1 a 10.
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums truncate">
                {photosStatusText}
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828] shrink-0">
                <span>Abrir galeria</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>

          {/* 4. Correio Elegante do Caos */}
          <button
            type="button"
            onClick={() => onSelectGame('correio')}
            className="retro-btn group text-left bg-[#FFFDF9] hover:bg-[#FFF9F2] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#4A0D12] text-[#FDF5EA] border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <Mail className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  {correioState.settings.status === 'open' ? 'Aberta' : 'Encerrada'}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Correio Elegante do Caos 💌
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Uma declaração de amor, uma homenagem ou uma ameaça de amizade eterna. Escreva sua mensagem e dê notas de 1 a 10!
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums truncate">
                {correioStatusText}
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828] shrink-0">
                <span>Participar</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>
          {/* 5. Corrida do Alfabeto */}
          <button
            type="button"
            onClick={() => onSelectGame('alphabet')}
            className="retro-btn group text-left bg-[#FFFDF9] hover:bg-[#FFF9F2] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#D62828] text-white border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <Type className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  {alphabetBadgeText}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Corrida do Alfabeto 🏠
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Adedonha ao vivo com tema <strong className="text-[#2B1215]">itens de casa</strong>! Todos recebem as mesmas 5 letras — responda rápido e seja criativo para ganhar bônus de velocidade e raridade.
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums truncate">
                {alphabetStatusText}
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828] shrink-0">
                <span>{alphabetState.status === 'running' ? 'Jogar agora' : 'Entrar'}</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>

          {/* 6. Ranking Geral */}
          <button
            type="button"
            onClick={() => onSelectGame('ranking')}
            className="retro-btn group text-left bg-[#FFF8EB] hover:bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-md flex flex-col justify-between gap-5 cursor-pointer"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#F59E0B] text-[#2B1215] border-2 border-[#4A0D12] flex items-center justify-center shrink-0">
                  <Crown className="w-6 h-6" />
                </div>
                <span className="text-xs font-bold text-[#D62828] tabular-nums">
                  {rankingBadgeText}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-extrabold text-[#2B1215] group-hover:text-[#D62828] transition-colors">
                Ranking Geral 🏆
              </h2>
              <p className="mt-1.5 text-sm text-[#6E474B] leading-relaxed">
                Placar consolidado da festa! Soma seu desempenho no Bingo, Quiz, Click &amp; Awards, Correio Elegante e Corrida do Alfabeto para eleger o grande campeão.
              </p>
            </div>

            <div className="pt-3 border-t border-[#E4A59F]/60 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-[#6E474B] tabular-nums truncate">
                {rankingStatusText}
              </span>
              <span className="inline-flex items-center gap-1 font-display font-extrabold text-[#D62828] shrink-0">
                <span>Ver placar</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </div>
          </button>
        </section>

        {/* Quick Podium Summary if any winners exist */}
        {(bingoState.winners.length > 0 ||
          quizState.status === 'closed' ||
          photosState.winnerDeclaration ||
          correioState.winnerDeclaration ||
          alphabetState.publishedRoundsCount > 0 ||
          generalRankingState.winnerDeclaration ||
          generalRankingState.published) && (
          <section className="bg-[#FFE3EA]/65 border-2 border-[#4A0D12] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-bold text-[#2B1215]">
              <Trophy className="w-5 h-5 text-[#D62828] shrink-0" />
              <span>
                {generalRankingState.winnerDeclaration
                  ? 'Grande vencedor da festa já foi consagrado no Ranking Geral!'
                  : 'Já temos campeões consagrados na festa! Confira os pódios e o Ranking Geral.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectGame('ranking')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FDF5EA] border-2 border-[#4A0D12] font-display font-extrabold text-xs sm:text-sm text-[#D62828] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Crown className="w-4 h-4" />
              <span>Abrir Ranking Geral</span>
            </button>
          </section>
        )}
      </main>
    </div>
  );
};
