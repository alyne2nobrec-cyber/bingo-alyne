import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = 'Ocorreu um problema ao conectar com o banco de dados da festa.';
    if (error.message.includes('Missing or insufficient permissions') || error.message.includes('permission-denied')) {
      friendly =
        'O Firebase Firestore bloqueou o acesso pelas regras de segurança. Publique o arquivo firestore.rules no Console do Firebase.';
    } else if (error.message.includes('offline')) {
      friendly = 'Sem conexão com a internet ou com o Firebase Firestore no momento.';
    }
    return { hasError: true, message: friendly };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center p-4 bg-[#FDF5EA]">
          <div className="max-w-md w-full bg-[#FFFDF9] border-2 border-[#4A0D12] rounded-3xl p-6 text-center retro-shadow-lg space-y-4">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFE3EA] text-[#D62828] border-2 border-[#4A0D12]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-[#2B1215]">
              Ops! Algo falhou na conexão
            </h1>
            <p className="text-sm text-[#6E474B] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="retro-btn w-full min-h-[48px] px-5 py-2.5 rounded-xl bg-[#D62828] text-white font-display font-extrabold text-sm border-2 border-[#4A0D12] retro-shadow-sm inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Tentar novamente</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
