// Kleine gemeinsame Bausteine: Toast-Meldungen und Bestätigungsdialoge (Promise-basiert).
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

type Knopf = { text: string; wert: unknown; art?: 'primary' | 'gefahr' };
interface DialogDaten { titel: string; inhalt: ReactNode; knoepfe: Knopf[]; res: (v: unknown) => void }
interface UiKontext { toast: (text: string, fehler?: boolean) => void; dialog: <T>(titel: string, inhalt: ReactNode, knoepfe: Knopf[]) => Promise<T> }

const Ctx = createContext<UiKontext>({ toast: () => {}, dialog: async () => undefined as never });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ text: string; fehler: boolean } | null>(null);
  const [d, setD] = useState<DialogDaten | null>(null);
  const timer = useRef<number>(undefined);

  const toast = useCallback((text: string, fehler = false) => {
    setT({ text, fehler });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), 4200);
  }, []);
  const dialog = useCallback(<T,>(titel: string, inhalt: ReactNode, knoepfe: Knopf[]) =>
    new Promise<T>((res) => setD({ titel, inhalt, knoepfe, res: res as (v: unknown) => void })), []);

  return (
    <Ctx.Provider value={{ toast, dialog }}>
      {children}
      {t && (
        <div className={`fixed bottom-12 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl text-sm fell bg-panel border ${t.fehler ? 'border-err text-err' : 'border-accent/50'}`}>
          {t.text}
        </div>
      )}
      {d && (
        <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4" onClick={() => { d.res(undefined); setD(null); }}>
          <div className="bg-panel border border-line rounded-2xl p-5 max-w-lg w-full fell" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-semibold mb-3">{d.titel}</h2>
            <div className="text-sm space-y-2 mb-4">{d.inhalt}</div>
            <div className="flex justify-end gap-2">
              {d.knoepfe.map((k, i) => (
                <button key={i} className={k.art === 'primary' ? 'btn-primary' : k.art === 'gefahr' ? 'btn-gefahr' : 'btn'}
                  onClick={() => { d.res(k.wert); setD(null); }}>{k.text}</button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
