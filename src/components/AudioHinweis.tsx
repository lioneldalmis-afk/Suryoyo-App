import { useEffect, useRef, useState } from 'react';
import { useAudioStatus } from '../lib/audio';
import { useHoerstand } from '../lib/hoerplayer';

const RUHE_MS = 30000;

/** Kurze Meldung, wenn eine Aufnahme nicht geladen werden konnte. */
export function AudioHinweis() {
  const lehrbuch = useAudioStatus().zustand === 'fehler';
  const podcast = useHoerstand().zustand === 'fehler';
  const fehler = lehrbuch || podcast;
  const [sichtbar, setSichtbar] = useState(false);
  const zuletzt = useRef(0);

  useEffect(() => {
    if (!fehler) return;
    // Wer offline übt, soll die Meldung nicht bei jeder Aufgabe wieder sehen.
    if (Date.now() - zuletzt.current < RUHE_MS) return;
    zuletzt.current = Date.now();
    setSichtbar(true);
    // Kein Aufräumen: Die Meldung soll auch dann verschwinden, wenn inzwischen etwas anderes spielt.
    setTimeout(() => setSichtbar(false), 4000);
  }, [fehler]);

  if (!sichtbar) return null;
  return (
    <div className="hinweis" role="status">
      Die Aufnahme lädt gerade nicht. Für Audio brauchst du Internet.
    </div>
  );
}
