import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatMinor } from '../domain/money';
import {
  addPerson,
  createTripGroup,
  deleteGroup,
  loadTravelDemo,
  resetLedger,
  useLedger,
} from '../store/ledger';
import { expensesOfGroup, personNames, settlementFor, tripStats } from '../store/selectors';
import { enableCloud, joinCloud, myDisplayName, useCloudIdentity } from '../store/cloud';
import { Icon } from '../ui/Icon';
import { Avatar, EmptyState, Sheet } from '../ui/primitives';

export default function GroupsPage() {
  const state = useLedger();
  const navigate = useNavigate();
  const names = personNames(state.people);
  const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);

  const [name, setName] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const identity = useCloudIdentity();
  const finalName = name.trim() || '新的 AA 群组';

  // 打开确认面板时把光标放进群名输入框，方便直接确认或改名
  useEffect(() => {
    if (!confirmOpen) return;
    const timer = window.setTimeout(() => nameInputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [confirmOpen]);

  function createGroup(): void {
    // 建群时只放自己，同行朋友凭云端邀请链接加入
    let me = state.currentPersonId;
    if (!me) me = addPerson(myDisplayName()).id;
    const group = createTripGroup(finalName, [me], 'CNY');
    setName('');
    setConfirmOpen(false);
    navigate(`/groups/${group.id}`);
    // 建群即开云端并生成邀请链接；失败只提示，不影响本地记账
    void enableCloud(group.id);
  }

  async function joinByCode(): Promise<void> {
    const code = joinCode.trim().toUpperCase();
    if (!code || joining) return;
    setJoining(true);
    const groupId = await joinCloud(code, identity.name);
    setJoining(false);
    if (groupId) {
      setJoinCode('');
      navigate(`/groups/${groupId}`);
    }
  }

  return (
    <>
      <section className="card form-grid">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>建一个 AA 群组</h2>
          <span className="card-sub">建好自动开云端同步，直接进去记共享账</span>
        </div>
        <div className="field">
          <span className="field-label">群组名称</span>
          <input
            className="input"
            placeholder="关西 5 日 / 周五聚餐"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') setConfirmOpen(true);
            }}
          />
        </div>
        <button type="button" className="btn btn-primary btn-block" onClick={() => setConfirmOpen(true)}>
          <Icon name="sparkle" />
          建群并生成邀请链接
        </button>
      </section>

      <section className="card form-grid">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>加入朋友的群组</h2>
          <span className="card-sub">让群主把邀请链接或 8 位邀请码发你</span>
        </div>
        <div className="field">
          <span className="field-label">邀请码</span>
          <input
            className="input"
            placeholder="例如 8UHHMHWN"
            value={joinCode}
            maxLength={8}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            style={{ letterSpacing: '0.12em', textTransform: 'uppercase' }}
            onChange={(event) => setJoinCode(event.target.value.toUpperCase().replace(/\s+/g, ''))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void joinByCode();
            }}
            aria-label="邀请码"
          />
        </div>
        <button type="button" className="btn btn-block" disabled={joining || !joinCode.trim()} onClick={() => void joinByCode()}>
          <Icon name="users" />
          {joining ? '加入中…' : '用邀请码加入'}
        </button>
      </section>

      <Sheet
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="确认群组名称"
        subtitle="建好后这个名称会显示给一起 AA 的朋友"
        centered
      >
        <label className="field">
          <span className="field-label">群组名称</span>
          <input
            ref={nameInputRef}
            className="input"
            placeholder="关西 5 日 / 周五聚餐"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') createGroup();
            }}
            aria-label="群组名称"
          />
        </label>
        <p className="card-sub" style={{ marginTop: 10 }}>
          将以「{finalName}」建群，并自动开启云端同步、生成邀请链接。
        </p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={createGroup}>
            <Icon name="check" />
            确认建群
          </button>
        </div>
      </Sheet>

      {state.groups.length === 0 ? (
        <section className="card">
          <EmptyState icon="users" title="还没有群组" hint="建群或加入后，进去就能记共享账、实时算谁欠谁" />
        </section>
      ) : (
        state.groups.map((group) => {
          const stats = tripStats(state, group);
          const settlement = settlementFor(state, group);
          const groupExpenses = expensesOfGroup(state, group.id);
          return (
            <section className="card" key={group.id}>
              <div className="card-head">
                <h2>{group.name}</h2>
                <span className="spacer" />
              </div>
              <div className="people-picker" style={{ marginBottom: 10 }}>
                {group.memberIds.map((personId) => (
                  <span className="chip" key={personId} style={{ cursor: 'default' }}>
                    <Avatar name={names[personId] ?? '?'} index={indexOf(personId)} />
                    {names[personId] ?? personId}
                  </span>
                ))}
              </div>
              <p className="card-sub" style={{ marginBottom: 10 }}>
                {groupExpenses.length} 笔 · {formatMinor(stats.totalMinor, group.baseCurrency)} · {settlement.transfers.length} 笔可清
              </p>
              <div className="toolbar-line">
                <Link className="btn btn-primary" style={{ flex: 1 }} to={`/groups/${group.id}`}>
                  <Icon name="arrowRight" />
                  进入会话
                </Link>
                <button type="button" className="btn btn-sm btn-danger" onClick={() => deleteGroup(group.id)}>
                  <Icon name="trash" />
                  解散
                </button>
              </div>
            </section>
          );
        })
      )}

      <section className="card">
        <div className="card-head">
          <h2>数据</h2>
          <span className="card-sub">全部保存在本机浏览器，操作可撤销</span>
        </div>
        <div className="toolbar-line">
          <button type="button" className="btn btn-sm" onClick={loadTravelDemo}>
            <Icon name="sparkle" />
            载入示例行程
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={resetLedger}>
            <Icon name="trash" />
            清空全部数据
          </button>
        </div>
      </section>
    </>
  );
}