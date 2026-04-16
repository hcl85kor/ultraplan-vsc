import { useEffect } from 'react';
import { useStore } from './store';

const AUTO_DISMISS_MS = 5000;

/**
 * Error feedback toast stack — bottom-right corner.
 * Subscribes to store.errors and auto-dismisses each entry after 5 seconds.
 * Sticky errors (like ws_disconnected) stay until explicitly cleared by reconnect.
 */
export default function ErrorToast() {
  const errors = useStore((s) => s.errors);
  const dismissError = useStore((s) => s.dismissError);

  useEffect(() => {
    // Auto-dismiss non-sticky errors after timeout.
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const err of errors) {
      if (err.code === 'ws_disconnected') continue; // sticky until reconnect
      const elapsed = Date.now() - err.ts;
      const remaining = Math.max(0, AUTO_DISMISS_MS - elapsed);
      timers.push(setTimeout(() => dismissError(err.id), remaining));
    }
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [errors, dismissError]);

  if (errors.length === 0) return null;

  return (
    <div className="error-toast-stack">
      {errors.map((err) => {
        const sticky = err.code === 'ws_disconnected';
        return (
          <div
            key={err.id}
            className={`error-toast ${sticky ? 'error-toast--sticky' : ''}`}
            onClick={() => dismissError(err.id)}
            title="클릭하여 닫기"
          >
            <div className="error-toast__head">
              <span className="error-toast__icon">{sticky ? '⚠' : '✕'}</span>
              <span className="error-toast__code">{err.code}</span>
              <span className="error-toast__close">×</span>
            </div>
            <div className="error-toast__message">{err.message}</div>
          </div>
        );
      })}
    </div>
  );
}
