import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMinor } from '../domain/money';
import {
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  DEFAULT_FILTER,
  type ExpenseFilter,
  type SortKey,
  type TxnKind,
} from '../domain/types';
import {
  deleteExpense,
  moveExpense,
  reorderExpense,
  useLedger,
} from '../store/ledger';
import { filterPaidEntries, groupByDay, paidEntries, sumByCurrency, type PaidEntry } from '../store/selectors';
import { Icon } from '../ui/Icon';
import { CATEGORY_META, EmptyState, Segmented, categoryColor } from '../ui/primitives';

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'date-desc', label: '最新优先' },
  { value: 'date-asc', label: '最早优先' },
  { value: 'amount-desc', label: '金额从高到低' },
  { value: 'amount-asc', label: '金额从低到高' },
  { value: 'manual', label: '手动排序（可拖拽）' },
];

export default function ExpensesPage() {
  const state = useLedger();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<ExpenseFilter>({ ...DEFAULT_FILTER });
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const all = useMemo(() => paidEntries(state), [state]);
  const usedCategories = CATEGORY_ORDER.filter((category) => all.some((entry) => entry.category === category));
  const [listTab, setListTab] = useState<'all' | TxnKind>('all');
  const rows = useMemo(
    () => filterPaidEntries(state, filter).filter((entry) => listTab === 'all' || entry.kind === listTab),
    [state, filter, listTab],
  );
  const sums = useMemo(() => sumByCurrency(rows), [rows]);
  const manual = filter.sort === 'manual';
  const days = useMemo(() => {
    const groups = groupByDay(rows);
    return filter.sort === 'date-asc' ? [...groups].reverse() : groups;
  }, [rows, filter.sort]);
  const patch = (next: Partial<ExpenseFilter>) => setFilter((current) => ({ ...current, ...next }));
  const openEntry = (entry: PaidEntry) =>
    navigate(entry.aa ? `/groups/${entry.aa.groupId}/record/${entry.id}` : `/record/${entry.id}`);

  const activeFilterCount = (filter.category !== 'all' ? 1 : 0) + (filter.query ? 1 : 0);

  function renderRow(entry: PaidEntry) {
    const color = categoryColor(entry.category);
    const income = entry.kind === 'income';
    const draggable = manual && !entry.aa;
    return (
      <div
        className={`txn-row${dragId === entry.id ? ' dragging' : ''}${overId === entry.id ? ' drop-target' : ''}`}
        key={entry.id}
        role="button"
        tabIndex={0}
        draggable={draggable}
        onDragStart={() => setDragId(entry.id)}
        onDragEnd={() => {
          setDragId(null);
          setOverId(null);
        }}
        onDragOver={(event) => {
          if (!draggable || !dragId) return;
          event.preventDefault();
          setOverId(entry.id);
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (dragId) reorderExpense(dragId, entry.id);
          setDragId(null);
          setOverId(null);
        }}
        onClick={() => openEntry(entry)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') openEntry(entry);
        }}
      >
        {draggable && (
          <span className="drag-handle" aria-hidden="true">
            <Icon name="drag" />
          </span>
        )}
        <span className="txn-emoji" style={{ background: `${color}22`, borderColor: `${color}52` }}>
          {CATEGORY_EMOJI[entry.category]}
        </span>
        <span className="txn-main">
          <span className="txn-note">
            <span className="txn-note-txt">{entry.note || CATEGORY_LABELS[entry.category]}</span>
            {entry.aa && <span className="txn-aa-tag">AA 群</span>}
            {entry.currency !== 'CNY' && <span className="badge blue">{entry.currency}</span>}
          </span>
          <span className="txn-cat">
            {entry.aa ? `${entry.aa.groupName} · 我付的` : CATEGORY_LABELS[entry.category]}
          </span>
        </span>
        <span className={`txn-amount num${income ? ' credit' : ''}`}>
          {income ? '+' : '−'}
          {formatMinor(entry.minor, entry.currency)}
        </span>
        {draggable ? (
          <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 18, borderRadius: 6 }}
              aria-label="上移"
              onClick={(event) => {
                event.stopPropagation();
                moveExpense(entry.id, -1);
              }}
            >
              <Icon name="chevronUp" />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 18, borderRadius: 6 }}
              aria-label="下移"
              onClick={(event) => {
                event.stopPropagation();
                moveExpense(entry.id, 1);
              }}
            >
              <Icon name="chevronDown" />
            </button>
          </span>
        ) : entry.aa ? null : (
          <button
            type="button"
            className="icon-btn txn-del"
            aria-label={`删除 ${entry.note || CATEGORY_LABELS[entry.category]}`}
            onClick={(event) => {
              event.stopPropagation();
              deleteExpense(entry.id);
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <section className="card toolbar">
        <Segmented
          value={listTab}
          ariaLabel="账单类型"
          onChange={setListTab}
          options={[
            { value: 'all', label: '全部' },
            { value: 'expense', label: '支出' },
            { value: 'income', label: '收入' },
          ]}
        />
        <div className="toolbar-line">
          <div className="search">
            <Icon name="search" />
            <input
              className="input"
              placeholder="搜备注、分类、金额…"
              value={filter.query}
              onChange={(event) => patch({ query: event.target.value })}
              aria-label="搜索账单"
            />
          </div>
          <select className="select" style={{ width: 168 }} value={filter.sort} onChange={(event) => patch({ sort: event.target.value as SortKey })} aria-label="排序">
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
        </div>

        <div className="chips-scroll">
          <button type="button" className={filter.category === 'all' ? 'chip on' : 'chip'} onClick={() => patch({ category: 'all' })}>
            全部分类
          </button>
          {usedCategories.map((category) => (
            <button
              type="button"
              key={category}
              className={filter.category === category ? 'chip on' : 'chip'}
              onClick={() => patch({ category })}
            >
              <Icon name={CATEGORY_META[category].icon} />
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>

        {activeFilterCount > 0 && (
          <div className="toolbar-line">
            <button type="button" className="chip" onClick={() => setFilter({ ...DEFAULT_FILTER })}>
              <Icon name="refresh" />
              清除筛选 {activeFilterCount}
            </button>
          </div>
        )}
      </section>

      <div className="section-title">
        {rows.length} 笔
        {sums.map((sum, index) => (
          <span key={sum.currency} style={{ marginLeft: 8 }}>
            {index > 0 && ' · '}
            {sum.expenseMinor > 0 && `支出 ${formatMinor(sum.expenseMinor, sum.currency)}`}
            {sum.expenseMinor > 0 && sum.incomeMinor > 0 && ' / '}
            {sum.incomeMinor > 0 && `收入 ${formatMinor(sum.incomeMinor, sum.currency)}`}
          </span>
        ))}
        {manual && <span style={{ letterSpacing: 0, textTransform: 'none' }}>拖动 ⠿ 调整顺序</span>}
      </div>

      <section className="card" style={{ padding: '6px 12px' }}>
        {rows.length === 0 ? (
          <EmptyState
            title="没有匹配的账单"
            hint={activeFilterCount > 0 ? '试试清除筛选条件' : '记下第一笔，开始管理你的收支'}
            action={
              <Link className="btn btn-primary" to="/record">
                <Icon name="plus" />
                记一笔
              </Link>
            }
          />
        ) : manual ? (
          <div className="txn-list">
            {rows.map((entry) => renderRow(entry))}
          </div>
        ) : (
          <div className="txn-list">
            {days.map((day) => (
              <div className="day-group" key={day.dayKey}>
                <div className="day-head">
                  <span>
                    {day.label} · {day.weekday}
                  </span>
                  <span className="num day-subtotal">
                    {sumByCurrency(day.items).map((sum) => (
                      <span key={sum.currency}>
                        {sum.expenseMinor > 0 && <span>−{formatMinor(sum.expenseMinor, sum.currency)}</span>}
                        {sum.incomeMinor > 0 && <span className="credit">+{formatMinor(sum.incomeMinor, sum.currency)}</span>}
                      </span>
                    ))}
                  </span>
                </div>
                {day.items.map((entry) => renderRow(entry))}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
