// Übungen zu den Hörstücken und was die App sich dazu merkt (Fahrplan, Phase 4c).
//
// Geübt wird nur mit dem, was wirklich vorliegt: dem Ton und der wörtlichen deutschen
// Übersetzung. Die Wortspuren (vom Computer gefunden, noch nicht geprüft) kommen in
// keine Übung.

import type { Spurstelle } from '../data/podcast';
import type { Hoersatz, Hoerstueck } from '../types';
import { setzeTempo } from './hoerplayer';
import { speicher } from './speicher';

export type Hoerschritt =
  /** Ton → welche Übersetzung passt? */
  | { typ: 'verstehen'; satz: Hoersatz; optionen: Hoersatz[] }
  /** Übersetzung → an welcher Stelle wird das gesagt? */
  | { typ: 'finden'; satz: Hoersatz; optionen: Hoersatz[] }
  /** Ganzer Abschnitt → in welcher Reihenfolge? `optionen` sind gemischt. */
  | { typ: 'ordnen'; saetze: Hoersatz[]; optionen: Hoersatz[] };

export function mische<T>(liste: readonly T[], zufall: () => number = Math.random): T[] {
  const a = [...liste];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const laenge = (s: Hoersatz) => s.bis - s.von;

/** Zwei andere Sätze desselben Hörstücks – lieber ähnlich lange, sonst verrät die Länge die Antwort. */
function andere(satz: Hoersatz, stueck: Hoerstueck, zufall: () => number): Hoersatz[] {
  const rest = stueck.saetze.filter((s) => s.id !== satz.id && s.deutsch !== satz.deutsch);
  const nah = rest.sort((a, b) => Math.abs(laenge(a) - laenge(satz)) - Math.abs(laenge(b) - laenge(satz))).slice(0, 3);
  return mische(nah, zufall).slice(0, 2);
}

/** Drei bis vier Sätze hintereinander, zusammen möglichst unter 35 Sekunden. */
function folge(stueck: Hoerstueck, zufall: () => number): Hoersatz[] {
  const kandidaten = [4, 3].flatMap((n) =>
    stueck.saetze.slice(0, stueck.saetze.length - n + 1).map((_, i) => stueck.saetze.slice(i, i + n)),
  );
  const kurz = kandidaten.filter((k) => k[k.length - 1].bis - k[0].von <= 35);
  const wahl = kurz.length ? kurz : kandidaten;
  return wahl[Math.floor(zufall() * wahl.length)] ?? [];
}

/** Eine Übungsrunde: höchstens fünf Sätze verstehen, drei Stellen finden, einmal ordnen. */
export function baueHoeruebung(stueck: Hoerstueck, zufall: () => number = Math.random): Hoerschritt[] {
  const saetze = mische(stueck.saetze, zufall);
  const verstehen = saetze.slice(0, 5);
  // Zum Finden zuerst Sätze, die noch nicht dran waren.
  const finden = [...saetze.slice(5), ...mische(verstehen, zufall)].slice(0, 3);
  const mitOptionen = (typ: 'verstehen' | 'finden') => (satz: Hoersatz): Hoerschritt => ({
    typ,
    satz,
    optionen: mische([satz, ...andere(satz, stueck, zufall)], zufall),
  });
  const reihe = folge(stueck, zufall);
  let gemischt = mische(reihe, zufall);
  // Schon richtig sortiert wäre keine Aufgabe.
  if (gemischt.every((s, i) => s === reihe[i])) gemischt = [...reihe].reverse();
  return [
    ...verstehen.map(mitOptionen('verstehen')),
    ...finden.map(mitOptionen('finden')),
    ...(reihe.length >= 3 ? [{ typ: 'ordnen', saetze: reihe, optionen: gemischt } satisfies Hoerschritt] : []),
  ];
}

/** Der Satz, der zu einer Zeit im Hörstück gesprochen wird. */
export function satzBei(stueck: Hoerstueck, zeit: number): Hoersatz | undefined {
  return stueck.saetze.findLast((s) => s.von <= zeit + 0.05);
}

// --- Was die App sich merkt ----------------------------------------------------

export interface Hoergedaechtnis {
  /** Hörstücke, die einmal ganz angehört wurden, mit Zeitpunkt. */
  gehoert: Record<string, number>;
  tempo: number;
  /** „Mitprüfen“: Kennung einer Fundstelle → stimmt / stimmt nicht / weiß nicht. */
  urteile: Record<string, 'ja' | 'nein' | 'unsicher'>;
}

const leer = (): Hoergedaechtnis => ({ gehoert: {}, tempo: 1, urteile: {} });
const zustand = speicher<Hoergedaechtnis>('surayt.hoeren.v1', leer, (roh) => ({ ...leer(), ...(roh as Partial<Hoergedaechtnis>) }));
setzeTempo(zustand.lies().tempo);

export const useHoergedaechtnis = zustand.use;

export function merkeGehoert(id: string, jetzt = Date.now()) {
  const g = zustand.lies();
  if (!(id in g.gehoert)) zustand.setze({ ...g, gehoert: { ...g.gehoert, [id]: jetzt } });
}

export function waehleTempo(tempo: number) {
  setzeTempo(tempo);
  zustand.setze({ ...zustand.lies(), tempo });
}

/** So steht eine Fundstelle auch in der Datei mit den Wortspuren: Folge, Untertitel, Wort, Sekunde. */
export const stellenKennung = (wort: string, s: Spurstelle) => `${s.folge} ${s.zeit} ${wort} ${s.quelle}`;

/** Merkt sich eine Antwort beim Mitprüfen; `null` nimmt sie zurück. */
export function merkeUrteil(kennung: string, urteil: 'ja' | 'nein' | 'unsicher' | null) {
  const g = zustand.lies();
  const { [kennung]: _alt, ...uebrige } = g.urteile;
  zustand.setze({ ...g, urteile: urteil ? { ...uebrige, [kennung]: urteil } : uebrige });
}

/** Das Ergebnis zum Verschicken – diese Zeilen liest `npm run podcast -- <Folge> pruefung <Datei>` ein. */
export const pruefbericht = (g: Hoergedaechtnis) =>
  Object.entries(g.urteile)
    .filter(([, u]) => u !== 'unsicher')
    .map(([k, u]) => `${k} ${u}`)
    .join('\n');

/** Mit „Lernstand zurücksetzen“: was angehört wurde. Urteile und Tempo bleiben. */
export function hoerenZuruecksetzen() {
  zustand.setze({ ...zustand.lies(), gehoert: {} });
}
