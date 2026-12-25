// Podcast (Phase 4c): Daten, Übungen und Wege in der App.

import { describe, expect, it } from 'vitest';
import { alleLektionen } from '../data';
import glossarJson from '../data/glossar.json';
import { folgen, hoerstuecke, spurZu, stueckMitSatz, tondateien, woerterImSatz, wortspuren } from '../data/podcast';
import type { GrossesGlossar } from '../types';
import { baueHoeruebung, mische, pruefbericht, satzBei, stellenKennung } from './hoeren';
import { nachRunde, type Motivation } from './motivation';
import { alleAbzeichen } from './abzeichen';
import { href, parse } from './router';

const glossar = glossarJson as unknown as GrossesGlossar;
/** Welche Tondateien es gibt (nur die Namen, geladen wird nichts). */
const mp3s = Object.keys(import.meta.glob('../../public/podcast/*.mp3', { query: '?url' })).map((n) => n.replace('../../public/', ''));

interface Plan {
  id: string;
  stuecke: { titel: string }[];
  ohne_wortspuren?: string[];
}
interface Gefunden {
  spuren: { id: string; stellen: { untertitel: string; von: number; geprueft?: boolean }[] }[];
}
const inhalte = import.meta.glob<Plan & Gefunden>('../../inhalte/podcast/*.json', { eager: true, import: 'default' });
const plaene = Object.keys(inhalte).filter((n) => !n.endsWith('-wortspuren.json'));
const lies = (n: string) => inhalte[n];
const quellen = import.meta.glob<string>(['./*.ts', '../screens/Hoeruebung.tsx'], { eager: true, import: 'default', query: '?raw' });

/** Fester „Zufall“, damit die Tests immer gleich laufen. */
function wuerfel(saat: number) {
  let x = saat;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

describe('Podcast-Daten', () => {
  it('hat jede Tondatei und keine übrig', () => {
    expect(mp3s.sort()).toEqual([...tondateien].sort());
  });

  it('nimmt alle geplanten Hörstücke jeder Folge auf', () => {
    for (const n of plaene) {
      const plan = lies(n);
      const folge = folgen.find((f) => f.id === plan.id)!;
      expect(folge.stuecke.map((s) => s.titel)).toEqual(plan.stuecke.map((s) => s.titel));
    }
  });

  it('hat Zeiten, die im Ton liegen und der Reihe nach kommen', () => {
    for (const s of hoerstuecke) {
      expect(s.saetze.length, s.id).toBeGreaterThanOrEqual(4);
      for (const [i, z] of s.saetze.entries()) {
        expect(z.von, z.id).toBeGreaterThanOrEqual(0);
        expect(z.bis, z.id).toBeGreaterThan(z.von + 0.5);
        expect(z.bis, z.id).toBeLessThanOrEqual(s.dauer);
        // Benachbarte Sätze überlappen höchstens in der Sprechpause.
        if (i > 0) expect(z.von, z.id).toBeGreaterThan(s.saetze[i - 1].bis - 0.25);
        expect(z.deutsch.trim(), z.id).toBe(z.deutsch);
        expect(z.deutsch.length, z.id).toBeGreaterThan(8);
      }
    }
  });

  it('nennt keine Bezeichnung für die Volksgruppe', () => {
    const verboten = /suryoye|assyr|aramä|syrer|syrisch|chald|othuroy|suroy/i;
    for (const s of hoerstuecke) {
      expect(`${s.titel} ${s.worum}`).not.toMatch(verboten);
      for (const z of s.saetze) expect(z.deutsch).not.toMatch(verboten);
    }
    for (const w of wortspuren) for (const s of w.stellen) expect(s.deutsch).not.toMatch(verboten);
  });
});

describe('Wortspuren', () => {
  const lehrbuch = new Map<string, { latein: string; deutsch: string }>([
    ...alleLektionen.flatMap((l) => l.wortschatz).map((w) => [w.id, w] as const),
    ...glossar.eintraege.map((g) => [g.id, { latein: g.latein, deutsch: g.sinne.map((s) => s.deutsch).join(' ') }] as const),
  ]);

  it('nimmt Wort und Bedeutung wörtlich aus dem Lehrbuch', () => {
    for (const w of wortspuren) {
      expect(w.eintraege.length, w.id).toBeGreaterThan(0);
      const stichwoerter = w.eintraege.map((e) => lehrbuch.get(e));
      expect(stichwoerter[0]?.latein.startsWith(w.wort), w.id).toBe(true);
      // Das Glossar schreibt denselben Laut mal „a“, mal „ä“.
      const ohneUmlaut = (t: string) => t.replaceAll('ä', 'a');
      for (const [i, q] of stichwoerter.entries()) expect(ohneUmlaut(q?.latein ?? ''), w.eintraege[i]).toContain(ohneUmlaut(w.wort));
      for (const teil of w.bedeutung.split(' · ')) expect(stichwoerter.some((q) => q!.deutsch.includes(teil)), `${w.id}: ${teil}`).toBe(true);
    }
  });

  it('hat Stellen, die im Satz liegen, und das deutsche Wort dazu', () => {
    for (const w of wortspuren) {
      for (const s of w.stellen) {
        const name = `${w.id} ${s.zeit}`;
        expect(s.wort[1], name).toBeGreaterThan(s.wort[0] + 0.1);
        expect(s.wort[0], name).toBeGreaterThanOrEqual(s.ganz[0] - 0.6);
        expect(s.wort[1], name).toBeLessThanOrEqual(s.ganz[1] + 0.6);
        expect(s.deutsch, name).toContain(s.treffer);
      }
    }
  });

  it('zeigt nur, was nicht verworfen ist, und kennzeichnet nur Geprüftes als geprüft', () => {
    for (const n of plaene) {
      const plan = lies(n);
      const { spuren } = lies(n.replace('.json', '-wortspuren.json'));
      for (const spur of spuren) {
        for (const s of spur.stellen) {
          const inDerApp = wortspuren
            .find((w) => w.id === spur.id)
            ?.stellen.find((x) => x.folge === plan.id && x.zeit === s.untertitel && x.quelle === s.von);
          const raus = s.geprueft === false || (plan.ohne_wortspuren ?? []).includes(s.untertitel);
          expect(Boolean(inDerApp), `${spur.id} ${s.untertitel}`).toBe(!raus);
          if (inDerApp) expect(Boolean(inDerApp.geprueft)).toBe(s.geprueft === true);
        }
      }
    }
  });

  it('findet Wort, Satz und Hörstück gegenseitig', () => {
    const w = wortspuren[0];
    expect(spurZu(w.eintraege[0])).toBe(w);
    const s = hoerstuecke[0].saetze[0];
    expect(stueckMitSatz(s.id)).toBe(hoerstuecke[0]);
    for (const x of wortspuren.flatMap((y) => y.stellen)) expect(woerterImSatz(x.satz).length).toBeGreaterThan(0);
  });
});

describe('Übung zum Hörstück', () => {
  it('stellt für jedes Hörstück lösbare Aufgaben', () => {
    for (const s of hoerstuecke) {
      for (let saat = 1; saat <= 40; saat++) {
        const schritte = baueHoeruebung(s, wuerfel(saat));
        expect(schritte.length).toBeGreaterThanOrEqual(7);
        expect(schritte.length).toBeLessThanOrEqual(9);
        for (const x of schritte) {
          expect(new Set(x.optionen.map((o) => o.id)).size).toBe(x.optionen.length);
          if (x.typ === 'ordnen') {
            expect([...x.optionen].sort((a, b) => a.von - b.von)).toEqual(x.saetze);
            expect(x.optionen).not.toEqual(x.saetze);
          } else {
            expect(x.optionen).toHaveLength(3);
            expect(x.optionen).toContain(x.satz);
            expect(new Set(x.optionen.map((o) => o.deutsch)).size).toBe(3);
          }
        }
      }
    }
  });

  it('kommt ohne die ungeprüften Wortspuren aus', () => {
    const quelltext = quellen['../screens/Hoeruebung.tsx'] + quellen['./session.ts'];
    expect(quelltext).not.toMatch(/wortspuren|spurZu|woerterImSatz/);
    for (const datei of ['einheiten', 'motivation', 'progress', 'grammatikeinheiten']) {
      expect(quellen[`./${datei}.ts`], datei).not.toMatch(/data\/podcast/);
    }
  });

  it('weiß, welcher Satz gerade läuft', () => {
    const s = hoerstuecke[0];
    expect(satzBei(s, 0)?.id ?? s.saetze[0].id).toBe(s.saetze[0].id);
    for (const z of s.saetze) expect(satzBei(s, (z.von + z.bis) / 2)).toBe(z);
  });

  it('mischt, ohne etwas zu verlieren', () => {
    expect(mische([1, 2, 3, 4, 5], wuerfel(7)).sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('Belohnung und Mitprüfen', () => {
  it('merkt sich geübte Hörstücke und vergibt Abzeichen', () => {
    const m = {
      xp: 0, tage: {}, ziel: 20, abzeichen: {}, familientisch: {}, hoerstuecke: {}, satzDerWoche: null, sprechen: true, sprechenPauseBis: 0,
      zaehler: { runden: 0, fehlerfrei: 0, wiederholungen: 0, rollenspiele: 0, nachgesprochen: 0 },
    } satisfies Motivation;
    const nachher = nachRunde(m, { art: 'hoeren', richtige: 9, aufgaben: 9, fehler: 0, nachgesprochen: 0, hoerstueck: 'kt01-danke' }, Date.now());
    expect(Object.keys(nachher.hoerstuecke)).toEqual(['kt01-danke']);
    const erreicht = alleAbzeichen(alleLektionen).filter((a) => a.id.startsWith('podcast-') && a.erreicht({ m: nachher, f: {}, lektionen: alleLektionen }));
    expect(erreicht.map((a) => a.id)).toEqual(['podcast-1']);
    // Eine gewöhnliche Runde ändert daran nichts.
    expect(nachRunde(nachher, { art: 'einheit', richtige: 1, aufgaben: 1, fehler: 0, nachgesprochen: 0 }, Date.now()).hoerstuecke).toEqual(nachher.hoerstuecke);
  });

  it('schreibt einen Prüfbericht, den das Einlese-Skript versteht', () => {
    const w = wortspuren[0];
    const kennung = stellenKennung(w.id, w.stellen[0]);
    const text = pruefbericht({ gehoert: {}, tempo: 1, urteile: { [kennung]: 'ja', [stellenKennung(w.id, w.stellen[1])]: 'unsicher' } });
    expect(text).toMatch(/^\S+ \d+:\d\d \S+ [\d.]+ ja$/);
  });
});

describe('Adressen', () => {
  it('führen hin und zurück', () => {
    for (const r of [
      { name: 'hoeren' },
      { name: 'hoeren', id: 'kt01-danke' },
      { name: 'hoeruebung', id: 'kt01-danke' },
      { name: 'wortspur', id: 'cito' },
      { name: 'mitpruefen' },
    ] as const)
      expect(parse(href(r))).toEqual(r);
  });
});
