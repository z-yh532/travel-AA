import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { formatMinor } from '../domain/money';
import { CATEGORY_LABELS } from '../domain/types';
import {
  attachExpensesToGroup,
  deleteExpense,
  deleteGroup,
  removeGroupMember,
  renameGroup,
  useLedger,
} from '../store/ledger';
import { currencyOf, expenseBaseTotal, expensesOfGroup, personNames, tripStats } from '../store/selectors';
import { enableCloud, groupInviteLink, isPlaceholderName, useCloudIdentity, useCloudStatus } from '../store/cloud';
import { pushToast } from '../store/toast';
import { copyText } from '../ui/exportCard';
import { Icon } from '../ui/Icon';
import { Avatar, CATEGORY_META, Check, EmptyState, Reveal, Sheet } from '../ui/primitives';

export default function GroupSessionPage() {
  const { id } = useParams();
  const state = useLedger();
  const navigate = useNavigate();
  const group = state.groups.find((item) => item.id === id) ?? null;
  const names = personNames(state.people);
  const indexOf = (personId: string) => state.people.findIndex((person) => person.id === personId);

  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState(group?.name ?? '');
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachIds, setAttachIds] = useState<string[]>([]);
  const cloud = useCloudStatus(group?.id);
  const identityName = useCloudIdentity().name;
  const myShownName = isPlaceholderName(identityName) ? (names[state.currentPersonId ?? ''] ?? '我') : identityName;
  const groupId = group?.id;
  const cloudActive = cloud.active;
  const autoTried = useRef<string | null>(null);

  // 建群即开云端：老群或之前没连上的群，进页面时自动补开一次，不再需要手动按钮。
  // 演示群不上传；失败后不自动重试（避免房间失效时反复重建），需要时点「重试」。
  useEffect(() => {
    if (!groupId || cloudActive || groupId === 'demo_group') return;
    if (autoTried.current === groupId) return;
    autoTried.current = groupId;
    void enableCloud(groupId);
  }, [groupId, cloudActive]);

  const stats = useMemo(() => (group ? tripStats(state, group) : null), [state, group]);
  const bills = useMemo(() => (group ? expensesOfGroup(state, group.id) : []), [state, group]);

  if (!group || !stats) {
    return (
      <section className="card">
        <EmptyState
          icon="users"
          title="群组不存在或已解散"
          hint="回到群组列表建一个新群，或打开朋友分享的邀请链接"
          action={
            <Link className="btn btn-primary" to="/groups">
              <Icon name="users" />
              回群组列表
            </Link>
          }
        />
      </section>
    );
  }

  const candidates = state.expenses.filter((expense) => expense.groupId !== group.id);

  function commitRename(): void {
    renameGroup(group!.id, renameText);
    setRenaming(false);
  }

  return (
    <>
      <div className="card-head" style={{ margin: '2px 2px 0' }}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('/groups')}>
          <Icon name="chevronUp" className="rot-left" />
          群组
        </button>
        <span className="spacer" />
        <Link className="btn btn-sm" to="/settlement">
          <Icon name="chart" />
          结算控制台
        </Link>
      </div>

      <section className="card form-grid">
        <div className="card-head" style={{ marginBottom: 0 }}>
          {renaming ? (
            <input
              className="input"
              style={{ flex: 1 }}
              value={renameText}
              autoFocus
              onChange={(event) => setRenameText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitRename();
              }}
              aria-label="群组名称"
            />
          ) : (
            <h2 style={{ fontSize: 19 }}>{group.name}</h2>
          )}
          <span className="spacer" />
          <button
            type="button"
            className="icon-btn"
            aria-label="重命名"
            onClick={() => {
              if (renaming) commitRename();
              else {
                setRenameText(group.name);
                setRenaming(true);
              }
            }}
          >
            <Icon name={renaming ? 'check' : 'edit'} />
          </button>
        </div>

        <button
          type="button"
          className="invite-pill"
          onClick={async () => {
            const link = groupInviteLink(group.id);
            const ok = link ? await copyText(link) : false;
            pushToast(ok ? '邀请链接已复制，发给朋友吧' : '云端还在连接，稍后再点一次', { tone: ok ? 'success' : 'danger' });
          }}
          aria-label="复制群组邀请链接"
        >
          <Icon name="link" />
          <span className="invite-pill-code">
            邀请码 <b>{cloud.code ?? '生成中…'}</b>
          </span>
          <span className="invite-pill-copy">
            <Icon name="copy" />
            复制链接
          </span>
        </button>
        <p className="card-sub">把链接或这串邀请码发给朋友，他们打开链接或在「加入朋友的群组」里输入邀请码就能进</p>

        <div className="members-block">
          <span className="field-label">
            <Icon name="users" />
            群成员 · {group.memberIds.length} 人
          </span>
          <div className="members-grid">
            {group.memberIds.map((personId) => {
              const label = names[personId] ?? personId;
              const isMe = personId === state.currentPersonId;
              const shown = isMe ? myShownName : label;
              return (
                <div className="member" key={personId}>
                  {isMe ? (
                    <span className="member-avatar me" title={`${shown}（我）`}>{shown}</span>
                  ) : (
                    <Avatar name={label} index={indexOf(personId)} large />
                  )}
                  <span className="member-name">
                    <span className="member-name-txt">{shown}</span>
                    {isMe && <i className="member-me">我</i>}
                    <button
                      type="button"
                      className="member-remove"
                      aria-label={`移出 ${shown}`}
                      onClick={() => removeGroupMember(group.id, personId)}
                    >
                      <Icon name="close" />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="toolbar-line">
          <Link className="btn btn-primary" style={{ flex: 1 }} to={`/groups/${group.id}/record`}>
            <Icon name="plus" />
            记 AA 账
          </Link>
          <button type="button" className="btn" onClick={() => { setAttachIds([]); setAttachOpen(true); }}>
            <Icon name="receipt" />
            从个人账本导入
          </button>
        </div>
      </section>

      <Reveal>
        <div className="stat-grid">
          <div className="stat">
            <div className="stat-label"><Icon name="wallet" />总垫付</div>
            <div className="stat-value num">{formatMinor(stats.totalMinor, group.baseCurrency)}</div>
            <div className="stat-note">{stats.count} 笔账单</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="users" />人数</div>
            <div className="stat-value num">{group.memberIds.length}</div>
            <div className="stat-note">一起 AA 的成员</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="sparkle" />人均承担</div>
            <div className="stat-value num">
              {formatMinor(Math.round(stats.totalMinor / Math.max(1, group.memberIds.length)), group.baseCurrency)}
            </div>
            <div className="stat-note">按人数均摊</div>
          </div>
          <div className="stat">
            <div className="stat-label"><Icon name="calendar" />最近一笔</div>
            <div className="stat-value num" style={{ fontSize: 18 }}>
              {bills.length === 0
                ? '—'
                : new Date(
                    bills.reduce((latest, item) => Math.max(latest, item.occurredAt), 0),
                  ).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
            </div>
            <div className="stat-note">{bills.length} 笔共享账单</div>
          </div>
        </div>
      </Reveal>

      <Reveal delay={60}>
        <section className="card">
          <div className="card-head">
            <h2>本群账单</h2>
            <span className="card-sub">{bills.length} 笔 · 点一下编辑</span>
          </div>
          {bills.length === 0 ? (
            <EmptyState
              icon="receipt"
              title="还没有共享账单"
              hint="点上方「记 AA 账」记下第一笔垫付，结算时一键算清谁欠谁"
              action={
                <Link className="btn btn-primary" to={`/groups/${group.id}/record`}>
                  <Icon name="plus" />
                  记 AA 账
                </Link>
              }
            />
          ) : (
            <div className="list">
              {bills.map((expense) => {
                const meta = CATEGORY_META[expense.category];
                const base = currencyOf(state, expense);
                return (
                  <div
                    className="row"
                    key={expense.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/groups/${group.id}/record/${expense.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') navigate(`/groups/${group.id}/record/${expense.id}`);
                    }}
                  >
                    <span className="cat-dot" style={{ background: meta.color }}>
                      <Icon name={meta.icon} />
                    </span>
                    <span className="row-main">
                      <span className="row-title">
                        <span className="txt">{expense.note || CATEGORY_LABELS[expense.category]}</span>
                        {expense.proxyForId && <span className="badge violet">代付</span>}
                        {expense.paidCurrency !== base && <span className="badge blue">{expense.paidCurrency}</span>}
                      </span>
                      <span className="row-sub">
                        <Avatar name={names[expense.payerId] ?? '?'} index={indexOf(expense.payerId)} />
                        {names[expense.payerId]} 垫付 · {new Date(expense.occurredAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}
                      </span>
                    </span>
                    <span className="row-amount num">{formatMinor(expenseBaseTotal(expense, base), base)}</span>
                    <button
                      type="button"
                      className="icon-btn txn-del"
                      aria-label={`删除 ${expense.note || CATEGORY_LABELS[expense.category]}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        deleteExpense(expense.id);
                      }}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </Reveal>

      <div className="toolbar-line">
        <Link className="btn btn-primary btn-block" to={`/card?group=${group.id}`}>
          <Icon name="card" />
          生成结算
        </Link>
      </div>

      <section className="card">
        <div className="toolbar-line">
          <span className="card-sub" style={{ flex: 1 }}>解散群组会保留账单，但不再一起结算。</span>
          <button type="button" className="btn btn-sm btn-danger" onClick={() => { deleteGroup(group.id); navigate('/groups'); }}>
            <Icon name="trash" />
            解散群组
          </button>
        </div>
      </section>

      <Sheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        title={`把账单加入「${group.name}」`}
        subtitle="勾选需要一起 AA 的账单，个人账本里的也可以拉进来"
      >
        {candidates.length === 0 ? (
          <EmptyState title="没有其它账单了" hint="所有账单都已在这个群组里" />
        ) : (
          <div className="list">
            {candidates.map((expense) => (
              <div
                className="row"
                key={expense.id}
                style={{ cursor: 'pointer' }}
                onClick={() => setAttachIds((current) => (current.includes(expense.id) ? current.filter((item) => item !== expense.id) : [...current, expense.id]))}
              >
                <Check
                  on={attachIds.includes(expense.id)}
                  onToggle={() => setAttachIds((current) => (current.includes(expense.id) ? current.filter((item) => item !== expense.id) : [...current, expense.id]))}
                />
                <span className="row-main">
                  <span className="row-title">
                    <span className="txt">{expense.note || CATEGORY_LABELS[expense.category]}</span>
                  </span>
                  <span className="row-sub">
                    {names[expense.payerId]} · {expense.groupId ? '已在其它群组' : '个人账本'}
                  </span>
                </span>
                <span className="row-amount num">{formatMinor(expense.amountMinor, expense.paidCurrency)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="sheet-actions">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={attachIds.length === 0}
            onClick={() => {
              attachExpensesToGroup(attachIds, group.id);
              setAttachOpen(false);
            }}
          >
            <Icon name="check" />
            加入 {attachIds.length} 笔
          </button>
        </div>
      </Sheet>
    </>
  );
}