// Drehbuch-KI: Thema → Story-Bibel → Szenen mit Einstellungen und Dialogen (Japanisch + deutsche Untertitel).
// Zweistufig (erst Entwurf, dann je Szene die Einstellungen) – zuverlässiger als ein riesiges JSON auf einmal.
import { OLLAMA } from '../env.js';
import { jsonAus } from '../team/teamLogik.js';
import { pruefePrompt } from '../schutz.js';
import { listModels } from '../system.js';
import { empfohleneEinstellungen, planeDauer, pruefeDrehbuch, type Drehbuch } from './drehbuchLogik.js';

async function autorModell(): Promise<string> {
  const namen = (await listModels()).map((m) => m.name);
  return namen.find((n) => n.startsWith('lc-qwen3.6-35b')) ?? namen.find((n) => n.startsWith('lc-qwen3.5-9b')) ?? namen[0];
}

async function schreibe(modell: string, system: string, nutzer: string, verlauf: { role: string; content: string }[] = []): Promise<string> {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({
      model: modell, stream: false, think: false, format: 'json', keep_alive: '10m',
      options: { temperature: 0.8, num_predict: 12000 },
      messages: [{ role: 'system', content: system }, { role: 'user', content: nutzer }, ...verlauf],
    }),
    signal: AbortSignal.timeout(20 * 60_000),
  });
  if (!r.ok) throw new Error(`Drehbuch-KI nicht erreichbar (${r.status})`);
  return String(((await r.json()) as { message?: { content?: string } }).message?.content ?? '');
}

const STIL = `You are a professional anime screenwriter and storyboard artist (think of a TV anime episode).
Write vivid, emotional stories with clear goals, conflict, a twist and a satisfying ending. Characters talk to each other in natural, characterful Japanese.
Hard rules: all characters are fictional; no sexual content involving anyone under 18; no real persons or existing franchise characters.
All visual descriptions (aussehen, beschreibung, handlung, bewegung) are in ENGLISH. Dialogue: "ja" = natural Japanese, "de" = German subtitle translation.`;

export interface DrehbuchFortschritt { (t: string): void }

/** Erstellt ein vollständiges, geprüftes und auf die Ziellänge geplantes Drehbuch. */
export async function schreibeDrehbuch(o: { thema: string; sekunden: number; stil: string }, fortschritt: DrehbuchFortschritt = () => {}): Promise<Drehbuch> {
  const grund = pruefePrompt(o.thema);
  if (grund) throw new Error(grund);
  const modell = await autorModell();
  const ziel = empfohleneEinstellungen(o.sekunden);
  const szenenZahl = Math.max(1, Math.min(14, Math.round(ziel / 5)));

  // 1) Entwurf
  fortschritt(`Story wird entwickelt (${modell.replace(/^lc-|:latest$/g, '')}) …`);
  const entwurfSys = `${STIL}
Return JSON: {"titel": German title, "titelJa": Japanese title, "logline": one German sentence, "stil": visual anime style in English,
"figuren": [{"id": lowercase id, "name": name, "aussehen": detailed English appearance tags (gender, age look, hair color+style, eye color, outfit, distinctive features), "charakter": German personality, "stimme": English voice description for a voice actor (gender, age, pitch, timbre, energy)}],
"orte": [{"id": lowercase id, "name": German name, "beschreibung": detailed English description of the place, time of day, lighting}],
"szenen": [{"ort": ort id, "musik": English music mood, "inhalt": German summary of what happens, "einstellungen": number of shots}]}
Use 2-4 main characters, ${szenenZahl} scenes, total shots ≈ ${ziel} (one shot ≈ 4.5 s; film length ≈ ${Math.round(o.sekunden)} s).`;
  let entwurf: any = null;
  let verlauf: { role: string; content: string }[] = [];
  for (let versuch = 0; versuch < 3 && !entwurf; versuch++) {
    const antwort = await schreibe(modell, entwurfSys, `Theme: ${o.thema}\nStyle wish: ${o.stil}`, verlauf);
    const roh = jsonAus(antwort) as any;
    if (roh?.figuren?.length && roh?.orte?.length && roh?.szenen?.length) entwurf = roh;
    else verlauf = [{ role: 'assistant', content: antwort.slice(0, 4000) }, { role: 'user', content: 'Invalid. Return the complete JSON object with titel, figuren, orte and szenen as specified.' }];
  }
  if (!entwurf) throw new Error('Die Drehbuch-KI hat keinen gültigen Entwurf geliefert.');

  // 2) Einstellungen je Szene
  const figurenText = entwurf.figuren.map((f: any) => `${f.id} (${f.name}): ${f.aussehen}`).join('\n');
  const szenen: any[] = [];
  for (const [i, s] of (entwurf.szenen as any[]).entries()) {
    fortschritt(`Szene ${i + 1}/${entwurf.szenen.length}: Einstellungen und Dialoge …`);
    const anzahl = Math.max(1, Math.min(20, Number(s.einstellungen) || 5));
    const sys = `${STIL}
Story: ${entwurf.logline}
Characters (use exactly these ids):\n${figurenText}
Places: ${entwurf.orte.map((x: any) => `${x.id}: ${x.beschreibung}`).join(' | ')}
Previous scenes: ${szenen.map((x, j) => `${j + 1}. ${entwurf.szenen[j].inhalt}`).join(' ') || 'none'}
Return JSON: {"einstellungen": [{"dauer": seconds 2-8, "kamera": e.g. "close-up"/"medium shot"/"wide shot"/"over-the-shoulder"/"low angle",
"handlung": English visual description of this exact frame (who, where, pose, expression, action, lighting) – repeat key appearance tags of visible characters,
"bewegung": English description of motion and camera movement, "figuren": [visible character ids],
"dialog": [{"figur": id, "ja": Japanese line, "de": German subtitle, "emotion": English emotion}], "wichtig": true for character introductions and the climax}]}
Write exactly ${anzahl} shots for this scene. Dialogue shots should be close-ups or medium shots of the speaker. Keep lines short (max ~25 Japanese characters).`;
    let szene: any = null;
    let v: { role: string; content: string }[] = [];
    for (let versuch = 0; versuch < 3 && !szene; versuch++) {
      const antwort = await schreibe(modell, sys, `Scene ${i + 1} at "${s.ort}": ${s.inhalt}`, v);
      const roh = jsonAus(antwort) as any;
      const liste = Array.isArray(roh) ? roh : roh?.einstellungen;
      if (Array.isArray(liste) && liste.length) szene = { ort: s.ort, musik: s.musik ?? 'calm', einstellungen: liste };
      else v = [{ role: 'assistant', content: antwort.slice(0, 4000) }, { role: 'user', content: 'Invalid. Return {"einstellungen": [...]} as specified.' }];
    }
    if (!szene) throw new Error(`Szene ${i + 1} konnte nicht geschrieben werden.`);
    szenen.push(szene);
  }

  // 3) Prüfen, reparieren (unbekannte Ids sind der häufigste Fehler), auf Ziellänge planen
  let kandidat: any = { titel: entwurf.titel, titelJa: entwurf.titelJa ?? '', logline: entwurf.logline, stil: entwurf.stil ?? o.stil, figuren: entwurf.figuren, orte: entwurf.orte, szenen };
  let r = pruefeDrehbuch(kandidat);
  if (!r.ok) {
    fortschritt('Drehbuch wird korrigiert …');
    kandidat = reparieren(kandidat);
    r = pruefeDrehbuch(kandidat);
  }
  if (!r.ok || !r.drehbuch) throw new Error(`Drehbuch ungültig: ${r.fehler.slice(0, 4).join('; ')}`);
  for (const sz of r.drehbuch.szenen) for (const e of sz.einstellungen) {
    const g = pruefePrompt(e.handlung);
    if (g) throw new Error(`Drehbuch verletzt die Schutzregeln: ${g}`);
  }
  return planeDauer(r.drehbuch, o.sekunden);
}

/** Behebt typische KI-Fehler ohne neue Anfrage: Ids normalisieren, unbekannte Figuren/Orte zuordnen oder entfernen. */
export function reparieren(d: any): any {
  const norm = (s: unknown) => String(s ?? '').toLowerCase().trim().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const figuren = (d.figuren ?? []).map((f: any) => ({ ...f, id: norm(f.id || f.name) }));
  const orte = (d.orte ?? []).map((o: any) => ({ ...o, id: norm(o.id || o.name) }));
  const figurId = (x: unknown) => {
    const n = norm(x);
    return figuren.find((f: any) => f.id === n || norm(f.name) === n)?.id;
  };
  const ortId = (x: unknown) => { const n = norm(x); return orte.find((o: any) => o.id === n || norm(o.name) === n)?.id ?? orte[0]?.id; };
  return {
    ...d, figuren, orte,
    szenen: (d.szenen ?? []).map((s: any) => ({
      ...s, ort: ortId(s.ort),
      einstellungen: (s.einstellungen ?? []).map((e: any) => ({
        ...e,
        figuren: (e.figuren ?? []).map(figurId).filter(Boolean),
        dialog: (e.dialog ?? []).map((z: any) => ({ ...z, figur: figurId(z.figur) })).filter((z: any) => z.figur && z.ja && z.de),
      })),
    })),
  };
}
