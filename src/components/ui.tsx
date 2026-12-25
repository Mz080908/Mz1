/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, Check, Info, Inbox, Loader2, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { EASE, SPRING_EASE, TRANSITION } from '../lib/motion';

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'btn-primary bg-primary text-primary-ink hover:bg-primary-hover hover:text-primary-hover-ink',
  secondary: 'border border-surface/70 bg-surface/70 text-ink hover:bg-surface',
  ghost: 'text-soft hover:bg-surface/60 hover:text-ink',
  danger: 'bg-danger/15 text-danger hover:bg-danger/25',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 text-xs gap-1.5',
  md: 'h-10 px-5 text-sm gap-2',
};

type ButtonStatus = 'idle' | 'loading' | 'success' | 'error';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Async state: label -> spinner -> check mark -> label. Show success only after the server confirms. */
  status?: ButtonStatus;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  status = 'idle',
  children,
  disabled,
  onPointerMove,
  ...rest
}: ButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  // Soft light follows the pointer on desktop hover only.
  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    onPointerMove?.(e);
    if (variant !== 'primary' || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${((e.clientX - rect.left) / rect.width) * 100}%`);
    el.style.setProperty('--my', `${((e.clientY - rect.top) / rect.height) * 100}%`);
  };

  const busy = status === 'loading';
  const iconGap = size === 'sm' ? 'gap-1.5' : 'gap-2';
  const showState = status !== 'idle';

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-status={status}
      onPointerMove={handlePointerMove}
      className={cx(
        'relative isolate inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-medium transition-[background-color,color,box-shadow,transform] duration-[var(--motion-fast)] ease-[var(--motion-ease)] active:scale-[0.97] active:shadow-none disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'btn-sheen',
        status === 'error' && 'ring-2 ring-danger/60',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      {...rest}
    >
      <span className={cx('relative z-10 inline-flex items-center justify-center', iconGap)}>
        {/* The label keeps its width in every async state so the button never resizes. */}
        <span className={cx('inline-flex items-center justify-center', iconGap, showState && 'invisible')} aria-hidden={showState || undefined}>
          {children}
        </span>
        {showState ? (
          <span className="absolute inset-0 inline-flex items-center justify-center">
            {status === 'loading' ? <motion.span initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={TRANSITION.fast}><Spinner /></motion.span> : null}
            {status === 'success' ? (
              <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3, ease: SPRING_EASE }}>
                <Check className="h-4 w-4" aria-hidden="true" />
              </motion.span>
            ) : null}
            {status === 'error' ? (
              <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.25, ease: EASE }}>
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </motion.span>
            ) : null}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('card rounded-card p-4 sm:p-5', className)}>{children}</div>;
}

export const inputCls =
  'w-full rounded-xl border border-surface/70 bg-canvas/50 px-3 py-2 text-sm text-ink placeholder:text-soft/60 transition-[border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--motion-ease)] focus:border-soft focus:outline-none focus:ring-2 focus:ring-soft/20 disabled:opacity-60';

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(inputCls, 'h-10', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(inputCls, 'min-h-20 resize-y', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(inputCls, 'h-10 appearance-none pe-8', className)} {...rest}>
      {children}
    </select>
  );
}

export function Field({
  label,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-xs font-medium text-soft">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-soft/80">{hint}</span> : null}
    </label>
  );
}

type BadgeTone = 'neutral' | 'info' | 'good' | 'danger';

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-surface/70 text-soft',
  info: 'bg-steel/30 text-ink',
  good: 'bg-good/15 text-good',
  danger: 'bg-danger/15 text-danger',
};

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', badgeTones[tone])}>
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-4 w-4 animate-spin', className)} aria-hidden="true" />;
}

export function Progress({ value, className }: { value: number; className?: string }) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <div className={cx('h-2 w-full overflow-hidden rounded-full bg-surface/60', className)}>
      <div
        className="h-full rounded-full bg-soft transition-[width] duration-[var(--motion-slow)] ease-[var(--motion-ease)]"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 72,
  stroke = 6,
  className,
  children,
  gradient,
  glow,
  duration = 0.6,
}: {
  value: number;
  size?: number;
  stroke?: number;
  className?: string;
  children?: ReactNode;
  gradient?: boolean;
  glow?: boolean;
  duration?: number;
}) {
  const gradientId = useId();
  const reduce = useReducedMotion();
  const clamped = Math.min(100, Math.max(0, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  const strokeRef = gradient ? `url(#${gradientId})` : 'var(--c-chart-line)';
  return (
    <div className={cx('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 overflow-visible" aria-hidden="true">
        {gradient ? (
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--c-violet)" />
              <stop offset="50%" stopColor="var(--c-blue)" />
              <stop offset="100%" stopColor="var(--c-mint)" />
            </linearGradient>
          </defs>
        ) : null}
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--c-surface)" strokeOpacity={0.7} strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeRef}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          style={glow ? { filter: 'drop-shadow(0 0 5px color-mix(in srgb, var(--c-blue) 70%, transparent))' } : undefined}
          initial={{ strokeDashoffset: reduce ? offset : circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: reduce ? 0 : duration, ease: EASE }}
        />
      </svg>
      {children ? <span className="absolute inset-0 flex items-center justify-center">{children}</span> : null}
    </div>
  );
}

/** Elastic complete circle for tasks: pop + drawn check mark. */
export function TaskCheck({
  done,
  onToggle,
  label,
  busy,
  className,
  color,
}: {
  done: boolean;
  onToggle: () => void;
  label: string;
  busy?: boolean;
  className?: string;
  /** Accent color of the subject; falls back to the theme good/mint color. */
  color?: string;
}) {
  const reduce = useReducedMotion();
  const accent = color ?? 'var(--c-good)';
  return (
    <motion.button
      type="button"
      onClick={onToggle}
      disabled={busy}
      aria-label={label}
      aria-pressed={done}
      whileTap={{ scale: 0.82 }}
      transition={TRANSITION.fast}
      className={cx(
        'relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors duration-[var(--motion-fast)] disabled:opacity-50',
        !done && 'text-soft hover:text-ink',
        className,
      )}
      style={done ? { color: accent } : undefined}
    >
      <motion.span
        className="flex h-5 w-5 items-center justify-center rounded-full"
        style={done ? { backgroundColor: `color-mix(in srgb, ${accent} 22%, transparent)` } : undefined}
        animate={done ? { scale: reduce ? 1 : [1, 1.34, 0.92, 1] } : { scale: 1 }}
        transition={done ? { duration: 0.5, ease: SPRING_EASE, times: [0, 0.35, 0.7, 1] } : TRANSITION.fast}
      >
        <svg viewBox="0 0 20 20" className="h-4.5 w-4.5" aria-hidden="true">
          <circle cx="10" cy="10" r="8.4" fill="none" stroke="currentColor" strokeWidth="1.6" opacity={done ? 0.6 : 1} />
          {done ? (
            <motion.path
              d="M6 10.2l2.7 2.7L14.2 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reduce ? 0 : 0.3, ease: EASE, delay: reduce ? 0 : 0.05 }}
            />
          ) : null}
        </svg>
      </motion.span>
    </motion.button>
  );
}

/** Counts a number up on first mount only; later value changes show at once. */
export function CountUp({
  value,
  format,
  className,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const first = useRef(true);

  useEffect(() => {
    if (!first.current) {
      setShown(value);
      return;
    }
    first.current = false;
    if (reduce || value <= 0) {
      setShown(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 700;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(value * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);

  return <span className={cx('tnum', className)}>{format(shown)}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('skeleton rounded-xl', className)} />;
}

/** Layout-shaped loading placeholder. */
export function LoadingSkeleton({ variant = 'default' }: { variant?: 'default' | 'dashboard' }) {
  const { t } = useI18n();
  return (
    <div role="status">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="mb-6 space-y-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {variant === 'dashboard' ? (
        <>
          <Skeleton className="h-56 rounded-card sm:h-48" />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Skeleton className="h-28 rounded-card" />
            <Skeleton className="h-28 rounded-card" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 rounded-card" />
            ))}
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-60 rounded-card lg:col-span-2" />
            <Skeleton className="h-60 rounded-card" />
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-44 rounded-card" />
            <Skeleton className="h-44 rounded-card lg:col-span-2" />
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 rounded-card" />
            ))}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-64 rounded-card lg:col-span-2" />
            <Skeleton className="h-64 rounded-card" />
          </div>
        </>
      )}
    </div>
  );
}

export interface ChartTooltipItem {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

export function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
  valueFormatter,
}: {
  active?: boolean;
  payload?: ChartTooltipItem[];
  label?: string | number;
  labelFormatter?: (label: string | number | undefined, payload?: ChartTooltipItem[]) => ReactNode;
  valueFormatter?: (value: number | string, name: string | number | undefined, item: ChartTooltipItem) => [ReactNode, ReactNode] | ReactNode;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const title = labelFormatter ? labelFormatter(label, payload) : label;
  return (
    <div className="chart-tooltip glass float rounded-2xl px-3.5 py-2.5 text-xs">
      {title !== undefined && title !== '' ? <p className="mb-1 font-medium text-soft">{title}</p> : null}
      <ul className="space-y-0.5">
        {payload.map((item, index) => {
          const value = item.value ?? 0;
          const name = item.name ?? '';
          const out = valueFormatter ? valueFormatter(value, name, item) : null;
          const pair: [ReactNode, ReactNode] = Array.isArray(out) ? (out as [ReactNode, ReactNode]) : [out ?? value, name];
          return (
            <li key={index} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color ?? 'var(--c-chart-bar)' }} />
              <span className="tnum font-semibold text-ink">{pair[0]}</span>
              <span className="text-soft">{pair[1]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface PillTabOption<T extends string> {
  key: T;
  label: ReactNode;
}

/** Segmented control with one sliding pill behind the active option. */
export function PillTabs<T extends string>({
  value,
  onChange,
  options,
  className,
  ariaLabel,
}: {
  value: T;
  onChange: (next: T) => void;
  options: PillTabOption<T>[];
  className?: string;
  ariaLabel?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const update = () => {
      const el = wrap.querySelector<HTMLElement>('[data-active="true"]');
      if (!el) return;
      setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    Array.from(wrap.children).forEach((child) => ro.observe(child));
    void document.fonts?.ready.then(update);
    return () => ro.disconnect();
  }, [value, options.length]);

  return (
    <div
      ref={wrapRef}
      role="tablist"
      aria-label={ariaLabel}
      className={cx('relative inline-flex max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-surface/60 bg-panel/50 p-1', className)}
    >
      {pill ? (
        <motion.span
          aria-hidden="true"
          className="lens pointer-events-none absolute top-1 bottom-1 rounded-full"
          initial={false}
          animate={{ left: pill.left, width: pill.width }}
          transition={{ left: { duration: 0.36, ease: EASE }, width: { duration: 0.55, ease: EASE } }}
        />
      ) : null}
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          role="tab"
          aria-selected={value === opt.key}
          data-active={value === opt.key}
          onClick={() => onChange(opt.key)}
          className={cx(
            'relative z-10 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-[var(--motion-fast)] focus-visible:outline-offset-4',
            value === opt.key ? 'text-ink' : 'text-soft hover:text-ink',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-ink sm:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-1.5 max-w-2xl text-sm text-soft">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
  icon,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-card border border-dashed border-surface/70 bg-panel/40 px-4 py-8 text-center">
      <span
        className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-surface/50 text-soft"
        aria-hidden="true"
      >
        {icon ?? <Inbox className="h-5 w-5" />}
      </span>
      <p className="text-sm font-medium text-ink">{title}</p>
      {hint ? <p className="mx-auto mt-1 max-w-md text-xs text-soft">{hint}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorBox({ message, onRetry, retryLabel }: { message: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-2.5 text-sm text-danger">
      <span className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        {message}
      </span>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {retryLabel ?? 'Retry'}
        </Button>
      ) : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Capture the trigger during the opening render, before the dialog moves focus.
  if (open && !wasOpenRef.current) {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  wasOpenRef.current = open;

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const getFocusable = (): HTMLElement[] => {
      if (!dialog) return [];
      return Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    };

    const focusTimer = window.setTimeout(() => {
      if (dialog && !dialog.contains(document.activeElement)) {
        (getFocusable()[0] ?? dialog).focus();
      }
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = getFocusable();
      if (focusable.length === 0) {
        e.preventDefault();
        dialog?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !dialog?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      const restore = restoreRef.current;
      if (restore && document.contains(restore)) restore.focus();
    };
  }, [open]);

  return createPortal(
    <AnimatePresence
      onExitComplete={() => {
        const restore = restoreRef.current;
        if (!restore || !document.contains(restore)) return;
        const active = document.activeElement;
        if (!active || active === document.body) restore.focus();
      }}
    >
      {open ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITION.fast}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            className={cx(
              'glass float flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-float focus:outline-none sm:rounded-float',
              wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
            )}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={TRANSITION.normal}
          >
            <div className="flex items-center justify-between border-b border-surface/60 px-4 py-3">
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="rounded-full p-1.5 text-soft transition-colors duration-[var(--motion-fast)] hover:bg-surface/60 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto px-4 py-4">{children}</div>
            {footer ? <div className="flex justify-end gap-2 border-t border-surface/60 px-4 py-3">{footer}</div> : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastData {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
  action?: ToastAction;
}

interface ToastValue {
  toast: (message: string, tone?: 'success' | 'error' | 'info', action?: ToastAction) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ToastData | null>(null);
  const timer = useRef<number | null>(null);

  const toast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success', action?: ToastAction) => {
    if (timer.current) window.clearTimeout(timer.current);
    const id = Date.now();
    setCurrent({ id, message, tone, action });
    timer.current = window.setTimeout(() => setCurrent(null), action ? 6500 : 4000);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {createPortal(
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-[90] flex justify-center px-4 lg:bottom-4">
        <AnimatePresence>
          {current ? (
            <motion.div
              key={current.id}
              role="status"
              className={cx(
                'glass float pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl px-4 py-2.5 text-sm',
                current.tone === 'error'
                  ? 'border-danger/50 text-danger'
                  : current.tone === 'info'
                    ? 'border-surface text-ink'
                    : 'border-good/40 text-ink',
              )}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
              transition={TRANSITION.normal}
            >
              {current.tone === 'error' ? (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              ) : current.tone === 'info' ? (
                <Info className="h-4 w-4 shrink-0 text-soft" />
              ) : (
                <Check className="h-4 w-4 shrink-0 text-good" />
              )}
              <span className="min-w-0">{current.message}</span>
              {current.action ? (
                <button
                  type="button"
                  className="ms-auto shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-soft underline-offset-2 hover:bg-surface/60 hover:text-ink"
                  onClick={() => {
                    if (timer.current) window.clearTimeout(timer.current);
                    current.action?.onClick();
                    setCurrent(null);
                  }}
                >
                  {current.action.label}
                </button>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>,
      document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
