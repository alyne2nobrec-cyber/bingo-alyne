import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';

interface QrCodeModalProps {
  onClose: () => void;
}

export const QrCodeModal: React.FC<QrCodeModalProps> = ({ onClose }) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const partyUrl = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    if (!partyUrl) return;
    QRCode.toDataURL(partyUrl, {
      width: 512,
      margin: 2,
      color: {
        dark: '#4A0D12',
        light: '#FFFDF9',
      },
    })
      .then((url) => setDataUrl(url))
      .catch(() => {});
  }, [partyUrl]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(partyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#2B1215]/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="relative w-full max-w-sm bg-[#FDF5EA] border-2 border-[#4A0D12] rounded-3xl p-6 retro-shadow-lg text-center my-auto max-h-[92dvh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar QR Code"
          className="absolute top-3.5 right-3.5 w-11 h-11 rounded-xl flex items-center justify-center text-[#6E474B] hover:text-[#2B1215] hover:bg-[#F6E7D3] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="inline-flex items-center gap-2 text-[#D62828] font-display font-extrabold text-xl mb-1">
          <QrCode className="w-5 h-5" />
          <h2 id="qr-modal-title">QR Code da Festa</h2>
        </div>
        <p className="text-sm text-[#6E474B] mb-4">
          Aponte a câmera do celular para abrir sua cartela na hora!
        </p>

        <div className="bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-2xl p-4 inline-flex items-center justify-center">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="QR Code para entrar no Bingo da Alyne"
              className="w-52 h-52 sm:w-60 sm:h-60 rounded-lg"
            />
          ) : (
            <div className="w-52 h-52 flex items-center justify-center text-sm text-[#6E474B]">
              Gerando QR Code...
            </div>
          )}
        </div>

        <p className="mt-3 text-xs font-mono text-[#6E474B] break-all px-2">{partyUrl}</p>

        <div className="mt-4 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="retro-btn w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#D62828] hover:bg-[#B91C1C] text-white font-display font-bold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Link copiado!' : 'Copiar link da festa'}</span>
          </button>

          {dataUrl && (
            <a
              href={dataUrl}
              download="qrcode-bingo-da-alyne.png"
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#FFFDF9] hover:bg-[#F6E7D3] border-2 border-[#4A0D12] font-bold text-sm text-[#2B1215] inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>Baixar QR Code (PNG)</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
};
