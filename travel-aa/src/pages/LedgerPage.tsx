import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExpenseDetail } from '../components/ExpenseDetail';
import { formatMinor } from '../domain/money';
import { CATEGORY_LABELS, type Expense } from '../domain/types';
import { useLedger } from '../store/ledger';
import { groupInviteLink } from '../store/cloud';
import { copyText } from '../ui/exportCard';
import { pushToast } from '../store/toast';
import {
  currencyOf,
  expenseBaseTotal,
  expensesOfGroup,
  personNames,
  settlementFor,
  tripStats,
} from '../store/selectors';
import { CategoryRing, NetBars } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Avatar, CATEGORY_META, CountUp, EmptyState, Reveal } from '../ui/primitives';

export default function LedgerPage() {
  const state = useLedger();
  const [scope, setScope] = useState<string>(state.groups[0]?.id ?? 'personal');
  const [detail, setDetail] = useState<Expense | null>(null);

  const group = state.groups.find((item) => item.id === scope) ?? null;
  const names = personNames(state.people);
  const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);
  // 个人账本只含自己付的日常账，群里的账按群范围单独看
  const rows = useMemo(
    () =>
      group
        ? expensesOfGroup(state, group.id)
        : state.expenses.filter((item) => item.groupId === null && item.payerId === state.currentPersonId),
    [state, group],
  );
  const currency = group?.baseCurrency ?? 'CNY';
  const stats = useMemo(() => tripStats(group ? state : { ...state, expenses: rows }, group), [state, group, rows]);
  const settlement = group ? settlementFor(state, group) : null;

  const recent = [...rows].sort((a, b) => b.occurredAt - a.occurredAt).slice(0, 6);
  const unsettled = settlement ? settlement.nets.filter((net) => net.netMinor !== 0).length : 0;
  const biggest = rows.reduce((max, item) => Math.max(max, expenseBaseTotal(item, currency)), 0);
  const days = Math.max(1, Math.round((stats.lastDay - stats.firstDay) / 86_400_000) + 1);

  return (
    <>
      <div className="toolbar-line">
        <select className="select" value={scope} onChange={(event) => setScope(event.target.value)} aria-label="选择账本范围">
          {state.groups.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
          <option value="personal">个人账本（未参与 AA）</option>
        </select>
        <Link className="btn btn-sm" to="/groups">
          <Icon name="users" />
          管理
        </Link>
      </div>

      <Reveal>
        <section className="hero">
          <div className="hero-label">{group ? '本次行程总支出' : '个人垫付合计'}</div>
          <div className="hero-value">
            <CountUp value={stats.totalMinor} format={(n) => formatMinor(Math.round(n), currency)} />
          </div>
          <p style={{ opacity: 0.82, fontSize: 13 }}>
            {group ? group.name : '还没有加入任何 AA 群组'} · {stats.count} 笔 · {days} 天
          </p>
          <div className="hero-meta">
            <span className="hero-pill">
              <Icon name="globe" />
              外币 {stats.foreignCount} 笔
            </span>
            <span className="hero-pill">
              <Icon name="hand" />
              代付 {stats.proxyCount} 笔
            </span>
            {group && (
              <button
                type="button"
                className="hero-pill"
                style={{ cursor: 'pointer' }}
                onClick={async () => {
                  const link = groupInviteLink(group.id);
                  const ok = link ? await copyText(link) : false;
                  pushToast(ok ? '邀请链接已复制，发给朋友吧' : '还没开启云端同步，稍后再试', { tone: ok ? 'success' : 'danger' });
                }}
              >
                <Icon name="link" />
                邀请链接
              </button>
            )}
          </div>
        </section>
      </Reveal>

      <Reveal delay={60}>
        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label">
              <Icon name="users" />
              人均承担
            </div>
            <div className="stat-value num">
              {formatMinor(Math.round(stats.totalMinor / Math.max(1, group ? group.memberIds.length : state.people.length)), currency)}
            </div>
            <div className="stat-note">{group ? group.memberIds.length : state.people.length} 人同行</div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="scale" />
              待结清
            </div>
            <div className="stat-value num">{unsettled} 人</div>
            <div className="stat-note">{settlement ? `${settlement.transfers.length} 笔转账可清` : '加入群组后计算'}</div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="receipt" />
              账单数
            </div>
            <div className="stat-value num">{stats.count}</div>
            <div className="stat-note">含小费 / 手续费单独录入</div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="sparkle" />
              最大单笔
            </div>
            <div className="stat-value num">{formatMinor(biggest, currency)}</div>
            <div className="stat-note">已折算为 {currency}</div>
          </div>
        </div>
      </Reveal>

      {group && settlement && (
        <Reveal delay={90}>
          <section className="card">
            <div className="card-head">
              <h2>谁欠谁</h2>
              <span className="spacer" />
              <Link className="btn btn-sm btn-ghost" to="/settlement">
                去结算
                <Icon name="arrowRight" />
              </Link>
            </div>
            <NetBars nets={settlement.nets} names={names} indexOf={indexOf} currency={currency} showSettled={state.prefs.showSettled} />
          </section>
        </Reveal>
      )}

      {stats.perCategory.length > 0 && (
        <Reveal delay={120}>
          <section className="card">
            <div className="card-head">
              <h2>钱花在哪</h2>
              <span className="card-sub">按分类折算 {currency}</span>
            </div>
            <CategoryRing
              slices={stats.perCategory.map((slice) => ({
                key: slice.category,
                label: CATEGORY_LABELS[slice.category],
                color: CATEGORY_META[slice.category].color,
                minor: slice.minor,
              }))}
              currency={currency}
              totalMinor={stats.totalMinor}
            />
          </section>
        </Reveal>
      )}

      <Reveal delay={150}>
        <section className="card">
          <div className="card-head">
            <h2>最近垫付</h2>
            <span className="spacer" />
            <Link className="btn btn-sm btn-ghost" to="/expenses">
              全部 {rows.length} 笔
              <Icon name="arrowRight" />
            </Link>
          </div>
          {recent.length === 0 ? (
            <EmptyState
              title="这里还没有账单"
              hint="点下面的「记一笔」，把机票、民宿、聚餐先记下来"
              action={
                <Link className="btn btn-primary" to="/record">
                  <Icon name="plus" />
                  记一笔
                </Link>
              }
            />
          ) : (
            <div className="list">
              {recent.map((expense) => {
                const meta = CATEGORY_META[expense.category];
                return (
                  <button type="button" className="row" key={expense.id} onClick={() => setDetail(expense)}>
                    <span className="cat-dot" style={{ background: meta.color }}>
                      <Icon name={meta.icon} />
                    </span>
                    <span className="row-main">
                      <span className="row-title">
                        <span className="txt">{expense.note || CATEGORY_LABELS[expense.category]}</span>
                      </span>
                      <span className="row-sub">
                        <Avatar name={names[expense.payerId] ?? '?'} index={indexOf(expense.payerId)} />
                        {names[expense.payerId]} 付 · {new Date(expense.occurredAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                        {expense.proxyForId && <span className="badge violet">代付</span>}
                      </span>
                    </span>
                    <span className="row-amount num">{formatMinor(expenseBaseTotal(expense, currencyOf(state, expense)), currencyOf(state, expense))}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </Reveal>

      <div className="toolbar-line">
        <Link className="btn btn-primary btn-block" to="/record">
          <Icon name="plus" />
          记一笔
        </Link>
        <Link className="btn btn-amber" to="/card">
          <Icon name="card" />
          结算卡
        </Link>
      </div>

      <ExpenseDetail expense={detail} onClose={() => setDetail(null)} />
    </>
  );
}
