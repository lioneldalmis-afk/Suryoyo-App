// Hören: Ausschnitte aus einem echten Gespräch (Podcast), mit deutscher Übersetzung,
// und die Lehrbuch-Wörter, die darin vorkommen. Fahrplan, Phase 4c.

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { AudioButton } from '../components/AudioButton';
import { alsZeit, StellenKnopf, StueckPlayer, TempoWahl } from '../components/Hoerplayer';
import { IconAuge, IconHaken, IconLaden, IconOhr, IconPfeil, IconPlay, IconStopp, IconZurueck } from '../components/Icons';
import { Leiste } from '../components/Leiste';
import { Schild } from '../components/Schild';
import { Surayt } from '../components/Surayt';
import { alleLektionen } from '../data';
import { folgen, folgeVon, hoerstuecke, spurNachId, stueckMitSatz, stueckNachId, tondateien, woerterImSatz, wortspuren, type Spur, type Spurstelle } from '../data/podcast';
import { satzBei, stellenKennung, useHoergedaechtnis } from '../lib/hoeren';
import { halte, lade, spieleStelle, useHoerstand } from '../lib/hoerplayer';
import { useMotivation } from '../lib/motivation';
import { href, schonUnterwegs } from '../lib/router';
import type { Hoersatz, Hoerstueck } from '../types';

const STUFEN = { 1: 'Zum Einsteigen', 2: 'Etwas schwerer', 3: 'Für geübte Ohren' } as const;

/** Rand um ein einzelnes Wort, damit es nicht abgehackt klingt. */
export const RAND = 0.14;
export const wortBereich = (s: Spurstelle): [number, number] => [Math.max(0, s.wort[0] - RAND), s.wort[1] + RAND];

// --- Übersicht -----------------------------------------------------------------

export function HoerenScreen() {
  const { hoerstuecke: geschafft } = useMotivation();
  const { gehoert } = useHoergedaechtnis();
  const naechstes = hoerstuecke.find((s) => !(s.id in geschafft)) ?? hoerstuecke[0];
  const fertig = hoerstuecke.filter((s) => s.id in geschafft).length;

  return (
    <div className="seite seite--leiste hoeren">
      <header className="kopf kopf--bereich">
        <div className="kopf__titel">
          <h1>Hören</h1>
          <span>Echtes Surayt aus einem echten Gespräch</span>
        </div>
      </header>

      <main className="hoeren__inhalt">
        <a className="hoerheld" href={href({ name: 'hoeren', id: naechstes.id })}>
          <span className="hoerheld__knopf">
            <IconPlay size={34} />
          </span>
          <span className="hoerheld__text">
            <span className="hoerheld__oben">{fertig === 0 ? 'Fang hier an' : fertig === hoerstuecke.length ? 'Nochmal hören' : 'Als Nächstes'}</span>
            <strong>{naechstes.titel}</strong>
            <span>{naechstes.worum}</span>
          </span>
        </a>
        <p className="hoeren__tipp">
          Hier spricht niemand extra langsam. Du musst nicht alles verstehen: Hör erst zu, schau dir dann die Übersetzung
          an – und hör noch einmal. Beim zweiten Mal hörst du mehr.
        </p>

        {([1, 2, 3] as const).map((stufe) => (
          <section key={stufe}>
            <h2 className="zwischentitel">{STUFEN[stufe]}</h2>
            <ul className="hoerliste">
              {hoerstuecke
                .filter((s) => s.stufe === stufe)
                .map((s) => (
                  <li key={s.id}>
                    <a href={href({ name: 'hoeren', id: s.id })}>
                      <span className={`hoerliste__icon${s.id in geschafft ? ' hoerliste__icon--fertig' : s.id in gehoert ? ' hoerliste__icon--gehoert' : ''}`}>
                        {s.id in geschafft ? <IconHaken size={24} /> : <IconOhr size={24} />}
                        <span className="nur-vorlesen">{s.id in geschafft ? 'Geübt: ' : s.id in gehoert ? 'Angehört: ' : ''}</span>
                      </span>
                      <span className="hoerliste__text">
                        <strong>{s.titel}</strong>
                        <span>{s.worum}</span>
                      </span>
                      <span className="hoerliste__dauer">{alsZeit(s.dauer)}</span>
                    </a>
                  </li>
                ))}
            </ul>
          </section>
        ))}

        <section>
          <h2 className="zwischentitel">Wörter, die du kennst – im Gespräch</h2>
          <p className="hoeren__tipp">
            Diese Wörter aus dem Lehrbuch hat der Computer im Podcast wiedergefunden. Hör dir an, wie sie klingen, wenn
            jemand frei spricht.
          </p>
          <ul className="spurliste">
            {wortspuren.map((w) => (
              <li key={w.id}>
                <a href={href({ name: 'wortspur', id: w.id })}>
                  <Surayt>{w.wort}</Surayt>
                  <span>
                    {w.stellen.length}×<span className="nur-vorlesen"> im Podcast</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="hoeren__pruefen">
            <Schild stufe="zusammengesetzt" klein />
            <span>
              Vom Computer gefunden, einzelne Stellen können falsch sein. Sprichst du Surayt?{' '}
              <a href={href({ name: 'mitpruefen' })}>Hilf beim Prüfen</a>
            </span>
          </p>
        </section>

        <Unterwegs />

        {folgen.map((f) => (
          <p key={f.id} className="hoeren__quelle">
            Ausschnitte aus dem Podcast „{f.reihe}“: {f.titel.replace(/\.$/, '')}. Die deutschen Texte sind die Untertitel des Podcasts,
            wörtlich übernommen; ausgelassene Stellen sind mit […] markiert. Dort heißt die Sprache „Turoyo“ oder
            „Suryoyo“ – hier in der App heißt sie wie im Lehrbuch „Surayt“.
          </p>
        ))}
      </main>

      <Leiste aktiv="hoeren" />
    </div>
  );
}

/** Alle Aufnahmen auf dem Gerät ablegen – im selben Speicher, den auch der Service Worker benutzt. */
function Unterwegs() {
  const [stand, setStand] = useState<number | 'fertig' | 'fehler' | null>(null);
  const moeglich = typeof caches !== 'undefined';
  useEffect(() => {
    if (!moeglich) return;
    let da = true;
    void caches
      .open('podcast')
      .then(async (c) => (await Promise.all(tondateien.map((t) => c.match(t)))).every(Boolean))
      .then((alle) => da && alle && setStand('fertig'))
      .catch(() => {});
    return () => void (da = false);
  }, [moeglich]);
  if (!moeglich) return null;

  const speichere = async () => {
    setStand(0);
    try {
      const c = await caches.open('podcast');
      let n = 0;
      for (const t of tondateien) {
        if (!(await c.match(t))) await c.add(t);
        setStand(++n / tondateien.length);
      }
      setStand('fertig');
    } catch {
      setStand('fehler');
    }
  };

  if (stand === 'fertig')
    return (
      <p className="unterwegs unterwegs--fertig">
        <IconHaken size={20} /> Alle Aufnahmen sind auf dem Handy – Hören klappt auch ohne Internet.
      </p>
    );
  return (
    <button type="button" className="unterwegs" onClick={() => void speichere()} disabled={typeof stand === 'number'}>
      <IconLaden size={22} />
      <span>
        <strong>{typeof stand === 'number' ? `Wird gespeichert … ${Math.round(stand * 100)} %` : 'Für unterwegs speichern'}</strong>
        <span>{stand === 'fehler' ? 'Das hat nicht geklappt. Tippe noch einmal.' : 'Alle Aufnahmen aufs Handy laden (etwa 8 MB)'}</span>
      </span>
    </button>
  );
}

// --- Ein Hörstück ----------------------------------------------------------------

export function HoerstueckScreen({ id }: { id: string }) {
  const stueck = stueckNachId.get(id);
  if (!stueck) return <GibtEsNicht />;
  return <Stueck stueck={stueck} />;
}

function Stueck({ stueck }: { stueck: Hoerstueck }) {
  const { hoerstuecke: geschafft } = useMotivation();
  const { gehoert } = useHoergedaechtnis();
  // Wer das Stück schon kennt, sieht die Übersetzung gleich.
  const [deutsch, setDeutsch] = useState(stueck.id in geschafft);
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const p = useHoerstand();
  const folge = folgeVon(stueck.id);
  const jetzt = p.audio === stueck.audio && p.zustand !== 'fehler' ? satzBei(stueck, p.zeit) : undefined;
  const i = hoerstuecke.indexOf(stueck);
  const naechstes = hoerstuecke[i + 1];
  const mitModeration = stueck.saetze.some((s) => s.moderation);
  const mitWoertern = stueck.saetze.some((s) => woerterImSatz(s.id).length > 0);

  // Schon laden, damit der erste Tipp sofort klingt.
  useEffect(() => void lade(stueck.audio).catch(() => {}), [stueck]);

  // Beim Durchhören mitscrollen, wenn der Satz nicht mehr zu sehen ist.
  const ganzes = p.audio === stueck.audio && p.bis === null && p.zustand === 'spielt';
  useEffect(() => {
    if (ganzes && jetzt) document.getElementById(jetzt.id)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [ganzes, jetzt]);

  const zeige = (s: Hoersatz) => setOffen((alt) => new Set(alt).add(s.id));

  return (
    <div className="seite stueck">
      <Kopf titel={stueck.titel} unter={`${folge?.reihe} · ${stueck.saetze.length} Sätze`} />
      <main className="stueck__inhalt">
        <p className="stueck__worum">{stueck.worum}</p>
        <div className="stueck__oben">
          <StueckPlayer stueck={stueck} />
        </div>

        <ol className="schrittfolge" aria-label="So geht’s">
          <li className={stueck.id in gehoert ? 'schrittfolge__fertig' : undefined}>Ohne Deutsch hören</li>
          <li className={deutsch || offen.size > 0 ? 'schrittfolge__fertig' : undefined}>Satz für Satz mit Deutsch</li>
          <li className={stueck.id in geschafft ? 'schrittfolge__fertig' : undefined}>Üben</li>
        </ol>

        <label className="schalter schalter--zeile">
          <span>
            <strong>Deutsch zeigen</strong>
            <span>Oder einzelne Sätze antippen</span>
          </span>
          <input type="checkbox" checked={deutsch} onChange={(e) => setDeutsch(e.target.checked)} />
        </label>

        <ul className="hoersaetze">
          {stueck.saetze.map((s, n) => {
            const sichtbar = deutsch || offen.has(s.id);
            const woerter = woerterImSatz(s.id);
            const wechsel = mitModeration && Boolean(s.moderation) !== Boolean(stueck.saetze[n - 1]?.moderation ?? !s.moderation);
            return (
              <li key={s.id} id={s.id} className={`hoersatz${s === jetzt ? ' hoersatz--jetzt' : ''}`}>
                {wechsel && <span className="hoersatz__wer">{s.moderation ? 'Moderation' : 'Gast'}</span>}
                <div className="hoersatz__zeile">
                  <StellenKnopf audio={stueck.audio} von={s.von} bis={s.bis} label={`Satz ${n + 1} anhören`} />
                  {sichtbar ? (
                    <div className="hoersatz__text">
                      <p>{s.deutsch}</p>
                      {woerter.length > 0 && (
                        <p className="hoersatz__woerter">
                          {woerter.map(({ spur, stelle }) => (
                            <WortChip key={spur.id} spur={spur} stelle={stelle} />
                          ))}
                        </p>
                      )}
                    </div>
                  ) : (
                    <button type="button" className="hoersatz__zu" onClick={() => zeige(s)}>
                      <span aria-hidden="true" style={{ width: `${Math.min(96, 30 + s.deutsch.length * 0.55)}%` }} />
                      <span aria-hidden="true" style={{ width: `${Math.min(70, 10 + s.deutsch.length * 0.3)}%` }} />
                      <span className="hoersatz__zeigen">
                        <IconAuge size={16} /> Deutsch zeigen
                      </span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {mitWoertern && (deutsch || offen.size > 0) && (
          <p className="hoeren__pruefen">
            <Schild stufe="zusammengesetzt" klein />
            <span>Die orangen Wörter stehen im Lehrbuch. Dass sie an dieser Stelle fallen, hat der Computer herausgehört.</span>
          </p>
        )}

        <div className="stueck__knoepfe">
          <a className="knopf" href={href({ name: 'hoeruebung', id: stueck.id })}>
            {stueck.id in geschafft ? 'Nochmal üben' : 'Jetzt üben'}
          </a>
          {naechstes && (
            <a className="knopf knopf--zweit" href={href({ name: 'hoeren', id: naechstes.id })}>
              Nächstes Hörstück
            </a>
          )}
        </div>
      </main>
    </div>
  );
}

/** Ein gefundenes Lehrbuch-Wort: der Knopf spielt genau diese Stelle, das Wort führt zu allen Stellen. */
function WortChip({ spur, stelle }: { spur: Spur; stelle: Spurstelle }) {
  const [von, bis] = wortBereich(stelle);
  return (
    <span className="wortchip">
      <StellenKnopf audio={stelle.audio} von={von} bis={bis} label={`Nur das Wort ${spur.wort} anhören`} />
      <a href={href({ name: 'wortspur', id: spur.id })}>
        <Surayt>{spur.wort}</Surayt>
      </a>
    </span>
  );
}

// --- Ein Wort im Podcast ------------------------------------------------------------

export function WortspurScreen({ id }: { id: string }) {
  const spur = spurNachId.get(id);
  if (!spur) return <GibtEsNicht />;
  return <Wortspur spur={spur} />;
}

function Wortspur({ spur }: { spur: Spur }) {
  const p = useHoerstand();
  const { urteile } = useHoergedaechtnis();
  const [reihe, setReihe] = useState(false);
  const lauf = useRef(0);
  useEffect(() => () => void lauf.current++, []);
  const lehrbuch = alleLektionen.flatMap((l) => l.wortschatz).find((w) => spur.eintraege.includes(w.id) && w.audio);
  const stellen = spur.stellen.filter((s) => urteile[stellenKennung(spur.id, s)] !== 'nein');

  async function alle() {
    const meiner = ++lauf.current;
    if (reihe) {
      setReihe(false);
      halte();
      return;
    }
    setReihe(true);
    for (const s of stellen) {
      const ausgang = await spieleStelle(s.audio, ...wortBereich(s));
      if (ausgang !== 'ende' || lauf.current !== meiner) break;
      await new Promise((r) => setTimeout(r, 450));
      if (lauf.current !== meiner) return;
    }
    if (lauf.current === meiner) setReihe(false);
  }

  return (
    <div className="seite stueck">
      <Kopf titel="Wort im Gespräch" verlauf unter={`${stellen.length} ${stellen.length === 1 ? 'Stelle' : 'Stellen'} im Podcast`} />
      <main className="stueck__inhalt">
        <section className="eintrag__karte">
          <Schild stufe="lehrbuch" />
          <p className="eintrag__sur">
            <Surayt>{spur.wort}</Surayt>
          </p>
          <p className="eintrag__de">{spur.bedeutung}</p>
          {lehrbuch?.audio && (
            <div className="spur__lehrbuch">
              <AudioButton url={lehrbuch.audio} label={spur.wort} />
              <span>So spricht es das Lehrbuch</span>
            </div>
          )}
          <a className="spur__mehr" href={href({ name: 'uebersetzer', id: spur.eintraege[0] })}>
            Im Übersetzer ansehen
          </a>
        </section>

        <h2 className="zwischentitel">So klingt es im Gespräch</h2>
        <p className="hoeren__pruefen">
          <Schild stufe="zusammengesetzt" klein />
          <span>
            Der Computer hat diese Stellen am Klang erkannt; einzelne können falsch sein. Sprichst du Surayt?{' '}
            <a href={href({ name: 'mitpruefen' })}>Hilf beim Prüfen</a>
          </span>
        </p>
        <div className="spur__werkzeug">
          <button type="button" className="knopf knopf--klein" onClick={() => void alle()}>
            {reihe ? <IconStopp size={18} /> : <IconPlay size={18} />}
            {reihe ? 'Stopp' : 'Alle nacheinander'}
          </button>
          <TempoWahl />
        </div>
        <ul className="stellen">
          {stellen.map((s) => {
            const [von, bis] = wortBereich(s);
            const stueck = stueckMitSatz(s.satz);
            const wort = p.audio === s.audio && p.von === von && p.bis === bis;
            const satz = p.audio === s.audio && p.von === s.ganz[0] && p.bis === s.ganz[1];
            const geprueft = s.geprueft || urteile[stellenKennung(spur.id, s)] === 'ja';
            return (
              <li key={`${s.satz}-${s.quelle}`} className={wort || satz ? 'stellen__jetzt' : undefined}>
                <p>{hervorgehoben(s.deutsch, s.treffer)}</p>
                <div className="stellen__knoepfe">
                  <span>
                    <StellenKnopf audio={s.audio} von={von} bis={bis} label="Nur das Wort anhören" /> Wort
                  </span>
                  <span>
                    <StellenKnopf audio={s.audio} von={s.ganz[0]} bis={s.ganz[1]} label="Den ganzen Satz anhören" /> Satz
                  </span>
                  {geprueft && (
                    <span className="stellen__geprueft">
                      <IconHaken size={16} /> bestätigt
                    </span>
                  )}
                  {stueck && (
                    <a href={href({ name: 'hoeren', id: stueck.id })} aria-label={`Zum Hörstück „${stueck.titel}“`}>
                      Hörstück <IconPfeil size={16} />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}

/** Das deutsche Wort, um das es geht, fett. */
export function hervorgehoben(text: string, treffer: string): ReactNode {
  const wort = new RegExp(`(?<![\\p{L}])${treffer}(?![\\p{L}])`, 'u');
  const i = text.search(wort);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{treffer}</mark>
      {text.slice(i + treffer.length)}
    </>
  );
}

// --- Teile ---------------------------------------------------------------------------

/** `verlauf`: Die Seite ist von vielen Stellen aus erreichbar – „Zurück“ führt dorthin, wo man herkam. */
export function Kopf({ titel, unter, verlauf = false }: { titel: string; unter?: string; verlauf?: boolean }) {
  const zurueck = (e: MouseEvent) => {
    if (!verlauf || !schonUnterwegs()) return;
    e.preventDefault();
    window.history.back();
  };
  return (
    <header className="kopf">
      <a className="kopf__zurueck" href={href({ name: 'hoeren' })} onClick={zurueck} aria-label={verlauf ? 'Zurück' : 'Zurück zur Übersicht'}>
        <IconZurueck />
      </a>
      <div className="kopf__titel">
        <h1>{titel}</h1>
        {unter && <span>{unter}</span>}
      </div>
    </header>
  );
}

export function GibtEsNicht() {
  return (
    <div className="seite leer">
      <p>Das gibt es hier nicht (mehr).</p>
      <a className="knopf" href={href({ name: 'hoeren' })}>
        Zur Übersicht
      </a>
    </div>
  );
}
