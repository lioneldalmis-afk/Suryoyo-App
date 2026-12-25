// Bedienung des Podcast-Players: großer Knopf, Satzleiste und Tempo.

import { merkeGehoert, satzBei, useHoergedaechtnis, waehleTempo } from '../lib/hoeren';
import { halte, pausiere, spieleStelle, spieleWeiter, TEMPI, useHoerstand } from '../lib/hoerplayer';
import type { Hoerstueck } from '../types';
import { IconPause, IconPlay, IconStopp } from './Icons';

/** Dauer als „0:35“. */
export const alsZeit = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Kleiner runder Knopf für eine Stelle: tippen spielt sie, nochmal tippen stoppt. */
export function StellenKnopf(props: {
  audio: string;
  von: number;
  bis: number;
  label: string;
  gross?: boolean;
  onStart?: () => void;
}) {
  const { audio, von, bis, label, gross = false, onStart } = props;
  const p = useHoerstand();
  const aktiv = p.audio === audio && p.von === von && p.bis === bis && p.zustand !== 'fehler';
  return (
    <button
      type="button"
      className={`stelle${gross ? ' stelle--gross' : ''}${aktiv ? ' stelle--aktiv' : ''}`}
      aria-label={aktiv ? 'Stopp' : label}
      onClick={(e) => {
        e.stopPropagation();
        onStart?.();
        if (aktiv) halte();
        else void spieleStelle(audio, von, bis);
      }}
    >
      {aktiv ? <IconStopp size={gross ? 34 : 20} /> : <IconPlay size={gross ? 34 : 20} />}
    </button>
  );
}

export function TempoWahl() {
  const { tempo } = useHoergedaechtnis();
  return (
    <div className="tempo" role="group" aria-label="Tempo">
      {TEMPI.map((t) => (
        <button key={t} type="button" aria-pressed={t === tempo} onClick={() => waehleTempo(t)}>
          {t.toLocaleString('de-DE')}×
        </button>
      ))}
    </div>
  );
}

/** Spielt ein ganzes Hörstück; jeder Satz ist ein antippbarer Abschnitt der Leiste. */
export function StueckPlayer({ stueck }: { stueck: Hoerstueck }) {
  const p = useHoerstand();
  const meins = p.audio === stueck.audio;
  const ganzes = meins && p.bis === null;
  const jetzt = meins && p.zustand !== 'fehler' ? satzBei(stueck, p.zeit) : undefined;

  const spieleAb = async (von: number) => {
    const ausgang = await spieleStelle(stueck.audio, von);
    // „Gehört“ zählt nur, wer von vorne bis zum Ende dabei war.
    if (ausgang === 'ende' && von === 0) merkeGehoert(stueck.id);
  };
  const tippe = () => {
    if (ganzes && p.zustand === 'spielt') pausiere();
    else if (ganzes && p.zustand === 'pause') spieleWeiter();
    else void spieleAb(0);
  };
  const laeuft = ganzes && (p.zustand === 'spielt' || p.zustand === 'laedt');

  return (
    <section className="stueckplayer" aria-label="Hörstück abspielen">
      <div className="stueckplayer__zeile">
        <button type="button" className="stueckplayer__knopf" onClick={tippe} aria-label={laeuft ? 'Pause' : 'Ganzes Hörstück anhören'}>
          {laeuft ? <IconPause size={38} /> : <IconPlay size={38} />}
        </button>
        <div className="stueckplayer__rechts">
          <span className="stueckplayer__zeit">
            {alsZeit(meins ? p.zeit : 0)} <span>/ {alsZeit(stueck.dauer)}</span>
          </span>
          <TempoWahl />
        </div>
      </div>
      <div className="satzleiste">
        {stueck.saetze.map((s, i) => {
          const anteil = !meins ? 0 : Math.min(1, Math.max(0, (p.zeit - s.von) / (s.bis - s.von)));
          return (
            <button
              key={s.id}
              type="button"
              style={{ flexGrow: s.bis - s.von }}
              className={s === jetzt ? 'satzleiste__jetzt' : undefined}
              aria-label={`Ab Satz ${i + 1} anhören`}
              onClick={() => void spieleAb(i === 0 ? 0 : s.von)}
            >
              <span>
                <span style={{ width: `${anteil * 100}%` }} />
              </span>
            </button>
          );
        })}
      </div>
      {p.zustand === 'fehler' && (
        <p className="stueckplayer__fehler" role="alert">
          Der Ton lädt gerade nicht. Prüfe deine Internetverbindung und tippe noch einmal.
        </p>
      )}
    </section>
  );
}
