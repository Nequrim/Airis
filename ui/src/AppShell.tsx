// Haupt-Hülle: schmale Navigationsleiste links, Tabs bleiben gemountet (Chats laufen weiter).
import { useEffect, useState } from 'react';
import CodeTab from './App';
import { KidTab } from './kid/KidTab';
import { VorschauTab } from './vorschau/VorschauTab';
import { EinstellungenTab } from './settings/EinstellungenTab';
import { UpdateBanner } from './settings/Updates';

type Tab = 'code' | 'kid' | 'vorschau' | 'einstellungen';
const TABS: { id: Tab; icon: string; name: string }[] = [
  { id: 'code', icon: '⌨️', name: 'Code' },
  { id: 'kid', icon: '🐺', name: 'AIRIS-KID' },
  { id: 'vorschau', icon: '🚀', name: 'Vorschau' },
  { id: 'einstellungen', icon: '⚙️', name: 'Einstellungen' },
];

export default function AppShell() {
  const [tab, setTab] = useState<Tab>(() => { try { return (localStorage.getItem('airis.tab') as Tab) || 'code'; } catch { return 'code'; } });
  useEffect(() => { try { localStorage.setItem('airis.tab', tab); } catch { /* egal */ } }, [tab]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.ctrlKey && /^[1-4]$/.test(e.key)) { e.preventDefault(); setTab(TABS[+e.key - 1].id); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <div className="h-screen flex flex-col bg-bg text-fg">
      <UpdateBanner />
      <div className="flex-1 flex min-h-0">
        <nav className="w-14 shrink-0 bg-side border-r border-line flex flex-col items-center py-2 gap-1">
          <div className="w-9 h-9 mb-2 rounded-xl bg-kid pixelrand grid place-items-end overflow-hidden" title="AIRIS">
            <img src="/kid/avatar/frames/01_neutral.png" alt="" className="pixelig w-9 translate-y-0.5" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
          </div>
          {TABS.map((t, i) => (
            <button key={t.id} onClick={() => setTab(t.id)} title={`${t.name} (Strg+${i + 1})`}
              className={`w-10 h-10 rounded-xl grid place-items-center text-lg transition ${tab === t.id ? 'bg-accent/20 fell' : 'hover:bg-hover opacity-70 hover:opacity-100'}`}>
              {t.icon}
            </button>
          ))}
        </nav>
        <div className="flex-1 min-w-0 relative">
          <div className={`absolute inset-0 ${tab === 'code' ? '' : 'hidden'}`}><CodeTab /></div>
          <div className={`absolute inset-0 ${tab === 'kid' ? '' : 'hidden'}`}><KidTab sichtbar={tab === 'kid'} /></div>
          <div className={`absolute inset-0 ${tab === 'vorschau' ? '' : 'hidden'}`}><VorschauTab sichtbar={tab === 'vorschau'} /></div>
          <div className={`absolute inset-0 ${tab === 'einstellungen' ? '' : 'hidden'}`}><EinstellungenTab /></div>
        </div>
      </div>
    </div>
  );
}
