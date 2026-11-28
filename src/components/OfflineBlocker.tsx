import React from 'react';
import { WifiOff, RefreshCw, ShieldAlert } from 'lucide-react';
import { DadayaCrest } from './DadayaLogo';

interface OfflineBlockerProps {
  onRetry: () => void;
  isChecking?: boolean;
  errorMessage?: string | null;
}

export const OfflineBlocker: React.FC<OfflineBlockerProps> = ({
  onRetry,
  isChecking = false,
  errorMessage,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-br from-[#061E45] via-[#082B63] to-[#0D3C82] p-4 font-sans text-slate-900">
      <div className="w-full max-w-md rounded-3xl bg-white p-7 sm:p-9 shadow-2xl border border-slate-100 text-center space-y-5">
        <div className="flex flex-col items-center gap-3">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center shadow-xs">
            <WifiOff className="w-8 h-8 text-rose-600" />
          </div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-[#1557B0]">
            <DadayaCrest sizeClass="w-5 h-5" />
            <span>Dadaya High School E-Report Portal</span>
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-black text-[#082B63] tracking-tight">
            Internet Connection Required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Offline access is disabled for this portal. Please connect your device to Wi-Fi or mobile data to open and use the portal.
          </p>
        </div>

        {errorMessage && (
          <div className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-left text-xs font-medium text-rose-800">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <button
          type="button"
          onClick={onRetry}
          disabled={isChecking}
          className="w-full py-3.5 px-5 rounded-2xl bg-[#1557B0] hover:bg-[#082B63] disabled:bg-slate-400 text-white font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
          <span>{isChecking ? 'Checking Connection...' : 'Retry Connection'}</span>
        </button>
      </div>
    </div>
  );
};

export default OfflineBlocker;
