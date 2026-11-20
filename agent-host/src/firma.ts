// AIRIS-Firma: ein selbstorganisiertes KI-Team stellt ein Projekt selbstständig fertig (Logik in firmaLogik.ts).
// Projektleiter plant → Rollen werden Agenten (<projekt>/.claude/agents) → je Paket Umsetzung + Abnahme durch einen Prüfer →
// bei Festlaufen Recherche, größeres Modell, Rückfrage → Endabnahme → Abschlussbericht. Läuft im Hintergrund wie ein Dauerlauf.
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_DIR } from './env.js';
import type { Aufwand, Firma } from './protocol.js';
import { FORTSCHRITT_DATEI } from './dauerlaufLogik.js';
import { skillListe } from './skilltree.js';
import { recherchiere } from './recherche.js';
import {
  BERICHT_DATEI, TEAM_DATEI, abnahmeAus, allesFertig, berichtText, endPrompt, fortschrittText, leiterPrompt, nachAbnahme, nacharbeitPakete,
  naechstePakete, paketPrompt, planAus, planPruefen, pruefPrompt, rolleAlsAgent, wartetAufNutzer, type Paket, type TeamPlan,
} from './firmaLogik.js';

/** Eine Sitzung des Code-Agenten (verbunden in server.ts). `gross` = größtes Modell (Eskalation). */
type Runner = (o: { key: string; cwd: string; text: string; effort: Aufwand; befehle: boolean; gross?: boolean }) => Promise<{ text: string; fehler?: string }>;
type Stopper = (key: string) => void;

const DATEI = join(DATA_DIR, 'firmen.json');
export const firmaEvents = new EventEmitter();
let liste: Firma[] = (() => { try { return (JSON.parse(readFileSync(DATEI, 'utf8')) as Firma[]).map((f) => ({ ...f, laeuft: false })); } catch { return []; } })();
let runner: Runner | null = null;
let stopper: Stopper | null = null;
let aktiverKey: string | null = null;

const speichern = () => { try { writeFileSync(DATEI, JSON.stringify(liste.slice(0, 20), null, 1)); } catch { /* egal */ } firmaEvents.emit('aenderung'); };
export const firmen = () => liste;
export function firmaVerbinden(r: Runner, s: Stopper) { runner = r; stopper = s; }

const planDatei = (f: Firma) => join(f.projekt, TEAM_DATEI);
const ladePlan = (f: Firma): TeamPlan | null => { try { return planAus(JSON.parse(readFileSync(planDatei(f), 'utf8'))); } catch { return null; } };
const speichernPlan = (f: Firma, p: TeamPlan) => { writeFileSync(planDatei(f), JSON.stringify(p, null, 1)); f.plan = p; };
function notiere(f: Firma, text: string, k?: Paket) {
  f.protokoll.push({ zeit: Date.now(), text: text.slice(0, 400), paket: k?.id, rolle: k?.rolle });
  if (f.protokoll.length > 300) f.protokoll = f.protokoll.slice(-300);
  f.aktuell = text.slice(0, 200);
  speichern();
}

export function firmaStarten(o: { projekt: string; ziel: string; stunden: number; effort: Aufwand; befehle: boolean }): Firma {
  if (liste.some((f) => f.laeuft)) throw new Error('Es arbeitet schon eine AIRIS-Firma – auf 3 Grafikkarten immer nur ein Team zur Zeit.');
  mkdirSync(o.projekt, { recursive: true });
  const f: Firma = {
    id: randomUUID().slice(0, 8), projekt: o.projekt, ziel: o.ziel.trim(), start: Date.now(), bis: Date.now() + Math.min(Math.max(o.stunden, 0.5), 48) * 3600_000,
    effort: o.effort, befehle: o.befehle, phase: 'planung', laeuft: true, protokoll: [],
  };
  liste = [f, ...liste];
  notiere(f, 'Projektleiter plant das Team …');
  void ablauf(f);
  return f;
}

/** Antwort des Nutzers auf eine Rückfrage: Paket wieder freigeben und – falls das Team wartete – weiterarbeiten. */
export function firmaAntwort(id: string, paket: string, antwort: string) {
  const f = liste.find((x) => x.id === id);
  if (!f) return;
  const p = ladePlan(f);
  const k = p?.pakete.find((x) => x.id === paket);
  if (!p || !k) return;
  k.antwort = antwort.slice(0, 1000); k.status = 'offen'; k.versuche = 0; k.gross = true;
  speichernPlan(f, p);
  notiere(f, `Antwort erhalten: ${antwort.slice(0, 120)}`, k);
  if (!f.laeuft) { f.laeuft = true; f.stopp = false; f.phase = 'arbeit'; f.bis = Math.max(f.bis, Date.now() + 4 * 3600_000); void ablauf(f); }
}

export function firmaStoppen(id: string) {
  const f = liste.find((x) => x.id === id);
  if (!f) return;
  f.stopp = true;
  if (f.laeuft && aktiverKey) stopper?.(aktiverKey);
  speichern();
}
export function firmaEntfernen(id: string) { liste = liste.filter((x) => x.id !== id || x.laeuft); speichern(); }

async function sitzung(f: Firma, name: string, text: string, gross = false) {
  if (!runner) throw new Error('Agent nicht verbunden.');
  aktiverKey = `firma-${f.id}-${name}-${Date.now()}`;
  try { return await runner({ key: aktiverKey, cwd: f.projekt, text, effort: f.effort, befehle: f.befehle, gross }); } finally { aktiverKey = null; }
}
const weiter = (f: Firma) => !f.stopp && Date.now() < f.bis;

async function ablauf(f: Firma) {
  try {
    // 1) Planung (höchstens 3 Anläufe bis zu einem gültigen Plan)
    let plan = ladePlan(f);
    if (!plan || planPruefen(plan).length) {
      f.phase = 'planung';
      let fehler: string[] = [];
      for (let i = 0; i < 3 && weiter(f); i++) {
        const r = await sitzung(f, 'leiter', leiterPrompt(f.ziel, skillListe().map((s) => s.id), fehler), true);
        if (r.fehler) notiere(f, `Projektleiter: ${r.fehler}`);
        plan = ladePlan(f);
        fehler = plan ? planPruefen(plan) : [`${TEAM_DATEI} fehlt oder ist kein gültiges JSON.`];
        if (!fehler.length) break;
        notiere(f, `Plan ungültig (${fehler.length} Punkte) – Projektleiter überarbeitet ihn.`);
      }
      if (!plan || fehler.length) throw new Error(`Kein gültiger Plan nach 3 Versuchen: ${fehler.slice(0, 3).join(' ')}`);
      plan.ziel ||= f.ziel;
      // Rollen als Agenten anlegen – das SDK lädt <projekt>/.claude/agents automatisch
      const ordner = join(f.projekt, '.claude', 'agents'); mkdirSync(ordner, { recursive: true });
      for (const r of plan.rollen) writeFileSync(join(ordner, `${r.name}.md`), rolleAlsAgent(r, plan.ziel));
      speichernPlan(f, plan);
      notiere(f, `Team steht: ${plan.rollen.map((r) => r.name).join(', ')} · ${plan.pakete.length} Arbeitspakete`);
    }
    f.plan = plan;

    // 2) Arbeit: Paket für Paket, jedes mit Abnahme
    f.phase = 'arbeit';
    let endRunden = plan.endabnahme?.runden ?? 0;
    while (weiter(f)) {
      const [k] = naechstePakete(plan);
      if (!k) {
        if (allesFertig(plan)) {
          // 3) Endabnahme gegen das Gesamtziel (höchstens 2 Nacharbeitsrunden)
          f.phase = 'endabnahme'; notiere(f, 'Endabnahme des Gesamtergebnisses …');
          const r = await sitzung(f, 'endabnahme', endPrompt(plan));
          const a = abnahmeAus(r.text);
          plan.endabnahme = { runden: ++endRunden, befunde: a.befunde };
          if (a.abgenommen || endRunden > 2) { speichernPlan(f, plan); break; }
          plan.pakete.push(...nacharbeitPakete(plan, a.befunde, endRunden));
          speichernPlan(f, plan);
          notiere(f, `Endabnahme: ${a.befunde.length} Mängel → Nacharbeit`);
          f.phase = 'arbeit';
          continue;
        }
        if (wartetAufNutzer(plan)) { f.phase = 'wartet'; notiere(f, 'Das Team braucht deine Antwort, um weiterzumachen.'); return; }
        throw new Error('Keine bearbeitbaren Pakete mehr (Abhängigkeiten blockiert).');
      }
      const rolle = plan.rollen.find((r) => r.name === k.rolle);
      k.status = 'laeuft'; k.versuche += 1; speichernPlan(f, plan);
      notiere(f, `${k.rolle} arbeitet an ${k.id} „${k.titel}“ (Versuch ${k.versuche}${k.gross ? ', großes Modell' : ''})`, k);
      const fortschritt = existsSync(join(f.projekt, FORTSCHRITT_DATEI)) ? readFileSync(join(f.projekt, FORTSCHRITT_DATEI), 'utf8') : '';
      const arbeit = await sitzung(f, k.id, paketPrompt(plan, k, rolle, fortschritt), !!k.gross);
      if (!weiter(f)) { k.status = 'offen'; speichernPlan(f, plan); break; }

      k.status = 'pruefung'; speichernPlan(f, plan);
      notiere(f, `Prüfer kontrolliert ${k.id}`, k);
      const pruefung = await sitzung(f, `${k.id}-pruefung`, pruefPrompt(plan, k, arbeit.fehler ? `FEHLER: ${arbeit.fehler}\n${arbeit.text}` : arbeit.text));
      const a = abnahmeAus(pruefung.text);
      const schritt = nachAbnahme(k, a);
      k.befunde = a.befunde.length ? a.befunde : k.befunde;
      if (schritt === 'fertig') { k.status = 'fertig'; notiere(f, `✅ ${k.id} abgenommen`, k); }
      else if (schritt === 'nacharbeit') { k.status = 'offen'; notiere(f, `↩ ${k.id} zurück: ${a.befunde.slice(0, 2).join('; ')}`, k); }
      else if (schritt === 'recherche') {
        notiere(f, `🔎 ${k.id} steckt fest – recherchiere eine Lösung`, k);
        k.recherche = (await recherchiere(`${k.titel}: ${a.befunde[0] ?? k.auftrag}`.slice(0, 200))) || 'Keine verwertbaren Treffer – probiere einen grundlegend anderen Ansatz.';
        k.status = 'offen';
      } else if (schritt === 'gross') { k.gross = true; k.status = 'offen'; notiere(f, `⬆ ${k.id}: nächster Versuch mit dem größten Modell`, k); }
      else {
        k.status = 'braucht_dich';
        k.frage = `Paket „${k.titel}“ klappt nach ${k.versuche} Versuchen nicht. Offene Punkte: ${a.befunde.slice(0, 3).join('; ')}. Wie soll das Team vorgehen?`;
        notiere(f, `❓ ${k.id} braucht dich: ${k.frage}`, k);
      }
      f.aktuell = fortschrittText(plan);
      speichernPlan(f, plan);
    }

    // 4) Bericht
    if (plan && (allesFertig(plan) || f.stopp || Date.now() >= f.bis)) {
      f.phase = 'bericht';
      const bericht = berichtText(plan, f.projekt, (Date.now() - f.start) / 60_000, plan.endabnahme?.befunde ?? []);
      writeFileSync(join(f.projekt, BERICHT_DATEI), bericht);
      f.bericht = join(f.projekt, BERICHT_DATEI);
      f.phase = f.stopp ? 'gestoppt' : allesFertig(plan) ? 'fertig' : 'gestoppt';
      notiere(f, f.phase === 'fertig' ? `🏁 Projekt fertig – Bericht: ${BERICHT_DATEI}` : `Angehalten (${fortschrittText(plan)}) – Bericht: ${BERICHT_DATEI}`);
    }
  } catch (e) {
    f.phase = 'fehler'; f.fehler = String((e as Error).message); notiere(f, `Fehler: ${f.fehler}`);
  } finally {
    f.laeuft = false; f.beendet = Date.now(); speichern();
  }
}
