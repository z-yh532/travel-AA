import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { resumeCloud, syncIdentityName } from '../store/cloud';
import { setPrefs, useLedger } from '../store/ledger';
import { Icon } from '../ui/Icon';
import { Toasts } from '../ui/Toasts';
import { NameBadge } from './NameBadge';

const TABS = [
  { to: '/', label: '记账', icon: 'wallet' as const, end: true },
  { to: '/expenses', label: '账单', icon: 'receipt' as const },
  { to: '/groups', label: '群组', icon: 'users' as const },
  { to: '/card', label: '结算', icon: 'card' as const },
];

function renderTab(tab: (typeof TABS)[number]) {
  return (
    <NavLink
      key={tab.to}
      to={tab.to}
      end={tab.end}
      className={({ isActive }) => (isActive ? 'tab active' : 'tab')}
    >
      <Icon name={tab.icon} />
      {tab.label}
    </NavLink>
  );
}

export default function Layout() {
  const { prefs } = useLedger();
  const location = useLocation();

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
  }, [prefs.theme]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    syncIdentityName();
    resumeCloud();
  }, []);

  return (
    <>
      <div className="backdrop" aria-hidden="true" />
      <div className="app">
        <header className="app-header">
          <NavLink to="/" className="brand">
            <span className="brand-mark">
              <Icon name="wallet" />
            </span>
            <span className="brand-text">
              <span className="brand-name">生活小账本</span>
              <span className="brand-sub">数据存本机 · 不用登录</span>
            </span>
          </NavLink>
          <span className="header-spacer" />
          <NavLink to="/card" className="icon-btn" aria-label="结算卡" title="结算卡">
            <Icon name="card" />
          </NavLink>
          <button
            type="button"
            className="icon-btn"
            aria-label={prefs.theme === 'paper' ? '切换到深色' : '切换到浅色'}
            title={prefs.theme === 'paper' ? '深色模式' : '浅色模式'}
            onClick={() => setPrefs({ theme: prefs.theme === 'paper' ? 'ink' : 'paper' })}
          >
            <Icon name={prefs.theme === 'paper' ? 'moon' : 'sun'} />
          </button>
          <NameBadge />
        </header>

        <main className="app-main">
          <Outlet />
        </main>

        <nav className="tab-bar" aria-label="主导航">
          {TABS.slice(0, 2).map(renderTab)}
          <NavLink to="/record" className="tab-fab" aria-label="记一笔">
            <Icon name="plus" />
          </NavLink>
          {TABS.slice(2).map(renderTab)}
        </nav>
      </div>
      <Toasts />
    </>
  );
}
