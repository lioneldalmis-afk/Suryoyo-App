// Grammatik im Lernpfad (Fahrplan, Phase 3b, Schritt 1): Kommen Erklärungen und
// Übungen wörtlich aus der Grammatik des Lehrbuchs? Ist jede Aufgabe eindeutig?
// Erwartete Surayt-Formen werden aus den Tabellen gelesen, nicht von Hand geschrieben.

import { describe, expect, it } from 'vitest';
import grammatikJson from '../data/grammatik.json';
import { verfuegbar, vorratFuer } from '../data';
import { ganzeGrammatik, grammatikSeite, lektionsGrammatik } from '../data/grammatik';
import type { Grammatik, GrammatikEintrag, GrammatikSeite } from '../types';
import { baueEinheit, einheiten, einheitenZustand, faellige, karteikasten, lernstoff } from './einheiten';
import {
  abschnitteDerSeite,
  baueGrammatikEinheit,
  grammatikLuecke,
  grammatikStoffe,
  pronomen,
  VERRUTSCHT,
  type GrammatikStoff,
} from './grammatikeinheiten';
import { lernreihenfolge, type Schritt } from './session';
import { geuebtAm, zufall } from './testhilfe';
import { tagNummer } from './zeit';

const lektionen = [...verfuegbar.values()].filter((l) => grammatikSeite(l.nr));
const alleStoffe = lektionen.flatMap((l) => grammatikStoffe(l.nr));
const quelle = (s: GrammatikSeite, id: string) => s.eintraege.find((e) => e.id === id)!;
const MITTAG = new Date(2026, 11, 1, 12).getTime();

describe('Grammatik-Daten', () => {
  it('die Grammatik der Lektionen in der App steckt im App-Code, der Rest wird im Übersetzer geladen', () => {
    expect(lektionsGrammatik.seiten.map((s) => s.lektion)).toEqual(
      [...verfuegbar.keys()].filter((nr) => nr >= 3),
    );
    const ganz = ganzeGrammatik(grammatikJson as unknown as Grammatik);
    // Lehrbuch-Reihenfolge: Lektionen 3–16, Surcofo, Formentabellen, Grammatik von Level B
    expect(ganz.seiten.slice(0, lektionsGrammatik.seiten.length)).toEqual(lektionsGrammatik.seiten);
    expect(ganz.seiten[lektionsGrammatik.seiten.length].id).toBe('1.17');
    const kennungen = ganz.seiten.flatMap((s) => s.eintraege.map((e) => e.id));
    expect(new Set(kennungen).size).toBe(kennungen.length);
  });

  it('die beiden Tabellen mit verrutschten Beschriftungen sind noch dort, wo sie waren', () => {
    // Grammatik 12, Plusquampräteritum: Bei „1. Person (m.)“ steht die Form mit der Endung,
    // die im Präteritum (Grammatik 8) bei „du (f.)“ steht.
    const g12 = grammatikSeite(12)!;
    const g8 = grammatikSeite(8)!;
    expect(VERRUTSCHT.has('1.12.3:13') && g12.bloecke[13].art).toBe('tabelle');
    const ich = g12.eintraege.find((e) => e.block === 13 && e.merkmal === 'Singular, 1. Person (m.)')!;
    const duF = g8.eintraege.find((e) => e.deutsch === 'du (f.) zogst')!;
    expect(ich.latein.slice(-3)).toBe(duF.latein.slice(-3));
    // Grammatik 16: „2. Person (f.)“ und „1. Person“ in einer Zeile
    const g16 = grammatikSeite(16)!;
    expect(VERRUTSCHT.has('1.16.3:6')).toBe(true);
    expect(g16.eintraege.some((e) => e.block === 6 && e.merkmal === 'Plural, 2. Person (f.) / 1. Person')).toBe(true);
  });
});

describe('Grammatik-Einheiten', () => {
  it('jede Lektion mit Grammatik hat Grammatik-Einheiten, jeder Abschnitt kommt vor', () => {
    expect(lektionen.map((l) => l.nr)).toEqual(Array.from({ length: 14 }, (_, i) => i + 3));
    for (const l of lektionen) {
      const stoffe = grammatikStoffe(l.nr);
      expect(stoffe.length, `Lektion ${l.nr}`).toBeGreaterThan(0);
      for (const s of stoffe) {
        expect(s.eintraege.length, s.titel).toBeGreaterThanOrEqual(3);
        expect(s.eintraege.length, s.titel).toBeLessThanOrEqual(13);
        expect(s.titel, `Lektion ${l.nr}`).not.toMatch(/^\s*[a-z]\)|:$/);
      }
      // Alle Blöcke der Seite werden in den Einheiten erklärt.
      const seite = grammatikSeite(l.nr)!;
      const erklaert = new Set(stoffe.flatMap((s) => s.stuecke.flatMap((st) => Array.from({ length: st.bis - st.von }, (_, k) => st.von + k))));
      expect(erklaert.size, `Lektion ${l.nr}`).toBe(seite.bloecke.length);
    }
  });

  it('üben Formen und Beispiele wörtlich aus den Tabellen – jede nur einmal', () => {
    const gesehen = new Set<string>();
    for (const s of alleStoffe) {
      for (const e of s.eintraege) {
        expect(gesehen.has(e.id), e.id).toBe(false);
        gesehen.add(e.id);
        const g = quelle(s.seite, e.id);
        expect(s.seite.bloecke[g.block].art).toBe('tabelle');
        expect(e.latein).toBe(g.latein);
        expect(e.syrisch).toBe(g.syrisch);
        expect(e.audio).toBe(g.audio);
        // Die Bedeutung ist die des Lehrbuchs – höchstens mit der Beschriftung der Tabelle oder der Zeitform dazu.
        expect(e.deutsch.startsWith(g.deutsch), e.id).toBe(true);
        expect(e.deutsch === g.deutsch || / · | \((?:Präsens|Präteritum|Imperfekt|Futur)\)$/.test(e.deutsch), e.deutsch).toBe(true);
      }
    }
    expect(gesehen.size).toBeGreaterThan(500);
  });

  it('keine Übungen aus verrutschten Tabellen und keine mit Bezeichnungen der Volksgruppe', () => {
    for (const s of alleStoffe) {
      for (const e of s.eintraege) {
        const g = quelle(s.seite, e.id);
        expect(VERRUTSCHT.has(`${s.seite.id}:${g.block}`), e.id).toBe(false);
        expect(e.deutsch).not.toMatch(/aramä|assyr/i);
      }
    }
  });

  it('Formen derselben Tabelle sind eindeutig beschriftet', () => {
    // Gleich beschriftet sind nur Formen, die das Lehrbuch als gleichwertig nebeneinanderstellt
    // (drei Pluralformen für „Küche“) – solche stehen nie zusammen zur Wahl (siehe unten).
    for (const s of alleStoffe) {
      const proTabelle = new Map<number, GrammatikEintrag[]>();
      for (const e of s.eintraege) {
        const g = quelle(s.seite, e.id);
        if (g.merkmal) proTabelle.set(g.block, [...(proTabelle.get(g.block) ?? []), g]);
      }
      const name = new Map(s.eintraege.map((e) => [e.id, e.deutsch]));
      for (const formen of proTabelle.values()) {
        const merkmale = new Map<string, Set<string>>();
        for (const g of formen) merkmale.set(name.get(g.id)!, (merkmale.get(name.get(g.id)!) ?? new Set()).add(`${g.deutsch}|${g.merkmal}`));
        for (const [deutsch, m] of merkmale) expect(m.size, `${s.seite.id}: ${deutsch}`).toBe(1);
      }
    }
  });

  it('Verbformen aus Präsens und Präteritum desselben Verbs tragen ihre Zeitform', () => {
    const g13 = grammatikStoffe(13).flatMap((s) => s.eintraege);
    const mitZeit = g13.filter((e) => / \((Präsens|Präteritum)\)$/.test(e.deutsch));
    expect(mitZeit.length).toBe(16);
    expect(new Set(mitZeit.map((e) => e.deutsch)).size).toBe(16);
  });

  it('Person aus der Beschriftung der Verbtabellen', () => {
    expect(pronomen('Singular, 1. Person (m.)')).toBe('ich (m.)');
    expect(pronomen('Singular, 1. Person (f.)')).toBe('ich (f.)');
    expect(pronomen('Singular, 2. Person')).toBe('du');
    expect(pronomen('Singular, 3. Person (m.)')).toBe('er');
    expect(pronomen('Singular, 3. Person (f.)')).toBe('sie (Sg.)');
    expect(pronomen('Plural, 1. Person (m.) / 1. Person (f.)')).toBe('wir');
    expect(pronomen('Plural, 2. Person')).toBe('ihr');
    expect(pronomen('Plural, 3. Person (m.) / 3. Person (f.)')).toBe('sie (Pl.)');
    expect(pronomen('Plural, 2. Person (f.) / 1. Person')).toBeNull();
    expect(pronomen('m.Sg.')).toBeNull();
  });

  it('der Reiter „Grammatik“ findet jeden Abschnitt', () => {
    for (const l of lektionen) {
      const seite = grammatikSeite(l.nr)!;
      const abschnitte = abschnitteDerSeite(seite);
      expect(abschnitte[0].von).toBe(0);
      expect(abschnitte.at(-1)!.bis).toBe(seite.bloecke.length);
      for (const a of abschnitte) expect(a.titel, `Lektion ${l.nr}`).not.toBe('');
    }
  });
});

describe('Grammatik im Lernpfad', () => {
  it('Grammatik-Einheiten stehen zwischen den Text-Einheiten, nie am Anfang, in Lehrbuch-Reihenfolge', () => {
    for (const l of lektionen) {
      const liste = einheiten(l);
      const g = liste.filter((e) => e.grammatik);
      expect(g.map((e) => e.grammatik), `Lektion ${l.nr}`).toEqual(grammatikStoffe(l.nr));
      expect(liste[0].grammatik, `Lektion ${l.nr}`).toBeUndefined();
      // Nach der letzten Grammatik-Einheit kommt kein Satz aus dem Text mehr, nur noch Wörter.
      const letzteText = liste.map((e) => !e.grammatik && e.eintraege.some((x) => x.art === 'satz')).lastIndexOf(true);
      expect(liste.findIndex((e) => e.grammatik), `Lektion ${l.nr}`).toBeLessThan(letzteText + 1);
    }
  });

  it('eine Lektion ist erst fertig, wenn auch die Grammatik geübt ist', () => {
    const l4 = verfuegbar.get(4)!;
    const nurText = geuebtAm(lernreihenfolge(l4).map((e) => e.id), MITTAG);
    const zustand = einheitenZustand(l4, nurText);
    expect(zustand.filter((z) => z !== 'fertig').length).toBe(grammatikStoffe(4).length);
    const alles = geuebtAm(lernstoff(l4).map((e) => e.id), MITTAG);
    expect(einheitenZustand(l4, alles).every((z) => z === 'fertig')).toBe(true);
  });

  it('geübte Grammatik kommt in den Karteikasten – mit Antwortmöglichkeiten aus derselben Grammatik-Seite', () => {
    const l7 = verfuegbar.get(7)!;
    const form = grammatikStoffe(7)[0].eintraege[0];
    const f = geuebtAm([form.id], MITTAG - 2 * 86_400_000);
    expect(faellige([l7], f, tagNummer(MITTAG)).map((e) => e.id)).toEqual([form.id]);
    expect(karteikasten([l7], f, tagNummer(MITTAG)).gesamt).toBe(1);
    const vorrat = vorratFuer(form);
    const seite = grammatikSeite(7)!;
    expect(vorrat.every((e) => seite.eintraege.some((g) => g.id === e.id))).toBe(true);
  });
});

/** Was in einer Aufgabe als Surayt zu sehen ist. */
function suraytIn(s: Schritt): string[] {
  switch (s.typ) {
    case 'wahl':
    case 'hoeren':
    case 'paar':
      return [s.eintrag.latein, ...s.optionen.map((o) => o.latein)];
    case 'luecke':
      return [s.eintrag.latein, ...s.optionen];
    case 'bauen':
      return [s.eintrag.latein, ...s.bausteine.map((b) => b.text)];
    default:
      return [s.eintrag.latein];
  }
}

describe('Übungsrunde einer Grammatik-Einheit', () => {
  const runden = (stoff: GrammatikStoff) => Array.from({ length: 8 }, (_, i) => baueGrammatikEinheit(stoff, {}, {}, zufall(i)));

  it('erklärt erst, dann wird jede Form und jedes Beispiel zweimal geübt', () => {
    for (const stoff of alleStoffe) {
      const runde = baueGrammatikEinheit(stoff, {}, {}, zufall(1));
      expect(runde[0].typ, stoff.titel).toBe('erklaerung');
      expect(runde.filter((s) => s.typ === 'erklaerung').length).toBe(stoff.stuecke.length);
      for (const e of stoff.eintraege) {
        expect(runde.filter((s) => s.typ !== 'erklaerung' && s.eintrag.id === e.id).length, e.id).toBe(2);
      }
      // Die Erklärung ist ein Stück der Seite, wörtlich.
      for (const s of runde) {
        if (s.typ !== 'erklaerung') continue;
        const st = stoff.stuecke[s.nr - 1];
        expect(s.bloecke).toEqual(stoff.seite.bloecke.slice(st.von, st.bis));
      }
    }
  });

  it('nie zwei richtige Antworten: keine zwei Möglichkeiten mit gleicher Bedeutung oder Schreibweise', () => {
    for (const stoff of alleStoffe) {
      for (const runde of runden(stoff)) {
        for (const s of runde) {
          if (s.typ !== 'wahl' && s.typ !== 'hoeren') continue;
          expect(s.optionen).toContain(s.eintrag);
          expect(s.optionen.length, s.eintrag.id).toBeGreaterThanOrEqual(2);
          const de = s.optionen.map((o) => o.deutsch.toLowerCase());
          const sur = s.optionen.map((o) => o.latein.normalize('NFC').toLowerCase());
          expect(new Set(de).size, de.join(' | ')).toBe(de.length);
          expect(new Set(sur).size, sur.join(' | ')).toBe(sur.length);
        }
      }
    }
  });

  it('alles Surayt in den Aufgaben steht so in der Grammatik oder der Lektion', () => {
    for (const l of lektionen) {
      const seite = grammatikSeite(l.nr)!;
      const woerter = new Set(
        [...seite.eintraege, ...lernreihenfolge(l)].flatMap((e) => [e.latein, ...e.latein.split(/\s+/)]).map((w) => w.replace(/[.,!?;:]+$/u, '').normalize('NFC')),
      );
      for (const stoff of grammatikStoffe(l.nr)) {
        for (const s of baueGrammatikEinheit(stoff, {}, { vorrat: vorratFuer(stoff.eintraege[0]) }, zufall(l.nr))) {
          for (const text of suraytIn(s)) {
            expect(woerter.has(text.replace(/[.,!?;:]+$/u, '').normalize('NFC')), `${stoff.titel}: ${text}`).toBe(true);
          }
        }
      }
    }
  });

  it('Lücken: Es fehlt eine Form aus einer Tabelle, zur Wahl stehen Formen derselben Tabelle', () => {
    let anzahl = 0;
    for (const stoff of alleStoffe) {
      const tabelleVon = new Map<string, GrammatikEintrag>(
        stoff.seite.eintraege.filter((g) => g.merkmal).map((g) => [g.latein.normalize('NFC').toLowerCase(), g]),
      );
      for (const runde of runden(stoff)) {
        for (const s of runde) {
          if (s.typ !== 'luecke') continue;
          anzahl++;
          expect(s.optionen).toContain(s.loesung);
          expect(new Set(s.optionen).size).toBe(s.optionen.length);
          const form = tabelleVon.get(s.loesung.toLowerCase())!;
          expect(form, s.loesung).toBeDefined();
          for (const o of s.optionen) {
            const g = tabelleVon.get(o.toLowerCase())!;
            expect(g?.block, o).toBe(form.block);
            // Bei Personen nie dieselbe Person mit anderem Geschlecht – das verrät der deutsche Satz nicht.
            if (o !== s.loesung && /Person/.test(form.merkmal!)) {
              const ohne = (m: string) => m.replace(/\s*\/.*$/, '').replace(/\s*\((?:m|f)\.\)/g, '');
              expect(ohne(g.merkmal!), `${s.eintrag.latein}: ${o}`).not.toBe(ohne(form.merkmal!));
            }
          }
        }
      }
    }
    expect(anzahl).toBeGreaterThan(50);
  });

  it('Kopula: „wir sind verheiratet“ – die Lücke ist die Form für „wir“ aus der Tabelle', () => {
    const seite = grammatikSeite(4)!;
    const beispiel = grammatikStoffe(4)
      .flatMap((s) => s.eintraege)
      .find((e) => e.deutsch === 'wir sind verheiratet')!;
    const wir = seite.eintraege.find((e) => e.deutsch === '(wir) sind')!;
    for (let i = 0; i < 10; i++) {
      const s = grammatikLuecke(beispiel, seite, zufall(i));
      expect(s).toMatchObject({ typ: 'luecke', loesung: wir.latein });
    }
  });

  it('läuft über baueEinheit wie jede andere Einheit', () => {
    const l4 = verfuegbar.get(4)!;
    const einheit = einheiten(l4).find((e) => e.grammatik)!;
    const runde = baueEinheit(einheit, {}, { vorratFuer, sprechen: true }, zufall(3));
    expect(runde[0].typ).toBe('erklaerung');
    expect(runde.at(-1)!.typ).toBe('sprechen');
  });
});
