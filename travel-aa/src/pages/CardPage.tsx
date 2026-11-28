import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatMinor } from '../domain/money';
import { buildSettlementText } from '../domain/settlementCard';
import { useLedger } from '../store/ledger';
import { expensesOfGroup, personNames, settlementFor } from '../store/selectors';
import { pushToast } from '../store/toast';
import { copyText, downloadCanvas, drawSettlementCard } from '../ui/exportCard';
import { Icon } from '../ui/Icon';
import { Avatar, EmptyState, Reveal } from '../ui/primitives';

export default function CardPage() {
  const state = useLedger();
  const [search] = useSearchParams();
  const askedId = search.get('group');
  const initial = state.groups.find((item) => item.id === askedId)?.id ?? state.groups[0]?.id ?? '';
  const [groupId, setGroupId] = useState(initial);
  const group = state.groups.find((item) => item.id === groupId) ?? state.groups[0] ?? null;
  const names = personNames(state.people);
  const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);

  if (!group) {
    return (
      <section className="card">
        <EmptyState
          icon="card"
          title="还没有可生成的结算卡"
          hint="先建群、记账，结算卡会把「转这几笔就全清」直接发到群里"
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

  const result = settlementFor(state, group);
  const text = buildSettlementText({
    groupName: group.name,
    baseCurrency: group.baseCurrency,
    names,
    result,
    format: (minor) => formatMinor(minor, group.baseCurrency),
  });
  const model = {
    title: group.name,
    subtitle: `${expensesOfGroup(state, group.id).length} 笔账单 · ${new Date().toLocaleDateString('zh-CN')}`,
    currency: group.baseCurrency,
    lines: result.nets.map((net) => ({ name: names[net.personId] ?? net.personId, netMinor: net.netMinor })),
    transfers: result.transfers.map((transfer) => ({
      from: names[transfer.fromId] ?? transfer.fromId,
      to: names[transfer.toId] ?? transfer.toId,
      amountMinor: transfer.amountMinor,
    })),
    totalMinor: result.movedMinor,
  };

  async function copy(): Promise<void> {
    const ok = await copyText(text);
    pushToast(ok ? '清单已复制，粘贴到群里即可' : '复制失败，请长按文本手动复制', { tone: ok ? 'success' : 'danger' });
  }

  async function share(): Promise<void> {
    if (navigator.share) {
      try {
        await navigator.share({ title: `${group.name} 结算清单`, text });
        return;
      } catch {
        /* 用户取消分享时回落到复制 */
      }
    }
    await copy();
  }

  function exportPng(): void {
    downloadCanvas(drawSettlementCard(model, state.prefs.theme), `${group.name}-结算卡.png`);
    pushToast('结算卡图片已导出', { tone: 'success' });
  }

  return (
    <>
      {state.groups.length > 1 && (
        <select className="select" value={group.id} onChange={(event) => setGroupId(event.target.value)} aria-label="选择群组">
          {state.groups.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}

      <Reveal>
        <div className="settle-card ticket" style={{ ['--notch-y' as string]: '214px' }}>
          <div className="settle-card-top">
            <div className="hero-label">旅行AA清账 · 结算清单</div>
            <h2 style={{ fontSize: 26, margin: '4px 0 2px', letterSpacing: '-0.02em' }}>{group.name}</h2>
            <p style={{ opacity: 0.82, fontSize: 12.5 }}>{model.subtitle}</p>
          </div>
          <div className="settle-card-body">
            <div className="section-title" style={{ margin: '0 0 6px' }}>净额</div>
            {result.nets.map((net) => (
              <div className="settle-line" key={net.personId}>
                <Avatar name={names[net.personId] ?? '?'} index={indexOf(net.personId)} />
                <span className="who">{names[net.personId] ?? net.personId}</span>
                <b className={`num ${net.netMinor >= 0 ? 'credit' : 'debit'}`}>
                  {net.netMinor > 0 ? '+' : ''}
                  {formatMinor(net.netMinor, group.baseCurrency)}
                </b>
              </div>
            ))}
            <div className="perforation" />
            <div className="section-title" style={{ margin: '0 0 6px' }}>转账方案 · {result.transfers.length} 笔</div>
            {result.transfers.length === 0 ? (
              <p className="credit" style={{ fontWeight: 700 }}>已结清，无需转账</p>
            ) : (
              result.transfers.map((transfer, index) => (
                <div className="settle-line" key={`${transfer.fromId}-${transfer.toId}`}>
                  <span className="transfer-index num">{index + 1}</span>
                  <span className="who">
                    {names[transfer.fromId]} → {names[transfer.toId]}
                  </span>
                  <b className="num">{formatMinor(transfer.amountMinor, group.baseCurrency)}</b>
                </div>
              ))
            )}
            <div className="settle-total">
              <span>共需转出 {formatMinor(result.movedMinor, group.baseCurrency)}</span>
              <span style={{ color: 'var(--amber-deep)' }}>转这 {result.transfers.length} 笔就全清了</span>
            </div>
          </div>
        </div>
      </Reveal>

      <div className="toolbar-line">
        <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => void copy()}>
          <Icon name="copy" />
          复制清单
        </button>
        <button type="button" className="btn btn-amber" style={{ flex: 1 }} onClick={exportPng}>
          <Icon name="download" />
          导出图片
        </button>
        <button type="button" className="btn" onClick={() => void share()} aria-label="分享">
          <Icon name="share" />
        </button>
      </div>
    </>
  );
}
