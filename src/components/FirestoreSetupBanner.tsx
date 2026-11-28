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
              Falta publicar as regras do Firestore no projeto <span className="font-mono">{projectLabel}</span>
            </p>
            <p className="text-xs text-[#6E474B] mt-0.5">
              Copie as regras, cole em Firestore Database → Regras no Console do Firebase e clique em Publicar.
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
