// Hörstücke und Wortspuren aus dem Podcast (Fahrplan, Phase 4c). Erzeugt von scripts/podcast.mjs.

import type { Fundstelle, Hoerstueck, Podcastfolge, Wortspur } from '../types';
import podcastJson from './podcast.json';

export const folgen = (podcastJson as unknown as { folgen: Podcastfolge[] }).folgen;

/** Alle Hörstücke, über die Folgen hinweg vom leichtesten zum schwersten. */
export const hoerstuecke: readonly Hoerstueck[] = folgen.flatMap((f) => f.stuecke).sort((a, b) => a.stufe - b.stufe);

export const stueckNachId = new Map(hoerstuecke.map((s) => [s.id, s]));
export const folgeVon = (stueckId: string) => folgen.find((f) => f.stuecke.some((s) => s.id === stueckId));

export type Spurstelle = Fundstelle & { folge: string };
export type Spur = Omit<Wortspur, 'stellen'> & { stellen: Spurstelle[] };

/** Wortspuren aller Folgen; dasselbe Wort aus mehreren Folgen steht zusammen. */
export const wortspuren: readonly Spur[] = (() => {
  const nachId = new Map<string, Spur>();
  for (const f of folgen) {
    for (const w of f.wortspuren) {
      const stellen = w.stellen.map((s) => ({ ...s, folge: f.id }));
      const schon = nachId.get(w.id);
      if (schon) schon.stellen.push(...stellen);
      else nachId.set(w.id, { ...w, stellen });
    }
  }
  return [...nachId.values()].filter((w) => w.stellen.length > 0).sort((a, b) => b.stellen.length - a.stellen.length);
})();

export const spurNachId = new Map(wortspuren.map((w) => [w.id, w]));
const spurNachEintrag = new Map(wortspuren.flatMap((w) => w.eintraege.map((e) => [e, w] as const)));

/** Wo ein Lehrbuch-Eintrag im Podcast zu hören ist. */
export const spurZu = (eintragId: string) => spurNachEintrag.get(eintragId);

/** Das Hörstück, in dem ein Satz vorkommt – viele Fundstellen liegen außerhalb der Hörstücke. */
const stueckNachSatz = new Map(hoerstuecke.flatMap((s) => s.saetze.map((z) => [z.id, s] as const)));
export const stueckMitSatz = (satzId: string) => stueckNachSatz.get(satzId);

/** Lehrbuch-Wörter, die in einem Satz gefunden wurden. */
const spurenNachSatz = new Map<string, { spur: Spur; stelle: Spurstelle }[]>();
for (const spur of wortspuren) {
  for (const stelle of spur.stellen) {
    const liste = spurenNachSatz.get(stelle.satz) ?? [];
    if (!liste.some((x) => x.spur === spur)) liste.push({ spur, stelle });
    spurenNachSatz.set(stelle.satz, liste);
  }
}
export const woerterImSatz = (satzId: string) => spurenNachSatz.get(satzId) ?? [];

/** Alle Tondateien – zum Speichern für unterwegs. */
export const tondateien: readonly string[] = [
  ...new Set([...hoerstuecke.map((s) => s.audio), ...wortspuren.flatMap((w) => w.stellen.map((s) => s.audio))]),
];
