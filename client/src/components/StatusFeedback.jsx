import { AlertCircle, CheckCircle2, Info, AlertTriangle, Loader2 } from 'lucide-react';

export function LoadingState({ message = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 text-zinc-500">
      <Loader2 className="h-7 w-7 animate-spin text-emerald-600 mb-3" />
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="bg-white border border-dashed border-zinc-300 rounded-xl p-10 text-center">
      {Icon && (
        <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
      {description && (
        <p className="mt-1 text-sm text-zinc-500 max-w-md mx-auto">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AlertBanner({ type = 'error', title, message, onClose }) {
  if (!message && !title) return null;

  const styles = {
    error: 'bg-red-50 border-red-200 text-red-900',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    warning: 'bg-amber-50 border-amber-200 text-amber-900',
    info: 'bg-stone-100 border-zinc-200 text-zinc-800',
  };

  const icons = {
    error: <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />,
    success: <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />,
    warning: <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />,
    info: <Info className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />,
  };

  return (
    <div className={`border rounded-lg px-4 py-3 text-sm flex items-start gap-3 ${styles[type]}`}>
      {icons[type]}
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {message && <p className="text-sm opacity-90 break-words">{message}</p>}
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium opacity-70 hover:opacity-100 px-1"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}
