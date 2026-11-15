// Gemeinsames Protokoll zwischen agent-host und UI (WebSocket, JSON).
export type PermissionMode = 'default' | 'acceptEdits' | 'plan';

export interface ModelInfo { name: string; sizeGB: number; ctx: number | null; recommended?: 'default' | 'quality' }
export interface SessionInfo { sessionId: string; title: string; updatedAt: number; cwd?: string }
export interface StatusInfo {
  ollama: boolean;
  gpu?: { name: string; usedMiB: number; totalMiB: number; util: number };
  loaded: { name: string; sizeVramGB: number; sizeGB: number; ctx: number }[];
}

export type ClientMsg =
  | { type: 'listModels' }
  | { type: 'listProjects' }
  | { type: 'addProject'; path: string }
  | { type: 'pickFolder' }
  | { type: 'removeProject'; path: string }
  | { type: 'listSessions'; cwd: string }
  | { type: 'loadSession'; cwd: string; sessionId: string }
  | { type: 'send'; key: string; cwd: string; text: string; model: string; mode: PermissionMode; resume?: string }
  | { type: 'interrupt'; key: string }
  | { type: 'setMode'; key: string; mode: PermissionMode }
  | { type: 'permissionResponse'; id: string; decision: 'allow' | 'allowSession' | 'deny'; message?: string }
  | { type: 'status' }
  | { type: 'warmup'; model: string }
  // v0.2: Sitzungen, Dateien, Prozesse, Bild-KI
  | { type: 'renameSession'; cwd: string; sessionId: string; title: string }
  | { type: 'deleteSession'; cwd: string; sessionId: string }
  | { type: 'files'; cwd: string; query: string }
  | { type: 'prozesse' }
  | { type: 'prozessStarten'; befehl: string; ordner: string }
  | { type: 'prozessStoppen'; id: string }
  | { type: 'prozessEntfernen'; id: string }
  | { type: 'bildStatus' }
  | { type: 'bildInstallieren' }
  | { type: 'bildAbbrechen' }
  | { type: 'bildErzeugen'; prompt: string; datei: string; breite?: number; hoehe?: number };

export interface ProzessInfo {
  id: string; titel: string; befehl: string; ordner: string; art: 'vorschau' | 'build';
  status: 'startet' | 'läuft' | 'beendet' | 'fehler'; port: number | null; url: string | null;
  code: number | null; gestartet: number; log: string[];
}
export interface BildStatus {
  installiert: boolean; fehlend: string[]; ordner: string; groesseGB: number;
  installation: { laeuft: boolean; datei: string; geladen: number; gesamt: number; fehler: string };
  erzeugt: { laeuft: boolean; schritt: number; schritte: number; text: string };
}

export type ServerMsg =
  | { type: 'models'; models: ModelInfo[] }
  | { type: 'projects'; projects: string[]; selected?: string }
  | { type: 'sessions'; cwd: string; sessions: SessionInfo[] }
  | { type: 'history'; sessionId: string; messages: unknown[] }
  /** rohe SDK-Nachricht (system/assistant/user/stream_event/result) */
  | { type: 'sdk'; key: string; msg: any }
  | { type: 'turnEnd'; key: string; error?: string }
  | { type: 'permissionRequest'; key: string; id: string; toolName: string; input: Record<string, unknown>; original?: string | null }
  | { type: 'permissionCancelled'; id: string }
  | { type: 'status'; status: StatusInfo }
  | { type: 'error'; message: string }
  | { type: 'files'; cwd: string; files: string[] }
  | { type: 'prozesse'; prozesse: ProzessInfo[] }
  | { type: 'bildStatus'; status: BildStatus }
  | { type: 'bildFertig'; datei?: string; fehler?: string };
