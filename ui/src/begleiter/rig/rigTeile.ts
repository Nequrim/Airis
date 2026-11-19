// Zerlegung von airis-basis.png (309×725 px) in bewegliche Teile – gemessen an den Pixeln (Lücken zwischen Arm und Kleid,
// Beine unter dem Rocksaum, Schnitt oberhalb der Armreifen, damit sie mit dem Arm gehen). Koordinaten in Bildpixeln.
export type Punkt = [number, number];
export interface Teil { umriss: Punkt[]; drehpunkt: Punkt }

export const BILD = { breite: 309, hoehe: 725 };

export const TEILE: Record<'kopf' | 'armL' | 'armR' | 'beinL' | 'beinR', Teil> = {
  kopf: { umriss: [[0, 0], [309, 0], [309, 248], [0, 248]], drehpunkt: [155, 246] },
  armL: {
    umriss: [[0, 282], [99, 282], [100, 300], [101, 320], [100, 330], [99, 340], [95, 360], [84, 380], [79, 400], [67, 420], [61, 440], [52, 460], [40, 472], [38, 482], [0, 482]],
    drehpunkt: [86, 292],
  },
  armR: {
    umriss: [[209, 282], [309, 282], [309, 482], [268, 482], [267, 470], [252, 460], [246, 450], [243, 440], [240, 430], [239, 420], [235, 410], [228, 400], [229, 390], [223, 380], [217, 370], [213, 360], [211, 350], [209, 340], [207, 330], [207, 310], [208, 295]],
    drehpunkt: [222, 292],
  },
  beinL: { umriss: [[60, 522], [152, 522], [152, 725], [60, 725]], drehpunkt: [112, 524] },
  beinR: { umriss: [[152, 522], [224, 522], [224, 568], [258, 568], [258, 725], [152, 725]], drehpunkt: [192, 524] },
};

/** Drehpunkt des Körpers (Hüfte) und Atem-Anker (Rocksaum). */
export const KOERPER_DREHPUNKT: Punkt = [155, 520];
/** Rand um das Bild, damit gehobene Arme und Sprünge nicht abgeschnitten werden. */
export const RAND = { links: 120, rechts: 120, oben: 70, unten: 24 };
