import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import { CATEGORY_EMOJI, type ExpenseCategory } from '../domain/types';

export const PERSON_COLORS = ['#5f8f76', '#7ba7d7', '#9187c8', '#e88ba0', '#f0a55c', '#4fb6a8', '#b8863b', '#b0a79a'];

export const CATEGORY_META: Record<ExpenseCategory, { color: string; icon: IconName; emoji: string }> = {
  food: { color: '#f0a55c', icon: 'food', emoji: CATEGORY_EMOJI.food },
  transport: { color: '#7ba7d7', icon: 'bus', emoji: CATEGORY_EMOJI.transport },
  study: { color: '#9187c8', icon: 'bookmark', emoji: CATEGORY_EMOJI.study },
  shopping: { color: '#e88ba0', icon: 'card', emoji: CATEGORY_EMOJI.shopping },
  fun: { color: '#4fb6a8', icon: 'sparkle', emoji: CATEGORY_EMOJI.fun },
  other: { color: '#b0a79a', icon: 'dots', emoji: CATEGORY_EMOJI.other },
  flight: { color: '#7ba7d7', icon: 'plane', emoji: CATEGORY_EMOJI.flight },
  stay: { color: '#9187c8', icon: 'home', emoji: CATEGORY_EMOJI.stay },
  meal: { color: '#f0a55c', icon: 'food', emoji: CATEGORY_EMOJI.meal },
  ticket: { color: '#b8863b', icon: 'ticket', emoji: CATEGORY_EMOJI.ticket },
  living: { color: '#5f8f76', icon: 'wallet', emoji: CATEGORY_EMOJI.living },
  salary: { color: '#6fa86b', icon: 'wallet', emoji: CATEGORY_EMOJI.salary },
  parttime: { color: '#7c9bd4', icon: 'hand', emoji: CATEGORY_EMOJI.parttime },
  redpacket: { color: '#e4796b', icon: 'sparkle', emoji: CATEGORY_EMOJI.redpacket },
  other_income: { color: '#b7a98e', icon: 'dots', emoji: CATEGORY_EMOJI.other_income },
};

export function categoryColor(category: ExpenseCategory): string {
  return CATEGORY_META[category].color;
}

export function personColor(index: number): string {
  return PERSON_COLORS[((index % PERSON_COLORS.length) + PERSON_COLORS.length) % PERSON_COLORS.length];
}

export function Avatar({ name, index, large }: { name: string; index: number; large?: boolean }) {
  const label = name.trim().slice(0, 1).toUpperCase() || '?';
  return (
    <span className={large ? 'avatar lg' : 'avatar'} style={{ background: personColor(index) }} title={name}>
      {label}
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? 'on' : undefined}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch-track" />
      {label}
    </label>
  );
}

export function Check({ on, onToggle, label }: { on: boolean; onToggle: () => void; label?: string }) {
  return (
    <button
      type="button"
      className={on ? 'check on' : 'check'}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      aria-pressed={on}
      aria-label={label ?? '选择'}
    >
      <Icon name="check" />
    </button>
  );
}

export function EmptyState({ icon = 'receipt', title, hint, action }: { icon?: IconName; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <b>{title}</b>
      {hint && <span>{hint}</span>}
      {action}
    </div>
  );
}

export function CountUp({ value, format, duration = 620 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [display, setDisplay] = useState(value);
  // 记录当前正在展示的值：动画被打断时从它续算，而不是跳回上一次完成的旧值
  const displayRef = useRef(value);
  const rafRef = useRef(0);

  useEffect(() => {
    const from = displayRef.current;
    const to = value;
    if (from === to) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      displayRef.current = to;
      setDisplay(to);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      if (t >= 1) {
        // 必须精确落在目标值：否则被打断后停在中间帧，顶部数字会和下方的百分比/金额对不上
        displayRef.current = to;
        setDisplay(to);
        return;
      }
      const eased = 1 - (1 - t) ** 3;
      const current = from + (to - from) * eased;
      displayRef.current = current;
      setDisplay(current);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value, duration]);

  return <span className="num">{format(display)}</span>;
}

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            node.classList.add('in');
            observer.disconnect();
          }
        }
      },
      { threshold: 0.08 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${className ?? ''}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  centered,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  centered?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <div className={centered ? 'sheet centered' : 'sheet'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panelRef}>
        {!centered && <div className="sheet-grip" />}
        <div className="sheet-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>{title}</h2>
            {subtitle && <p className="card-sub">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}
