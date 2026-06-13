import { useState } from 'react';
import { useStore } from './store';
import { Home } from './pages/Home';
import { Swipe } from './pages/Swipe';
import { Transactions } from './pages/Transactions';
import { Report } from './pages/Report';
import { Settings } from './pages/Settings';
import { IconDoc, IconGear, IconHome, IconList, IconSwipe } from './components/Icons';

type Tab = 'home' | 'swipe' | 'tx' | 'report' | 'settings';

const TABS: { id: Tab; label: string; icon: (p: { size?: number }) => JSX.Element }[] = [
  { id: 'home', label: 'ホーム', icon: IconHome },
  { id: 'swipe', label: '仕分け', icon: IconSwipe },
  { id: 'tx', label: '取引', icon: IconList },
  { id: 'report', label: '申告', icon: IconDoc },
  { id: 'settings', label: '設定', icon: IconGear },
];

export function App() {
  const [tab, setTab] = useState<Tab>('home');
  const { state } = useStore();
  const pending = state.transactions.filter((t) => t.status === 'pending').length;

  return (
    <div className="app">
      <main className="main">
        {tab === 'home' && <Home onNavigate={setTab} />}
        {tab === 'swipe' && <Swipe onNavigate={setTab} />}
        {tab === 'tx' && <Transactions />}
        {tab === 'report' && <Report />}
        {tab === 'settings' && <Settings />}
      </main>

      <nav className="tabbar no-print">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? 'on' : ''}`}
              onClick={() => setTab(t.id)}
              aria-label={t.label}
            >
              <span className="tab-icon">
                <Icon />
                {t.id === 'swipe' && pending > 0 && <em className="badge">{pending > 99 ? '99+' : pending}</em>}
              </span>
              <span className="tab-label">{t.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
