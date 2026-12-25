// Übungsrunde zu einem Hörstück: verstehen, die Stelle finden, ordnen.

import { useEffect, useReducer, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { StellenKnopf, TempoWahl } from '../components/Hoerplayer';
import { IconHaken, IconSchliessen } from '../components/Icons';
import { Rundenende } from '../components/Rundenende';
import { alleLektionen } from '../data';
import { hoerstuecke, stueckNachId } from '../data/podcast';
import { baueHoeruebung, type Hoerschritt } from '../lib/hoeren';
import { lade, spieleStelle } from '../lib/hoerplayer';
import { gutschreiben, motivation, schliesseRundeAb, type Bericht } from '../lib/motivation';
import { ersetze, href } from '../lib/router';
import type { Hoerstueck } from '../types';
import { GibtEsNicht } from './Hoeren';

type Lauf = Hoerschritt & { nr: number };

interface Verlauf {
  schritte: Lauf[];
  /** Aufgaben ohne die Wiederholungen. */
  gesamt: number;
  index: number;
  antwort: { richtig: boolean } | null;
  fehler: number[];
  richtige: number;
  fertig: boolean;
}

function schalte(v: Verlauf, a: { typ: 'antwort'; richtig: boolean } | { typ: 'weiter' }): Verlauf {
  if (a.typ === 'weiter')
    return v.index + 1 < v.schritte.length ? { ...v, index: v.index + 1, antwort: null } : { ...v, antwort: null, fertig: true };
  if (v.antwort) return v;
  const schritt = v.schritte[v.index];
  if (a.richtig) return { ...v, antwort: { richtig: true }, richtige: v.richtige + 1 };
  // Beim ersten Fehler kommt die Aufgabe am Ende noch einmal.
  const neu = !v.fehler.includes(schritt.nr);
  return {
    ...v,
    antwort: { richtig: false },
    fehler: neu ? [...v.fehler, schritt.nr] : v.fehler,
    schritte: neu ? [...v.schritte, schritt] : v.schritte,
  };
}

export function HoeruebungScreen({ id }: { id: string }) {
  const stueck = stueckNachId.get(id);
  const [lauf, setLauf] = useState(0);
  if (!stueck) return <GibtEsNicht />;
  return <Uebung key={lauf} stueck={stueck} onNochmal={() => setLauf((n) => n + 1)} />;
}

function Uebung({ stueck, onNochmal }: { stueck: Hoerstueck; onNochmal: () => void }) {
  const [v, sende] = useReducer(schalte, null, (): Verlauf => {
    const schritte = baueHoeruebung(stueck).map((s, nr) => ({ ...s, nr }));
    return { schritte, gesamt: schritte.length, index: 0, antwort: null, fehler: [], richtige: 0, fertig: false };
  });
  const [bericht, setBericht] = useState<Bericht | null>(null);
  const start = useRef(motivation());
  const zurueck = href({ name: 'hoeren', id: stueck.id });

  // XP gleich gutschreiben – wer abbricht, verliert nichts.
  const gutgeschrieben = useRef(0);
  useEffect(() => {
    gutschreiben(v.richtige - gutgeschrieben.current);
    gutgeschrieben.current = v.richtige;
  }, [v.richtige]);

  const verbucht = useRef(false);
  useEffect(() => {
    if (!v.fertig || verbucht.current) return;
    verbucht.current = true;
    setBericht(
      schliesseRundeAb(
        { art: 'hoeren', richtige: v.richtige, aufgaben: v.gesamt, fehler: v.fehler.length, nachgesprochen: 0, hoerstueck: stueck.id },
        alleLektionen,
        start.current,
      ),
    );
  });

  if (v.fertig) {
    const geschafft = motivation().hoerstuecke;
    const naechstes = hoerstuecke.find((s) => s.id !== stueck.id && !(s.id in geschafft));
    const weiter = (e: MouseEvent) => {
      e.preventDefault();
      ersetze({ name: 'hoeren', id: naechstes?.id });
    };
    return (
      <Rundenende bericht={bericht} gesamt={v.gesamt} falsche={[]} fehler={v.fehler.length} titel={`„${stueck.titel}“ geschafft`}>
        <a className="knopf" href={href({ name: 'hoeren', id: naechstes?.id })} onClick={weiter}>
          {naechstes ? 'Nächstes Hörstück' : 'Zur Übersicht'}
        </a>
        <div className="zwei">
          <button type="button" className="knopf knopf--zweit" onClick={onNochmal}>
            Nochmal
          </button>
          <a className="knopf knopf--zweit" href={zurueck}>
            Nochmal hören
          </a>
        </div>
      </Rundenende>
    );
  }

  const schritt = v.schritte[v.index];
  const props = {
    stueck,
    antwort: v.antwort,
    onAntwort: (richtig: boolean) => sende({ typ: 'antwort', richtig }),
    onWeiter: () => sende({ typ: 'weiter' }),
  };
  return (
    <div className="seite runde">
      <header className="runde__kopf">
        <a className="runde__zu" href={zurueck} aria-label="Übung beenden">
          <IconSchliessen />
        </a>
        <div
          className="balken"
          role="progressbar"
          aria-label="Fortschritt in dieser Runde"
          aria-valuemin={0}
          aria-valuemax={v.schritte.length}
          aria-valuenow={v.index}
        >
          <span style={{ width: `${(v.index / v.schritte.length) * 100}%` }} />
        </div>
      </header>
      {schritt.typ === 'verstehen' ? (
        <Verstehen key={v.index} schritt={schritt} {...props} />
      ) : schritt.typ === 'finden' ? (
        <Finden key={v.index} schritt={schritt} {...props} />
      ) : (
        <Ordnen key={v.index} schritt={schritt} {...props} />
      )}
    </div>
  );
}

interface AufgabeProps {
  stueck: Hoerstueck;
  antwort: { richtig: boolean } | null;
  onAntwort: (richtig: boolean) => void;
  onWeiter: () => void;
}
type Schritt<T extends Hoerschritt['typ']> = Extract<Hoerschritt, { typ: T }>;

/** Spielt die Stelle beim Öffnen der Aufgabe von selbst. */
function useVonSelbst(audio: string, von: number, bis: number) {
  useEffect(() => {
    void spieleStelle(audio, von, bis);
  }, [audio, von, bis]);
}

function Verstehen({ schritt, stueck, antwort, onAntwort, onWeiter }: AufgabeProps & { schritt: Schritt<'verstehen'> }) {
  const { satz, optionen } = schritt;
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  useVonSelbst(stueck.audio, satz.von, satz.bis);
  return (
    <div className="aufgabe">
      <main className="aufgabe__inhalt">
        <p className="aufgabe__art">Hören und verstehen</p>
        <h1 className="aufgabe__frage">Was wird hier gesagt?</h1>
        <div className="hoerfrage">
          <StellenKnopf audio={stueck.audio} von={satz.von} bis={satz.bis} label="Nochmal anhören" gross />
          <TempoWahl />
        </div>
        <div className="optionen optionen--lang">
          {optionen.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-disabled={antwort !== null}
              className={`option${antwort ? (o.id === satz.id ? ' option--richtig' : o.id === gewaehlt ? ' option--falsch' : ' option--blass') : ''}`}
              onClick={() => {
                if (antwort) return;
                setGewaehlt(o.id);
                onAntwort(o.id === satz.id);
              }}
            >
              {o.deutsch}
            </button>
          ))}
        </div>
      </main>
      <Fuss antwort={antwort} onWeiter={onWeiter} loesung="Die richtige Übersetzung ist grün. Hör den Satz ruhig noch einmal." />
    </div>
  );
}

function Finden({ schritt, stueck, antwort, onAntwort, onWeiter }: AufgabeProps & { schritt: Schritt<'finden'> }) {
  const { satz, optionen } = schritt;
  const [wahl, setWahl] = useState<string | null>(null);
  useEffect(() => void lade(stueck.audio).catch(() => {}), [stueck]);
  const nr = optionen.indexOf(satz) + 1;
  return (
    <div className="aufgabe">
      <main className="aufgabe__inhalt">
        <p className="aufgabe__art">Stelle finden</p>
        <h1 className="aufgabe__frage">Wo wird das gesagt?</h1>
        <div className="frage">
          <p className="frage__de frage__de--lang">{satz.deutsch}</p>
        </div>
        <div className="optionen">
          {optionen.map((o, i) => (
            <div
              key={o.id}
              className={`option option--ton${
                antwort ? (o.id === satz.id ? ' option--richtig' : o.id === wahl ? ' option--falsch' : ' option--blass') : o.id === wahl ? ' option--gewaehlt' : ''
              }`}
            >
              <StellenKnopf audio={stueck.audio} von={o.von} bis={o.bis} label={`Stelle ${i + 1} anhören`} onStart={() => !antwort && setWahl(o.id)} />
              <button type="button" aria-pressed={o.id === wahl} aria-disabled={antwort !== null} onClick={() => !antwort && setWahl(o.id)}>
                Stelle {i + 1}
              </button>
              {!antwort && o.id === wahl && <IconHaken size={22} />}
            </div>
          ))}
        </div>
      </main>
      <Fuss antwort={antwort} onWeiter={onWeiter} loesung={`Es war Stelle ${nr}. Du kannst alle drei noch einmal anhören.`}>
        <button type="button" className="knopf" disabled={wahl === null} onClick={() => onAntwort(wahl === satz.id)}>
          {wahl === null ? 'Hör dir die Stellen an' : `Stelle ${optionen.findIndex((o) => o.id === wahl) + 1} nehmen`}
        </button>
      </Fuss>
    </div>
  );
}

function Ordnen({ schritt, stueck, antwort, onAntwort, onWeiter }: AufgabeProps & { schritt: Schritt<'ordnen'> }) {
  const { saetze, optionen } = schritt;
  const [folge, setFolge] = useState<string[]>([]);
  const von = saetze[0].von;
  const bis = saetze[saetze.length - 1].bis;
  useVonSelbst(stueck.audio, von, bis);
  const tippe = (id: string) => {
    if (antwort) return;
    setFolge((alt) => (alt.includes(id) ? alt.slice(0, alt.indexOf(id)) : [...alt, id]));
  };
  return (
    <div className="aufgabe">
      <main className="aufgabe__inhalt">
        <p className="aufgabe__art">Zuhören und ordnen</p>
        <h1 className="aufgabe__frage">In welcher Reihenfolge hörst du das?</h1>
        <div className="hoerfrage">
          <StellenKnopf audio={stueck.audio} von={von} bis={bis} label="Nochmal anhören" gross />
          <TempoWahl />
        </div>
        <div className="optionen optionen--lang">
          {optionen.map((o) => {
            const platz = folge.indexOf(o.id);
            const soll = saetze.indexOf(o);
            return (
              <button
                key={o.id}
                type="button"
                aria-disabled={antwort !== null}
                className={`option option--platz${antwort ? (platz === soll ? ' option--richtig' : ' option--falsch') : platz >= 0 ? ' option--gewaehlt' : ''}`}
                onClick={() => tippe(o.id)}
              >
                <span className="option__nr">{antwort ? soll + 1 : platz >= 0 ? platz + 1 : ''}</span>
                <span>{o.deutsch}</span>
              </button>
            );
          })}
        </div>
      </main>
      <Fuss antwort={antwort} onWeiter={onWeiter} loesung="Die Zahlen zeigen jetzt die richtige Reihenfolge.">
        <button
          type="button"
          className="knopf"
          disabled={folge.length < saetze.length}
          onClick={() => onAntwort(folge.every((id, i) => id === saetze[i].id))}
        >
          {folge.length === 0 ? 'Tippe die Sätze der Reihe nach an' : 'Prüfen'}
        </button>
      </Fuss>
    </div>
  );
}

function Fuss(props: { antwort: { richtig: boolean } | null; loesung: string; onWeiter: () => void; children?: ReactNode }) {
  const { antwort, loesung, onWeiter, children } = props;
  return (
    <footer
      className={`aufgabe__fuss${antwort ? (antwort.richtig ? ' aufgabe__fuss--richtig' : ' aufgabe__fuss--falsch') : ''}`}
      aria-live="polite"
    >
      {antwort ? (
        <>
          <div className="urteil">
            <span className="urteil__icon">{antwort.richtig ? <IconHaken /> : <IconSchliessen />}</span>
            <div>
              <strong>{antwort.richtig ? 'Richtig!' : 'Noch nicht.'}</strong>
              {!antwort.richtig && <p>{loesung}</p>}
            </div>
          </div>
          <button type="button" className="knopf" autoFocus onClick={onWeiter}>
            Weiter
          </button>
        </>
      ) : (
        children
      )}
    </footer>
  );
}
