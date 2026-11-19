// Modell-Profile der lebendigen Figur: welches Bild, welche beweglichen Teile (Umriss + Drehpunkt + Kanäle), wie das
// Gesicht gezeichnet wird. Alle Koordinaten in Bildpixeln des jeweiligen Bildes, gemessen an den Pixeln.
import type { Kanal, Pose } from './rigLogik';
import type { MundForm } from '../../lib/visemeLogik';
import type { NetzProfil } from './netz';
import { TEILE as KLASSISCH_TEILE, KOERPER_DREHPUNKT as KLASSISCH_HUEFTE, type Punkt } from './rigTeile';

export interface ProfilTeil {
  name: string;
  umriss: Punkt[];
  drehpunkt: Punkt;
  /** Drehung aus diesem Kanal (Grad); vorzeichen -1 spiegelt (rechter Arm) */
  rot?: Kanal;
  vorzeichen?: 1 | -1;
  /** Versatz aus diesen Kanälen (Bildpixel) */
  x?: Kanal;
  y?: Kanal;
  /** 'figur' = steht am Boden (Beine), 'koerper' = dreht/atmet mit dem Oberkörper */
  eltern: 'figur' | 'koerper';
  /** hinter oder vor dem Körper zeichnen */
  ebene: 'hinten' | 'vorne';
  /** nach diesem Teil das Gesicht zeichnen (im Koordinatensystem des Teils) */
  gesicht?: boolean;
}

export interface Profil {
  id: 'cyber' | 'klassisch';
  bild: string;
  breite: number;
  hoehe: number;
  teile: ProfilTeil[];
  /** zusätzliches Bild hinter allem (klassisch: eigener Schwanz) */
  extra?: { bild: string; drehpunkt: Punkt; rot: Kanal };
  huefte: Punkt;
  rand: { links: number; rechts: number; oben: number; unten: number };
  /** Höhe der Figur im Verhältnis zur gewünschten Anzeigehöhe (große Haare/Schweif → etwas größer zeichnen) */
  massstab: number;
  /** Punkt zwischen den Augen – für den Blick zur Maus */
  kopfMitte: Punkt;
  /** `form` = Mundform aus der Stimme (Visemes, nur Cyber); null/fehlt = Öffnung nur nach Lautstärke */
  gesicht: (ctx: CanvasRenderingContext2D, pose: Pose, meta: GesichtsMeta | null, zeit: number, form?: MundForm | null) => void;
  /** Ganze Figur als verformbares Netz (WebGL); ohne: starre Teile auf dem Canvas */
  netz?: NetzProfil;
  /** Pixel-Art: ohne Glättung skalieren */
  pixelig?: boolean;
}

export interface GesichtsMeta { augen: [number, number, number, number][]; mund: [number, number, number, number]; schwanzDrehpunkt: [number, number]; haut: string }

// ---------- Klassisch (Pixel-Wolfsmädchen) ----------

export const KLASSISCH: Profil = {
  id: 'klassisch', bild: '/figur/airis-basis.png', breite: 309, hoehe: 725, massstab: 1, pixelig: true,
  huefte: KLASSISCH_HUEFTE, rand: { links: 120, rechts: 120, oben: 70, unten: 24 }, kopfMitte: [155, 180],
  extra: { bild: '/figur/airis-schwanz.png', drehpunkt: [0.8083 * 309, 0.6669 * 725], rot: 'schwanz.rot' },
  teile: [
    { name: 'beinL', ...KLASSISCH_TEILE.beinL, rot: 'beinL.rot', y: 'beinL.y', eltern: 'figur', ebene: 'hinten' },
    { name: 'beinR', ...KLASSISCH_TEILE.beinR, rot: 'beinR.rot', y: 'beinR.y', eltern: 'figur', ebene: 'hinten' },
    { name: 'kopf', ...KLASSISCH_TEILE.kopf, rot: 'kopf.rot', x: 'kopf.x', y: 'kopf.y', eltern: 'koerper', ebene: 'vorne', gesicht: true },
    { name: 'armL', ...KLASSISCH_TEILE.armL, rot: 'armL.rot', eltern: 'koerper', ebene: 'vorne' },
    { name: 'armR', ...KLASSISCH_TEILE.armR, rot: 'armR.rot', vorzeichen: -1, eltern: 'koerper', ebene: 'vorne' },
  ],
  gesicht: (ctx, pose, meta) => {
    if (!meta) return;
    const W = 309, H = 725;
    const zu = Math.max(pose['augen'], pose['freude'] * 0.45, pose['trauer'] * 0.35);
    if (zu > 0.05) {
      for (const [x1, y1, x2, y2] of meta.augen) {
        const x = x1 * W, y = y1 * H, w = (x2 - x1) * W, h = (y2 - y1) * H;
        ctx.fillStyle = meta.haut;
        if (pose['freude'] > pose['augen']) ctx.fillRect(x, y + h * (1 - zu), w, h * zu + 1); // lächelnde Augen: von unten
        else ctx.fillRect(x, y - 1, w, h * zu + 1);
        if (zu > 0.6) { ctx.fillStyle = '#3a2734'; ctx.fillRect(x + 1, y + h * zu - 1.5, w - 2, 1.5); }
      }
    }
    const [x1, y1, x2, y2] = meta.mund;
    const cx = ((x1 + x2) / 2) * W, cy = ((y1 + y2) / 2) * H;
    if (pose['mund'] > 0.06) {
      const w = (x2 - x1) * W * (0.9 + pose['mund'] * 0.5), h = 1.5 + pose['mund'] * (y2 - y1) * H * 2.6;
      ctx.fillStyle = '#5b2a35';
      ctx.beginPath(); ctx.ellipse(cx, cy + h / 3, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.fill();
    } else if (pose['freude'] > 0.3) {
      ctx.strokeStyle = '#5b2a35'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx, cy - 1, (x2 - x1) * W * 0.7, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
    }
  },
};

// ---------- Cyber (Haupt-Avatar ab 0.17) ----------
// Bildeinheiten 612×812. voll.png ist seit dem Nachtrag das vom Nutzer geschnittene Bild in 896×1189 (Faktor 1,464,
// gleiche Pose und gleicher Ausschnitt) – es wird nur als schärfere Textur auf dieselben Einheiten gelegt.

/** Auge (gemessen): gelbe Mandelform um x 239–262, y 244–263. */
const AUGE: Punkt[] = [[239, 263], [243, 256], [251, 249], [261, 244], [263, 247], [259, 256], [251, 262], [243, 264]];
const MASKE = '#16213f';
const GELB = '#ffe26a';

function pfad(ctx: CanvasRenderingContext2D, p: Punkt[]) {
  ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
  for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
  ctx.closePath();
}

function cyberGesicht(ctx: CanvasRenderingContext2D, pose: Pose, _meta: GesichtsMeta | null, zeit: number, form?: MundForm | null) {
  const staunen = pose['staunen'], freude = pose['freude'], wut = pose['wut'], trauer = pose['trauer'];
  ctx.save();
  // Auge neu zeichnen: beim Staunen etwas größer, sonst die Originalform
  const mx = 251, my = 254, gross = 1 + staunen * 0.35;
  ctx.translate(mx, my); ctx.scale(gross, gross); ctx.translate(-mx, -my);
  pfad(ctx, AUGE);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = GELB; ctx.fillRect(235, 240, 32, 28);
  // Leuchten pulsiert leicht (Cyber)
  ctx.fillStyle = `rgba(255,255,220,${0.25 + 0.15 * Math.sin(zeit * 3)})`; ctx.fillRect(247, 247, 8, 6);
  // Pupille (senkrechter Schlitz), folgt dem Blick
  const px = 251 + pose['blickX'] * 6, breiteP = 1.6 + staunen * 1.6 - wut * 0.6;
  ctx.fillStyle = '#20160a'; ctx.beginPath(); ctx.ellipse(px, 254, breiteP, 6.5, 0.35, 0, Math.PI * 2); ctx.fill();
  // Lider: Blinzeln (von oben), Freude (Bogen von unten), Wut (schräg von innen oben), Trauer (außen hängend)
  ctx.fillStyle = MASKE;
  const zu = Math.min(1, pose['augen'] + pose['nachdenken'] * 0.3);
  if (zu > 0.02) ctx.fillRect(235, 238, 32, 28 * zu);
  if (freude > 0.05) { ctx.beginPath(); ctx.ellipse(251, 268 + (1 - freude) * 6, 16, 12 * freude, 0.3, 0, Math.PI * 2); ctx.fill(); }
  if (wut > 0.05) { pfad(ctx, [[262, 238], [262, 238 + 14 * wut], [236, 252 + 6 * wut], [236, 238]]); ctx.fill(); }
  if (trauer > 0.05) { pfad(ctx, [[236, 238], [236, 256 + 4 * trauer], [262, 238 + 6 * trauer], [262, 238]]); ctx.fill(); }
  ctx.restore();
  ctx.restore();
  // Mund auf der hellen Kinnpartie
  const m = pose['mund'];
  if (m > 0.06 && form) cyberMund(ctx, m, form);
  else if (m > 0.06) {
    const w = 6 + m * 5, h = 1 + m * 6;
    ctx.fillStyle = '#1b1530'; ctx.beginPath(); ctx.ellipse(247, 274 + h / 3, w / 2, h / 2, 0.25, 0, Math.PI * 2); ctx.fill();
    if (m > 0.5) { ctx.fillStyle = '#c85a78'; ctx.beginPath(); ctx.ellipse(247, 275 + h * 0.5, w / 3.5, h / 5, 0.25, 0, Math.PI * 2); ctx.fill(); }
  } else if (freude > 0.3 || trauer > 0.3) {
    ctx.strokeStyle = '#1b1530'; ctx.lineWidth = 1.3; ctx.beginPath();
    if (freude >= trauer) ctx.arc(247, 270, 5, 0.25 * Math.PI, 0.75 * Math.PI); else ctx.arc(247, 280, 5, 1.25 * Math.PI, 1.75 * Math.PI);
    ctx.stroke();
  }
}

/** Mund mit Form (Visem): Breite, Öffnung, Rundung (gespitzte Lippen), Zähne – weich ineinander übergehend */
function cyberMund(ctx: CanvasRenderingContext2D, m: number, f: MundForm) {
  const cx = 247, oben = 274;
  const offen = m * (0.15 + 0.85 * f.offen);
  let w = (6 + m * 5) * f.breite * (1 - 0.3 * f.rund);
  let h = 1 + offen * 6.5;
  h = Math.max(h, w * 0.85 * f.rund * Math.min(1, m * 1.6));   // runde Vokale: eher ein „o“ als ein Strich
  if (f.offen < 0.1 || offen < 0.12) {
    // geschlossen (m, b, p): Lippen gepresst – nur eine Linie
    ctx.strokeStyle = '#1b1530'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx - w / 2, oben + 1); ctx.quadraticCurveTo(cx, oben + 1.8, cx + w / 2, oben + 1); ctx.stroke();
    return;
  }
  w = Math.max(w, 3);
  ctx.save();
  ctx.fillStyle = '#1b1530'; ctx.beginPath(); ctx.ellipse(cx, oben + h / 3, w / 2, h / 2, 0.25, 0, Math.PI * 2); ctx.fill();
  ctx.clip();
  // obere Zähne (e, i, f, s) als heller Streifen, Zunge bei weit offenem Mund
  if (f.zaehne > 0.2) { ctx.fillStyle = `rgba(244,240,255,${Math.min(1, 0.35 + f.zaehne)})`; ctx.fillRect(cx - w, oben + h / 3 - h / 2 - 1, w * 2, Math.max(1.4, h * 0.42) + 1); }
  if (offen > 0.45) { ctx.fillStyle = '#c85a78'; ctx.beginPath(); ctx.ellipse(cx, oben + h * 0.62, w / 3.2, h / 4.5, 0.25, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

/** Netz des Cyber-Avatars – Drehpunkte, Regionen und Achsen an den Pixeln gemessen (Bildeinheiten 612×812). */
const CYBER_NETZ: NetzProfil = {
  zelle: 8,
  drehpunkte: {
    figur: [306, 812], huefte: [255, 560], brust: [248, 482], kopf: [250, 298],
    haarL: [250, 250], haarR: [250, 250], haarOben: [250, 250],
    oberarm: [172, 338], unterarm: [142, 458], beinL: [195, 568], beinR: [290, 568],
    schweif0: [330, 532], schweif1: [395, 553], schweif2: [462, 540], schweif3: [532, 525],
    ohrL: [176, 184], ohrR: [270, 186],
  },
  // Ohren (gemessen am Bild, Ohrspitze oben): drehen um den Ohransatz – angelegt, aufgestellt, zucken
  ohren: {
    L: [[144, 110], [160, 112], [186, 136], [212, 160], [204, 184], [176, 192], [148, 200], [140, 160]],
    R: [[268, 102], [284, 106], [296, 140], [304, 172], [300, 200], [270, 194], [244, 172], [238, 158]],
  },
  kopf: [[0, 0], [612, 0], [612, 345], [342, 332], [302, 300], [250, 293], [188, 300], [140, 324], [0, 348]],
  beinL: [[120, 565], [240, 565], [240, 812], [110, 812]],
  beinR: [[240, 565], [318, 565], [372, 640], [380, 812], [240, 812]],
  kopfMitte: [250, 250], haar: [70, 235], taille: [470, 545], weich: 12,
  arm: {
    umriss: [[176, 318], [198, 332], [186, 352], [166, 378], [161, 400], [156, 440], [152, 470], [160, 500], [166, 530], [150, 548], [92, 548], [86, 500], [98, 455], [116, 415], [128, 375], [134, 345], [152, 326]],
    achse: [[172, 338], [142, 458], [122, 540]], behalten: 362,
  },
  schweif: {
    umriss: [[322, 505], [340, 468], [400, 452], [480, 418], [612, 418], [612, 630], [420, 630], [372, 616], [350, 592], [328, 562]],
    achse: [[330, 532], [395, 553], [462, 540], [532, 525], [608, 545]], behaltenX: 368,
  },
};

export const CYBER: Profil = {
  id: 'cyber', bild: '/figur/cyber/voll.png', breite: 612, hoehe: 812, massstab: 1.2,
  huefte: [255, 560], rand: { links: 150, rechts: 60, oben: 60, unten: 20 }, kopfMitte: [250, 255],
  teile: [
    // Schweif hinter dem Körper, schwingt um die Wurzel
    { name: 'schweif', umriss: [[335, 440], [612, 425], [612, 615], [380, 615], [345, 575], [318, 520]], drehpunkt: [322, 525], rot: 'schwanz.rot', eltern: 'koerper', ebene: 'hinten' },
    { name: 'beinL', umriss: [[140, 615], [252, 615], [252, 812], [140, 812]], drehpunkt: [200, 615], rot: 'beinL.rot', y: 'beinL.y', eltern: 'figur', ebene: 'hinten' },
    { name: 'beinR', umriss: [[252, 615], [378, 615], [378, 812], [252, 812]], drehpunkt: [305, 615], rot: 'beinR.rot', y: 'beinR.y', eltern: 'figur', ebene: 'hinten' },
    // Kopf mit Haaren und Ohren: Schnitt unter dem Kinn, seitlich unter den Strähnen
    { name: 'kopf', umriss: [[0, 0], [612, 0], [612, 345], [342, 332], [302, 298], [245, 290], [188, 300], [140, 324], [0, 348]], drehpunkt: [246, 292], rot: 'kopf.rot', x: 'kopf.x', y: 'kopf.y', eltern: 'koerper', ebene: 'vorne', gesicht: true },
    // hängender Arm (im Bild links) – frei neben dem Körper, darf winken und zeigen
    { name: 'armL', umriss: [[142, 332], [186, 324], [189, 360], [183, 400], [178, 440], [171, 480], [166, 548], [92, 548], [94, 470], [118, 400], [132, 350]], drehpunkt: [172, 338], rot: 'armL.rot', eltern: 'koerper', ebene: 'vorne' },
  ],
  gesicht: cyberGesicht,
  netz: CYBER_NETZ,
};

export const PROFILE = { cyber: CYBER, klassisch: KLASSISCH } as const;
