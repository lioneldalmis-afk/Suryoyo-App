// Grammatik im Lernpfad (Fahrplan, Phase 3b, Schritt 1): Aus der Grammatik-Seite
// einer Lektion werden Grammatik-Einheiten. Jede erklärt ein Stück Grammatik
// wörtlich aus dem Lehrbuch (Überschrift, Absätze, Tabellen mit Aufnahmen) und
// übt gleich danach die Formen und Beispiele daraus.
//
// Alles Surayt kommt aus den Tabellen der Grammatik-Seite – auch die falschen
// Antwortmöglichkeiten: andere Formen derselben Tabelle („(wir) sind“ → na, nicht
// ne oder hatu). Zusammengesetzt wird nichts.

import { grammatikSeite } from '../data/grammatik';
import type { Eintrag, GrammatikEintrag, GrammatikSeite } from '../types';
import { geuebt, type Fortschritt } from './progress';
import { bauen, mische, MAX_BAUSTEINE, sprechen, type Schritt, type Zufall } from './session';
import { bausteineAus, woerter, zerlege } from './text';

/** So viele Formen und Beispiele übt eine Grammatik-Einheit höchstens. */
const HOECHSTENS = 10;
/** Weniger werden an die Einheit davor gehängt. */
const MINDESTENS = 3;

/**
 * Tabellen, in denen im Lehrbuch Formen und Beschriftungen gegeneinander
 * verrutscht sind (Fahrplan, Abschnitt 2, Nachtrag 21.11.2026: Plusquampräteritum
 * in Grammatik 12, „mtalfanlan“ in Grammatik 16). In der Erklärung stehen sie wie
 * im Lehrbuch, geübt wird mit ihnen nicht – sonst lernte man falsche Zuordnungen.
 */
export const VERRUTSCHT: ReadonlySet<string> = new Set(['1.12.3:13', '1.16.3:6']);

/**
 * Beispiele mit „aramäisch/assyrisch“ stehen bisher nur im Übersetzer (Fahrplan,
 * Abschnitt 7: Entscheidung zu den Bezeichnungen offen). In der Erklärung bleiben
 * die Tabellen wörtlich, geübt werden diese Sätze nicht.
 */
const BEZEICHNUNG = /aramä|assyr/i;

/** Ein Stück Erklärung: Überschriften und Absätze, dann die Tabellen dazu (Blöcke `von` bis vor `bis`). */
export interface Erklaerstueck {
  von: number;
  bis: number;
  /** Formen und Beispiele aus diesem Stück, die in der Einheit geübt werden. */
  eintraege: Eintrag[];
}

/** Der Stoff einer Grammatik-Einheit. */
export interface GrammatikStoff {
  seite: GrammatikSeite;
  /** Abschnitt des Lehrbuchs ohne „a)“, z. B. „Die Kopula“. */
  titel: string;
  /** Unterabschnitt, z. B. „Die allgemeine Reihe“. */
  untertitel?: string;
  /** Ist ein Abschnitt auf mehrere Einheiten verteilt: Teil [nr, anzahl]. */
  teil?: [number, number];
  /** Block der Abschnittsüberschrift („a) …“) – so findet der Reiter „Grammatik“ die Einheiten eines Abschnitts. */
  abschnitt: number;
  stuecke: Erklaerstueck[];
  eintraege: Eintrag[];
}

// --- Überschriften ------------------------------------------------------------------

/** „a) Die Kopula“ beginnt einen Abschnitt; „1. …“, „2) …“ oder „Grundzahlen:“ sind Unterabschnitte. */
const istAbschnitt = (text: string) => /^\s*[a-z]\)/.test(text);

/** „b) Pluralbildung:“ → „Pluralbildung“, „1. Die allgemeine Reihe“ → „Die allgemeine Reihe“. */
export function ohneNummer(text: string): string {
  return text
    .replace(/[\u{700}-\u{74F}\u{640}][\u{700}-\u{74F}\u{640}\u{300}-\u{36F}]*/gu, '')
    .replace(/^\s*(?:[a-z]\)|\d+\)|\d+\.)\s*/, '')
    .replace(/\s*\/\s*$/, '')
    .replace(/\s*:\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Die Abschnitte einer Grammatik-Seite („a) …“, „b) …“) mit ihren Blöcken; was vor dem ersten steht, gehört dazu. */
export function abschnitteDerSeite(seite: GrammatikSeite): { block: number; titel: string; von: number; bis: number }[] {
  const starts = seite.bloecke.flatMap((b, i) => (b.art === 'titel' && istAbschnitt(b.text) ? [i] : []));
  if (starts.length === 0) return [{ block: -1, titel: `Grammatik ${seite.lektion ?? ''}`.trim(), von: 0, bis: seite.bloecke.length }];
  return starts.map((block, k) => {
    const b = seite.bloecke[block];
    return {
      block,
      titel: b.art === 'titel' ? ohneNummer(b.text) : '',
      von: k === 0 ? 0 : block,
      bis: starts[k + 1] ?? seite.bloecke.length,
    };
  });
}

/** Abschnittsüberschrift (Block) für jeden Block der Seite, -1 vor der ersten. */
function abschnitte(seite: GrammatikSeite): number[] {
  let aktuell = -1;
  return seite.bloecke.map((b, i) => {
    if (b.art === 'titel' && istAbschnitt(b.text)) aktuell = i;
    return aktuell;
  });
}

/**
 * Unterüberschrift eines Blocks: eine Überschrift ohne „a)“ – oder ein Absatz, der
 * wie eine aussieht („1. Die Flexion des Präsens.“, fett „2. Die Flexion des
 * Präteritums“ am Anfang eines Absatzes).
 */
function unterueberschrift(seite: GrammatikSeite, i: number): string | undefined {
  const b = seite.bloecke[i];
  if (b.art === 'titel') return istAbschnitt(b.text) ? undefined : ohneNummer(b.text) || undefined;
  if (b.art !== 'absatz' || b.teile.length === 0) return undefined;
  const erstes = b.teile[0];
  if (erstes.fett && /^\s*\d+[.)]\s/.test(erstes.text)) return ohneNummer(erstes.text) || undefined;
  const text = b.teile.map((t) => t.text).join('');
  if (b.teile.every((t) => !t.sur && !t.syr) && text.length <= 60 && /^\s*\d+[.)]\s/.test(text)) {
    return ohneNummer(text.replace(/\.\s*$/, '')) || undefined;
  }
  return undefined;
}

const ZEITEN = /Plusquampräteritum|Präteritum|Präsens|Imperfekt|Futur|Imperativ|Infinitiv/;

/** Die Zeitform, um die es bei einer Verbtabelle geht – aus der nächsten Überschrift darüber, die eine nennt. */
function zeitformVon(seite: GrammatikSeite, block: number): string | undefined {
  for (let i = block; i >= 0; i--) {
    const b = seite.bloecke[i];
    const text = b.art === 'titel' ? b.text : unterueberschrift(seite, i);
    const zeit = text?.match(ZEITEN)?.[0];
    if (zeit) return zeit;
    if (b.art === 'titel' && istAbschnitt(b.text)) return undefined;
  }
  return undefined;
}

// --- Formen und Beispiele -------------------------------------------------------------

/** Kann ein Eintrag der Grammatik-Seite geübt werden? Nur aus Tabellen, mit deutscher Bedeutung. */
function uebbar(seite: GrammatikSeite, e: GrammatikEintrag): boolean {
  return (
    seite.bloecke[e.block]?.art === 'tabelle' &&
    e.deutsch.trim() !== '' &&
    !VERRUTSCHT.has(`${seite.id}:${e.block}`) &&
    !BEZEICHNUNG.test(e.deutsch)
  );
}

const gleich = (a: string, b: string) => a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();

/**
 * Person aus der Beschriftung einer Verbtabelle, als deutsches Pronomen:
 * „Singular, 1. Person (f.)“ → „ich (f.)“, „Plural, 3. Person (m.) / 3. Person (f.)“ → „sie (Pl.)“.
 */
export function pronomen(merkmal: string): string | null {
  const zahl = /\bPlural\b|\bPl\./.test(merkmal) ? 'pl' : /\bSingular\b|\bSg\./.test(merkmal) ? 'sg' : null;
  const personen = [...merkmal.matchAll(/(\d)\.\s?Person/g)].map((m) => m[1]);
  if (!zahl || personen.length === 0 || new Set(personen).size > 1) return null;
  const m = /\(m\.\)/.test(merkmal);
  const f = /\(f\.\)/.test(merkmal);
  const geschlecht = m && !f ? ' (m.)' : f && !m ? ' (f.)' : '';
  const person = personen[0];
  if (zahl === 'sg') {
    if (person === '1') return 'ich' + geschlecht;
    if (person === '2') return 'du' + geschlecht;
    return m && !f ? 'er' : f && !m ? 'sie (Sg.)' : 'er/sie';
  }
  return person === '1' ? 'wir' : person === '2' ? 'ihr' : 'sie (Pl.)';
}

/**
 * Was eine Form bedeutet, so beschriftet, dass jede Form einer Tabelle eindeutig ist:
 * Haben mehrere Formen derselben Tabelle dieselbe Bedeutung („schlafen“), kommt die
 * Beschriftung der Tabelle dazu – bei Verben als Pronomen („schlafen · du“), sonst
 * wörtlich („groß · f.Sg.“, „Lektion · Plural“). Stehen gleich beschriftete Formen
 * in verschiedenen Tabellen (Präsens und Präteritum desselben Verbs), kommt die
 * Überschrift der Tabelle dazu.
 */
function beschriftungen(seite: GrammatikSeite, liste: readonly GrammatikEintrag[]): Map<string, string> {
  const name = new Map<string, string>();
  for (const e of liste) {
    const doppelt = liste.some((x) => x !== e && x.block === e.block && x.deutsch === e.deutsch && !gleich(x.latein, e.latein));
    const zusatz = e.merkmal && (e.verb ? (pronomen(e.merkmal) ?? e.merkmal) : e.merkmal);
    name.set(e.id, doppelt && zusatz ? `${e.deutsch} · ${zusatz}` : e.deutsch);
  }
  // Dieselbe Beschriftung für verschiedene Verbformen in verschiedenen Tabellen (Präsens
  // und Präteritum desselben Verbs): Die ganze Tabelle bekommt ihre Zeitform dazu.
  const gruppen = new Map<string, GrammatikEintrag[]>();
  for (const e of liste) gruppen.set(name.get(e.id)!, [...(gruppen.get(name.get(e.id)!) ?? []), e]);
  const mitZeit = new Set<number>();
  for (const gruppe of gruppen.values()) {
    const bloecke = new Set(gruppe.map((e) => e.block));
    const formen = new Set(gruppe.map((e) => e.latein.normalize('NFC').toLowerCase()));
    if (bloecke.size > 1 && formen.size > 1) for (const e of gruppe) if (e.verb) mitZeit.add(e.block);
  }
  for (const block of mitZeit) {
    const zeit = zeitformVon(seite, block);
    if (!zeit) continue;
    for (const e of liste) if (e.block === block && e.verb) name.set(e.id, `${name.get(e.id)} (${zeit})`);
  }
  return name;
}

/** Aufbereitete Grammatik-Seite: die übbaren Einträge, als Einträge der App. */
interface Aufbereitet {
  seite: GrammatikSeite;
  /** Kennung → Eintrag der App (mit eindeutiger Beschriftung als `deutsch`). */
  eintrag: Map<string, Eintrag>;
  /** Kennung → Eintrag der Grammatik-Seite (mit Block und Merkmal). */
  quelle: Map<string, GrammatikEintrag>;
  /** Formen von Tabellen mit mindestens drei Formen (Kopula, Verbformen …), nach Block. */
  tabellen: Map<number, GrammatikEintrag[]>;
  /** Wort (klein) → Formen aus diesen Tabellen – für Lücken in den Beispielsätzen. */
  formen: Map<string, GrammatikEintrag[]>;
}

const aufbereitet = new WeakMap<GrammatikSeite, Aufbereitet>();

function bereite(seite: GrammatikSeite): Aufbereitet {
  let a = aufbereitet.get(seite);
  if (a) return a;
  const liste = seite.eintraege.filter((e) => uebbar(seite, e));
  const name = beschriftungen(seite, liste);
  const eintrag = new Map<string, Eintrag>();
  const quelle = new Map<string, GrammatikEintrag>();
  for (const g of liste) {
    quelle.set(g.id, g);
    eintrag.set(g.id, {
      id: g.id,
      latein: g.latein,
      syrisch: g.syrisch,
      deutsch: name.get(g.id)!,
      ...(g.audio && { audio: g.audio }),
      ...(g.audio2 && { audio2: g.audio2 }),
      ...(g.hinweis && { hinweis: g.hinweis }),
      lektion: seite.lektion ?? 0,
      art: g.art,
      quelle: g.quelle,
      tags: g.tags,
    });
  }
  const tabellen = new Map<number, GrammatikEintrag[]>();
  for (const g of liste) if (g.merkmal) tabellen.set(g.block, [...(tabellen.get(g.block) ?? []), g]);
  for (const [block, formen] of tabellen) {
    if (new Set(formen.map((g) => g.latein.normalize('NFC').toLowerCase())).size < 3) tabellen.delete(block);
  }
  const formen = new Map<string, GrammatikEintrag[]>();
  for (const liste of tabellen.values()) {
    for (const g of liste) {
      if (g.latein.includes(' ') || g.latein.startsWith('-')) continue;
      const k = schluessel(zerlege(g.latein).kern);
      formen.set(k, [...(formen.get(k) ?? []), g]);
    }
  }
  a = { seite, eintrag, quelle, tabellen, formen };
  aufbereitet.set(seite, a);
  return a;
}

const schluessel = (wort: string) => wort.normalize('NFC').toLowerCase();

// --- Einheiten ------------------------------------------------------------------------

/**
 * Erklärstücke: Überschriften und Absätze bis einschließlich der Tabellen danach.
 * Ein neuer Abschnitt („b) …“) beginnt immer ein neues Stück; Absätze, die nach
 * der letzten Tabelle eines Abschnitts noch kommen, gehören zum Stück davor.
 */
function erklaerstuecke(seite: GrammatikSeite): { von: number; bis: number }[] {
  const stuecke: { von: number; bis: number; mitTabelle: boolean }[] = [];
  let aktuell = { von: 0, bis: 0, mitTabelle: false };
  seite.bloecke.forEach((b, i) => {
    const abschnitt = b.art === 'titel' && istAbschnitt(b.text);
    if (i > aktuell.von && (abschnitt || (aktuell.mitTabelle && b.art !== 'tabelle'))) {
      stuecke.push({ ...aktuell, bis: i });
      aktuell = { von: i, bis: i, mitTabelle: false };
    }
    if (b.art === 'tabelle') aktuell.mitTabelle = true;
  });
  stuecke.push({ ...aktuell, bis: seite.bloecke.length });
  // Stücke ohne Tabelle, die nicht mit einem Abschnitt beginnen, ans vorige hängen.
  const zusammen: { von: number; bis: number }[] = [];
  for (const s of stuecke) {
    const b = seite.bloecke[s.von];
    const neuerAbschnitt = b?.art === 'titel' && istAbschnitt(b.text);
    if (!s.mitTabelle && !neuerAbschnitt && zusammen.length) zusammen[zusammen.length - 1].bis = s.bis;
    else zusammen.push({ von: s.von, bis: s.bis });
  }
  return zusammen;
}

interface Roh {
  abschnitt: number;
  stuecke: Erklaerstueck[];
}

const anzahl = (r: Roh) => r.stuecke.reduce((n, s) => n + s.eintraege.length, 0);

/** Gleichmäßig aufteilen: 21 Formen → 11 + 10. */
function teileAuf<T>(liste: readonly T[], hoechstens: number): T[][] {
  const n = Math.ceil(liste.length / hoechstens);
  return Array.from({ length: n }, (_, i) => liste.slice(Math.round((i * liste.length) / n), Math.round(((i + 1) * liste.length) / n)));
}

function zerteile(seite: GrammatikSeite): GrammatikStoff[] {
  const a = bereite(seite);
  const abschnittVon = abschnitte(seite);
  const proBlock = new Map<number, Eintrag[]>();
  for (const g of a.quelle.values()) proBlock.set(g.block, [...(proBlock.get(g.block) ?? []), a.eintrag.get(g.id)!]);

  // Erklärstücke mit ihren Einträgen; ein Stück gehört zum Abschnitt seiner ersten Tabelle.
  const stuecke = erklaerstuecke(seite).map(({ von, bis }) => {
    const eintraege: Eintrag[] = [];
    for (let i = von; i < bis; i++) eintraege.push(...(proBlock.get(i) ?? []));
    let erste = von;
    while (erste < bis - 1 && seite.bloecke[erste].art !== 'tabelle') erste++;
    return { von, bis, eintraege, abschnitt: abschnittVon[erste] };
  });

  // Einheiten: Stücke eines Abschnitts, bis `HOECHSTENS` Einträge erreicht sind.
  const roh: Roh[] = [];
  let aktuell: Roh | null = null;
  for (const s of stuecke) {
    if (aktuell && (aktuell.abschnitt !== s.abschnitt || (anzahl(aktuell) > 0 && anzahl(aktuell) + s.eintraege.length > HOECHSTENS))) {
      roh.push(aktuell);
      aktuell = null;
    }
    if (s.eintraege.length > HOECHSTENS) {
      // Ein Stück mit sehr vielen Formen (z. B. 21 Adjektivformen): Die Erklärung
      // steht in jeder Einheit, die Formen werden aufgeteilt.
      if (aktuell) roh.push(aktuell);
      aktuell = null;
      for (const teil of teileAuf(s.eintraege, HOECHSTENS)) {
        roh.push({ abschnitt: s.abschnitt, stuecke: [{ von: s.von, bis: s.bis, eintraege: teil }] });
      }
      continue;
    }
    aktuell ??= { abschnitt: s.abschnitt, stuecke: [] };
    aktuell.stuecke.push({ von: s.von, bis: s.bis, eintraege: s.eintraege });
  }
  if (aktuell) roh.push(aktuell);

  // Zu kleine Einheiten an die vorige hängen (die erste an die nächste).
  for (let i = roh.length - 1; i >= 0 && roh.length > 1; i--) {
    if (anzahl(roh[i]) >= MINDESTENS) continue;
    const [klein] = roh.splice(i, 1);
    if (i > 0) roh[i - 1].stuecke.push(...klein.stuecke);
    else roh[0].stuecke.unshift(...klein.stuecke);
  }

  const stoffe = roh
    .filter((r) => anzahl(r) > 0)
    .map((r): GrammatikStoff => {
      const titelBlock = r.abschnitt >= 0 ? seite.bloecke[r.abschnitt] : undefined;
      // Unterabschnitt: die letzte Überschrift ohne „a)“ zwischen Abschnitt und erster Tabelle der Einheit.
      let untertitel: string | undefined;
      const bloecke = r.stuecke.flatMap((s) => Array.from({ length: s.bis - s.von }, (_, k) => s.von + k));
      const ersteTabelle = bloecke.find((i) => seite.bloecke[i].art === 'tabelle') ?? r.stuecke[0].von;
      for (let i = ersteTabelle; i > r.abschnitt && !untertitel; i--) untertitel = unterueberschrift(seite, i);
      const titel = titelBlock?.art === 'titel' ? ohneNummer(titelBlock.text) : (untertitel ?? `Grammatik ${seite.lektion}`);
      return {
        seite,
        titel,
        ...(untertitel && untertitel !== titel && { untertitel }),
        abschnitt: r.abschnitt,
        stuecke: r.stuecke,
        eintraege: r.stuecke.flatMap((s) => s.eintraege),
      };
    });

  // Teile durchzählen, wenn ein Abschnitt (mit Unterabschnitt) mehrere Einheiten hat.
  const schluesselVon = (s: GrammatikStoff) => `${s.abschnitt}|${s.untertitel ?? ''}`;
  for (const s of stoffe) {
    const gleiche = stoffe.filter((x) => schluesselVon(x) === schluesselVon(s));
    if (gleiche.length > 1) s.teil = [gleiche.indexOf(s) + 1, gleiche.length];
  }
  return stoffe;
}

const gemerkt = new Map<number, GrammatikStoff[]>();

/** Die Grammatik-Einheiten einer Lektion in der Reihenfolge des Lehrbuchs (leer, wenn sie keine Grammatik hat). */
export function grammatikStoffe(nr: number): GrammatikStoff[] {
  let stoffe = gemerkt.get(nr);
  if (!stoffe) {
    const seite = grammatikSeite(nr);
    gemerkt.set(nr, (stoffe = seite ? zerteile(seite) : []));
  }
  return stoffe;
}

/** Überschrift einer Grammatik-Einheit, z. B. „Pluralbildung · Maskuline Substantive (Teil 2 von 3)“. */
export function stoffTitel(s: GrammatikStoff): string {
  return `${s.titel}${s.untertitel ? ` · ${s.untertitel}` : ''}${s.teil ? ` (Teil ${s.teil[0]} von ${s.teil[1]})` : ''}`;
}

/** Alle Einträge, die in Grammatik-Einheiten geübt werden, nach Kennung – mit den anderen Einträgen ihrer Einheit. */
const stoffVon = new Map<string, GrammatikStoff>();
export function grammatikStoffVon(id: string, nr: number): GrammatikStoff | undefined {
  if (!stoffVon.has(id)) for (const s of grammatikStoffe(nr)) for (const e of s.eintraege) stoffVon.set(e.id, s);
  return stoffVon.get(id);
}

// --- Aufgaben -----------------------------------------------------------------------------

/**
 * Antwortmöglichkeiten: der richtige Eintrag und bis zu drei andere – nie zwei mit
 * derselben Bedeutung oder derselben Schreibweise (sonst wären zwei richtig).
 * `kandidaten` in der Reihenfolge, in der sie bevorzugt werden.
 */
function auswahl(ziel: Eintrag, kandidaten: readonly Eintrag[][], zufall: Zufall, anzahl = 4): Eintrag[] {
  const bedeutungen = new Set([schluessel(ziel.deutsch)]);
  const formen = new Set([schluessel(ziel.latein)]);
  const gewaehlt: Eintrag[] = [];
  for (const gruppe of kandidaten) {
    for (const k of mische(gruppe, zufall)) {
      if (gewaehlt.length === anzahl - 1) break;
      if (bedeutungen.has(schluessel(k.deutsch)) || formen.has(schluessel(k.latein))) continue;
      bedeutungen.add(schluessel(k.deutsch));
      formen.add(schluessel(k.latein));
      gewaehlt.push(k);
    }
  }
  return mische([ziel, ...gewaehlt], zufall);
}

/** Merkmal ohne Geschlecht: „Singular, 1. Person (m.)“ → „Singular, 1. Person“. */
const ohneGeschlecht = (merkmal: string) =>
  merkmal
    .replace(/\s*\/.*$/, '')
    .replace(/\s*\((?:m|f)\.\)/g, '')
    .trim();

/**
 * Falsche Formen für eine Lücke: andere Formen derselben Tabelle. Bei Personen
 * (Kopula, Verbformen) nur solche, die sich in Person oder Zahl unterscheiden –
 * ob „ich“ ein Junge oder ein Mädchen ist, verrät der deutsche Satz nicht. Bei
 * Adjektiven und Nomen zählt das Geschlecht: „der große Bruder“ – rabo, nicht rabṯo.
 */
function falscheFormen(form: GrammatikEintrag, a: Aufbereitet, zufall: Zufall): GrammatikEintrag[] {
  const tabelle = a.tabellen.get(form.block) ?? [];
  const merkmal = form.merkmal ?? '';
  const person = /Person/.test(merkmal);
  const moeglich = tabelle.filter(
    (g) =>
      !gleich(zerlege(g.latein).kern, zerlege(form.latein).kern) &&
      !g.latein.startsWith('-') &&
      (person ? ohneGeschlecht(g.merkmal ?? '') !== ohneGeschlecht(merkmal) : g.merkmal !== merkmal || g.deutsch !== form.deutsch),
  );
  // Andere Formen desselben Wortes zuerst (rabṯo, rabe zu rabo), dann andere Wörter der Tabelle.
  return [...mische(moeglich.filter((g) => g.deutsch === form.deutsch), zufall), ...mische(moeglich.filter((g) => g.deutsch !== form.deutsch), zufall)];
}

/**
 * Lücke in einem Beispielsatz: Es fehlt eine Form aus einer Tabelle derselben
 * Seite („gawire ___“ – wir sind verheiratet), zur Wahl stehen andere Formen derselben Tabelle.
 */
export function grammatikLuecke(e: Eintrag, seite: GrammatikSeite, zufall: Zufall, thema?: string): Schritt | null {
  const a = bereite(seite);
  const teile = woerter(e.latein);
  if (teile.length < 2) return null;
  const moeglich = teile
    .map((t, i) => ({ i, kern: zerlege(t).kern }))
    .filter(({ kern }) => kern && /^\p{Ll}/u.test(kern) && a.formen.has(schluessel(kern)));
  for (const { i, kern } of mische(moeglich, zufall)) {
    const form = a.formen.get(schluessel(kern))![0];
    const falsche: string[] = [];
    for (const g of falscheFormen(form, a, zufall)) {
      const k = zerlege(g.latein).kern.normalize('NFC');
      if (falsche.length < 3 && !falsche.some((x) => gleich(x, k)) && !gleich(k, kern)) falsche.push(k);
    }
    if (falsche.length < 2) continue;
    const loesung = kern.normalize('NFC');
    return {
      typ: 'luecke',
      eintrag: e,
      teile,
      luecke: i,
      loesung,
      optionen: mische([loesung, ...falsche], zufall),
      ...(thema && { thema }),
      frage: 'Welche Form fehlt?',
    };
  }
  return null;
}

export interface GrammatikOptionen {
  /** Wörter und Sätze der Lektion – für die Bausteine beim Satzbauen. */
  vorrat?: readonly Eintrag[];
  /** Nachsprechen-Aufgabe einbauen? */
  sprechen?: boolean;
}

/**
 * Übungsrunde einer Grammatik-Einheit: Erst kommt ein Stück Erklärung, dann wird
 * geübt, was darin steht – Formen („Welche Form passt? (wir) sind“) und Beispiele
 * (hören: Was bedeutet das?). Danach kommt jede Form und jedes Beispiel ein zweites
 * Mal, andersherum: Was für eine Form ist das? Welche Form fehlt im Satz?
 */
export function baueGrammatikEinheit(
  stoff: GrammatikStoff,
  _f: Fortschritt,
  optionen: GrammatikOptionen = {},
  zufall: Zufall = Math.random,
): Schritt[] {
  const a = bereite(stoff.seite);
  const thema = `Grammatik · ${stoff.titel}`;
  const alle = stoff.eintraege;
  const seiteAlle = [...a.eintrag.values()];
  const form = (e: Eintrag) => {
    const g = a.quelle.get(e.id);
    return g && a.tabellen.has(g.block) ? g : undefined;
  };
  /** Andere Formen derselben Tabelle zuerst (dieselbe Bedeutung zuerst), dann die übrigen der Einheit und der Seite. */
  const kandidaten = (e: Eintrag): Eintrag[][] => {
    const g = a.quelle.get(e.id)!;
    const tabelle = (a.tabellen.get(g.block) ?? []).map((x) => a.eintrag.get(x.id)!).filter((x) => x.id !== e.id);
    const gleicheBedeutung = tabelle.filter((x) => a.quelle.get(x.id)!.deutsch === g.deutsch);
    const gleicheArt = (x: Eintrag) => x.id !== e.id && x.art === e.art;
    return [gleicheBedeutung, tabelle, alle.filter(gleicheArt), seiteAlle.filter(gleicheArt), alle.filter((x) => x.id !== e.id)];
  };

  const schritte: Schritt[] = [];

  // Erster Durchgang: Erklärstück für Erklärstück.
  stoff.stuecke.forEach((s, i) => {
    schritte.push({
      typ: 'erklaerung',
      eintrag: { ...(s.eintraege[0] ?? alle[0]), id: `erklaerung:${stoff.seite.id}:${s.von}` },
      titel: stoffTitel(stoff),
      bloecke: stoff.seite.bloecke.slice(s.von, s.bis),
      nr: i + 1,
      anzahl: stoff.stuecke.length,
    });
    for (const e of mische(s.eintraege, zufall)) {
      if (form(e)) {
        schritte.push({ typ: 'wahl', eintrag: e, richtung: 'de-sur', optionen: auswahl(e, kandidaten(e), zufall), thema, frage: 'Welche Form passt?' });
      } else if (e.audio) {
        schritte.push({ typ: 'hoeren', eintrag: e, optionen: auswahl(e, kandidaten(e), zufall), thema });
      } else {
        schritte.push({ typ: 'wahl', eintrag: e, richtung: 'sur-de', optionen: auswahl(e, kandidaten(e), zufall), thema });
      }
    }
  });

  // Zweiter Durchgang, gemischt: andersherum.
  const zweite = mische(alle, zufall).map((e): Schritt => {
    if (form(e)) {
      return { typ: 'wahl', eintrag: e, richtung: 'sur-de', optionen: auswahl(e, kandidaten(e), zufall), thema, frage: 'Was für eine Form ist das?' };
    }
    const luecke = grammatikLuecke(e, stoff.seite, zufall, thema);
    if (luecke) return luecke;
    const vorrat = [...alle, ...seiteAlle, ...(optionen.vorrat ?? [])];
    // Gebaut werden nur Sätze und Wortgruppen – nicht „grošo (grš I)“ (Infinitiv mit Wurzel).
    const baubar = !/[()]/.test(e.latein) && bausteineAus(e.latein).length <= MAX_BAUSTEINE;
    const gebaut = baubar ? bauen(e, vorrat, zufall) : null;
    if (gebaut) return { ...gebaut, thema } as Schritt;
    return { typ: 'wahl', eintrag: e, richtung: 'de-sur', optionen: auswahl(e, kandidaten(e), zufall), thema };
  });
  schritte.push(...zweite);

  if (optionen.sprechen) {
    const satz = mische(
      alle.filter((e) => e.audio && !form(e) && bausteineAus(e.latein).length >= 2),
      zufall,
    )[0];
    const s = satz && sprechen(satz);
    if (s) schritte.push(s);
  }
  return schritte;
}

/** Ist eine Grammatik-Einheit geschafft? Wie jede Einheit: Jede Form und jedes Beispiel wurde einmal geübt. */
export const stoffGeschafft = (s: GrammatikStoff, f: Fortschritt) => s.eintraege.every((e) => geuebt(f, e.id));

/** Für Wiederholungen im Karteikasten: die Einträge, aus denen die Antwortmöglichkeiten kommen. */
export function grammatikVorrat(e: Eintrag): readonly Eintrag[] | undefined {
  const s = grammatikStoffVon(e.id, e.lektion);
  return s && [...bereite(s.seite).eintrag.values()];
}

/** Kennung eines Grammatik-Eintrags? („L04-G-…“) */
export const istGrammatik = (id: string) => /^L\d+-G-/.test(id);
