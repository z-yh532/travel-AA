import { useNavigate } from 'react-router-dom';
import { breakdown } from '../domain/expense';
import { formatMinor } from '../domain/money';
import { CATEGORY_LABELS, type Expense } from '../domain/types';
import {
  attachExpensesToGroup,
  deleteExpense,
  detachExpenses,
  duplicateExpense,
  useLedger,
} from '../store/ledger';
import { currencyOf, personNames } from '../store/selectors';
import { Icon } from '../ui/Icon';
import { Avatar, CATEGORY_META, Sheet } from '../ui/primitives';

const SPLIT_LABEL: Record<string, string> = { equal: '均摊', weight: '按权重', custom: '按金额' };

export function ExpenseDetail({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const state = useLedger();
  const navigate = useNavigate();
  if (!expense) return null;

  const names = personNames(state.people);
  const indexOf = (id: string) => state.people.findIndex((person) => person.id === id);
  const currency = currencyOf(state, expense);
  const { paidMinor, shares } = breakdown(expense, currency);
  const group = state.groups.find((item) => item.id === expense.groupId);
  const meta = CATEGORY_META[expense.category];

  return (
    <Sheet open onClose={onClose} title={expense.note || CATEGORY_LABELS[expense.category]} subtitle={`${CATEGORY_LABELS[expense.category]} · ${new Date(expense.occurredAt).toLocaleDateString('zh-CN')}`}>
      <div className="toolbar-line" style={{ marginBottom: 12 }}>
        <span className="badge" style={{ background: `${meta.color}22`, color: meta.color, borderColor: `${meta.color}66` }}>
          <Icon name={meta.icon} />
          {CATEGORY_LABELS[expense.category]}
        </span>
        {expense.paidCurrency !== currency && (
          <span className="badge blue">
            <Icon name="globe" />
            {expense.paidCurrency} ×{expense.fxRate}
          </span>
        )}
        {expense.proxyForId && (
          <span className="badge violet">
            <Icon name="hand" />
            {names[expense.payerId]} 为 {names[expense.proxyForId]} 垫付
          </span>
        )}
        <span className="badge amber">{SPLIT_LABEL[expense.splitMode ?? 'equal']}</span>
      </div>

      <dl style={{ margin: 0 }}>
        <div className="kv">
          <dt>付款人</dt>
          <dd>{names[expense.payerId] ?? '?'}</dd>
        </div>
        <div className="kv">
          <dt>原币金额</dt>
          <dd>{formatMinor(expense.amountMinor, expense.paidCurrency)}</dd>
        </div>
        {expense.tipMinor > 0 && (
          <div className="kv">
            <dt>小费</dt>
            <dd>{formatMinor(expense.tipMinor, expense.paidCurrency)}</dd>
          </div>
        )}
        {expense.feeMinor > 0 && (
          <div className="kv">
            <dt>手续费</dt>
            <dd>{formatMinor(expense.feeMinor, expense.paidCurrency)}</dd>
          </div>
        )}
        <div className="kv">
          <dt>折算本币</dt>
          <dd style={{ fontSize: 17, fontWeight: 800 }}>{formatMinor(paidMinor, currency)}</dd>
        </div>
        <div className="kv">
          <dt>所属群组</dt>
          <dd>{group ? group.name : '个人账本'}</dd>
        </div>
      </dl>

      <div className="section-title" style={{ margin: '14px 0 8px' }}>分摊明细</div>
      <div className="split-preview">
        {Object.entries(shares).map(([id, share]) => (
          <div className="split-line" key={id}>
            <Avatar name={names[id] ?? '?'} index={indexOf(id)} />
            <span className="name">
              {names[id] ?? id}
              {id === expense.payerId && <span className="card-sub">（垫付）</span>}
            </span>
            <b className="num">{formatMinor(share, currency)}</b>
          </div>
        ))}
        {Object.keys(shares).length === 0 && <span className="card-sub">未指定参与者，暂不计入分摊</span>}
      </div>

      <div className="field" style={{ marginTop: 14 }}>
        <span className="field-label">移动到群组</span>
        <select
          className="select"
          value={expense.groupId ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            if (value === '') detachExpenses([expense.id]);
            else attachExpensesToGroup([expense.id], value);
          }}
        >
          <option value="">个人账本（不参与 AA）</option>
          {state.groups.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>

      <div className="sheet-actions">
        <button type="button" className="btn btn-primary" onClick={() => navigate(`/record/${expense.id}`)}>
          <Icon name="edit" />
          编辑
        </button>
        <button type="button" className="btn" onClick={() => duplicateExpense(expense.id)}>
          <Icon name="copy" />
          复制
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            deleteExpense(expense.id);
            onClose();
          }}
        >
          <Icon name="trash" />
          删除
        </button>
      </div>
    </Sheet>
  );
}
