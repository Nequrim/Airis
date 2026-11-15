// Zeichenfläche über dem Chat: Peitsche folgt der Maus, Physik in festen 120-Hz-Schritten,
// Knall-Effekte (Schockwelle, Funken, Striemen) und Sprechblasen. pointer-events: none → Klicks gehen durch.
import { useEffect, useRef } from 'react';
import { DT, Peitsche, type Knall } from './physik';
import { knall as knallKlang, sausen, startKlang, stoppeSausen, treffer } from './klang';

interface Effekt { k: Knall; start: number; funken: { w: number; v: number }[]; text?: string }

export function PeitschenOverlay({ onHieb }: { onHieb: (staerke: number) => string | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hiebRef = useRef(onHieb); hiebRef.current = onHieb;

  useEffect(() => {
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    const box = () => c.getBoundingClientRect();
    let r = box();
    const peitsche = new Peitsche(r.width * 0.6, r.height * 0.35);
    let ziel = { x: peitsche.hand.x, y: peitsche.hand.y };
    let vorher = { ...ziel };
    let akku = 0, zuletzt = performance.now(), raf = 0;
    const effekte: Effekt[] = [];
    const schatten: { x: number; y: number }[][] = [];
    startKlang();

    const groesse = () => {
      r = box();
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      peitsche.breite = r.width; peitsche.hoehe = r.height;
    };
    groesse();
    const ro = new ResizeObserver(groesse); ro.observe(c);
    let erste = true;
    const bewegen = (e: PointerEvent) => {
      r = box();
      ziel = { x: e.clientX - r.left, y: e.clientY - r.top };
      // Beim ersten Ereignis die Peitsche direkt an die Maus setzen (kein Sprung → kein Phantom-Knall)
      if (erste) { erste = false; peitsche.setze(ziel.x, ziel.y); vorher = { ...ziel }; }
    };
    window.addEventListener('pointermove', bewegen);

    const farbe = (n: string, f: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || f;

    const zeichneSeil = (pts: { x: number; y: number }[], alpha: number, breiteMax: number) => {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 1; i < pts.length - 1; i++) {
        const t = i / (pts.length - 1);
        ctx.strokeStyle = `rgba(${Math.round(92 - 30 * t)},${Math.round(58 - 20 * t)},${Math.round(30 - 12 * t)},${alpha})`;
        ctx.lineWidth = Math.max(1, breiteMax * (1 - t * 0.85));
        ctx.beginPath();
        const a = pts[i], b = pts[i + 1];
        const m1x = (pts[i - 1].x + a.x) / 2, m1y = (pts[i - 1].y + a.y) / 2, m2x = (a.x + b.x) / 2, m2y = (a.y + b.y) / 2;
        ctx.moveTo(m1x, m1y); ctx.quadraticCurveTo(a.x, a.y, m2x, m2y); ctx.stroke();
        if (i % 2 === 0 && alpha > 0.9 && ctx.lineWidth > 2.5) {        // Flechtmuster
          ctx.strokeStyle = 'rgba(30,18,8,0.45)'; ctx.lineWidth = 1;
          const nx = -(b.y - a.y), ny = b.x - a.x, nl = Math.hypot(nx, ny) || 1;
          const w = breiteMax * (1 - t * 0.85) * 0.45;
          ctx.beginPath(); ctx.moveTo(a.x + nx / nl * w, a.y + ny / nl * w); ctx.lineTo(b.x - nx / nl * w, b.y - ny / nl * w); ctx.stroke();
        }
      }
      // Knallschnur (Cracker) an der Spitze
      const s = pts[pts.length - 1], v = pts[pts.length - 2];
      ctx.strokeStyle = `rgba(232,217,184,${alpha})`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(s.x + (s.x - v.x) * 0.8, s.y + (s.y - v.y) * 0.8); ctx.stroke();
    };

    const zeichne = (jetzt: number) => {
      ctx.clearRect(0, 0, r.width, r.height);
      const pts = peitsche.punkte;
      // Striemen (verblassen über 1,5 s)
      for (const e of effekte) {
        const alter = (jetzt - e.start) / 1000;
        if (alter > 1.5) continue;
        ctx.strokeStyle = `rgba(220,40,50,${0.55 * (1 - alter / 1.5)})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); e.k.spur.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      }
      // Bewegungsunschärfe: frühere Seilformen, abhängig vom Spitzentempo
      const unschaerfe = Math.min(1, peitsche.spitzenTempo / 6000);
      schatten.forEach((s, i) => zeichneSeil(s, 0.12 * unschaerfe * (i + 1) / schatten.length, 4));
      zeichneSeil(pts.slice(1).map((p) => ({ x: p.x, y: p.y })), 1, 6);
      // Griff mit Wicklung und Knauf
      const g0 = pts[0], g1 = pts[1];
      const grad = ctx.createLinearGradient(g0.x, g0.y, g1.x, g1.y);
      grad.addColorStop(0, '#4a2e17'); grad.addColorStop(1, '#8a5a2b');
      ctx.strokeStyle = grad; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(g0.x, g0.y); ctx.lineTo(g1.x, g1.y); ctx.stroke();
      ctx.strokeStyle = 'rgba(25,14,6,0.7)'; ctx.lineWidth = 2;
      for (let i = 1; i < 7; i++) {
        const t = i / 8, x = g0.x + (g1.x - g0.x) * t, y = g0.y + (g1.y - g0.y) * t;
        const nx = -(g1.y - g0.y), ny = g1.x - g0.x, nl = Math.hypot(nx, ny) || 1;
        ctx.beginPath(); ctx.moveTo(x + nx / nl * 5, y + ny / nl * 5 - 2); ctx.lineTo(x - nx / nl * 5, y - ny / nl * 5 + 2); ctx.stroke();
      }
      ctx.fillStyle = farbe('--color-gold', '#c9a227');
      ctx.beginPath(); ctx.arc(g0.x, g0.y, 6, 0, Math.PI * 2); ctx.fill();
      // Knall-Effekte
      for (const e of effekte) {
        const alter = (jetzt - e.start) / 1000;
        if (alter > 0.5) continue;
        const { x, y, staerke } = e.k;
        ctx.strokeStyle = `rgba(255,255,255,${(1 - alter / 0.5) * 0.9})`; ctx.lineWidth = 2 + staerke * 3;
        ctx.beginPath(); ctx.arc(x, y, 8 + alter * (220 + staerke * 260), 0, Math.PI * 2); ctx.stroke();     // Schockwelle
        ctx.strokeStyle = farbe('--color-gold', '#f2c94c'); ctx.lineWidth = 1.5;
        for (const f of e.funken) {                                                                           // Funken
          const d0 = alter * f.v, d1 = d0 + 10 + staerke * 14;
          ctx.globalAlpha = 1 - alter / 0.5;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(f.w) * d0, y + Math.sin(f.w) * d0); ctx.lineTo(x + Math.cos(f.w) * d1, y + Math.sin(f.w) * d1); ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (alter < 0.06) { ctx.fillStyle = `rgba(255,255,240,${0.9 - alter * 12})`; ctx.beginPath(); ctx.arc(x, y, 18 + staerke * 22, 0, Math.PI * 2); ctx.fill(); }
      }
      // Sprechblasen mit Ausruf (1,5 s)
      ctx.font = '600 15px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
      for (const e of effekte) {
        const alter = (jetzt - e.start) / 1000;
        if (!e.text || alter > 1.5) continue;
        const a = Math.min(1, (1.5 - alter) * 2), y = e.k.y - 30 - alter * 30;
        const w = ctx.measureText(e.text).width + 20;
        const x = Math.max(w / 2 + 4, Math.min(r.width - w / 2 - 4, e.k.x));
        ctx.globalAlpha = a;
        ctx.fillStyle = farbe('--color-panel', '#1a2431'); ctx.strokeStyle = farbe('--color-err', '#ff7a8a'); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.roundRect(x - w / 2, y - 20, w, 30, 12); ctx.fill(); ctx.stroke();
        ctx.fillStyle = farbe('--color-fg', '#fff'); ctx.fillText(e.text, x, y);
        ctx.globalAlpha = 1;
      }
    };

    const loop = (jetzt: number) => {
      akku += Math.min(0.1, (jetzt - zuletzt) / 1000);
      zuletzt = jetzt;
      const schritte = Math.floor(akku / DT);
      for (let k = 0; k < schritte; k++) {
        const t = (k + 1) / schritte;                       // Hand zwischen den Frames gleichmäßig bewegen
        peitsche.hand = { x: vorher.x + (ziel.x - vorher.x) * t, y: vorher.y + (ziel.y - vorher.y) * t };
        const k2 = peitsche.schritt();
        if (k2) {
          const imChat = k2.x >= 0 && k2.y >= 0 && k2.x <= r.width && k2.y <= r.height;
          knallKlang(k2.staerke, k2.x / Math.max(1, r.width));
          let text: string | undefined;
          if (imChat) { treffer(k2.staerke); text = hiebRef.current(k2.staerke); }
          effekte.push({ k: k2, start: jetzt, text, funken: Array.from({ length: 10 + Math.round(k2.staerke * 10) }, () => ({ w: Math.random() * Math.PI * 2, v: 120 + Math.random() * 260 })) });
          if (effekte.length > 12) effekte.shift();
        }
      }
      if (schritte) { akku -= schritte * DT; vorher = { ...ziel }; }
      schatten.push(peitsche.punkte.slice(1).map((p) => ({ x: p.x, y: p.y })));
      if (schatten.length > 4) schatten.shift();
      sausen(peitsche.spitzenTempo, peitsche.spitze.x / Math.max(1, r.width));
      zeichne(jetzt);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointermove', bewegen); stoppeSausen(); };
  }, []);

  return <canvas ref={canvas} className="absolute inset-0 w-full h-full pointer-events-none z-20" />;
}
