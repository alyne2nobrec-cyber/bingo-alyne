import React, { useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react';
import { firebaseConfig, isFirebaseConfigured } from '../firebase';

const FIRESTORE_RULES_TEXT = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function isValidId(id) {
      return id is string && id.size() >= 4 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_-]+$');
    }

    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isValidGameState(data) {
      return data.keys().hasAll(['roundNumber', 'status', 'updatedAt'])
        && data.keys().hasOnly(['roundNumber', 'status', 'updatedAt', 'drawnPhrases'])
        && data.roundNumber is int
        && data.roundNumber >= 1
        && data.roundNumber <= 1000
        && data.status in ['active', 'closed']
        && (!('drawnPhrases' in data) || (
          data.drawnPhrases is list
          && data.drawnPhrases.size() <= 40
          && (data.drawnPhrases.size() == 0 || (data.drawnPhrases[0] is string && data.drawnPhrases[0].size() <= 200))
        ))
        && data.updatedAt == request.time;
    }

    function isValidWinningLine(line) {
      return line == null || (
        line is map
        && line.keys().hasAll(['label', 'indices'])
        && line.keys().hasOnly(['label', 'indices'])
        && line.label is string
        && line.label.size() >= 2
        && line.label.size() <= 40
        && line.indices is list
        && line.indices.size() == 3
        && line.indices[0] is int
      );
    }

    function isValidParticipant(data) {
      return data.keys().hasAll([
          'id', 'roundNumber', 'name', 'nameNormalized', 'recoveryCode',
          'card', 'cardSignature', 'marked', 'claimStatus', 'createdAt', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'roundNumber', 'name', 'nameNormalized', 'recoveryCode',
          'card', 'cardSignature', 'marked', 'claimStatus', 'winningLine',
          'claimAt', 'createdAt', 'updatedAt'
        ])
        && isValidId(data.id)
        && data.roundNumber is int
        && data.roundNumber >= 1
        && data.name is string && data.name.size() >= 2 && data.name.size() <= 40
        && data.nameNormalized is string && data.nameNormalized.size() >= 2 && data.nameNormalized.size() <= 40
        && data.recoveryCode is string && data.recoveryCode.size() >= 6 && data.recoveryCode.size() <= 16
        && data.card is list && data.card.size() == 9 && data.card[0] is string
        && data.cardSignature is string && data.cardSignature.size() >= 10 && data.cardSignature.size() <= 2500
        && data.marked is list && data.marked.size() >= 1 && data.marked.size() <= 9 && data.marked[0] is int
        && data.claimStatus in ['none', 'pending', 'validated', 'rejected']
        && (!('winningLine' in data) || isValidWinningLine(data.winningLine))
        && (!('claimAt' in data) || data.claimAt == null || data.claimAt is timestamp)
        && data.createdAt is timestamp
        && data.updatedAt == request.time;
    }

    function isValidWinner(data) {
      return data.keys().hasAll([
          'id', 'roundNumber', 'participantId', 'participantName',
          'winningLineLabel', 'winningLineIndices', 'card', 'marked', 'validatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'roundNumber', 'participantId', 'participantName',
          'winningLineLabel', 'winningLineIndices', 'card', 'marked', 'validatedAt'
        ])
        && isValidId(data.id)
        && data.roundNumber is int && data.roundNumber >= 1
        && isValidId(data.participantId)
        && data.participantName is string && data.participantName.size() >= 2 && data.participantName.size() <= 40
        && data.winningLineLabel is string && data.winningLineLabel.size() >= 2 && data.winningLineLabel.size() <= 40
        && data.winningLineIndices is list && data.winningLineIndices.size() == 3 && data.winningLineIndices[0] is int
        && data.card is list && data.card.size() == 9 && data.card[0] is string
        && data.marked is list && data.marked.size() >= 3 && data.marked.size() <= 9 && data.marked[0] is int
        && data.validatedAt == request.time;
    }

    function isValidPhotoIndex(data) {
      return data.keys().hasAll([
          'id', 'cloudinaryPublicId', 'imageUrl', 'participantId',
          'ownerName', 'caption', 'totalScore', 'voteCount', 'votes',
          'createdAt', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'cloudinaryPublicId', 'imageUrl', 'participantId',
          'ownerName', 'caption', 'totalScore', 'voteCount', 'votes',
          'createdAt', 'updatedAt'
        ])
        && isValidId(data.id)
        && data.cloudinaryPublicId is string && data.cloudinaryPublicId.size() >= 1 && data.cloudinaryPublicId.size() <= 256
        && data.imageUrl is string && data.imageUrl.size() >= 5 && data.imageUrl.size() <= 750000
        && isValidId(data.participantId)
        && data.ownerName is string && data.ownerName.size() >= 2 && data.ownerName.size() <= 40
        && data.caption is string && data.caption.size() <= 140
        && data.totalScore is int && data.totalScore >= 0 && data.totalScore <= 100000
        && data.voteCount is int && data.voteCount >= 0 && data.voteCount <= 10000
        && data.votes is map && data.votes.size() <= 500
        && data.createdAt is timestamp
        && data.updatedAt == request.time;
    }

    function isValidQuizDoc(data) {
      return data.keys().hasAll(['settings', 'questions', 'updatedAt'])
        && data.keys().hasOnly(['settings', 'questions', 'updatedAt'])
        && data.settings is map
        && data.settings.status in ['open', 'closed']
        && data.settings.timerSeconds in [0, 10, 15, 20, 30]
        && data.settings.speedBonusEnabled is bool
        && data.settings.revealAnswersImmediately is bool
        && data.settings.showRanking is bool
        && data.questions is list
        && data.questions.size() <= 100
        && (data.questions.size() == 0 || (data.questions[0] is map && data.questions[0].prompt is string))
        && data.updatedAt == request.time;
    }

    function isValidQuizQuestion(data) {
      return data.keys().hasAll(['id', 'order', 'prompt', 'options', 'correctIndex', 'isExample', 'updatedAt'])
        && data.keys().hasOnly(['id', 'order', 'prompt', 'options', 'correctIndex', 'isExample', 'funFact', 'updatedAt'])
        && isValidId(data.id)
        && data.order is int && data.order >= 0 && data.order <= 500
        && data.prompt is string && data.prompt.size() >= 4 && data.prompt.size() <= 260
        && data.options is list
        && data.options.size() == 4
        && data.options[0] is string && data.options[0].size() >= 1 && data.options[0].size() <= 160
        && data.options[1] is string && data.options[1].size() >= 1 && data.options[1].size() <= 160
        && data.options[2] is string && data.options[2].size() >= 1 && data.options[2].size() <= 160
        && data.options[3] is string && data.options[3].size() >= 1 && data.options[3].size() <= 160
        && data.correctIndex is int && data.correctIndex >= 0 && data.correctIndex <= 3
        && data.isExample is bool
        && (!('funFact' in data) || data.funFact == null || (data.funFact is string && data.funFact.size() <= 200))
        && data.updatedAt == request.time;
    }

    function isValidQuizEntry(data) {
      return data.keys().hasAll([
          'participantId', 'started', 'currentQuestionId',
          'questionStartedAtMs', 'completed', 'answers', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'participantId', 'started', 'currentQuestionId',
          'questionStartedAtMs', 'completed', 'answers', 'updatedAt'
        ])
        && isValidId(data.participantId)
        && data.started is bool
        && (data.currentQuestionId == null || (data.currentQuestionId is string && data.currentQuestionId.size() <= 128))
        && (data.questionStartedAtMs == null || data.questionStartedAtMs is int)
        && data.completed is bool
        && data.answers is map && data.answers.size() <= 150
        && data.updatedAt == request.time;
    }

    function isValidCorreioDoc(data) {
      return data.keys().hasAll(['settings', 'editAuthorizedParticipantIds', 'winnerDeclaration', 'updatedAt'])
        && data.keys().hasOnly(['settings', 'editAuthorizedParticipantIds', 'winnerDeclaration', 'updatedAt'])
        && data.settings is map
        && data.settings.status in ['open', 'closed']
        && data.settings.submissionsOpen is bool
        && data.settings.votingOpen is bool
        && data.settings.showAuthors is bool
        && data.settings.showRanking is bool
        && data.settings.allowVoteEdit is bool
        && data.editAuthorizedParticipantIds is list
        && data.editAuthorizedParticipantIds.size() <= 500
        && (data.winnerDeclaration == null || data.winnerDeclaration is map)
        && data.updatedAt == request.time;
    }

    function isValidCorreioMessage(data) {
      return data.keys().hasAll(['id', 'participantId', 'content', 'votes', 'createdAt', 'updatedAt'])
        && data.keys().hasOnly(['id', 'participantId', 'content', 'votes', 'createdAt', 'updatedAt'])
        && isValidId(data.id)
        && isValidId(data.participantId)
        && data.content is string && data.content.size() >= 1 && data.content.size() <= 500
        && data.votes is map && data.votes.size() <= 500
        && data.createdAt is timestamp
        && data.updatedAt == request.time;
    }

    function isValidPhotosConfigDoc(data) {
      return data.keys().hasAll(['settings', 'winnerDeclaration', 'updatedAt'])
        && data.keys().hasOnly(['settings', 'winnerDeclaration', 'updatedAt'])
        && data.settings is map
        && data.settings.status in ['open', 'closed']
        && data.settings.uploadsOpen is bool
        && data.settings.votingOpen is bool
        && data.settings.maxPhotosPerParticipant is int
        && data.settings.maxPhotosPerParticipant >= 1
        && data.settings.maxPhotosPerParticipant <= 20
        && data.settings.showAuthors is bool
        && data.settings.showRanking is bool
        && data.settings.allowVoteEdit is bool
        && (data.winnerDeclaration == null || data.winnerDeclaration is map)
        && data.updatedAt == request.time;
    }

    function isValidAlphabetStateDoc(data) {
      return data.keys().hasAll(['strictMode', 'currentRound', 'pastRounds', 'updatedAt'])
        && data.keys().hasOnly(['strictMode', 'currentRound', 'pastRounds', 'updatedAt'])
        && data.strictMode is bool
        && data.currentRound is map
        && data.currentRound.roundNumber is int && data.currentRound.roundNumber >= 1
        && data.currentRound.status in ['waiting', 'running', 'closed', 'published']
        && data.currentRound.durationMinutes is int
        && data.currentRound.durationMinutes >= 1 && data.currentRound.durationMinutes <= 20
        && data.currentRound.letters is list && data.currentRound.letters.size() == 5
        && data.pastRounds is list && data.pastRounds.size() <= 50
        && data.updatedAt == request.time;
    }

    function isValidAlphabetAnswer(data) {
      return data.keys().hasAll([
          'id', 'roundNumber', 'participantId', 'letter', 'word',
          'normalizedWord', 'dictionaryStatus', 'adminApproved',
          'invalidatedByAdmin', 'submittedAt', 'submittedAtClientMs', 'updatedAt'
        ])
        && data.keys().hasOnly([
          'id', 'roundNumber', 'participantId', 'letter', 'word',
          'normalizedWord', 'dictionaryStatus', 'adminApproved',
          'invalidatedByAdmin', 'submittedAt', 'submittedAtClientMs', 'updatedAt'
        ])
        && isValidId(data.id)
        && data.roundNumber is int && data.roundNumber >= 1
        && isValidId(data.participantId)
        && data.letter is string && data.letter.size() == 1
        && data.word is string && data.word.size() >= 2 && data.word.size() <= 40
        && data.normalizedWord is string && data.normalizedWord.size() >= 1 && data.normalizedWord.size() <= 40
        && data.dictionaryStatus in ['verified', 'unverified']
        && data.adminApproved is bool
        && data.invalidatedByAdmin is bool
        && data.submittedAt is timestamp
        && data.submittedAtClientMs is int
        && data.updatedAt == request.time;
    }

    function isValidGeneralRankingDoc(data) {
      return data.keys().hasAll(['settings', 'winnerDeclaration', 'updatedAt'])
        && data.keys().hasOnly(['settings', 'winnerDeclaration', 'updatedAt'])
        && data.settings is map
        && data.settings.keys().hasAll(['method', 'weights', 'bingoPointsPerWin', 'published', 'includedGames'])
        && data.settings.keys().hasOnly(['method', 'weights', 'bingoPointsPerWin', 'published', 'includedGames'])
        && data.settings.method in ['normalized', 'placement']
        && data.settings.weights is map
        && data.settings.weights.keys().hasAll(['bingo', 'quiz', 'photos', 'correio', 'alphabet'])
        && data.settings.weights.keys().hasOnly(['bingo', 'quiz', 'photos', 'correio', 'alphabet'])
        && data.settings.weights.bingo is number && data.settings.weights.bingo >= 0 && data.settings.weights.bingo <= 3
        && data.settings.weights.quiz is number && data.settings.weights.quiz >= 0 && data.settings.weights.quiz <= 3
        && data.settings.weights.photos is number && data.settings.weights.photos >= 0 && data.settings.weights.photos <= 3
        && data.settings.weights.correio is number && data.settings.weights.correio >= 0 && data.settings.weights.correio <= 3
        && data.settings.weights.alphabet is number && data.settings.weights.alphabet >= 0 && data.settings.weights.alphabet <= 3
        && data.settings.bingoPointsPerWin is int
        && data.settings.bingoPointsPerWin >= 0
        && data.settings.bingoPointsPerWin <= 10000
        && data.settings.published is bool
        && data.settings.includedGames is map
        && data.settings.includedGames.keys().hasAll(['bingo', 'quiz', 'photos', 'correio', 'alphabet'])
        && data.settings.includedGames.keys().hasOnly(['bingo', 'quiz', 'photos', 'correio', 'alphabet'])
        && data.settings.includedGames.bingo is bool
        && data.settings.includedGames.quiz is bool
        && data.settings.includedGames.photos is bool
        && data.settings.includedGames.correio is bool
        && data.settings.includedGames.alphabet is bool
        && (data.winnerDeclaration == null || (
          data.winnerDeclaration is map
          && data.winnerDeclaration.keys().hasAll(['isTie', 'tieBreakerRule', 'winners', 'declaredAt'])
        ))
        && data.updatedAt == request.time;
    }

    match /test/connection {
      allow get: if true;
    }

    match /game/current {
      allow get: if true;
      allow create, update: if isValidGameState(incoming());
    }

    match /config/admin {
      allow get: if true;
      allow create, update: if
        incoming().keys().hasAll(['hash', 'salt', 'updatedAt'])
        && incoming().keys().hasOnly(['hash', 'salt', 'updatedAt'])
        && incoming().hash is string && incoming().hash.size() == 128
        && incoming().salt is string && incoming().salt.size() == 32
        && incoming().updatedAt == request.time;
    }

    match /participants/{participantId} {
      allow get: if isValidId(participantId);
      allow list: if true;
      allow create: if isValidId(participantId)
        && incoming().id == participantId
        && incoming().createdAt == request.time
        && isValidParticipant(incoming());
      allow update: if isValidId(participantId)
        && isValidParticipant(incoming())
        && incoming().id == existing().id
        && incoming().createdAt == existing().createdAt;
      allow delete: if isValidId(participantId);
    }

    match /winners/{winnerId} {
      allow get: if isValidId(winnerId);
      allow list: if true;
      allow create: if isValidId(winnerId)
        && incoming().id == winnerId
        && isValidWinner(incoming());
      allow delete: if isValidId(winnerId);
    }

    match /photos/{photoId} {
      allow get: if isValidId(photoId);
      allow list: if true;
      allow create: if isValidId(photoId)
        && incoming().id == photoId
        && incoming().createdAt == request.time
        && isValidPhotoIndex(incoming());
      allow update: if isValidId(photoId)
        && isValidPhotoIndex(incoming())
        && incoming().id == existing().id
        && incoming().participantId == existing().participantId
        && incoming().createdAt == existing().createdAt
        && (
          (
            incoming().cloudinaryPublicId == existing().cloudinaryPublicId
            && incoming().imageUrl == existing().imageUrl
            && incoming().caption == existing().caption
          )
          ||
          (
            existing().voteCount == 0
            && existing().totalScore == 0
            && existing().votes.size() == 0
            && incoming().voteCount == 0
            && incoming().totalScore == 0
            && incoming().votes.size() == 0
          )
        );
      allow delete: if isValidId(photoId);
    }

    match /games/quiz {
      allow get: if true;
      allow create, update: if isValidQuizDoc(incoming());
    }

    match /quiz_questions/{questionId} {
      allow get: if isValidId(questionId);
      allow list: if true;
      allow create: if isValidId(questionId)
        && incoming().id == questionId
        && isValidQuizQuestion(incoming());
      allow update: if isValidId(questionId)
        && incoming().id == existing().id
        && isValidQuizQuestion(incoming());
      allow delete: if isValidId(questionId);
    }

    match /quiz_entries/{participantId} {
      allow get: if isValidId(participantId);
      allow list: if true;
      allow create, update: if isValidId(participantId)
        && incoming().participantId == participantId
        && isValidQuizEntry(incoming());
      allow delete: if isValidId(participantId);
    }

    match /games/correio {
      allow get: if true;
      allow create, update: if isValidCorreioDoc(incoming());
    }

    match /correio_messages/{messageId} {
      allow get: if isValidId(messageId);
      allow list: if true;
      allow create: if isValidId(messageId)
        && incoming().id == messageId
        && incoming().createdAt == request.time
        && isValidCorreioMessage(incoming());
      allow update: if isValidId(messageId)
        && isValidCorreioMessage(incoming())
        && incoming().id == existing().id
        && incoming().participantId == existing().participantId
        && incoming().createdAt == existing().createdAt;
      allow delete: if isValidId(messageId);
    }

    match /games/photos {
      allow get: if true;
      allow create, update: if isValidPhotosConfigDoc(incoming());
    }

    match /games/alphabet {
      allow get: if true;
      allow create, update: if isValidAlphabetStateDoc(incoming());
    }

    match /alphabet_answers/{answerId} {
      allow get: if isValidId(answerId);
      allow list: if true;
      allow create: if isValidId(answerId)
        && incoming().id == answerId
        && incoming().submittedAt == request.time
        && isValidAlphabetAnswer(incoming());
      allow update: if isValidId(answerId)
        && isValidAlphabetAnswer(incoming())
        && incoming().id == existing().id
        && incoming().roundNumber == existing().roundNumber
        && incoming().participantId == existing().participantId
        && incoming().letter == existing().letter
        && incoming().submittedAt == existing().submittedAt;
      allow delete: if isValidId(answerId);
    }

    match /alphabet_presence/{participantId} {
      allow get: if isValidId(participantId);
      allow list: if true;
      allow create, update: if isValidId(participantId)
        && incoming().keys().hasAll(['participantId', 'lastSeenAt'])
        && incoming().keys().hasOnly(['participantId', 'lastSeenAt'])
        && incoming().participantId == participantId
        && incoming().lastSeenAt == request.time;
      allow delete: if isValidId(participantId);
    }

    match /games/general_ranking {
      allow get: if true;
      allow create, update: if isValidGeneralRankingDoc(incoming());
    }
  }
}`;

interface FirestoreSetupBannerProps {
  onRetry: () => void;
}

export const FirestoreSetupBanner: React.FC<FirestoreSetupBannerProps> = ({ onRetry }) => {
  const [copied, setCopied] = useState(false);
  const projectLabel = firebaseConfig.projectId || 'seu-projeto-firebase';
  const rulesUrl = `https://console.firebase.google.com/project/${projectLabel}/firestore/rules`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(FIRESTORE_RULES_TEXT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard may be blocked in some contexts
    }
  }

  if (!isFirebaseConfigured) {
    return (
      <div className="bg-[#FFE3EA] border-b-2 border-[#4A0D12] px-4 py-3">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-[#2B1215]">
            <ShieldAlert className="w-5 h-5 text-[#D62828] shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                Configure as variáveis do Firebase (<span className="font-mono">VITE_FIREBASE_*</span>)
              </p>
              <p className="text-xs text-[#6E474B] mt-0.5">
                Defina as credenciais do projeto Firebase no ambiente para conectar ao Firestore.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRetry}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFFDF9] text-[#2B1215] text-xs font-bold border-2 border-[#4A0D12] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Recarregar</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FFE3EA] border-b-2 border-[#4A0D12] px-4 py-3">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-sm text-[#2B1215]">
          <ShieldAlert className="w-5 h-5 text-[#D62828] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Atualize as regras do Firestore no projeto <span className="font-mono">{projectLabel}</span> para liberar todos os 5 jogos ao vivo
            </p>
            <p className="text-xs text-[#6E474B] mt-0.5">
              Clique em Copiar regras, cole em Firestore Database → Regras no Console do Firebase, clique em Publicar e depois em Já publiquei.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white text-xs font-bold border-2 border-[#4A0D12] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Regras copiadas!' : 'Copiar regras'}</span>
          </button>

          <a
            href={rulesUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FDF5EA] text-[#2B1215] text-xs font-bold border-2 border-[#4A0D12] inline-flex items-center gap-1.5"
          >
            <span>Abrir Console</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            type="button"
            onClick={onRetry}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#FDF5EA] hover:bg-[#FFFDF9] text-[#2B1215] text-xs font-bold border-2 border-[#4A0D12] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Já publiquei</span>
          </button>
        </div>
      </div>
    </div>
  );
};
