import { useState } from 'react';
import { getCloudIdentity, setCloudName, useCloudIdentity } from '../store/cloud';
import { pushToast } from '../store/toast';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/primitives';

export function NameBadge() {
  const identity = useCloudIdentity();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(identity.name);

  function openEditor(): void {
    setDraft(getCloudIdentity().name);
    setOpen(true);
  }

  function save(): void {
    const name = draft.trim();
    if (!name) {
      pushToast('昵称不能为空', { tone: 'danger' });
      return;
    }
    setCloudName(name);
    setOpen(false);
    pushToast('昵称已更新', { tone: 'success' });
  }

  return (
    <>
      <button
        type="button"
        className="icon-btn"
        aria-label="修改我的昵称"
        title={`我的昵称：${identity.name}`}
        onClick={openEditor}
      >
        <Icon name="user" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="我的昵称" subtitle="朋友在 AA 群组里看到的名字" centered>
        <label className="field">
          <span className="field-label">昵称</span>
          <input
            className="input"
            value={draft}
            maxLength={40}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') save(); }}
            aria-label="我的昵称"
          />
        </label>
        <button type="button" className="btn btn-primary btn-block" onClick={save}>
          <Icon name="check" />
          保存
        </button>
        <p className="card-sub" style={{ marginTop: 16 }}>开启云端同步后，朋友会用这个名字看到你；改名不影响已记的账单。</p>
      </Sheet>
    </>
  );
}