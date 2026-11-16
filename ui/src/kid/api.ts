// Zugriff auf das AIRIS-KID-Backend über den Proxy /kid (Cookie authentifiziert).
export const KID = '/kid';

export async function kidApi<T = any>(pfad: string, daten?: unknown): Promise<T> {
  const opt: RequestInit = daten === undefined
    ? { credentials: 'same-origin' }
    : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(daten) };
  // Nie endlos warten: nach 4 min mit verständlicher Meldung abbrechen
  const r = await fetch(KID + pfad, { ...opt, signal: AbortSignal.timeout(240_000) }).catch((e: Error) => {
    throw new Error(e.name === 'TimeoutError' ? 'AIRIS-KID antwortet nicht (Modell lädt noch oder ist zu groß für die GPU).' : e.message);
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler || r.statusText);
  return j as T;
}

// ---- Typen (aus kid/app.py, baby.py, agents.py, aktionen.py) ----
export type Emotion = 'neutral' | 'zwinkern' | 'freude' | 'ueberrascht' | 'zuhoeren' | 'winken' | 'aufgeregt'
  | 'schuechtern' | 'muede' | 'stolz' | 'nachdenken' | 'wuetend';

export interface Aktion { id: string; typ: string; titel: string; params: Record<string, unknown>; von: string; status?: string }
export interface Nachricht {
  von: 'ki' | 'du' | 'ereignis'; art?: string; text?: string; quelle?: string; hinweis?: string;
  aktion?: Aktion; emotion?: Emotion; frage?: string; _id?: string;
}
export interface Stufe { name: string; emoji: string; punkte: number; naechste: string | null; naechste_ab: number | null; fortschritt: number }
export interface Agent {
  id: number; rolle: string; rollen_name: string; emoji: string; auftrag: string; status: string; von: string;
  fortschritt: number; gelernt: number; fakten: number; log: { text: string }[];
}
export interface Ereignis { id: number; text: string; art: string; zeit: number; emotion?: Emotion }
export interface Zustand {
  app: { name: string; version: string; daten: string; arbeitsordner: string };
  gehirn: { name: string; stufe: Stufe; erinnerungen: number; fakten: number; wortschatz: number; bilder?: number; aktionen?: number };
  einstellungen: Record<string, any>;
  ollama: { version: string | null; modelle: { name: string }[]; chat_modell: string | null; agent_modell: string | null; geladen: unknown[] };
  agenten: Agent[];
  rollen: Record<string, { name: string; emoji: string; info: string }>;
  ereignisse: Ereignis[];
  aktionen: Aktion[];
  downloads: { name: string; status: string; text: string; erledigt: number; gesamt: number }[];
  regeln?: Regel[];
  wahrnehmung?: Record<string, unknown>;
  neugier?: number;
}
export interface Regel {
  id: string; an: boolean; text: string;
  ausloeser: { art: 'geste' | 'aktion' | 'objekt'; name: string };
  tat: { art: 'emotion' | 'sagen' | 'pc_aktion'; wert?: string; aktion?: string; params?: Record<string, string> };
  immer_erlauben: boolean;
}
