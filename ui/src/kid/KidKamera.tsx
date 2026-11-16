// Kamera auf der Avatar-Bühne: Vorschau, Overlay, Wahrnehmung an den Server, Kamera-Befehle und Spiele.
// Kamera standardmäßig AUS. Beim Ausschalten wird der Stream sofort gestoppt (LED aus).
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { kidApi, type Emotion, type Nachricht, type Zustand } from './api';
import type { AvatarSteuerung } from './Avatar';
import { Sehen } from './sehen';

export interface KameraSteuerung { befehl: (art: string, arg?: string) => Promise<Nachricht[]>; aus: () => void; an: () => Promise<void> }

const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ki = (text: string, emotion: Emotion, art = 'sehen'): Nachricht => ({ von: 'ki', art, text, emotion, quelle: '👀 Kamera' });
const SSP: Record<string, string> = { Faust: 'Stein ✊', Victory: 'Schere ✌️', 'Offene Hand': 'Papier ✋' };
const SSP_GEWINNT: Record<string, string> = { Faust: 'Victory', Victory: 'Offene Hand', 'Offene Hand': 'Faust' };

export function KidKamera({ aktiv, z, avatar, fuegeHinzu, steuerung, onAn }: {
  aktiv: boolean; z: Zustand | null; avatar: AvatarSteuerung; fuegeHinzu: (n: Nachricht[], vorlesen?: boolean) => void;
  steuerung: MutableRefObject<KameraSteuerung | null>; onAn: (an: boolean) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const sehen = useRef<Sehen | null>(null);
  const [an, setAn] = useState(false);
  const [status, setStatus] = useState('');
  const [wahr, setWahr] = useState<{ gesten: string[]; objekte: string[]; fps: number; person: boolean; laecheln: boolean }>({ gesten: [], objekte: [], fps: 0, person: false, laecheln: false });
  const letzterPost = useRef(0);
  const punkte = useRef({ du: 0, ich: 0 });
  const e = z?.einstellungen ?? {};
  const eRef = useRef(e); eRef.current = e;

  // Overlay: Handpunkte + Objektrahmen
  function zeichne() {
    const s = sehen.current, c = overlay.current;
    if (!s || !c) return;
    const ctx = c.getContext('2d')!;
    c.width = c.clientWidth; c.height = c.clientHeight;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!eRef.current.erkennung_overlay && eRef.current.erkennung_overlay !== undefined) return;
    const W = c.width, H = c.height;
    ctx.lineWidth = 2; ctx.font = '11px Segoe UI';
    // Vorschau ist gespiegelt → x-Koordinaten spiegeln (Text bleibt lesbar)
    for (const o of s.letzteObjekte) {
      const x = (1 - o.box.x - o.box.w) * W;
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-gold') || '#f2c94c';
      ctx.strokeRect(x, o.box.y * H, o.box.w * W, o.box.h * H);
      ctx.fillStyle = ctx.strokeStyle; ctx.fillText(`${o.name} ${Math.round(o.score * 100)}%`, x + 3, o.box.y * H + 12);
    }
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--color-accent') || '#8fc3ff';
    for (const h of s.letzteHaende) for (const p of h) { ctx.beginPath(); ctx.arc((1 - p.x) * W, p.y * H, 2.5, 0, Math.PI * 2); ctx.fill(); }
  }

  async function sendeWahrnehmung(erzwingen = false) {
    const s = sehen.current;
    if (!s?.aktiv) return;
    const t = performance.now();
    if (!erzwingen && t - letzterPost.current < 500) return;   // höchstens 2×/s
    letzterPost.current = t;
    const w = s.zustand;
    const eb = s.einbettung && t - s.einbettung.t < 1500 ? s.einbettung : null;
    const av = w.bewegung > 0.1 ? s.aktionsVektor() : null;
    setWahr({ gesten: w.gesten, objekte: w.objekte.map((o) => o.name), fps: w.fps, person: w.person, laecheln: w.laecheln });
    try {
      const r = await kidApi<{ antworten: Nachricht[] }>('/api/sehen/wahrnehmung', {
        person: w.person, laecheln: w.laecheln, gesten: w.gesten, bewegung: w.bewegung,
        objekte: w.objekte.map((o) => ({ name: o.name, score: Math.round(o.score * 100) / 100 })),
        ...(eb ? { bild_vektor: eb.vektor, bild_coco: eb.coco, objekt_stabil_s: eb.stabilS } : {}),
        ...(av ? { aktion_vektor: av } : {}),
      });
      if (r.antworten?.length) fuegeHinzu(r.antworten);
    } catch { /* Server kurz weg – nächster Versuch */ }
  }

  async function einschalten() {
    if (sehen.current?.aktiv) return;
    if (!video.current) return;
    const s = sehen.current ?? new Sehen(video.current);
    sehen.current = s;
    try {
      setStatus('Kamera wird gestartet …');
      // Hängt getUserMedia (Kamera belegt, Rechte-Dialog versteckt), nicht ewig „wird gestartet …“ zeigen
      await Promise.race([
        s.start(eRef.current.kamera_id || undefined),
        warte(12_000).then(() => { throw new Error('Die Kamera antwortet nicht – ist sie von einer anderen App belegt (OBS, Discord, Teams)?'); }),
      ]);
      setAn(true); onAn(true);
      s.onFrame = zeichne;
      s.onWahrnehmung = () => void sendeWahrnehmung(true);
      await s.lade(setStatus);
      setStatus('');
    } catch (err) {
      s.stop(); setAn(false); onAn(false);
      const m = (err as Error).message;
      setStatus(/Permission|NotAllowed/i.test(m) ? 'Kein Zugriff auf die Kamera – bitte erlauben.' : m);
      throw err;
    }
  }

  function ausschalten() {
    sehen.current?.stop();
    setAn(false); onAn(false); setStatus('');
    const c = overlay.current; c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
  }

  // Regelmäßig senden (Einbettungen/Bewegung), solange an
  useEffect(() => {
    if (!an) return;
    const t = window.setInterval(() => void sendeWahrnehmung(), 700);
    return () => clearInterval(t);
  });

  // Beim Verlassen des Tabs nichts weiterlaufen lassen; beim Unmount Kamera sicher stoppen
  useEffect(() => () => sehen.current?.stop(), []);
  useEffect(() => { if (!aktiv && sehen.current?.aktiv) ausschalten(); }, [aktiv]); // eslint-disable-line react-hooks/exhaustive-deps

  async function brauchtKamera() {
    // Datenschutz: die Kamera geht nie von selbst an – nur über „Kamera an“ bzw. den Knopf
    if (!sehen.current?.aktiv) throw new Error('📷 Dafür muss ich dich sehen. Schalte zuerst die Kamera ein („kamera an“ oder Knopf rechts unten).');
    for (let i = 0; i < 30 && !sehen.current?.einbettung; i++) await warte(200);
  }

  async function countdown(text: string) {
    for (const n of ['3', '2', '1']) { avatar.zeige('aufgeregt', 1500); avatar.sprich(`${text} ${n} …`); await warte(900); }
  }

  // ---------------- Befehle aus dem Chat ----------------
  async function befehl(art: string, arg?: string): Promise<Nachricht[]> {
    if (art === 'aus') { ausschalten(); return [ki('📷 Kamera aus – ich sehe nichts mehr.', 'zwinkern', 'befehl')]; }
    if (art === 'an') { await einschalten(); return [ki('📷 Ich sehe dich! 👀', 'ueberrascht', 'befehl')]; }
    await brauchtKamera();
    const s = sehen.current!;

    if (art === 'sehen') {
      avatar.zeige('nachdenken', 60_000);
      const r = await kidApi<{ antworten: Nachricht[] }>('/api/sehen/frage', { bild_b64: s.schnappschuss(), frage: arg || 'Was siehst du?' });
      return r.antworten;
    }
    if (art === 'wasistdas') {
      const eb = s.einbettung;
      if (eb) {
        const r = await kidApi<{ name: string | null; sicher: boolean; vermutung: boolean }>('/api/sehen/erkennen', { vektor: eb.vektor, art: 'bild' });
        if (r.sicher) return [ki(`Das ist ${r.name}! ⭐`, 'stolz')];
        if (r.vermutung) return [ki(`Ist das ${r.name}? 🤔 Wenn nicht, sag mir „das ist …“.`, 'nachdenken')];
        if (eb.coco && eb.coco !== 'Person') return [ki(`Hmm … sieht aus wie ${eb.coco}? Das kenne ich noch nicht richtig – sag mir „das ist …“, dann merk ich es mir!`, 'ueberrascht')];
      }
      const r = await kidApi<{ antworten: Nachricht[] }>('/api/sehen/frage', { bild_b64: s.schnappschuss(), frage: 'Was ist das, was ich dir zeige?' });
      return r.antworten;
    }
    if (art === 'dasist' && arg) {
      let v = s.letzteEinbettungen(5);
      for (let i = 0; i < 6 && v.length < 3; i++) { await warte(300); v = s.letzteEinbettungen(5); }
      if (!v.length) return [ki('Ich kann gerade nichts erkennen 🙈 – halt es näher an die Kamera.', 'schuechtern')];
      const r = await kidApi<{ beispiele: number }>('/api/sehen/lernen', { vektoren: v, name: arg, art: 'bild', vorschau_b64: eRef.current.vorschaubilder_speichern ? s.vorschau() : undefined });
      return [ki(`${arg}! Merk ich mir! ⭐ (${r.beispiele} Beispiele – zeig es mir ruhig noch aus anderen Winkeln)`, 'stolz', 'gelernt')];
    }
    if (art === 'aktion' && arg) {
      const beispiele: number[][] = [];
      fuegeHinzu([ki(`Okay! Mach mir „${arg}“ dreimal vor – jeweils 2 Sekunden.`, 'aufgeregt', 'befehl')], false);
      for (let i = 1; i <= 3; i++) {
        await countdown(`Nummer ${i}:`);
        avatar.zeige('zuhoeren', 3000);
        await warte(2000);
        const v = s.aktionsVektor();
        if (v) beispiele.push(v);
        await warte(600);
      }
      if (beispiele.length < 2) return [ki('Ich konnte dich nicht gut sehen 🙈 – stell dich so hin, dass ich Hände und Schultern sehe.', 'schuechtern')];
      const r = await kidApi<{ beispiele: number }>('/api/sehen/lernen', { vektoren: beispiele, name: arg, art: 'aktion' });
      return [ki(`„${arg}“ gelernt! ⭐ (${r.beispiele} Beispiele) – mach es nochmal, mal sehen, ob ich es erkenne!`, 'stolz', 'gelernt')];
    }
    if (art === 'spiel') return spiel(arg ?? 'ssp', s);
    return [ki('Das habe ich nicht verstanden 🙃', 'schuechtern', 'befehl')];
  }

  async function spiel(welches: string, s: Sehen): Promise<Nachricht[]> {
    if (welches === 'ssp') {
      await countdown('Schnick, Schnack, Schnuck!');
      await warte(500);
      const du = s.zustand.gesten.find((g) => g in SSP) ?? (s.letzteHaende.length ? undefined : undefined);
      const ich = Object.keys(SSP)[Math.floor(Math.random() * 3)];
      if (!du) return [ki(`Ich hatte ${SSP[ich]} – aber deine Hand habe ich nicht erkannt 🙈 Nochmal? (/spiel ssp)`, 'schuechtern')];
      let text = `Du: ${SSP[du]} · Ich: ${SSP[ich]} → `, emo: Emotion;
      if (du === ich) { text += 'Unentschieden! 😄'; emo = 'zwinkern'; }
      else if (SSP_GEWINNT[ich] === du) { punkte.current.ich++; text += 'Ich gewinne! 🎉'; emo = 'stolz'; }
      else { punkte.current.du++; text += 'Du gewinnst! 😤'; emo = 'wuetend'; }
      return [ki(`${text}\nStand – Du ${punkte.current.du} : ${punkte.current.ich} Ich`, emo)];
    }
    if (welches === 'zeig') {
      const liste = await kidApi<{ bilder: { name: string }[] }>('/api/sehen/liste').catch(() => ({ bilder: [] }));
      if (!liste.bilder.length) return [ki('Ich kenne noch keine Gegenstände – zeig mir erst etwas und sag „das ist …“!', 'schuechtern')];
      const ziel = liste.bilder[Math.floor(Math.random() * liste.bilder.length)].name;
      fuegeHinzu([ki(`Zeig mir: ${ziel}! Du hast 10 Sekunden ⏱️`, 'aufgeregt', 'befehl')]);
      for (let i = 0; i < 20; i++) {
        await warte(500);
        if (!s.einbettung) continue;
        const r = await kidApi<{ name: string | null; sicher: boolean }>('/api/sehen/erkennen', { vektor: s.einbettung.vektor, art: 'bild' });
        if (r.sicher && r.name?.toLowerCase() === ziel.toLowerCase()) return [ki(`Jaaa! Das ist ${ziel}! 🎉`, 'stolz')];
      }
      return [ki(`Zeit um! ${ziel} habe ich nicht gesehen 😅`, 'schuechtern')];
    }
    if (welches === 'nachmachen') {
      const ziele: { emo: Emotion; name: string; ok: (g: NonNullable<Sehen['letztesGesicht']>) => boolean }[] = [
        { emo: 'freude', name: 'Lachen 😄', ok: (g) => g.laecheln > 0.6 },
        { emo: 'ueberrascht', name: 'Staunen 😮', ok: (g) => g.mundOffen > 0.35 && g.augenbrauenHoch > 0.35 },
        { emo: 'zwinkern', name: 'Zwinkern 😉', ok: (g) => g.zwinkern > 0.45 },
        { emo: 'wuetend', name: 'Böse gucken 😠', ok: (g) => g.augenbrauenRunter > 0.45 },
      ];
      const ziel = ziele[Math.floor(Math.random() * ziele.length)];
      avatar.zeige(ziel.emo, 8000);
      fuegeHinzu([ki(`Mach mir nach: ${ziel.name}!`, ziel.emo, 'befehl')]);
      for (let i = 0; i < 16; i++) {
        await warte(400);
        if (s.letztesGesicht && ziel.ok(s.letztesGesicht)) return [ki('Perfekt nachgemacht! ⭐', 'stolz')];
      }
      return [ki(s.letztesGesicht ? 'Hmm, das war noch nicht ganz so 😄 Nochmal? (/spiel nachmachen)' : 'Ich sehe dein Gesicht nicht 🙈', 'zwinkern')];
    }
    return [ki('Spiele: /spiel ssp · /spiel zeig · /spiel nachmachen', 'zwinkern', 'befehl')];
  }

  steuerung.current = { befehl, aus: ausschalten, an: einschalten };

  return (
    <div className="border-t border-line p-2 text-xs">
      <div className="flex items-center gap-2 mb-1.5">
        <button className={an ? 'btn-gefahr !py-0.5' : 'btn !py-0.5'} onClick={() => (an ? ausschalten() : void einschalten().catch(() => {}))}>
          {an ? '⏹ Kamera aus' : '📷 Kamera'}
        </button>
        {an && <span className="text-err font-semibold">🔴 an</span>}
        {an && <span className="ml-auto text-muted">{wahr.fps.toFixed(0)} fps</span>}
      </div>
      <div className={`relative rounded-lg overflow-hidden bg-black/40 ${an ? '' : 'hidden'}`} style={{ aspectRatio: '4 / 3' }}>
        <video ref={video} muted playsInline className="w-full h-full object-cover -scale-x-100" />
        <canvas ref={overlay} className="absolute inset-0 w-full h-full pointer-events-none" />
      </div>
      {status && <div className="text-warn mt-1">{status}</div>}
      {an && (
        <div className="mt-1.5 text-muted space-y-0.5">
          <div>{wahr.person ? '🙂 Person' : '· niemand'}{wahr.laecheln ? ' · lächelt' : ''}</div>
          {!!wahr.gesten.length && <div>✋ {wahr.gesten.join(', ')}</div>}
          {!!wahr.objekte.length && <div>📦 {wahr.objekte.filter((o) => o !== 'Person').join(', ')}</div>}
          {typeof z?.neugier === 'number' && <div className="flex items-center gap-1">Neugier <span className="flex-1 h-1 bg-bg rounded"><span className="block h-full bg-gold rounded" style={{ width: `${Math.round(z.neugier * 100)}%` }} /></span></div>}
        </div>
      )}
    </div>
  );
}
