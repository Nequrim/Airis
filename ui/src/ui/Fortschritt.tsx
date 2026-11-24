// Gemeinsame, ruhige Fortschritts-Bausteine: Balken (mit oder ohne bekannten Anteil), Lader (Spinner) und Leerzustand.
// Ersetzt die vielen handgebauten „h-1.5 bg-bg rounded …“-Balken. Animationen respektieren prefers-reduced-motion (index.css).
import type { ReactNode } from 'react';

/** Fortschrittsbalken. Ohne `anteil` (oder < 0): unbestimmter, ruhig gleitender Balken. */
export function Fortschritt({ anteil, className = '', titel, farbe = 'akzent' }: { anteil?: number; className?: string; titel?: string; farbe?: 'akzent' | 'fehler' }) {
  const bekannt = anteil !== undefined && anteil >= 0;
  const prozent = bekannt ? Math.min(100, Math.max(2, anteil * 100)) : 0;
  return (
    <div className={`fortschritt ${className}`} role="progressbar" aria-label={titel} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={bekannt ? Math.round(prozent) : undefined} title={titel}>
      {bekannt ? <div className="fortschritt-wert" style={{ width: `${prozent}%`, ...(farbe === 'fehler' ? { background: 'var(--color-err)' } : {}) }} />
        : <div className="fortschritt-gleiten" style={farbe === 'fehler' ? { background: 'linear-gradient(90deg, transparent, var(--color-err), transparent)' } : undefined} />}
    </div>
  );
}

/** Ruhiger Spinner für kurze Wartezeiten. */
export function Lader({ groesse = 16, className = '', text }: { groesse?: number; className?: string; text?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-muted ${className}`} role="status">
      <span className="lader" style={{ width: groesse, height: groesse }} aria-hidden />
      {text && <span className="text-sm">{text}</span>}
    </span>
  );
}

/** Leerzustand mit Symbol, Titel, kurzer Erklärung und optionaler Aktion. */
export function Leer({ symbol, titel, children, aktion }: { symbol?: ReactNode; titel: string; children?: ReactNode; aktion?: ReactNode }) {
  return (
    <div className="einblenden max-w-md mx-auto py-14 text-center">
      {symbol && <div className="mx-auto mb-4 w-12 h-12 rounded-2xl bg-panel border border-line grid place-items-center text-muted">{symbol}</div>}
      <div className="text-base font-medium">{titel}</div>
      {children && <div className="text-sm text-muted mt-1.5">{children}</div>}
      {aktion && <div className="mt-5">{aktion}</div>}
    </div>
  );
}
