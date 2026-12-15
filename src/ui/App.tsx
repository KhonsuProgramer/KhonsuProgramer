import { useEffect, useState } from 'react';
import { APP_NAME } from '../config';
import { useApp } from '../store/app';
import { Toast } from './components/ui';
import { ReplayScreen } from './screens/ReplayScreen';
import { SessionsScreen } from './screens/SessionsScreen';
import { JournalScreen } from './screens/JournalScreen';
import { AnalyticsScreen } from './screens/AnalyticsScreen';
import { MonteCarloScreen } from './screens/MonteCarloScreen';
import { ScriptsScreen } from './screens/ScriptsScreen';
import { MentorScreen } from './screens/MentorScreen';
import { BattlesScreen } from './screens/BattlesScreen';
import { SettingsScreen } from './screens/SettingsScreen';

const SCREENS: { id: string; label: string }[] = [
  { id: 'sessions', label: 'Sesiones' },
  { id: 'replay', label: 'Replay' },
  { id: 'journal', label: 'Diario' },
  { id: 'analytics', label: 'Analíticas' },
  { id: 'montecarlo', label: 'Monte Carlo' },
  { id: 'scripts', label: 'Scripts' },
  { id: 'mentor', label: 'Mentor IA' },
  { id: 'battles', label: 'Batallas' },
  { id: 'settings', label: 'Ajustes' },
];

export function App() {
  const hasActive = useApp((s) => !!s.activeSessionId);
  const plan = useApp((s) => s.settings.plan);
  const [screen, setScreen] = useState(() => location.hash.slice(1) || (hasActive ? 'replay' : 'sessions'));
  const goto = (s: string) => {
    setScreen(s);
    history.replaceState(null, '', `#${s}`);
  };
  useEffect(() => {
    const removed = useApp.getState().purgeRetention();
    if (removed) console.info(`Retención del diario: ${removed} operaciones antiguas eliminadas.`);
    const onHash = () => setScreen(location.hash.slice(1) || 'sessions');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><img src="./icon.svg" alt="" />{APP_NAME}</div>
        <nav className="nav" aria-label="Secciones">
          {SCREENS.map((s) => (
            <button key={s.id} className={screen === s.id ? 'active' : ''} onClick={() => goto(s.id)}>{s.label}</button>
          ))}
        </nav>
        <button className={`plan-badge ${plan === 'pro' ? 'pro' : ''}`} onClick={() => goto('settings')}>{plan === 'pro' ? 'Pro' : 'Intermediate'}</button>
      </header>
      <main className="main" style={screen === 'replay' ? { overflow: 'hidden auto' } : undefined}>
        {screen === 'replay' && <ReplayScreen goto={goto} />}
        {screen === 'sessions' && <SessionsScreen goto={goto} />}
        {screen === 'journal' && <JournalScreen />}
        {screen === 'analytics' && <AnalyticsScreen />}
        {screen === 'montecarlo' && <MonteCarloScreen />}
        {screen === 'scripts' && <ScriptsScreen goto={goto} />}
        {screen === 'mentor' && <MentorScreen goto={goto} />}
        {screen === 'battles' && <BattlesScreen goto={goto} />}
        {screen === 'settings' && <SettingsScreen />}
      </main>
      <Toast />
    </div>
  );
}
