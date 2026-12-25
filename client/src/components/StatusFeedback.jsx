import { AlertCircle, CheckCircle2, Info, AlertTriangle, Loader2 } from 'lucide-react';

export function LoadingState({ message = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 text-ink/70">
      <Loader2 className="h-7 w-7 animate-spin text-ink mb-3" />
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="bg-cream border border-dashed border-ink/35 rounded-xl p-10 text-center">
      {Icon && (
        <div className="mx-auto mb-3 h-11 w-11 rounded-full bg-ink/10 text-ink flex items-center justify-center">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <h3 className="text-base font-semibold text-ink">{title}</h3>
      {description && (
        <p className="mt-1 text-sm text-ink/70 max-w-md mx-auto">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AlertBanner({ type = 'error', title, message, onClose }) {
  if (!message && !title) return null;

  const styles = {
    error: 'bg-ink border-ink text-cream',
    success: 'bg-cream border-ink text-ink',
    warning: 'bg-cream border-2 border-ink text-ink',
    info: 'bg-ink/5 border-ink/30 text-ink',
  };

  const icons = {
    error: <AlertCircle className="h-4 w-4 text-cream shrink-0 mt-0.5" />,
    success: <CheckCircle2 className="h-4 w-4 text-ink shrink-0 mt-0.5" />,
    warning: <AlertTriangle className="h-4 w-4 text-ink shrink-0 mt-0.5" />,
    info: <Info className="h-4 w-4 text-ink shrink-0 mt-0.5" />,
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
          className="text-xs font-medium opacity-75 hover:opacity-100 px-1 underline"
        >
          Dismiss
        </button>
      )}
    </div>
  );
}
