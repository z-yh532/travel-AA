import { dismissToast, useToasts } from '../store/toast';
import { Icon } from './Icon';

export function Toasts() {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast ${toast.tone}`} key={toast.id}>
          <Icon name={toast.tone === 'danger' ? 'warning' : toast.tone === 'success' ? 'check' : 'info'} />
          <span className="msg">{toast.message}</span>
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                dismissToast(toast.id);
              }}
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            aria-label="关闭提示"
            style={{ background: 'transparent', color: 'inherit', padding: 4 }}
            onClick={() => dismissToast(toast.id)}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>
  );
}
