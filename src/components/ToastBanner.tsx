import { CheckCircle2, AlertTriangle, X, Info } from 'lucide-react';

export interface ToastMessage {
  id: string;
  tone: 'success' | 'warning' | 'error' | 'info';
  text: string;
}

export function ToastBanner({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 no-print"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const toneClasses =
          toast.tone === 'success'
            ? 'bg-white border-emerald-300 text-slate-900'
            : toast.tone === 'warning'
              ? 'bg-white border-amber-300 text-slate-900'
              : toast.tone === 'error'
                ? 'bg-white border-red-300 text-slate-900'
                : 'bg-white border-slate-200 text-slate-900';

        const iconColor =
          toast.tone === 'success'
            ? 'text-emerald-700'
            : toast.tone === 'warning'
              ? 'text-amber-700'
              : toast.tone === 'error'
                ? 'text-red-700'
                : 'text-teal-700';

        return (
          <div
            key={toast.id}
            className={`flex items-start gap-3 p-3.5 rounded-lg border shadow-sm transition-opacity duration-150 ${toneClasses}`}
          >
            {toast.tone === 'success' && <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />}
            {(toast.tone === 'warning' || toast.tone === 'error') && (
              <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
            )}
            {toast.tone === 'info' && <Info className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />}
            <p className="text-sm text-slate-700 flex-1 leading-snug">{toast.text}</p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss message"
              className="p-1 text-slate-400 hover:text-slate-700 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
