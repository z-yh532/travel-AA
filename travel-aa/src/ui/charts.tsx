import { formatMinor } from '../domain/money';
import type { NetEntry, Transfer } from '../domain/settlement';
import { Avatar, EmptyState, personColor } from './primitives';
import { Icon } from './Icon';

export function NetBars({
  nets,
  names,
  indexOf,
  currency,
  showSettled = true,
}: {
  nets: NetEntry[];
  names: Record<string, string>;
  indexOf: (personId: string) => number;
  currency: string;
  showSettled?: boolean;
}) {
  const rows = showSettled ? nets : nets.filter((net) => net.netMinor !== 0);
  const max = Math.max(1, ...rows.map((net) => Math.abs(net.netMinor)));
  if (rows.length === 0) {
    return <EmptyState icon="scale" title="还没有净额" hint="先记几笔垫付，这里会立刻算出谁欠谁" />;
  }
  return (
    <div className="bars">
      {rows.map((net, i) => {
        const ratio = Math.abs(net.netMinor) / max;
        const width = `${Math.max(ratio * 50, net.netMinor === 0 ? 0 : 2)}%`;
        const positive = net.netMinor >= 0;
        return (
          <div className="bar-row" key={net.personId} style={{ animationDelay: `${i * 60}ms` }}>
            <span className="bar-name">
              <Avatar name={names[net.personId] ?? '?'} index={indexOf(net.personId)} />
              <span className="txt">{names[net.personId] ?? net.personId}</span>
            </span>
            <span
              className="bar-track"
              title={`${names[net.personId] ?? net.personId}：${formatMinor(net.netMinor, currency)}`}
            >
              {net.netMinor !== 0 && (
                <span
                  className={positive ? 'bar-fill pos' : 'bar-fill neg'}
                  style={{ width, animationDelay: `${i * 70}ms` }}
                />
              )}
            </span>
            <span className={`bar-value ${positive ? 'credit' : 'debit'}`}>
              {net.netMinor > 0 ? '+' : ''}
              {formatMinor(net.netMinor, currency)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface RingSlice {
  key: string;
  label: string;
  color: string;
  minor: number;
}

export function CategoryRing({
  slices,
  currency,
  totalMinor,
  centerLabel = '总支出',
}: {
  slices: RingSlice[];
  currency: string;
  totalMinor: number;
  centerLabel?: string;
}) {
  const total = Math.max(1, slices.reduce((sum, slice) => sum + slice.minor, 0));
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="ring-wrap">
      <svg width="148" height="148" viewBox="0 0 148 148" role="img" aria-label="占比环图">
        <circle cx="74" cy="74" r={radius} fill="none" stroke="var(--surface-2)" strokeWidth="20" />
        {slices.map((slice) => {
          const fraction = slice.minor / total;
          const length = fraction * circumference;
          const dash = `${Math.max(length - 2, 0.5)} ${circumference - Math.max(length - 2, 0.5)}`;
          const element = (
            <circle
              key={slice.key}
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke={slice.color}
              strokeWidth="20"
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              transform="rotate(-90 74 74)"
              strokeLinecap="butt"
            >
              <title>{`${slice.label} ${formatMinor(slice.minor, currency)}（${Math.round(fraction * 100)}%）`}</title>
            </circle>
          );
          offset += length;
          return element;
        })}
        <text x="74" y="68" textAnchor="middle" fontSize="11" fill="var(--text-faint)" fontWeight="700">
          {centerLabel}
        </text>
        <text x="74" y="88" textAnchor="middle" fontSize="15" fill="var(--text)" fontWeight="800">
          {formatMinor(totalMinor, currency)}
        </text>
      </svg>
      <div className="ring-legend">
        {slices.map((slice) => (
          <div className="legend-row" key={slice.key}>
            <span className="legend-swatch" style={{ background: slice.color }} />
            <span className="name">{slice.label}</span>
            <span className="val num">{Math.round((slice.minor / total) * 100)}%</span>
            <span className="val num">{formatMinor(slice.minor, currency)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TransferList({
  transfers,
  names,
  indexOf,
  currency,
}: {
  transfers: Transfer[];
  names: Record<string, string>;
  indexOf: (personId: string) => number;
  currency: string;
}) {
  if (transfers.length === 0) {
    return <EmptyState icon="check" title="已经结清" hint="当前净额全为 0，不需要任何转账" />;
  }
  return (
    <div>
      {transfers.map((transfer, index) => (
        <div className="transfer" key={`${transfer.fromId}-${transfer.toId}-${index}`} style={{ animationDelay: `${index * 70}ms` }}>
          <span className="transfer-index num">{index + 1}</span>
          <span className="transfer-path">
            <Avatar name={names[transfer.fromId] ?? '?'} index={indexOf(transfer.fromId)} />
            <span>{names[transfer.fromId] ?? transfer.fromId}</span>
            <span className="transfer-arrow" />
            <Avatar name={names[transfer.toId] ?? '?'} index={indexOf(transfer.toId)} />
            <span>{names[transfer.toId] ?? transfer.toId}</span>
          </span>
          <span className="transfer-amount num">{formatMinor(transfer.amountMinor, currency)}</span>
        </div>
      ))}
    </div>
  );
}

export function PersonLegend({ people }: { people: { id: string; name: string }[] }) {
  return (
    <div className="people-picker">
      {people.map((person, index) => (
        <span className="chip" key={person.id} style={{ cursor: 'default' }}>
          <span className="legend-swatch" style={{ background: personColor(index), borderRadius: 999 }} />
          {person.name}
        </span>
      ))}
    </div>
  );
}

export function FxTag({ from, to, rate }: { from: string; to: string; rate: number }) {
  if (from === to) return null;
  return (
    <span className="badge blue">
      <Icon name="globe" />
      {from}→{to} ×{rate}
    </span>
  );
}
