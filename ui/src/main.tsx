import { createRoot } from 'react-dom/client';
import AppShell from './AppShell';
import { ObsAnsicht } from './kid/ObsAnsicht';
import { UiProvider } from './lib/ui';
import { effektiv, ladeTheme, wendeAn } from './theme/theme';
import './index.css';

// Gespeichertes Design sofort anwenden (vor dem ersten Rendern, kein Farbblitzen)
try { const t = JSON.parse(localStorage.getItem('airis.theme') ?? 'null'); if (t) wendeAn(effektiv(t.preset, t.farben)); } catch { /* egal */ }
void ladeTheme().then((t) => { wendeAn(effektiv(t.preset, t.farben)); try { localStorage.setItem('airis.theme', JSON.stringify(t)); } catch { /* egal */ } });

const obs = new URLSearchParams(location.search).get('ansicht') === 'obs';
createRoot(document.getElementById('root')!).render(obs ? <ObsAnsicht /> : <UiProvider><AppShell /></UiProvider>);
