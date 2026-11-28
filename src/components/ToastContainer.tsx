import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const toneClasses =
          t.tone === 'success'
            ? 'bg-[#0C1322] border-emerald-500/50 text-emerald-200'
            : t.tone === 'error'
            ? 'bg-[#0C1322] border-red-500/60 text-red-200'
            : t.tone === 'warning'
            ? 'bg-[#0C1322] border-amber-500/50 text-amber-200'
            : 'bg-[#0C1322] border-sky-500/50 text-sky-200';

        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'error' || t.tone === 'warning'
            ? AlertCircle
            : Info;

        return (
          <div
            key={t.id}
            className={`pointer-events-auto border rounded-xl p-3.5 shadow-xl flex items-start gap-3 ${toneClasses}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-white">{t.title}</div>
              {t.message && (
                <div className="text-[11px] text-slate-300 mt-0.5 leading-snug">{t.message}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="p-0.5 text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
