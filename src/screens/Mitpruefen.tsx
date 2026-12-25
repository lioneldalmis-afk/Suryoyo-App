// Mitprüfen: Wer Surayt spricht, hört eine gefundene Stelle nach der anderen und sagt,
// ob das Wort wirklich fällt. Das Ergebnis bleibt auf dem Gerät, bis man es selbst verschickt.

import { useEffect, useState } from 'react';
import { StellenKnopf } from '../components/Hoerplayer';
import { Surayt } from '../components/Surayt';
import { wortspuren } from '../data/podcast';
import { merkeUrteil, pruefbericht, stellenKennung, useHoergedaechtnis } from '../lib/hoeren';
import { spieleStelle } from '../lib/hoerplayer';
import { href } from '../lib/router';
import { hervorgehoben, Kopf, wortBereich } from './Hoeren';

const alle = wortspuren.flatMap((spur) =>
  spur.stellen.filter((s) => !s.geprueft).map((stelle) => ({ spur, stelle, kennung: stellenKennung(spur.id, stelle) })),
);

export function MitpruefenScreen() {
  const g = useHoergedaechtnis();
  const [los, setLos] = useState(false);
  const [zurueck, setZurueck] = useState<string[]>([]);
  const offen = alle.filter((x) => !(x.kennung in g.urteile));
  const erledigt = alle.length - offen.length;
  const dran = offen[0];

  useEffect(() => {
    if (los && dran) void spieleStelle(dran.stelle.audio, ...wortBereich(dran.stelle));
  }, [los, dran]);

  const sage = (u: 'ja' | 'nein' | 'unsicher') => {
    setZurueck((z) => [...z, dran.kennung]);
    merkeUrteil(dran.kennung, u);
  };

  return (
    <div className="seite stueck">
      <Kopf titel="Hilf beim Prüfen" unter={`${erledigt} von ${alle.length} Stellen geprüft`} />
      <main className="stueck__inhalt">
        {!los && (
          <>
            <p className="stueck__worum">
              Der Computer hat im Podcast Wörter aus dem Lehrbuch herausgehört. Ob das stimmt, kann nur jemand sagen, der
              Surayt spricht – vielleicht du, vielleicht deine Eltern oder Großeltern.
            </p>
            <p className="hoeren__tipp">
              Du hörst immer eine kurze Stelle und sagst, ob das Wort dort fällt. Das geht schnell, und du kannst jederzeit
              aufhören: Dein Stand bleibt auf diesem Handy.
            </p>
            {dran && (
              <button type="button" className="knopf" onClick={() => setLos(true)}>
                {erledigt === 0 ? 'Los geht’s' : 'Weiter prüfen'}
              </button>
            )}
          </>
        )}

        {los && dran && (
          <>
            <div className="balken" aria-hidden="true">
              <span style={{ width: `${(erledigt / alle.length) * 100}%` }} />
            </div>
            <section className="eintrag__karte pruefkarte">
              <p>Hörst du hier dieses Wort?</p>
              <p className="eintrag__sur">
                <Surayt>{dran.spur.wort}</Surayt>
              </p>
              <p className="eintrag__de">{dran.spur.bedeutung}</p>
              <div className="pruefkarte__ton">
                <span>
                  <StellenKnopf audio={dran.stelle.audio} von={wortBereich(dran.stelle)[0]} bis={wortBereich(dran.stelle)[1]} label="Die Stelle anhören" gross />
                  Stelle
                </span>
                <span>
                  <StellenKnopf audio={dran.stelle.audio} von={dran.stelle.ganz[0]} bis={dran.stelle.ganz[1]} label="Den ganzen Satz anhören" gross />
                  Ganzer Satz
                </span>
              </div>
              <p className="pruefkarte__satz">{hervorgehoben(dran.stelle.deutsch, dran.stelle.treffer)}</p>
            </section>
            <div className="pruefkarte__knoepfe">
              <button type="button" className="knopf knopf--ja" onClick={() => sage('ja')}>
                Ja, stimmt
              </button>
              <button type="button" className="knopf knopf--zweit" onClick={() => sage('nein')}>
                Nein
              </button>
              <button type="button" className="pruefkarte__weiss" onClick={() => sage('unsicher')}>
                Weiß ich nicht
              </button>
              {zurueck.length > 0 && (
                <button
                  type="button"
                  className="pruefkarte__weiss"
                  onClick={() => {
                    merkeUrteil(zurueck[zurueck.length - 1], null);
                    setZurueck((z) => z.slice(0, -1));
                  }}
                >
                  Letzte Antwort zurücknehmen
                </button>
              )}
            </div>
          </>
        )}

        {!dran && <p className="stueck__worum">Alles geprüft – danke für deine Hilfe!</p>}
        {erledigt > 0 && <Verschicken text={pruefbericht(g)} />}
        <a className="spur__mehr" href={href({ name: 'hoeren' })}>
          Zurück zum Hören
        </a>
      </main>
    </div>
  );
}

function Verschicken({ text }: { text: string }) {
  const [kopiert, setKopiert] = useState(false);
  if (!text) return null;
  const los = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Prüfung der Podcast-Stellen', text });
      else {
        await navigator.clipboard.writeText(text);
        setKopiert(true);
      }
    } catch {
      // abgebrochen
    }
  };
  return (
    <section className="verschicken">
      <h2 className="zwischentitel">Ergebnis verschicken</h2>
      <p className="hoeren__tipp">
        Damit deine Antworten in die App kommen, schick sie an die Person, die dir die App gezeigt hat. Es stehen nur
        Wörter, Zeiten und Ja oder Nein darin.
      </p>
      <button type="button" className="knopf knopf--zweit" onClick={() => void los()}>
        {kopiert ? 'Kopiert – jetzt einfügen und abschicken' : 'Antworten teilen'}
      </button>
    </section>
  );
}
