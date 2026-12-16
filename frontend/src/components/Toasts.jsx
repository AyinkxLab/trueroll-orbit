import { CheckCircle2, XCircle, Info } from "lucide-react";

const ICONS = { success: CheckCircle2, error: XCircle, info: Info };

const Toasts = ({ items = [], onDismiss }) => {
  if (items.length === 0) return null;
  return (
    <div
      className="fixed bottom-20 lg:bottom-6 right-4 z-50 flex flex-col gap-2 w-[min(22rem,calc(100vw-2rem))]"
      aria-live="polite"
    >
      {items.map((toast) => {
        const Icon = ICONS[toast.kind] ?? Info;
        return (
          <div
            key={toast.id}
            role="status"
            className={`toast flex items-start gap-3 rounded-2xl border px-4 py-3 backdrop-blur-xl bg-[#0b140d]/95 shadow-2xl ${
              toast.kind === "success"
                ? "border-primary/30"
                : toast.kind === "error"
                  ? "border-amber-300/30"
                  : "border-white/10"
            }`}
          >
            <Icon
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                toast.kind === "success"
                  ? "text-primary"
                  : toast.kind === "error"
                    ? "text-amber-300"
                    : "text-secondary"
              }`}
            />
            <p className="text-xs font-bold flex-1">{toast.message}</p>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="text-muted hover:text-white text-xs font-black"
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default Toasts;
