import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  ArrowUpDown,
  Camera,
  Check,
  Edit3,
  ImagePlus,
  QrCode,
  ShieldCheck,
  Star,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { deletePhotoApi, editPhotoApi, uploadPhotoApi, voteOnPhotoApi } from '../services/gamesApi';
import type { Participant } from '../shared/bingo';
import type { PhotoEntryPublic, PublicPhotosState } from '../shared/games';
import { playBingoFanfare, playTapSound } from '../utils/sound';
import { RetroBrandMark } from './RetroBrandMark';

interface PhotoCompetitionViewProps {
  participant: Participant;
  photosState: PublicPhotosState;
  onPhotosStateUpdate: (next: PublicPhotosState) => void;
  onBackToHub: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
}

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => {
        if (/^data:image\/(jpeg|jpg|png|webp|gif);/i.test(dataUrl)) {
          resolve(dataUrl);
        } else {
          reject(
            new Error(
              'Formato de imagem não suportado neste navegador. Tente enviar em JPG, PNG ou WebP.',
            ),
          );
        }
      };
      img.onload = () => {
        const maxDim = 1400;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.84);
        resolve(compressed);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const PhotoCompetitionView: React.FC<PhotoCompetitionViewProps> = ({
  participant,
  photosState,
  onPhotosStateUpdate,
  onBackToHub,
  onOpenAdmin,
  onOpenQr,
}) => {
  const [subTab, setSubTab] = useState<'gallery' | 'ranking'>('gallery');
  const [galleryFilter, setGalleryFilter] = useState<'all' | 'mine' | 'unvoted'>('all');
  const [rankingSort, setRankingSort] = useState<
    'score_desc' | 'score_asc' | 'avg_desc' | 'votes_desc' | 'best_photo_desc' | 'name_asc'
  >('score_desc');
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState<PhotoEntryPublic | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const [confirmDeletePhotoId, setConfirmDeletePhotoId] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);
  const [votingPhotoId, setVotingPhotoId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<PhotoEntryPublic | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const celebratedRef = useRef<string | null>(null);

  const { settings, winnerDeclaration } = photosState;
  const limitReached = photosState.myPhotoCount >= settings.maxPhotosPerParticipant;
  const canUpload = settings.status === 'open' && settings.uploadsOpen && !limitReached;
  const canVote = settings.status === 'open' && settings.votingOpen;

  const myPhotosCount = useMemo(
    () => photosState.photos.filter((p) => p.isMine).length,
    [photosState.photos],
  );
  const unvotedPhotosCount = useMemo(
    () => photosState.photos.filter((p) => !p.isMine && p.myVote === null).length,
    [photosState.photos],
  );
  const filteredPhotos = useMemo(() => {
    if (galleryFilter === 'mine') {
      return photosState.photos.filter((p) => p.isMine);
    }
    if (galleryFilter === 'unvoted') {
      return photosState.photos.filter((p) => !p.isMine && p.myVote === null);
    }
    return photosState.photos;
  }, [photosState.photos, galleryFilter]);

  const sortedRanking = useMemo(() => {
    if (!photosState.ranking) return null;
    const copy = photosState.ranking.slice();
    const avgOf = (r: (typeof copy)[number]) =>
      r.totalVotes > 0 ? r.totalScore / r.totalVotes : 0;

    copy.sort((a, b) => {
      switch (rankingSort) {
        case 'score_asc':
          if (a.totalScore !== b.totalScore) return a.totalScore - b.totalScore;
          return a.rank - b.rank;
        case 'avg_desc': {
          const diff = avgOf(b) - avgOf(a);
          if (Math.abs(diff) > 0.0001) return diff;
          return a.rank - b.rank;
        }
        case 'votes_desc':
          if (b.totalVotes !== a.totalVotes) return b.totalVotes - a.totalVotes;
          return a.rank - b.rank;
        case 'best_photo_desc':
          if (b.bestPhotoScore !== a.bestPhotoScore) return b.bestPhotoScore - a.bestPhotoScore;
          return a.rank - b.rank;
        case 'name_asc':
          return a.participantName.localeCompare(b.participantName, 'pt-BR');
        case 'score_desc':
        default:
          return a.rank - b.rank;
      }
    });
    return copy;
  }, [photosState.ranking, rankingSort]);

  useEffect(() => {
    if (winnerDeclaration && celebratedRef.current !== winnerDeclaration.declaredAt) {
      celebratedRef.current = winnerDeclaration.declaredAt;
      playBingoFanfare();
      try {
        confetti({
          particleCount: 140,
          spread: 90,
          origin: { y: 0.55 },
          colors: ['#D62828', '#FF9EB5', '#F59E0B', '#FFFDF9'],
        });
      } catch {
        // Optional
      }
    }
  }, [winnerDeclaration]);

  useEffect(() => {
    if (lightboxPhoto) {
      const updated = photosState.photos.find((p) => p.id === lightboxPhoto.id);
      setLightboxPhoto(updated ?? null);
    }
  }, [photosState.photos]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const hasImageMime = file.type.startsWith('image/');
    const hasImageExtension = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(file.name);
    if (!hasImageMime && !(file.type === '' && hasImageExtension)) {
      setError('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
      return;
    }
    setError(null);
    try {
      const compressed = await compressImageFile(file);
      setPreviewDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar imagem.');
    }
  }

  function openUploadModal() {
    setEditingPhoto(null);
    setPreviewDataUrl('');
    setCaption('');
    setError(null);
    setShowUploadModal(true);
  }

  function openEditModal(photo: PhotoEntryPublic) {
    setEditingPhoto(photo);
    setPreviewDataUrl('');
    setCaption(photo.caption);
    setError(null);
    setLightboxPhoto(null);
    setShowUploadModal(true);
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (uploading) return;
    if (!editingPhoto && !previewDataUrl) return;

    setUploading(true);
    setError(null);
    try {
      if (editingPhoto) {
        const res = await editPhotoApi(participant.id, editingPhoto.id, {
          ...(previewDataUrl ? { imageDataBase64: previewDataUrl } : {}),
          caption,
        });
        onPhotosStateUpdate(res.state);
        setShowUploadModal(false);
        setEditingPhoto(null);
        setPreviewDataUrl('');
        setCaption('');
        setFeedback('Foto e legenda atualizadas com sucesso!');
      } else {
        const res = await uploadPhotoApi(participant.id, previewDataUrl, caption);
        onPhotosStateUpdate(res.state);
        setShowUploadModal(false);
        setPreviewDataUrl('');
        setCaption('');
        setFeedback('Foto enviada com sucesso para a galeria do Click & Awards!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar foto.');
    } finally {
      setUploading(false);
    }
  }

  async function handleVote(photoId: string, score: number) {
    if (!canVote || votingPhotoId) return;
    setVotingPhotoId(photoId);
    setError(null);
    try {
      playTapSound(true);
      const res = await voteOnPhotoApi(participant.id, photoId, score);
      onPhotosStateUpdate(res.state);
      setFeedback(`Nota ${score}/10 registrada com sucesso!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar seu voto.');
    } finally {
      setVotingPhotoId(null);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    if (deletingPhotoId) return;
    setDeletingPhotoId(photoId);
    setError(null);
    try {
      const res = await deletePhotoApi(participant.id, photoId);
      onPhotosStateUpdate(res.state);
      setConfirmDeletePhotoId(null);
      if (lightboxPhoto?.id === photoId) {
        setLightboxPhoto(null);
      }
      setFeedback('Foto excluída com sucesso.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir a foto.');
    } finally {
      setDeletingPhotoId(null);
    }
  }

  return (
    <div className="min-h-[100dvh] flex flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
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
        {/* Competition Header Card */}
        <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-7 retro-shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
              {participant.name} · {photosState.totalPhotosCount} fotos participantes · {photosState.totalVotesCount} votos
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828]">
              CLICK &amp; AWARDS 📸
            </h1>
            <p className="text-sm sm:text-base font-semibold text-[#2B1215] italic">
              “Não basta estar na festa. Tem que produzir conteúdo.”
            </p>
            <p className="text-xs sm:text-sm font-bold text-[#6E474B] tabular-nums pt-1">
              Você enviou {photosState.myPhotoCount} de {settings.maxPhotosPerParticipant} fotos.
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!canUpload}
              onClick={openUploadModal}
              className="retro-btn min-h-[52px] px-6 py-3 rounded-2xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-50 disabled:cursor-not-allowed text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Camera className="w-5 h-5" />
              <span>ENVIAR MINHA FOTO</span>
            </button>

            {limitReached && (
              <p className="text-xs font-bold text-[#D62828] sm:text-right max-w-xs">
                Você já atingiu seu limite de {settings.maxPhotosPerParticipant} fotos. Agora é torcer pela votação!
              </p>
            )}
            {!limitReached && (!settings.uploadsOpen || settings.status === 'closed') && (
              <p className="text-xs font-semibold text-[#6E474B]">
                Envio de novas fotos pausado ou encerrado pela organização.
              </p>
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
              <Trophy className="w-7 h-7" />
            </div>
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#D62828]">
                🏆 CLICK &amp; AWARDS {winnerDeclaration.isTie ? '· EMPATE OFICIAL!' : ''}
              </h2>
              <p className="mt-1 text-sm sm:text-base font-semibold text-[#2B1215] italic">
                “Fotógrafo oficial da festa e responsável por registrar os melhores momentos.”
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-3xl mx-auto">
              {winnerDeclaration.winners.map((w) => (
                <div
                  key={w.participantId}
                  className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 text-left space-y-3"
                >
                  {w.topPhotoUrl && (
                    <img
                      src={w.topPhotoUrl}
                      alt={w.topPhotoCaption || `Foto premiada de ${w.participantName}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-52 object-cover rounded-xl border border-[#4A0D12]"
                    />
                  )}
                  <div>
                    <p className="font-display text-xl font-extrabold text-[#2B1215]">
                      🏆 {w.participantName}
                    </p>
                    <p className="text-sm font-bold text-[#D62828] tabular-nums">
                      {w.totalScore} pontos totais · {w.totalVotes} votos recebidos
                    </p>
                    {w.topPhotoCaption && (
                      <p className="text-xs text-[#6E474B] mt-1">“{w.topPhotoCaption}”</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </motion.section>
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

        {/* Sub-navigation Tabs & Gallery Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {photosState.ranking !== null && (
            <div className="inline-flex gap-2 p-1.5 bg-[#F6E7D3] border-2 border-[#4A0D12] rounded-2xl self-start">
              <button
                type="button"
                onClick={() => setSubTab('gallery')}
                className={`min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer whitespace-nowrap ${
                  subTab === 'gallery'
                    ? 'bg-[#D62828] text-white'
                    : 'text-[#2B1215] hover:bg-[#FFFDF9]/60'
                }`}
              >
                Galeria ({photosState.photos.length})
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
                Ranking ({photosState.ranking.length})
              </button>
            </div>
          )}

          {subTab === 'gallery' && (
            <div
              role="group"
              aria-label="Filtrar fotos da galeria"
              className="inline-flex flex-wrap gap-1.5 p-1.5 bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl w-full sm:w-auto self-start"
            >
              <button
                type="button"
                onClick={() => setGalleryFilter('all')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap ${
                  galleryFilter === 'all'
                    ? 'bg-[#4A0D12] text-white'
                    : 'text-[#2B1215] hover:bg-[#F6E7D3]'
                }`}
              >
                Todas ({photosState.photos.length})
              </button>
              <button
                type="button"
                onClick={() => setGalleryFilter('mine')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap ${
                  galleryFilter === 'mine'
                    ? 'bg-[#D62828] text-white'
                    : 'text-[#2B1215] hover:bg-[#FFE3EA]'
                }`}
              >
                Minhas fotos ({myPhotosCount})
              </button>
              <button
                type="button"
                onClick={() => setGalleryFilter('unvoted')}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl font-bold text-xs sm:text-sm cursor-pointer whitespace-nowrap ${
                  galleryFilter === 'unvoted'
                    ? 'bg-[#4A0D12] text-white'
                    : 'text-[#2B1215] hover:bg-[#F6E7D3]'
                }`}
              >
                Falta avaliar ({unvotedPhotosCount})
              </button>
            </div>
          )}
        </div>

        {/* GALLERY VIEW */}
        {subTab === 'gallery' && (
          <>
            {filteredPhotos.length === 0 ? (
              <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-8 text-center space-y-3">
                <p className="font-display text-xl font-extrabold text-[#2B1215]">
                  {galleryFilter === 'mine'
                    ? 'Você ainda não enviou fotos!'
                    : galleryFilter === 'unvoted'
                      ? 'Você já avaliou todas as fotos disponíveis!'
                      : 'Nenhuma foto enviada ainda!'}
                </p>
                <p className="text-sm text-[#6E474B]">
                  {galleryFilter === 'mine'
                    ? 'Clique em “ENVIAR MINHA FOTO” para participar da competição.'
                    : galleryFilter === 'unvoted'
                      ? 'Troque para “Todas” ou “Minhas fotos” para rever a galeria.'
                      : 'Seja o primeiro fotógrafo oficial da festa clicando em “ENVIAR MINHA FOTO”.'}
                </p>
                {galleryFilter === 'mine' && canUpload && (
                  <button
                    type="button"
                    onClick={openUploadModal}
                    className="retro-btn min-h-[46px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>ENVIAR MINHA FOTO</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
                {filteredPhotos.map((photo) => {
                  const canManagePhoto = Boolean(photo.canEdit || photo.canDelete);
                  return (
                  <article
                    key={photo.id}
                    className={`bg-[#FFFDF9] border-2 rounded-3xl overflow-hidden retro-shadow-sm flex flex-col ${
                      photo.isMine ? 'border-[#D62828]' : 'border-[#4A0D12]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxPhoto(photo)}
                      className="block w-full bg-[#F6E7D3] cursor-pointer overflow-hidden"
                      aria-label="Abrir foto em tamanho maior"
                    >
                      <img
                        src={photo.imageUrl}
                        alt={photo.caption || 'Foto da festa Click & Awards'}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full max-h-96 object-cover hover:scale-[1.02] transition-transform duration-200"
                      />
                    </button>

                    <div className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#6E474B]">
                            {photo.isMine
                              ? 'Sua foto'
                              : photo.authorName
                                ? `Por ${photo.authorName}`
                                : 'Autor anônimo durante votação'}
                          </p>
                          {photo.caption && (
                            <p className="mt-1 text-sm font-semibold text-[#2B1215] break-words">
                              {photo.caption}
                            </p>
                          )}
                        </div>

                        {photo.totalScore !== null && (
                          <div className="text-right shrink-0 tabular-nums">
                            <p className="font-display font-extrabold text-base text-[#D62828]">
                              {photo.totalScore} pts
                            </p>
                            <p className="text-[11px] font-semibold text-[#6E474B]">
                              {photo.voteCount} votos
                            </p>
                          </div>
                        )}
                      </div>

                      {photo.isMine ? (
                        <div className="space-y-2">
                          <div className="px-3 py-2 rounded-xl bg-[#FDF5EA] border border-[#E4A59F] text-xs font-semibold text-[#6E474B]">
                            {canManagePhoto
                              ? 'Sua foto ainda não recebeu avaliações. Você pode editar ou excluir antes do primeiro voto.'
                              : settings.status === 'open' && settings.uploadsOpen
                                ? 'Você não pode avaliar sua própria foto. Como ela já recebeu avaliação, não pode mais ser editada ou excluída.'
                                : 'Você não pode avaliar sua própria foto.'}
                          </div>
                          {canManagePhoto && confirmDeletePhotoId !== photo.id && (
                            <div className="grid grid-cols-2 gap-2">
                              {photo.canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(photo)}
                                  className="min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs font-bold text-[#2B1215] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5 text-[#D62828]" />
                                  <span>Editar</span>
                                </button>
                              )}
                              {(photo.canDelete ?? photo.canEdit) && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePhotoId(photo.id)}
                                  className="min-h-[42px] px-3 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs font-bold text-[#D62828] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Excluir</span>
                                </button>
                              )}
                            </div>
                          )}
                          {canManagePhoto && confirmDeletePhotoId === photo.id && (
                            <div className="p-3 rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] space-y-2">
                              <p className="text-xs font-bold text-[#2B1215]">
                                Tem certeza que deseja excluir esta foto?
                              </p>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={deletingPhotoId === photo.id}
                                  onClick={() => handleDeletePhoto(photo.id)}
                                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                                >
                                  {deletingPhotoId === photo.id ? 'Excluindo...' : 'Sim, excluir'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingPhotoId === photo.id}
                                  onClick={() => setConfirmDeletePhotoId(null)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold text-[#2B1215] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2 pt-2 border-t border-[#E4A59F]/60">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-[#2B1215] flex items-center gap-1">
                              <Star className="w-3.5 h-3.5 text-[#F59E0B] fill-current" />
                              <span>
                                {photo.myVote !== null
                                  ? `Sua nota: ${photo.myVote}/10`
                                  : 'Avalie de 1 a 10'}
                              </span>
                            </span>
                            {photo.myVote !== null && (
                              <span className="text-[#D62828] inline-flex items-center gap-1">
                                <Check className="w-3.5 h-3.5" />
                                <span>Avaliada</span>
                              </span>
                            )}
                          </div>

                          {canVote && (photo.myVote === null || settings.allowVoteEdit) && (
                            <div className="grid grid-cols-5 gap-1.5">
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => {
                                const selected = photo.myVote === num;
                                return (
                                  <button
                                    key={num}
                                    type="button"
                                    disabled={votingPhotoId === photo.id}
                                    onClick={() => handleVote(photo.id, num)}
                                    className={`min-h-[44px] rounded-lg border font-mono text-xs font-extrabold transition-colors cursor-pointer ${
                                      selected
                                        ? 'bg-[#D62828] text-white border-[#4A0D12]'
                                        : 'bg-[#FDF5EA] hover:bg-[#FFE3EA] text-[#2B1215] border-[#E4A59F]'
                                    }`}
                                  >
                                    {num}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* RANKING VIEW */}
        {subTab === 'ranking' && sortedRanking && (
          <section className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2 className="font-display text-xl font-extrabold text-[#2B1215] flex items-center gap-2">
                <Trophy className="w-5 h-5 text-[#D62828]" />
                <span>Ranking do Click &amp; Awards</span>
              </h2>

              <label className="flex flex-wrap sm:inline-flex items-center gap-2 text-xs font-bold text-[#6E474B] w-full sm:w-auto">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <ArrowUpDown className="w-4 h-4 text-[#D62828] shrink-0" />
                  <span>Ordenar por:</span>
                </span>
                <select
                  aria-label="Ordenar ranking de fotos"
                  value={rankingSort}
                  onChange={(e) => setRankingSort(e.target.value as typeof rankingSort)}
                  className="w-full sm:w-auto min-h-[44px] px-3 py-1.5 rounded-xl bg-[#FDF5EA] border-2 border-[#4A0D12] text-xs sm:text-sm font-bold text-[#2B1215] cursor-pointer"
                >
                  <option value="score_desc">Maior pontuação (oficial)</option>
                  <option value="score_asc">Menor pontuação</option>
                  <option value="avg_desc">Maior média por voto</option>
                  <option value="votes_desc">Mais avaliações recebidas</option>
                  <option value="best_photo_desc">Melhor foto individual</option>
                  <option value="name_asc">Nome (A–Z)</option>
                </select>
              </label>
            </div>

            {sortedRanking.length === 0 ? (
              <p className="text-sm text-[#6E474B]">Nenhum participante pontuou ainda.</p>
            ) : (
              <div className="divide-y divide-[#E4A59F]/60">
                {sortedRanking.map((entry) => {
                  const avg = entry.totalVotes > 0 ? (entry.totalScore / entry.totalVotes).toFixed(1) : '0.0';
                  const isMe = entry.participantId === participant.id;
                  return (
                  <div
                    key={entry.participantId}
                    className={`py-3.5 px-2 -mx-2 rounded-2xl space-y-2 ${
                      isMe ? 'bg-[#FFE3EA]/55' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 font-mono text-base font-extrabold text-[#D62828] tabular-nums">
                          {entry.rank}º
                        </span>
                        <div className="min-w-0">
                          <p className="font-display font-extrabold text-base text-[#2B1215] truncate">
                            {entry.participantName} {isMe ? '(Você)' : ''}
                          </p>
                          <p className="text-xs font-semibold text-[#6E474B] tabular-nums">
                            {entry.photoCount} {entry.photoCount === 1 ? 'foto' : 'fotos'} · {entry.totalVotes} votos · média {avg}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-lg font-extrabold text-[#2B1215] tabular-nums shrink-0">
                        {entry.totalScore} pts
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 pl-11">
                      {entry.photos.map((ph, idx) => (
                        <div
                          key={ph.photoId}
                          className="flex items-center gap-2 bg-[#FDF5EA] border border-[#E4A59F] rounded-xl p-1.5 pr-3 text-xs"
                        >
                          <img
                            src={ph.imageUrl}
                            alt={`Foto ${idx + 1} de ${entry.participantName}`}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-lg object-cover"
                          />
                          <span className="font-mono font-bold tabular-nums text-[#2B1215]">
                            {ph.score} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* UPLOAD / EDIT MODAL */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 bg-[#2B1215]/75 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-md bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-5 sm:p-6 retro-shadow-lg my-auto max-h-[92dvh] overflow-y-auto space-y-4">
            <button
              type="button"
              onClick={() => {
                setShowUploadModal(false);
                setEditingPhoto(null);
              }}
              aria-label="Fechar janela de foto"
              className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <h2 className="font-display text-2xl font-extrabold text-[#D62828]">
                {editingPhoto ? 'Editar foto ou legenda' : 'Enviar foto da festa'}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-[#6E474B]">
                {editingPhoto
                  ? 'Edição liberada enquanto nenhuma avaliação tiver sido feita nesta foto.'
                  : `Você pode enviar até ${settings.maxPhotosPerParticipant} fotos (JPG, PNG ou WebP).`}
              </p>
            </div>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileSelect}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelect}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[52px] px-3 py-2.5 rounded-xl bg-[#FF9EB5] hover:bg-[#ff8aa6] border-2 border-[#4A0D12] font-bold text-xs sm:text-sm text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>{editingPhoto ? 'Tirar nova foto' : 'Tirar foto'}</span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="min-h-[52px] px-3 py-2.5 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] font-bold text-xs sm:text-sm text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 shrink-0" />
                <span>{editingPhoto ? 'Trocar da galeria' : 'Da galeria'}</span>
              </button>
            </div>

            {(previewDataUrl || editingPhoto) && (
              <form onSubmit={handleUploadSubmit} className="space-y-3">
                <img
                  src={previewDataUrl || editingPhoto?.imageUrl}
                  alt="Pré-visualização da foto"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-64 object-cover rounded-2xl border-2 border-[#4A0D12]"
                />
                <div>
                  <label htmlFor="photo-caption" className="block text-xs font-bold text-[#2B1215] mb-1">
                    Legenda opcional (máx. 140 caracteres)
                  </label>
                  <input
                    id="photo-caption"
                    type="text"
                    maxLength={140}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Ex: Esse momento merece o prêmio!"
                    className="w-full min-h-[46px] px-3.5 py-2 rounded-xl bg-[#FFFDF9] border-2 border-[#E4A59F] focus:border-[#D62828] focus:outline-none text-sm font-medium"
                  />
                </div>

                {error && (
                  <p role="alert" className="text-xs font-bold text-[#D62828]">
                    {error}
                  </p>
                )}

                <p className="text-[11px] text-[#6E474B] leading-relaxed">
                  Aviso: as fotos enviadas ficam visíveis na galeria para todos os convidados da festa durante a competição.
                </p>

                <button
                  type="submit"
                  disabled={uploading}
                  className="retro-btn w-full min-h-[52px] px-5 py-3 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white font-display font-extrabold text-base border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {uploading
                      ? 'Salvando...'
                      : editingPhoto
                        ? 'Salvar alterações'
                        : 'Publicar foto na competição'}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* LIGHTBOX MODAL */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-[#2B1215]/85 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="relative w-full max-w-2xl bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-4 sm:p-6 retro-shadow-lg my-auto max-h-[92dvh] overflow-y-auto space-y-4">
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              aria-label="Fechar visualização"
              className="absolute top-3 right-3 z-10 w-11 h-11 rounded-xl bg-[#FFFDF9]/90 border border-[#4A0D12] flex items-center justify-center text-[#2B1215] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <img
              src={lightboxPhoto.imageUrl}
              alt={lightboxPhoto.caption || 'Foto ampliada'}
              referrerPolicy="no-referrer"
              className="w-full max-h-[65dvh] object-contain rounded-2xl bg-[#2B1215]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#6E474B]">
                  {lightboxPhoto.isMine
                    ? 'Sua foto'
                    : lightboxPhoto.authorName
                      ? `Por ${lightboxPhoto.authorName}`
                      : 'Autor anônimo durante votação'}
                </p>
                {lightboxPhoto.caption && (
                  <p className="text-sm font-bold text-[#2B1215] mt-0.5">{lightboxPhoto.caption}</p>
                )}
              </div>
              {lightboxPhoto.totalScore !== null && (
                <p className="font-mono font-extrabold text-base text-[#D62828] tabular-nums">
                  {lightboxPhoto.totalScore} pts · {lightboxPhoto.voteCount} votos
                </p>
              )}
            </div>

            {lightboxPhoto.isMine && (lightboxPhoto.canEdit || lightboxPhoto.canDelete) && (
              <div className="space-y-2">
                {confirmDeletePhotoId !== lightboxPhoto.id ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {lightboxPhoto.canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(lightboxPhoto)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs sm:text-sm font-bold text-[#2B1215] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4 text-[#D62828]" />
                        <span>Editar foto ou legenda</span>
                      </button>
                    )}
                    {(lightboxPhoto.canDelete ?? lightboxPhoto.canEdit) && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePhotoId(lightboxPhoto.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#FFE3EA] border-2 border-[#4A0D12] text-xs sm:text-sm font-bold text-[#D62828] inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Excluir foto</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-[#FFE3EA] border-2 border-[#D62828] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <p className="text-xs sm:text-sm font-bold text-[#2B1215]">
                      Tem certeza que deseja excluir esta foto?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={deletingPhotoId === lightboxPhoto.id}
                        onClick={() => handleDeletePhoto(lightboxPhoto.id)}
                        className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#D62828] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
                      >
                        {deletingPhotoId === lightboxPhoto.id ? 'Excluindo...' : 'Sim, excluir'}
                      </button>
                      <button
                        type="button"
                        disabled={deletingPhotoId === lightboxPhoto.id}
                        onClick={() => setConfirmDeletePhotoId(null)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#FFFDF9] border border-[#4A0D12] text-xs font-bold text-[#2B1215] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!lightboxPhoto.isMine &&
              canVote &&
              (lightboxPhoto.myVote === null || settings.allowVoteEdit) && (
                <div className="space-y-2 pt-2 border-t border-[#E4A59F]">
                  <p className="text-xs font-bold text-[#2B1215]">
                    {lightboxPhoto.myVote !== null
                      ? `Sua nota atual: ${lightboxPhoto.myVote}/10 (toque para alterar)`
                      : 'Dê uma nota de 1 a 10:'}
                  </p>
                  <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        disabled={votingPhotoId === lightboxPhoto.id}
                        onClick={() => handleVote(lightboxPhoto.id, num)}
                        className={`min-h-[44px] rounded-lg border font-mono text-sm font-extrabold cursor-pointer ${
                          lightboxPhoto.myVote === num
                            ? 'bg-[#D62828] text-white border-[#4A0D12]'
                            : 'bg-[#FFFDF9] hover:bg-[#FFE3EA] text-[#2B1215] border-[#4A0D12]'
                        }`}
                      >
                        {num}
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
};
