import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatMinor } from '../domain/money';
import { buildSettlementText } from '../domain/settlementCard';
import { DEFAULT_PREFS } from '../domain/types';
import { setPrefs, useLedger } from '../store/ledger';
import { expensesOfGroup, personNames, settlementFor, tripStats } from '../store/selectors';
import { pushToast } from '../store/toast';
import { copyText, downloadCanvas, drawSettlementCard } from '../ui/exportCard';
import { CategoryRing, NetBars, TransferList } from '../ui/charts';
import { Icon } from '../ui/Icon';
import { Avatar, EmptyState, Reveal, personColor } from '../ui/primitives';

type NetSort = 'net' | 'name' | 'paid';

export default function SettlementPage() {
  const state = useLedger();
  const [groupId, setGroupId] = useState(state.groups[0]?.id ?? '');
  const [netSort, setNetSort] = useState<NetSort>('net');
  const group = state.groups.find((item) => item.id === groupId) ?? state.groups[0] ?? null;
  const names = personNames(state.people);
  const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);

  const result = useMemo(() => (group ? settlementFor(state, group) : null), [state, group]);
  const stats = useMemo(() => (group ? tripStats(state, group) : null), [state, group]);

  if (!group || !result || !stats) {
    return (
      <section className="card">
        <EmptyState
          icon="users"
          title="先建一个 AA 群组"
          hint="有了群组和账单，这里会实时算出净额与最少转账方案"
          action={
            <Link className="btn btn-primary" to="/groups">
              <Icon name="users" />
              去建群
            </Link>
          }
        />
      </section>
    );
  }

  const sortedNets = [...result.nets].sort((a, b) => {
    if (netSort === 'name') return (names[a.personId] ?? '').localeCompare(names[b.personId] ?? '', 'zh');
    if (netSort === 'paid') return b.paidMinor - a.paidMinor;
    return b.netMinor - a.netMinor;
  });

  const cardModel = {
    title: group.name,
    subtitle: `${expensesOfGroup(state, group.id).length} 笔账单 · ${new Date().toLocaleDateString('zh-CN')}`,
    currency: group.baseCurrency,
    lines: sortedNets.map((net) => ({ name: names[net.personId] ?? net.personId, netMinor: net.netMinor })),
    transfers: result.transfers.map((transfer) => ({
      from: names[transfer.fromId] ?? transfer.fromId,
      to: names[transfer.toId] ?? transfer.toId,
      amountMinor: transfer.amountMinor,
    })),
    totalMinor: result.movedMinor,
  };

  const settlementText = buildSettlementText({
    groupName: group.name,
    baseCurrency: group.baseCurrency,
    names,
    result: { ...result, nets: sortedNets },
    format: (minor) => formatMinor(minor, group.baseCurrency),
  });

  function exportPng(): void {
    const canvas = drawSettlementCard(cardModel, state.prefs.theme);
    downloadCanvas(canvas, `${group.name}-结算卡.png`);
    pushToast('结算卡图片已导出', { tone: 'success' });
  }

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>结算控制台</h2>
        </div>
        <div className="controls">
          <div className="control">
            <span className="control-label">群组</span>
            <select className="select" value={group.id} onChange={(event) => setGroupId(event.target.value)}>
              {state.groups.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div className="control">
            <span className="control-label">净额排序</span>
            <select className="select" value={netSort} onChange={(event) => setNetSort(event.target.value as NetSort)}>
              <option value="net">按净额</option>
              <option value="paid">按垫付额</option>
              <option value="name">按姓名</option>
            </select>
          </div>
          <div className="control">
            <span className="control-label">操作</span>
            <div className="toolbar-line">
              <button type="button" className="btn btn-sm" onClick={() => setPrefs({ ...DEFAULT_PREFS })}>
                <Icon name="refresh" />
                重置
              </button>
              <button type="button" className="btn btn-sm btn-amber" onClick={exportPng}>
                <Icon name="download" />
                导出图片
              </button>
            </div>
          </div>
        </div>
      </section>

      <Reveal>
        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label">
              <Icon name="wallet" />
              总垫付
            </div>
            <div className="stat-value num">{formatMinor(stats.totalMinor, group.baseCurrency)}</div>
            <div className="stat-note">{stats.count} 笔账单</div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="arrowRight" />
              需转出
            </div>
            <div className="stat-value num">{formatMinor(result.movedMinor, group.baseCurrency)}</div>
            <div className="stat-note">简化后实际流动金额</div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="sparkle" />
              转账笔数
            </div>
            <div className="stat-value num">{result.transfers.length}</div>
            <div className="stat-note">
              {state.prefs.algorithm === 'exact' ? `精确最优 · ${result.groups} 个零和子集` : '贪心配对 · ≤ 人数−1'}
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">
              <Icon name="scale" />
              净额校验
            </div>
            <div className="stat-value num">{formatMinor(result.nets.reduce((sum, net) => sum + net.netMinor, 0), group.baseCurrency)}</div>
            <div className="stat-note">所有人合计恒为 0</div>
          </div>
        </div>
      </Reveal>

      <Reveal delay={60}>
        <section className="card">
          <div className="card-head">
            <h2>{state.prefs.chartMode === 'bar' ? '净额 · 谁欠谁' : '垫付占比'}</h2>
            <span className="card-sub">{group.baseCurrency}</span>
          </div>
          {state.prefs.chartMode === 'bar' ? (
            <NetBars nets={sortedNets} names={names} indexOf={indexOf} currency={group.baseCurrency} showSettled={state.prefs.showSettled} />
          ) : (
            <CategoryRing
              centerLabel="总垫付"
              slices={sortedNets.map((net) => ({
                key: net.personId,
                label: names[net.personId] ?? net.personId,
                color: personColor(indexOf(net.personId)),
                minor: net.paidMinor,
              }))}
              currency={group.baseCurrency}
              totalMinor={stats.totalMinor}
            />
          )}
        </section>
      </Reveal>

      <Reveal delay={90}>
        <section className="card">
          <div className="card-head">
            <h2>转账方案</h2>
            <span className="spacer" />
            <button
              type="button"
              className="btn btn-sm"
              onClick={async () => {
                const ok = await copyText(settlementText);
                pushToast(ok ? '结算清单已复制，直接发群里' : '复制失败', { tone: ok ? 'success' : 'danger' });
              }}
            >
              <Icon name="copy" />
              复制清单
            </button>
          </div>
          <TransferList transfers={result.transfers} names={names} indexOf={indexOf} currency={group.baseCurrency} />
          <p className="card-sub" style={{ marginTop: 8 }}>
            {state.prefs.algorithm === 'exact'
              ? '先把人群拆成互不相欠的小组（零和子集），组内再首尾相接，笔数全局最少。'
              : '最大债权人与最大债务人逐笔配对，速度快，笔数不超过人数 − 1。'}
          </p>
        </section>
      </Reveal>

      <Reveal delay={120}>
        <section className="card">
          <div className="card-head">
            <h2>每人明细</h2>
            <span className="card-sub">垫付 − 应承担 = 净额</span>
          </div>
          <div className="list">
            {sortedNets.map((net) => (
              <div className="row" key={net.personId} style={{ cursor: 'default' }}>
                <Avatar name={names[net.personId] ?? '?'} index={indexOf(net.personId)} large />
                <span className="row-main">
                  <span className="row-title">{names[net.personId] ?? net.personId}</span>
                  <span className="row-sub num">
                    垫付 {formatMinor(net.paidMinor, group.baseCurrency)} · 应承担 {formatMinor(net.owedMinor, group.baseCurrency)}
                  </span>
                </span>
                <span className={`row-amount num ${net.netMinor >= 0 ? 'credit' : 'debit'}`}>
                  {net.netMinor > 0 ? '+' : ''}
                  {formatMinor(net.netMinor, group.baseCurrency)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      <div className="toolbar-line">
        <Link className="btn btn-primary btn-block" to="/card">
          <Icon name="card" />
          生成一键结算卡
        </Link>
      </div>
    </>
  );
}
