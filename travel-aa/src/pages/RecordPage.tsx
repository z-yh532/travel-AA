import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { breakdown } from '../domain/expense';
import { currencyInfo, formatMinor, parseAmount } from '../domain/money';
import {
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
  DAILY_CATEGORIES,
  INCOME_CATEGORIES,
  kindOf,
  type Expense,
  type ExpenseCategory,
  type SplitMode,
  type TxnKind,
} from '../domain/types';
import { addExpense, addPerson, deleteExpense, updateExpense, useLedger } from '../store/ledger';
import { personNames } from '../store/selectors';
import { Icon } from '../ui/Icon';
import { Avatar, Segmented, Switch } from '../ui/primitives';

function dateToText(ts: number): string {
  const date = new Date(ts);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export default function RecordPage() {
  const { id } = useParams();
  const state = useLedger();
  const existing = state.expenses.find((item) => item.id === id) ?? null;
  if (existing && existing.groupId) return <AARecordForm existing={existing} presetGroupId={existing.groupId} />;
  return <DailyRecordForm existing={existing} />;
}

export function AARecordPage() {
  const { id, expenseId } = useParams();
  const state = useLedger();
  const existing = state.expenses.find((item) => item.id === expenseId) ?? null;
  return <AARecordForm existing={existing} presetGroupId={id ?? ''} />;
}

function DailyRecordForm({ existing }: { existing: Expense | null }) {
  const state = useLedger();
  const navigate = useNavigate();
  const [kind, setKind] = useState<TxnKind>(existing ? kindOf(existing) : 'expense');
  const [amountText, setAmountText] = useState(existing ? String(existing.amountMinor / 100) : '');
  const [category, setCategory] = useState<ExpenseCategory>(existing?.category ?? 'food');
  const [dateText, setDateText] = useState(dateToText(existing?.occurredAt ?? Date.now()));
  const [note, setNote] = useState(existing?.note ?? '');
  const [error, setError] = useState('');

  const categories = kind === 'expense' ? DAILY_CATEGORIES : INCOME_CATEGORIES;

  function switchKind(next: TxnKind): void {
    setKind(next);
    setCategory(next === 'expense' ? DAILY_CATEGORIES[0] : INCOME_CATEGORIES[0]);
  }

  function save(): void {
    const amountMinor = parseAmount(amountText, 'CNY');
    if (!amountMinor || amountMinor <= 0) return setError('金额要大于 0');
    const occurredAt = new Date(`${dateText}T12:00:00`).getTime();
    if (!Number.isFinite(occurredAt)) return setError('日期格式不对');
    let payer = state.currentPersonId;
    if (!payer) payer = addPerson('我').id;

    if (existing) {
      updateExpense(existing.id, { kind, category, amountMinor, note: note.trim(), occurredAt });
    } else {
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
    }
    navigate('/');
  }

  return (
    <>
      <div className="card-head" style={{ margin: '2px 2px 0' }}>
        <h2 style={{ fontSize: 20 }}>{existing ? '编辑账单' : '记一笔'}</h2>
        <span className="spacer" />
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate(-1)}>
          取消
        </button>
      </div>

      <section className="card form-grid">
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
          <span className="field-label">金额（元）</span>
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
      </section>

      {error && (
        <div className="fx-note" style={{ background: 'color-mix(in srgb, var(--coral) 14%, var(--surface))', borderColor: 'var(--coral)' }}>
          <Icon name="warning" />
          <span>{error}</span>
        </div>
      )}

      <div className="toolbar-line">
        <button type="button" className="btn btn-primary btn-block" onClick={save}>
          <Icon name="check" />
          {existing ? '保存修改' : '保存这笔'}
        </button>
        {existing && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              deleteExpense(existing.id);
              navigate('/');
            }}
            aria-label="删除这笔"
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
    </>
  );
}

function minorToText(minor: number, currency: string): string {
  const decimals = currencyInfo(currency).decimals;
  if (decimals === 0) return String(minor);
  return (minor / 10 ** decimals).toFixed(decimals).replace(/\.?0+$/, '');
}

function AARecordForm({ existing, presetGroupId }: { existing: Expense | null; presetGroupId: string }) {
  const state = useLedger();
  const navigate = useNavigate();
  const names = personNames(state.people);
  const indexOf = (personId: string) => state.people.findIndex((person) => person.id === personId);

  const initialGroupId = existing?.groupId ?? presetGroupId;
  const initialGroup = state.groups.find((item) => item.id === initialGroupId) ?? null;
  const initialMembers = initialGroup?.memberIds ?? state.people.map((person) => person.id);

  const [payerId, setPayerId] = useState(existing?.payerId ?? state.currentPersonId ?? initialMembers[0] ?? state.people[0]?.id ?? '');
  const [category, setCategory] = useState<ExpenseCategory>(existing?.category ?? 'food');
  const [groupId, setGroupId] = useState<string>(initialGroupId);
  const [amountText, setAmountText] = useState(existing ? minorToText(existing.amountMinor, existing.paidCurrency) : '');
  const [note, setNote] = useState(existing?.note ?? '');
  const [dateText, setDateText] = useState(dateToText(existing?.occurredAt ?? Date.now()));
  const [participantIds, setParticipantIds] = useState<string[]>(existing?.participantIds ?? initialMembers);
  const [splitMode, setSplitMode] = useState<SplitMode>(existing?.splitMode ?? 'equal');
  const [sharesText, setSharesText] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const person of state.people) {
      const value = existing?.sharesInput?.[person.id];
      initial[person.id] = value === undefined ? '' : String(value);
    }
    return initial;
  });
  const [proxyOn, setProxyOn] = useState(Boolean(existing?.proxyForId));
  const [proxyForId, setProxyForId] = useState(existing?.proxyForId ?? initialMembers[1] ?? initialMembers[0] ?? '');
  const [error, setError] = useState('');

  const group = state.groups.find((item) => item.id === groupId) ?? null;
  const baseCurrency = group?.baseCurrency ?? 'CNY';
  // 旧账单可能带外币/小费/手续费：原样保留、不在界面编辑，避免打开编辑时把历史金额悄悄改掉
  const paidCurrency = existing?.paidCurrency ?? baseCurrency;
  const fxRate = existing?.fxRate ?? 1;
  const tipMinor = existing?.tipMinor ?? 0;
  const feeMinor = existing?.feeMinor ?? 0;
  const amountMinor = parseAmount(amountText, paidCurrency) ?? 0;

  const draft: Expense = useMemo(
    () => ({
      id: existing?.id ?? 'draft',
      groupId: groupId || null,
      payerId,
      amountMinor,
      paidCurrency,
      fxRate,
      tipMinor,
      feeMinor,
      participantIds: proxyOn ? [proxyForId] : participantIds,
      proxyForId: proxyOn ? proxyForId : null,
      category,
      note,
      occurredAt: existing?.occurredAt ?? Date.now(),
      splitMode,
      sharesInput:
        splitMode === 'equal'
          ? undefined
          : Object.fromEntries(
              Object.entries(sharesText)
                .filter(([, value]) => value.trim() !== '')
                .map(([personId, value]) => [
                  personId,
                  splitMode === 'custom' ? (parseAmount(value, baseCurrency) ?? 0) : Number(value) || 0,
                ]),
            ),
    }),
    [existing?.id, existing?.occurredAt, groupId, payerId, amountMinor, paidCurrency, fxRate, tipMinor, feeMinor, proxyOn, proxyForId, participantIds, category, note, splitMode, sharesText, baseCurrency],
  );

  const preview = breakdown(draft, baseCurrency);
  const previewIds = proxyOn ? [proxyForId] : participantIds;
  const backTo = `/groups/${groupId || presetGroupId}`;

  function toggleParticipant(personId: string): void {
    setParticipantIds((current) =>
      current.includes(personId) ? current.filter((item) => item !== personId) : [...current, personId],
    );
  }

  function changeGroup(next: string): void {
    setGroupId(next);
    const members = state.groups.find((item) => item.id === next)?.memberIds;
    if (members && members.length > 0) setParticipantIds(members);
  }

  function save(): void {
    if (!payerId) return setError('先选一位付款人');
    if (amountMinor <= 0) return setError('金额要大于 0');
    if (!proxyOn && participantIds.length === 0) return setError('至少选一位参与者，或打开「代付」');
    if (proxyOn && !proxyForId) return setError('代付需要指定被垫付的人');
    const occurredAt = new Date(`${dateText}T12:00:00`).getTime();
    if (!Number.isFinite(occurredAt)) return setError('日期格式不对');

    if (existing) {
      updateExpense(existing.id, { ...draft, occurredAt });
    } else {
      addExpense({ ...draft, occurredAt });
    }
    navigate(backTo);
  }

  return (
    <>
      <div className="card-head" style={{ margin: '2px 2px 0' }}>
        <h2 style={{ fontSize: 20 }}>{existing ? '编辑 AA 账单' : '记 AA 账'}</h2>
        <span className="spacer" />
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate(backTo)}>
          取消
        </button>
      </div>

      <section className="card form-grid">
        <div className="field">
          <span className="field-label">谁付的钱</span>
          <div className="people-picker">
            {state.people.map((person) => (
              <button
                type="button"
                key={person.id}
                className={payerId === person.id ? 'chip on' : 'chip'}
                onClick={() => setPayerId(person.id)}
              >
                <Avatar name={person.name} index={indexOf(person.id)} />
                {person.name}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field-label">分类</span>
          <div className="cat-grid">
            {DAILY_CATEGORIES.map((item) => (
              <button
                type="button"
                key={item}
                className={item === category ? 'cat-btn on' : 'cat-btn'}
                onClick={() => setCategory(item)}
                aria-pressed={item === category}
              >
                <span className="cat-emoji">{CATEGORY_EMOJI[item]}</span>
                {CATEGORY_LABELS[item]}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field-label">金额（{paidCurrency}）</span>
          <input
            className="input input-money"
            inputMode="decimal"
            placeholder="0.00"
            value={amountText}
            onChange={(event) => setAmountText(event.target.value)}
            aria-label="金额"
          />
        </div>

        <div className="form-row">
          <div className="field">
            <span className="field-label">日期</span>
            <input className="input" type="date" value={dateText} onChange={(event) => setDateText(event.target.value)} />
          </div>
          <div className="field">
            <span className="field-label">所属群组</span>
            <select className="select" value={groupId} onChange={(event) => changeGroup(event.target.value)}>
              <option value="">个人账本</option>
              {state.groups.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <span className="field-label">备注</span>
          <input className="input" placeholder="机票 / 民宿 / 聚餐 / 门票…" value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
      </section>

      <section className="card form-grid">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>为谁付的</h2>
          <span className="spacer" />
          <Switch checked={proxyOn} onChange={setProxyOn} label="代付" />
        </div>

        {proxyOn ? (
          <>
            <p className="card-sub">整笔记为「{names[payerId] ?? '?'} 为 TA 垫付」，不参与均摊。</p>
            <div className="people-picker">
              {state.people
                .filter((person) => person.id !== payerId)
                .map((person) => (
                  <button
                    type="button"
                    key={person.id}
                    className={proxyForId === person.id ? 'chip on' : 'chip'}
                    onClick={() => setProxyForId(person.id)}
                  >
                    <Avatar name={person.name} index={indexOf(person.id)} />
                    {person.name}
                  </button>
                ))}
            </div>
          </>
        ) : (
          <>
            <div className="people-picker">
              {state.people.map((person) => (
                <button
                  type="button"
                  key={person.id}
                  className={participantIds.includes(person.id) ? 'chip on' : 'chip'}
                  onClick={() => toggleParticipant(person.id)}
                >
                  <Avatar name={person.name} index={indexOf(person.id)} />
                  {person.name}
                </button>
              ))}
            </div>
            <div className="toolbar-line">
              <Segmented
                value={splitMode}
                ariaLabel="分摊方式"
                onChange={setSplitMode}
                options={[
                  { value: 'equal', label: '均摊' },
                  { value: 'weight', label: '按权重' },
                  { value: 'custom', label: '按金额' },
                ]}
              />
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setParticipantIds(group?.memberIds ?? state.people.map((person) => person.id))}
              >
                全选
              </button>
            </div>
          </>
        )}

        <div className="split-preview">
          <div className="split-line" style={{ fontWeight: 800 }}>
            <span className="name">折算后合计</span>
            <b className="num">{formatMinor(preview.paidMinor, baseCurrency)}</b>
          </div>
          {previewIds.map((personId) => (
            <div className="split-line" key={personId}>
              <Avatar name={names[personId] ?? '?'} index={indexOf(personId)} />
              <span className="name">{names[personId] ?? personId}</span>
              {!proxyOn && splitMode !== 'equal' && (
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder={splitMode === 'weight' ? '权重 1' : '金额'}
                  value={sharesText[personId] ?? ''}
                  onChange={(event) => setSharesText((current) => ({ ...current, [personId]: event.target.value }))}
                  aria-label={`${names[personId]} 的${splitMode === 'weight' ? '权重' : '金额'}`}
                />
              )}
              <b className="num">{formatMinor(preview.shares[personId] ?? 0, baseCurrency)}</b>
            </div>
          ))}
          {previewIds.length === 0 && <span className="card-sub">选择参与者后，这里会实时显示每人应承担多少</span>}
        </div>
      </section>

      {error && (
        <div className="fx-note" style={{ background: 'color-mix(in srgb, var(--coral) 14%, var(--surface))', borderColor: 'var(--coral)' }}>
          <Icon name="warning" />
          <span>{error}</span>
        </div>
      )}

      <div className="toolbar-line">
        <button type="button" className="btn btn-primary btn-block" onClick={save}>
          <Icon name="check" />
          {existing ? '保存修改' : '保存这笔'}
        </button>
        {existing && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              deleteExpense(existing.id);
              navigate(backTo);
            }}
            aria-label="删除这笔"
          >
            <Icon name="trash" />
          </button>
        )}
      </div>
    </>
  );
}