// Erklärkarte in einer Grammatik-Einheit (Fahrplan, Phase 3b): ein Stück der
// Grammatik-Seite des Lehrbuchs, wörtlich – Überschriften, Absätze und Tabellen
// mit Aufnahmen. Danach kommen die Übungen dazu.

import type { Schritt } from '../lib/session';
import { ohneNummer } from '../lib/grammatikeinheiten';
import { GrammatikBloecke } from './Grammatik';

type ErklaerungSchritt = Extract<Schritt, { typ: 'erklaerung' }>;

export function Erklaerung({ schritt, onWeiter }: { schritt: ErklaerungSchritt; onWeiter: () => void }) {
  const erster = schritt.bloecke[0];
  // Die Überschrift steht schon oben als Titel der Karte.
  const doppelt = erster?.art === 'titel' && schritt.titel.startsWith(ohneNummer(erster.text));
  return (
    <div className="aufgabe">
      <div className="aufgabe__inhalt">
        <p className="aufgabe__art">
          Grammatik{schritt.anzahl > 1 ? ` · Erklärung ${schritt.nr} von ${schritt.anzahl}` : ''}
        </p>
        <h1 className="aufgabe__frage">{schritt.titel}</h1>
        <div className="erklaerkarte">
          <GrammatikBloecke bloecke={schritt.bloecke} ohneErsteUeberschrift={doppelt} />
        </div>
        <p className="erklaerkarte__hinweis">Lies es in Ruhe und hör dir die Beispiele an – gleich wird geübt.</p>
      </div>
      <footer className="aufgabe__fuss">
        <button type="button" className="knopf" autoFocus onClick={onWeiter}>
          Weiter
        </button>
      </footer>
    </div>
  );
}
