import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { AudioButton } from '../components/AudioButton';
import {
  IconBausteine,
  IconBuch,
  IconHaken,
  IconKarten,
  IconMikro,
  IconOhr,
  IconPfeil,
  IconPlay,
  IconRolle,
  IconSchloss,
  IconStern,
  IconStopp,
  IconWahl,
  IconZurueck,
} from '../components/Icons';
import { GrammatikBloecke } from '../components/Grammatik';
import { Pfad } from '../components/Pfad';
import { ProgressRing } from '../components/ProgressRing';
import { Surayt } from '../components/Surayt';
import { istDialog, verfuegbar } from '../data';
import { spurZu } from '../data/podcast';
import { entsperren, spiele, stopp, useAudioStatus } from '../lib/audio';
import { einheitGeuebt, einheiten, einheitenZustand, lektionsstand, naechsteEinheit, type Einheit } from '../lib/einheiten';
import { abschnitteDerSeite, grammatikStoffe, stoffGeschafft } from '../lib/grammatikeinheiten';
import { lage, useFortschritt, type Lage } from '../lib/progress';
import { rollen } from '../lib/rollenspiel';
import { ersetze, href, type LektionTab, type Route } from '../lib/router';
import { lernreihenfolge, satzUebbar, type Uebungsart } from '../lib/session';
import { AusspracheAnsicht } from './Aussprache';
import { bausteineAus, vorHinweis } from '../lib/text';
import type { Eintrag, Lektion } from '../types';

/** Wohin „Jetzt üben“ führt: in die nächste Einheit, sonst zum Üben-Reiter. */
function ueben(lektion: Lektion, f: ReturnType<typeof useFortschritt>): Route {
  const naechste = naechsteEinheit(lektion, f);
  return naechste ? { name: 'einheit', nr: lektion.nr, einheit: naechste.nr } : { name: 'lektion', nr: lektion.nr, tab: 'ueben' };
}

export function LektionScreen({ nr, tab, anker }: { nr: number; tab: LektionTab; anker?: string }) {
  const lektion = verfuegbar.get(nr);
  if (!lektion) {
    return (
      <div className="seite leer">
        <p>Diese Lektion gibt es noch nicht.</p>
        <a className="knopf" href={href({ name: 'start' })}>
          Zum Lernpfad
        </a>
      </div>
    );
  }

  const mitGrammatik = grammatikStoffe(nr).length > 0;
  const reiter: { tab: LektionTab; name: string }[] = [
    { tab: 'text', name: ersterReiter(lektion) },
    { tab: 'woerter', name: 'Wörter' },
    ...(mitGrammatik ? [{ tab: 'grammatik' as const, name: 'Grammatik' }] : []),
    { tab: 'ueben', name: 'Üben' },
  ];

  // Reiterwechsel ersetzt die Adresse: „Zurück“ führt so direkt zum Lernpfad.
  const wechsle = (ziel: LektionTab) => (ereignis: MouseEvent) => {
    ereignis.preventDefault();
    ersetze({ name: 'lektion', nr, tab: ziel });
  };

  return (
    <div className="seite lektion">
      <header className="kopf">
        <a className="kopf__zurueck" href={href({ name: 'start' })} aria-label="Zurück zum Lernpfad">
          <IconZurueck />
        </a>
        <div className="kopf__titel">
          <h1>
            <Surayt>{lektion.titel.latein}</Surayt>
          </h1>
          <span>
            Lektion {nr} · {lektion.titel.deutsch}
          </span>
        </div>
        <AudioButton url={lektion.titel.audio} label={lektion.titel.latein} />
      </header>

      <nav className={`reiter${reiter.length > 3 ? ' reiter--vier' : ''}`} aria-label="Bereiche der Lektion">
        {reiter.map((r) => (
          <a
            key={r.tab}
            href={href({ name: 'lektion', nr, tab: r.tab })}
            className={r.tab === tab ? 'reiter__aktiv' : undefined}
            aria-current={r.tab === tab ? 'page' : undefined}
            onClick={wechsle(r.tab)}
          >
            {r.name}
          </a>
        ))}
      </nav>

      <main>
        {tab === 'text' &&
          (lektion.aussprache ? <AusspracheAnsicht lektion={lektion} anker={anker} /> : <Text lektion={lektion} />)}
        {tab === 'woerter' && <Woerter lektion={lektion} />}
        {tab === 'grammatik' && <GrammatikReiter lektion={lektion} />}
        {tab === 'ueben' && <Ueben lektion={lektion} />}
      </main>
    </div>
  );
}

/** Der erste Reiter heißt nach seinem Inhalt. */
function ersterReiter(lektion: Lektion) {
  if (lektion.aussprache) return lektion.aussprache.alphabet ? 'Alphabet' : 'Laute';
  return istDialog(lektion) ? 'Dialog' : 'Text';
}

// --- Dialog oder Lesetext ----------------------------------------------------

function Text({ lektion }: { lektion: Lektion }) {
  const f = useFortschritt();
  const [mitDeutsch, setMitDeutsch] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const status = useAudioStatus();
  // Zählt hoch, sobald „Alles anhören“ neu gestartet oder abgebrochen wird.
  const durchlauf = useRef(0);
  useEffect(() => () => void durchlauf.current++, []);

  const dialog = istDialog(lektion);
  // Die Überschrift des Textes nur zeigen, wenn sie nicht schon der Lektionstitel ist.
  const ueberschrift = lektion.textTitel?.latein !== lektion.titel.latein ? lektion.textTitel : undefined;

  async function allesAnhoeren() {
    const meiner = ++durchlauf.current;
    setLaeuft(true);
    for (const zeile of lektion.text) {
      if (!zeile.audio) continue;
      document.getElementById(zeile.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const ausgang = await spiele(zeile.audio);
      if (ausgang !== 'ende' || durchlauf.current !== meiner) break;
      await new Promise((r) => setTimeout(r, 400));
      if (durchlauf.current !== meiner) break;
    }
    if (durchlauf.current === meiner) setLaeuft(false);
  }

  function anhalten() {
    durchlauf.current++;
    setLaeuft(false);
    stopp();
  }

  // Eine Zeile antippen spielt sie ab; nochmal antippen hält sie an.
  const aktiv = (zeile: Eintrag) => status.url === zeile.audio && status.zustand !== 'fehler';
  const tippe = (zeile: Eintrag) => {
    if (aktiv(zeile) && !laeuft) stopp();
    else if (zeile.audio) void spiele(zeile.audio);
  };

  return (
    <>
      <div className="werkzeug">
        <button type="button" className="knopf knopf--klein" onClick={laeuft ? anhalten : allesAnhoeren}>
          {laeuft ? <IconStopp size={18} /> : <IconPlay size={18} />}
          {laeuft ? 'Anhalten' : 'Alles anhören'}
        </button>
        <label className="schalter">
          <input type="checkbox" checked={mitDeutsch} onChange={(e) => setMitDeutsch(e.target.checked)} />
          <span>Deutsch zeigen</span>
        </label>
      </div>

      {lektion.einleitung.length > 0 && (
        <section className="situation">
          <h2>Worum geht’s?</h2>
          {lektion.einleitung.map((satz) => (
            <div key={satz.id} className="situation__satz">
              <AudioButton url={satz.audio} label={satz.latein} />
              <p>
                <Surayt>{satz.latein}</Surayt>
                {mitDeutsch && <span>{satz.deutsch}</span>}
              </p>
            </div>
          ))}
        </section>
      )}

      {ueberschrift && (
        <div className="textkopf">
          <AudioButton url={ueberschrift.audio} label={ueberschrift.latein} />
          <h2>
            <Surayt>{ueberschrift.latein}</Surayt>
            {mitDeutsch && <span>{ueberschrift.deutsch}</span>}
          </h2>
        </div>
      )}

      {dialog ? (
        <Gespraech zeilen={lektion.text} mitDeutsch={mitDeutsch} aktiv={aktiv} tippe={tippe} />
      ) : (
        <ol className="lesetext">
          {lektion.text.map((zeile) => (
            <li key={zeile.id} id={zeile.id}>
              <button
                type="button"
                className={`lesetext__satz${aktiv(zeile) ? ' lesetext__satz--aktiv' : ''}`}
                aria-label={`${zeile.latein} – anhören`}
                onClick={() => tippe(zeile)}
              >
                <Surayt className="lesetext__sur">{zeile.latein}</Surayt>
                {mitDeutsch && <span className="lesetext__de">{zeile.deutsch}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className="weiter-zu">
        <a className="knopf" href={href(ueben(lektion, f))} onClick={entsperren}>
          Jetzt üben
        </a>
        {dialog && (
          <a className="knopf knopf--zweit" href={href({ name: 'rollenspiel', nr: lektion.nr })}>
            <IconRolle size={22} /> Mitspielen
          </a>
        )}
      </div>
    </>
  );
}

interface GespraechProps {
  zeilen: Eintrag[];
  mitDeutsch: boolean;
  aktiv: (zeile: Eintrag) => boolean;
  tippe: (zeile: Eintrag) => void;
}

/** Dialog als Sprechblasen: die erste Person links, alle anderen rechts. */
function Gespraech({ zeilen, mitDeutsch, aktiv, tippe }: GespraechProps) {
  const sprecher = [...new Set(zeilen.map((z) => z.sprecher))];
  return (
    <ol className="gespraech">
      {zeilen.map((zeile) => {
        const wer = sprecher.indexOf(zeile.sprecher);
        return (
          <li key={zeile.id} id={zeile.id} className={`zeile zeile--${wer === 0 ? 'links' : 'rechts'}`}>
            <button
              type="button"
              className={`blase blase--${wer % 4}${aktiv(zeile) ? ' blase--aktiv' : ''}`}
              aria-label={`${zeile.sprecher}: ${zeile.latein} – anhören`}
              onClick={() => tippe(zeile)}
            >
              <span className="blase__wer">{zeile.sprecher}</span>
              <Surayt className="blase__sur">{zeile.latein}</Surayt>
              {mitDeutsch && <span className="blase__de">{zeile.deutsch}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// --- Wörter ------------------------------------------------------------------

const LAGE: Record<Lage, string> = { neu: 'neu', nochmal: 'nochmal üben', geuebt: 'geübt', sitzt: 'sitzt' };

function Woerter({ lektion }: { lektion: Lektion }) {
  const f = useFortschritt();
  return (
    <>
      <p className="legende">
        {lektion.wortschatz.length} Wörter aus dieser Lektion. Tippe auf den Lautsprecher, um sie zu hören.
        {lektion.wortschatz.some((w) => spurZu(w.id)) && ' Das Ohr führt dich dorthin, wo das Wort in einem echten Gespräch fällt.'}
      </p>
      <p className="legende legende--punkte" aria-hidden="true">
        <span>
          <span className="punkt punkt--sitzt" /> sitzt
        </span>
        <span>
          <span className="punkt punkt--geuebt" /> geübt
        </span>
        <span>
          <span className="punkt punkt--nochmal" /> nochmal üben
        </span>
        <span>
          <span className="punkt punkt--neu" /> neu
        </span>
      </p>
      <ul className="woerter">
        {lektion.wortschatz.map((wort) => {
          const l = lage(f, wort.id);
          const spur = spurZu(wort.id);
          return (
            <li key={wort.id} className="wort">
              <AudioButton url={wort.audio} label={wort.latein} />
              <div className="wort__text">
                <span>
                  <Surayt className="wort__sur">{wort.latein}</Surayt>
                  {wort.hinweis && (
                    <span className="wort__hinweis">
                      {vorHinweis(wort.hinweis)}
                      {wort.hinweis}
                    </span>
                  )}
                </span>
                <span className="wort__de">{wort.deutsch}</span>
              </div>
              {spur && (
                <a className="wort__podcast" href={href({ name: 'wortspur', id: spur.id })} aria-label={`${wort.latein} im echten Gespräch anhören`}>
                  <IconOhr size={20} />
                </a>
              )}
              <span className={`punkt punkt--${l}`}>
                <span className="nur-vorlesen">{LAGE[l]}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// --- Grammatik ---------------------------------------------------------------

/**
 * Die Grammatik-Seite der Lektion wörtlich aus dem Lehrbuch, Abschnitt für
 * Abschnitt. Zu jedem Abschnitt führen Knöpfe in seine Grammatik-Einheiten –
 * auch wenn sie im Lernpfad noch nicht dran sind (zum Nachschlagen und Üben).
 */
function GrammatikReiter({ lektion }: { lektion: Lektion }) {
  const f = useFortschritt();
  const stoffe = grammatikStoffe(lektion.nr);
  if (stoffe.length === 0) return null;
  const seite = stoffe[0].seite;
  const liste = einheiten(lektion).filter((e) => e.grammatik);
  const imAbschnitt = (von: number, bis: number) =>
    liste.filter((e) => e.grammatik!.stuecke.some((s) => s.von >= von && s.von < bis));

  return (
    <>
      <p className="legende">
        Die Grammatik dieser Lektion aus dem Lehrbuch. Tippe auf den Lautsprecher, um die Beispiele zu hören. Geübt wird sie in
        den Grammatik-Einheiten im Lernpfad.
      </p>
      {abschnitteDerSeite(seite).map((a) => {
        const einheitenHier = imAbschnitt(a.von, a.bis);
        return (
          <section key={a.von} className="grammatik-reiter__abschnitt" aria-label={a.titel}>
            <div className="grammatik-reiter__kopf">
              <h2>{a.titel}</h2>
            </div>
            <GrammatikBloecke
              bloecke={seite.bloecke.slice(a.von, a.bis)}
              ohneErsteUeberschrift={a.von === a.block}
            />
            {einheitenHier.length > 0 && (
              <div className="grammatik-reiter__ueben">
                {einheitenHier.map((e, i) => {
                  const fertig = stoffGeschafft(e.grammatik!, f);
                  return (
                    <a
                      key={e.nr}
                      className={`grammatik-reiter__einheit${fertig ? ' grammatik-reiter__einheit--fertig' : ''}`}
                      href={href({ name: 'einheit', nr: lektion.nr, einheit: e.nr })}
                      onClick={entsperren}
                    >
                      {fertig ? <IconHaken size={18} /> : <IconBuch size={18} />}
                      {einheitenHier.length > 1 ? `Üben, Teil ${i + 1}` : 'Üben'}
                    </a>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
      <p className="grammatik-reiter__quelle">
        Aus{' '}
        <a href={seite.url} target="_blank" rel="noreferrer">
          Šlomo Surayt, {seite.titel}
        </a>
        .
      </p>
    </>
  );
}

// --- Üben --------------------------------------------------------------------

function Ueben({ lektion }: { lektion: Lektion }) {
  const f = useFortschritt();
  const stand = lektionsstand(lektion, f);
  const liste = einheiten(lektion);
  const naechste = naechsteEinheit(lektion, f);
  const angefangen = naechste ? einheitGeuebt(naechste, f) : 0;
  const zu = (art: Uebungsart) => href({ name: 'runde', nr: lektion.nr, art });
  const reihe = lernreihenfolge(lektion);
  const mitSaetzen = lektion.text.some((z) => satzUebbar(z, reihe));
  const spielbar = istDialog(lektion) && rollen(lektion.text).length > 0;

  return (
    <>
      <a className="lernkarte" href={href(ueben(lektion, f))} onClick={entsperren}>
        <ProgressRing anteil={stand.anteil} groesse={72} dicke={8}>
          {Math.round(stand.anteil * 100)}%
        </ProgressRing>
        <span className="lernkarte__text">
          <strong>{naechste ? (stand.geuebt > 0 ? 'Weiter lernen' : 'Lektion starten') : 'Lektion geschafft!'}</strong>
          <span>
            {!naechste
              ? 'Alle Einheiten geschafft. Wiederhole sie oder übe frei.'
              : angefangen > 0
                ? `Einheit ${naechste.nr} von ${liste.length}: Hier hast du aufgehört – ${angefangen} von ${naechste.eintraege.length} sind schon geübt.`
                : naechste.grammatik
                  ? `Einheit ${naechste.nr} von ${liste.length}: Grammatik – ${naechste.grammatik.titel}. Erst lesen, dann üben.`
                  : `Einheit ${naechste.nr} von ${liste.length}: neue Wörter kennenlernen und üben. Dauert etwa 3 Minuten.`}
          </span>
          <span className="lernkarte__stand">
            {stand.geuebt} von {stand.gesamt} geübt
          </span>
        </span>
        {naechste && <IconPfeil />}
      </a>

      <h2 className="zwischentitel">Frei üben</h2>
      <div className="arten">
        {spielbar && (
          <Art href={href({ name: 'rollenspiel', nr: lektion.nr })} icon={<IconRolle size={28} />} name="Rollenspiel">
            Spiel den Dialog als eine der Personen
          </Art>
        )}
        {lektion.aussprache?.hoerpaare && (
          <Art href={zu('paare')} icon={<IconOhr size={28} />} name="Hörst du den Unterschied?">
            Zwei Wörter, ein kleiner Unterschied
          </Art>
        )}
        {mitSaetzen && (
          <Art href={zu('saetze')} icon={<IconBausteine size={28} />} name="Sätze bauen">
            Wortbausteine ordnen und Lücken füllen
          </Art>
        )}
        <Art href={zu('sprechen')} icon={<IconMikro size={28} />} name="Nachsprechen">
          Aufnehmen und mit dem Original vergleichen
        </Art>
        <Art href={zu('karten')} icon={<IconKarten size={28} />} name="Karteikarten">
          Lesen und hören, überlegen, aufdecken
        </Art>
        <Art href={zu('wahl')} icon={<IconWahl size={28} />} name="Multiple Choice">
          Surayt ↔ Deutsch
        </Art>
      </div>

      <h2 className="zwischentitel">Alle Einheiten</h2>
      <EinheitenPfad lektion={lektion} einheiten={liste} />
    </>
  );
}

const EPFAD = { breite: 300, stufe: 136, knoten: 66, ausschlag: 56 };

/** Ein paar Wörter, damit man sieht, worum es in einer Einheit geht – bei Grammatik das Thema. */
function vorschau(einheit: Einheit) {
  const g = einheit.grammatik;
  if (g) return `${g.untertitel ?? g.titel}${g.teil ? ` (${g.teil[0]}/${g.teil[1]})` : ''}`;
  const woerter = einheit.eintraege.filter((e) => e.art === 'wort' && bausteineAus(e.latein).length <= 2);
  const teile = woerter.slice(0, 2).map((e) => e.latein);
  return teile.length ? teile.join(' · ') + (woerter.length > 2 ? ' …' : '') : `${einheit.eintraege.length} Sätze`;
}

function EinheitenPfad({ lektion, einheiten: liste }: { lektion: Lektion; einheiten: Einheit[] }) {
  const f = useFortschritt();
  const zustand = einheitenZustand(lektion, f);
  return (
    <Pfad
      {...EPFAD}
      className="pfad--einheiten"
      anzahl={liste.length}
      stufeFuer={(i, stil) => {
        const e = liste[i];
        const z = zustand[i];
        const grammatik = !!e.grammatik;
        const text = (
          <span className="pfad__text">
            <span className="pfad__titel">
              Einheit {e.nr}
              {grammatik && <span className="pfad__art"> · Grammatik</span>}
            </span>
            {grammatik ? (
              <span className="pfad__deutsch">{vorschau(e)}</span>
            ) : (
              <Surayt className="pfad__deutsch">{vorschau(e)}</Surayt>
            )}
          </span>
        );
        const knoten = (
          <span
            className={`knoten knoten--einheit${grammatik ? ' knoten--grammatik' : ''} knoten--${z}`}
            style={{ width: EPFAD.knoten, height: EPFAD.knoten }}
          >
            {z === 'fertig' ? (
              <IconHaken size={30} />
            ) : z === 'aktuell' ? (
              grammatik ? (
                <IconBuch size={30} />
              ) : (
                <IconStern size={30} />
              )
            ) : (
              <IconSchloss size={24} />
            )}
          </span>
        );
        if (z === 'zu') {
          return (
            <li key={e.nr} className={`pfad__stufe pfad__stufe--zu${grammatik ? ' pfad__stufe--grammatik' : ''}`} style={stil}>
              {knoten}
              <span className="nur-vorlesen">gesperrt:</span>
              {text}
            </li>
          );
        }
        return (
          <li key={e.nr} className={`pfad__stufe${grammatik ? ' pfad__stufe--grammatik' : ''}`} style={stil}>
            <a
              className="pfad__link"
              href={href({ name: 'einheit', nr: lektion.nr, einheit: e.nr })}
              onClick={entsperren}
              aria-label={`Einheit ${e.nr}${grammatik ? `, Grammatik: ${vorschau(e)}` : ''}${z === 'fertig' ? ', geschafft – nochmal üben' : ', jetzt dran'}`}
            >
              {z === 'aktuell' && <span className="pfad__start">Start</span>}
              {knoten}
              {text}
            </a>
          </li>
        );
      }}
    />
  );
}

function Art({ href, icon, name, children }: { href: string; icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <a className="art" href={href} onClick={entsperren}>
      <span className="art__icon">{icon}</span>
      <span className="art__text">
        <strong>{name}</strong>
        <span>{children}</span>
      </span>
      <IconPfeil size={20} />
    </a>
  );
}
