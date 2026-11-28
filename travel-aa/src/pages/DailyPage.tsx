import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMinor, parseAmount } from '../domain/money';
import {
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  DAILY_CATEGORIES,
  INCOME_CATEGORIES,
  type ExpenseCategory,
  type TxnKind,
} from '../domain/types';
import { addExpense, addPerson, deleteExpense, loadDemo, resetLedger, setBudget, useLedger } from '../store/ledger';
import {
  budgetOf,
  currentMonthKey,
  groupByDay,
  monthKeyOf,
  monthLabel,
  monthStats,
  personalEntriesOfMonth,
  shiftMonthKey,
  sumByCurrency,
} from '../store/selectors';
import { pushToast } from '../store/toast';
import { CategoryRing } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { CountUp, EmptyState, Reveal, Segmented, Sheet, categoryColor } from '../ui/primitives';

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const CNY = (minor: number) => formatMinor(minor, 'CNY');

export default function DailyPage() {
  const state = useLedger();
  const navigate = useNavigate();
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const [kind, setKind] = useState<TxnKind>('expense');
  const [amountText, setAmountText] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [dateText, setDateText] = useState(todayISO());
  const [note, setNote] = useState('');
  const [listTab, setListTab] = useState<'all' | TxnKind>('all');
  const [detailCategory, setDetailCategory] = useState<ExpenseCategory | null>(null);
  const [budgetText, setBudgetText] = useState('');

  const stats = useMemo(() => monthStats(state, monthKey), [state, monthKey]);
  const rows = useMemo(() => personalEntriesOfMonth(state, monthKey), [state, monthKey]);

  useEffect(() => {
    const budget = budgetOf(state, monthKey);
    setBudgetText(budget > 0 ? String(budget / 100) : '');
  }, [monthKey, state.budgets]);

  const categories = kind === 'expense' ? DAILY_CATEGORIES : INCOME_CATEGORIES;
  const filtered = rows.filter((row) => listTab === 'all' || row.kind === listTab);
  const dayGroups = useMemo(() => groupByDay(filtered), [filtered]);
  const visibleGroups = useMemo(() => {
    const top = dayGroups.flatMap((group) => group.items).slice(0, 5);
    return groupByDay(top);
  }, [dayGroups]);
  const slices = stats.perCategory.map((slice) => ({
    key: slice.category,
    label: `${CATEGORY_EMOJI[slice.category]} ${CATEGORY_LABELS[slice.category]}`,
    color: categoryColor(slice.category),
    minor: slice.minor,
  }));
  const detailRows = detailCategory
    ? rows.filter((row) => row.kind === 'expense' && row.category === detailCategory)
    : [];
  const isCurrentMonth = monthKey === currentMonthKey();

  function switchKind(next: TxnKind): void {
    setKind(next);
    setCategory(next === 'expense' ? DAILY_CATEGORIES[0] : INCOME_CATEGORIES[0]);
  }

  function save(): void {
    const amountMinor = parseAmount(amountText, 'CNY');
    if (!amountMinor || amountMinor <= 0) {
      pushToast('先填一个大于 0 的金额', { tone: 'danger' });
      return;
    }
    let payer = state.currentPersonId;
    if (!payer) payer = addPerson('我').id;
    const occurredAt = new Date(`${dateText}T12:00:00`).getTime();
    addExpense({
      kind,
      groupId: null,
      payerId: payer,
      amountMinor,
      paidCurrency: 'CNY',
      fxRate: 1,
      tipMinor: 0,
      feeMinor: 0,
      participantIds: [payer],
      proxyForId: null,
      category,
      note: note.trim(),
      occurredAt,
    });
    setAmountText('');
    setNote('');
    setMonthKey(monthKeyOf(occurredAt));
  }

  function onBudgetChange(value: string): void {
    setBudgetText(value);
    setBudget(monthKey, parseAmount(value, 'CNY') ?? 0);
  }

  const usedPercent = Math.round(stats.usedRatio * 100);

  return (
    <>
      <div className="month-nav">
        <button type="button" className="icon-btn" aria-label="上个月" onClick={() => setMonthKey(shiftMonthKey(monthKey, -1))}>
          <Icon name="chevronUp" className="rot-left" />
        </button>
        <span className="month-label">{monthLabel(monthKey)}</span>
        <button type="button" className="icon-btn" aria-label="下个月" onClick={() => setMonthKey(shiftMonthKey(monthKey, 1))}>
          <Icon name="chevronDown" className="rot-right" />
        </button>
        {!isCurrentMonth && (
          <button type="button" className="btn btn-sm" onClick={() => setMonthKey(currentMonthKey())}>
            回到本月
          </button>
        )}
      </div>

      <section className="card budget-card">
        <div className="card-head">
          <h2>本月预算</h2>
          <span className="card-sub">{isCurrentMonth ? '这个月' : monthLabel(monthKey)}</span>
        </div>
        {stats.budgetMinor > 0 ? (
          <>
            <div className="budget-remaining">
              <span className="budget-remaining-label">剩余可用</span>
              <CountUp value={stats.remainingMinor} format={CNY} />
            </div>
            <div className="budget-meter" role="img" aria-label={`已用 ${usedPercent}%`}>
              <span className="budget-meter-fill" style={{ width: `${Math.min(100, usedPercent)}%` }} data-over={stats.remainingMinor < 0} />
            </div>
            <p className="card-sub">
              预算 {CNY(stats.budgetMinor)} · 已用 {usedPercent}%
              {stats.remainingMinor < 0 && <span className="debit"> · 已超支 {CNY(-stats.remainingMinor)}</span>}
            </p>
            {isCurrentMonth && stats.daysRemaining > 0 && stats.remainingMinor > 0 && (
              <p className="budget-tip">还剩 {stats.daysRemaining} 天，平均每天可以花 {CNY(stats.dailyAllowanceMinor)}。</p>
            )}
          </>
        ) : (
          <p className="card-sub">还没设置预算，先填个数字试试。</p>
        )}
        <label className="field budget-field">
          <span className="field-label">每月预算（元）</span>
          <input
            className="input num"
            type="number"
            min="0"
            step="1"
            placeholder="例如 1500"
            value={budgetText}
            onChange={(event) => onBudgetChange(event.target.value)}
            aria-label="每月预算"
          />
        </label>
      </section>

      <Reveal>
        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label"><Icon name="wallet" />本月支出</div>
            <div className="stat-value num">{CNY(stats.expenseMinor)}</div>
            <div className="stat-note">{stats.expenseCount} 笔{stats.aaCount > 0 ? ` · 含 AA ${stats.aaCount} 笔` : ''}</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="sparkle" />本月收入</div>
            <div className="stat-value num credit">{CNY(stats.incomeMinor)}</div>
            <div className="stat-note">{stats.incomeCount} 笔</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="chart" />已用比例</div>
            <div className="stat-value num">{stats.budgetMinor > 0 ? `${usedPercent}%` : '—'}</div>
            <div className="stat-note">{stats.budgetMinor > 0 ? '占预算' : '未设预算'}</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="calendar" />日均支出</div>
            <div className="stat-value num">{CNY(stats.dailyAvgMinor)}</div>
            <div className="stat-note">{stats.daysElapsed > 0 ? `已过 ${stats.daysElapsed} 天` : '本月未开始'}</div>
          </div>
        </div>
      </Reveal>

      {stats.foreignAA.length > 0 && (
        <p className="card-sub personal-foreign-note">
          <Icon name="globe" />
          另有外币 AA 账未折入人民币：
          {stats.foreignAA.map((sum) => `${formatMinor(sum.expenseMinor, sum.currency)}（${sum.currency}）`).join('、')}
          ，按群组本币列在下方账单里。
        </p>
      )}

      <section className="card form-grid">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>记一笔</h2>
        </div>
        <Segmented
          value={kind}
          ariaLabel="收支类型"
          onChange={switchKind}
          options={[
            { value: 'expense', label: '支出' },
            { value: 'income', label: '收入' },
          ]}
        />
        <label className="field">
          <span className="field-label">金额</span>
          <input
            className="input num"
            type="number"
            min="0"
            step="0.01"
            placeholder="0.00"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            aria-label="金额"
          />
        </label>
        <div className="field">
          <span className="field-label">分类</span>
          <div className="cat-grid">
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                className={item === category ? 'cat-btn on' : 'cat-btn'}
                style={{ '--c': categoryColor(item) } as CSSProperties}
                onClick={() => setCategory(item)}
                aria-pressed={item === category}
              >
                <span className="cat-emoji">{CATEGORY_EMOJI[item]}</span>
                {CATEGORY_LABELS[item]}
              </button>
            ))}
          </div>
        </div>
        <div className="form-row">
          <label className="field">
            <span className="field-label">日期</span>
            <input className="input" type="date" value={dateText} onChange={(event) => setDateText(event.target.value)} aria-label="日期" />
          </label>
          <label className="field">
            <span className="field-label">备注（选填）</span>
            <input className="input" placeholder="食堂二楼午饭" value={note} onChange={(event) => setNote(event.target.value)} aria-label="备注" />
          </label>
        </div>
        <button type="button" className="btn btn-primary btn-block" onClick={save}>
          <Icon name="plus" />
          保存这笔
        </button>
      </section>

      <Reveal delay={60}>
        <section className="card">
          <div className="card-head">
            <h2>消费占比</h2>
            <span className="card-sub">{monthLabel(monthKey)} · 点一下看明细</span>
          </div>
          {slices.length === 0 ? (
            <EmptyState title="这个月还没有支出" hint="用上方「记一笔」开始记账，几秒钟就记完" />
          ) : (
            <div className="ring-clickable">
              <CategoryRing slices={slices} currency="CNY" totalMinor={stats.expenseMinor} centerLabel="本月支出" />
              <div className="ring-detail-hint">
                {slices.map((slice) => (
                  <button type="button" key={slice.key} className="legend-detail-btn" onClick={() => setDetailCategory(slice.key as ExpenseCategory)}>
                    查看「{CATEGORY_LABELS[slice.key as ExpenseCategory]}」明细
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </Reveal>

      <Reveal delay={90}>
        <section className="card">
          <div className="card-head">
            <h2>历史账单</h2>
            <span className="card-sub">{filtered.length > 5 ? `最近 5 笔 · 共 ${filtered.length} 笔` : `${filtered.length} 笔记录`}</span>
          </div>
          <Segmented
            value={listTab}
            ariaLabel="账单筛选"
            onChange={setListTab}
            options={[
              { value: 'all', label: '全部' },
              { value: 'expense', label: '支出' },
              { value: 'income', label: '收入' },
            ]}
          />
          {visibleGroups.length === 0 ? (
            <EmptyState title="这个月还没有账单" hint="用上方「记一笔」开始记账" />
          ) : (
            <div className="txn-list">
              {visibleGroups.map((group) => (
                <div className="day-group" key={group.dayKey}>
                  <div className="day-head">
                    <span>{group.label} · {group.weekday}</span>
                    <span className="num day-subtotal">
                      {sumByCurrency(group.items).map((sum) => (
                        <span key={sum.currency}>
                          {sum.expenseMinor > 0 && <span>−{formatMinor(sum.expenseMinor, sum.currency)}</span>}
                          {sum.incomeMinor > 0 && <span className="credit">+{formatMinor(sum.incomeMinor, sum.currency)}</span>}
                        </span>
                      ))}
                    </span>
                  </div>
                  {group.items.map((item) => {
                    const income = item.kind === 'income';
                    const target = item.aa ? `/groups/${item.aa.groupId}/record/${item.id}` : `/record/${item.id}`;
                    return (
                      <div className="txn-row" key={item.id} role="button" tabIndex={0} onClick={() => navigate(target)} onKeyDown={(event) => { if (event.key === 'Enter') navigate(target); }}>
                        <span className="txn-emoji" style={{ background: `${categoryColor(item.category)}22`, borderColor: `${categoryColor(item.category)}52` }}>{CATEGORY_EMOJI[item.category]}</span>
                        <span className="txn-main">
                          <span className="txn-note">
                            <span className="txn-note-txt">{item.note || CATEGORY_LABELS[item.category]}</span>
                            {item.aa && <span className="txn-aa-tag">AA 群</span>}
                          </span>
                          <span className="txn-cat">{item.aa ? `${item.aa.groupName} · 我付的` : CATEGORY_LABELS[item.category]}</span>
                        </span>
                        <span className={`txn-amount num ${income ? 'credit' : ''}`}>{income ? '+' : '−'}{formatMinor(item.minor, item.currency)}</span>
                        {!item.aa && (
                          <button
                            type="button"
                            className="icon-btn txn-del"
                            aria-label={`删除 ${item.note || CATEGORY_LABELS[item.category]}`}
                            onClick={(event) => { event.stopPropagation(); deleteExpense(item.id); }}
                          >
                            <Icon name="close" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {filtered.length > 5 && (
            <Link className="txn-more" to="/expenses">
              <Icon name="receipt" />
              查看全部 {filtered.length} 笔账单
              <Icon name="arrowRight" />
            </Link>
          )}
        </section>
      </Reveal>

      <section className="card">
        <div className="toolbar-line">
          <button type="button" className="btn btn-sm" onClick={loadDemo}>
            <Icon name="sparkle" />
            载入示例数据
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={resetLedger}>
            <Icon name="trash" />
            清空全部数据
          </button>
        </div>
        <p className="card-sub" style={{ marginTop: 10 }}>
          个人账只记自己付出去的账；加入 AA 群后，群里你付的账单按你实际支付的整单金额计入，别人付的账不会混进来。日常记录只存这台设备的浏览器（localStorage），不会上传；只有 AA 群账单在开启云端同步后才会同步给同群的朋友。
        </p>
      </section>

      <Sheet
        open={detailCategory !== null}
        onClose={() => setDetailCategory(null)}
        title={detailCategory ? `${CATEGORY_EMOJI[detailCategory]} ${CATEGORY_LABELS[detailCategory]}明细` : ''}
        subtitle={`${monthLabel(monthKey)} · ${detailRows.length} 笔 · ${sumByCurrency(detailRows)
          .map((sum) => formatMinor(sum.expenseMinor, sum.currency))
          .join(' + ')}`}
      >
        {detailRows.length === 0 ? (
          <EmptyState title="没有记录" />
        ) : (
          <div className="list">
            {detailRows.map((item) => (
              <div
                className="row"
                key={item.id}
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  setDetailCategory(null);
                  navigate(item.aa ? `/groups/${item.aa.groupId}/record/${item.id}` : `/record/${item.id}`);
                }}
              >
                <span className="txn-emoji" style={{ background: `${categoryColor(item.category)}22`, borderColor: `${categoryColor(item.category)}52` }}>{CATEGORY_EMOJI[item.category]}</span>
                <span className="row-main">
                  <span className="row-title">
                    <span className="txt">{item.note || CATEGORY_LABELS[item.category]}</span>
                    {item.aa && <span className="txn-aa-tag">AA 群</span>}
                  </span>
                  <span className="row-sub">
                    {new Date(item.occurredAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                    {item.aa ? ` · ${item.aa.groupName} · 我付的` : ''}
                  </span>
                </span>
                <span className="row-amount num">−{formatMinor(item.minor, item.currency)}</span>
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </>
  );
}