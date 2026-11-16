// Kleines Aufklapp-Menü (schließt bei Klick außerhalb oder Esc).
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Aufklapp({ knopf, children, richtung = 'oben', ausrichtung = 'links', titel, className = 'chip', deaktiviert }: {
  knopf: ReactNode; children: (zu: () => void) => ReactNode;
  richtung?: 'oben' | 'unten'; ausrichtung?: 'links' | 'rechts'; titel?: string; className?: string; deaktiviert?: boolean;
}) {
  const [offen, setOffen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!offen) return;
    const klick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOffen(false); };
    const taste = (e: KeyboardEvent) => { if (e.key === 'Escape') setOffen(false); };
    window.addEventListener('mousedown', klick); window.addEventListener('keydown', taste);
    return () => { window.removeEventListener('mousedown', klick); window.removeEventListener('keydown', taste); };
  }, [offen]);
  return (
    <div ref={box} className="relative">
      <button type="button" title={titel} disabled={deaktiviert} className={`${className} ${offen ? '!bg-hover !text-fg' : ''}`} onClick={() => setOffen((o) => !o)}>{knopf}</button>
      {offen && (
        <div className={`menue ${richtung === 'oben' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${ausrichtung === 'links' ? 'left-0' : 'right-0'}`}>
          {children(() => setOffen(false))}
        </div>
      )}
    </div>
  );
}

export function MenueTitel({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-1.5 pb-1 text-[11px] uppercase tracking-wide text-muted">{children}</div>;
}
