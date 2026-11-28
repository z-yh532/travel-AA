import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { joinCloud, roomGroupName, useCloudIdentity } from '../store/cloud';
import { Icon } from '../ui/Icon';
import { Avatar, EmptyState } from '../ui/primitives';

export default function JoinPage() {
  const { code: routeCode } = useParams();
  const [search] = useSearchParams();
  // 邀请链接走 /join/CODE；旧的 /?join=CODE 形式也继续兼容
  const code = (routeCode ?? search.get('join') ?? '').trim();
  const navigate = useNavigate();
  const identity = useCloudIdentity();
  const [groupName, setGroupName] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let alive = true;
    void roomGroupName(code.toUpperCase()).then((result) => {
      if (alive) { setGroupName(result); setLoaded(true); }
    });
    return () => { alive = false; };
  }, [code]);

  async function join(): Promise<void> {
    setJoining(true);
    const groupId = await joinCloud(code, identity.name);
    setJoining(false);
    if (groupId) navigate(`/groups/${groupId}`, { replace: true });
  }

  return (
    <section className="card form-grid">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>加入 AA 群组</h2>
        <span className="card-sub">邀请码 {code.toUpperCase()}</span>
      </div>
      {groupName === null ? (
        <p className="card-sub">正在查找群组…如果一直找不到，请确认链接完整、网络可用。</p>
      ) : (
        <p className="card-sub">你受邀加入「{groupName}」，点一下就能一起记账。</p>
      )}
      <div className="join-identity">
        <Avatar name={identity.name} index={0} large />
        <span className="join-identity-text">
          <b>{identity.name}</b>
          <span className="card-sub">以这个身份加入，不用填表；想改名字点右上角</span>
        </span>
      </div>
      <button type="button" className="btn btn-primary btn-block" disabled={joining} onClick={() => void join()}>
        <Icon name="users" />
        {joining ? '加入中…' : '加入群组'}
      </button>
      <p className="card-sub">加入后只同步这个群组的 AA 账单，并按你实际支付的整单金额计入个人月账；你的个人日常账本不会上传。</p>
      {loaded && !groupName && !joining && (
        <EmptyState title="找不到这个房间" hint="邀请码可能已失效，请让群主重新发一次链接" />
      )}
    </section>
  );
}