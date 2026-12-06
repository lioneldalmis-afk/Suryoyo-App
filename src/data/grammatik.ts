// Grammatik aus dem Lehrbuch, aufgeteilt auf zwei Dateien (Fahrplan, Phase 3b):
// Die Grammatik-Seiten der Lektionen, die in der App sind, stecken im App-Code,
// weil der Lernpfad sie braucht. Surcofo, die Formentabellen und die Grammatik
// von Level B (grammatik.json) sind groß und werden erst im Übersetzer geladen.

import type { Grammatik, GrammatikSeite } from '../types';
import lektionenJson from './grammatik-lektionen.json';

/** Grammatik-Seiten der Lektionen in der App (Lektion 3–16), wörtlich aus dem Lehrbuch. */
export const lektionsGrammatik = lektionenJson as unknown as Grammatik;

const nachLektion = new Map(lektionsGrammatik.seiten.filter((s) => s.lektion !== undefined).map((s) => [s.lektion!, s]));

/** Die Grammatik-Seite einer Lektion, falls sie eine hat (Lektion 1–2 haben keine). */
export const grammatikSeite = (nr: number): GrammatikSeite | undefined => nachLektion.get(nr);

/** Die ganze Grammatik in Lehrbuch-Reihenfolge: die Seiten der Lektionen und der Rest aus grammatik.json. */
export const ganzeGrammatik = (rest: Grammatik): Grammatik => ({
  quelle: rest.quelle,
  seiten: [...lektionsGrammatik.seiten, ...rest.seiten],
});
