// Player für den Podcast: spielt ein ganzes Hörstück oder nur eine Stelle daraus,
// auch langsamer. Anders als die Lehrbuch-Aufnahmen (`audio.ts`) liegt der Ton in der
// App selbst; er wird ganz geladen, damit Springen genau und offline funktioniert.

import { useSyncExternalStore } from 'react';
import { auchVerstummen, stopp, type Ausgang } from './audio';

export interface Hoerstand {
  audio: string | null;
  /** Die gewünschte Stelle; `bis: null` heißt bis zum Ende. */
  von: number;
  bis: number | null;
  zustand: 'ruhe' | 'laedt' | 'spielt' | 'pause' | 'fehler';
  /** Wo der Ton gerade ist, in Sekunden (auf Zehntel). */
  zeit: number;
}

const RUHE: Hoerstand = { audio: null, von: 0, bis: null, zustand: 'ruhe', zeit: 0 };
const STILLE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

let stand: Hoerstand = RUHE;
let element: HTMLAudioElement | null = null;
let fertig: ((a: Ausgang) => void) | null = null;
let tempo = 1;
let bild = 0;
const zuhoerer = new Set<() => void>();
const geladen = new Map<string, Promise<string>>();

function setze(neu: Partial<Hoerstand>) {
  stand = { ...stand, ...neu };
  zuhoerer.forEach((f) => f());
}

function beende(ausgang: Ausgang) {
  cancelAnimationFrame(bild);
  const melden = fertig;
  fertig = null;
  if (ausgang === 'fehler') setze({ zustand: 'fehler' });
  else setze(RUHE);
  melden?.(ausgang);
}

/** Lädt eine Tondatei ganz (vom Service Worker auch ohne Internet) und merkt sie sich. */
export function lade(audio: string): Promise<string> {
  let p = geladen.get(audio);
  if (!p) {
    p = fetch(audio)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => URL.createObjectURL(new Blob([b], { type: 'audio/mpeg' })));
    p.catch(() => geladen.delete(audio)); // beim nächsten Antippen neu versuchen
    geladen.set(audio, p);
  }
  return p;
}

function schaue() {
  if (!element || stand.zustand !== 'spielt') return;
  const t = element.currentTime;
  if (stand.bis !== null && t >= stand.bis) {
    element.pause();
    beende('ende');
    return;
  }
  const zeit = Math.round(t * 10) / 10;
  if (zeit !== stand.zeit) setze({ zeit });
}

function player() {
  if (!element) {
    element = new Audio();
    element.preload = 'auto';
    // `timeupdate` kommt auch, wenn die App im Hintergrund ist und keine Bilder gezeichnet werden.
    element.addEventListener('timeupdate', schaue);
    element.addEventListener('ended', () => {
      if (stand.zustand === 'spielt') beende('ende');
    });
  }
  return element;
}

const laufe = () => {
  schaue();
  if (stand.zustand === 'spielt') bild = requestAnimationFrame(laufe);
};

/** Spielt `audio` von einer Stelle bis zu einer anderen (oder bis zum Ende). */
export async function spieleStelle(audio: string, von = 0, bis: number | null = null): Promise<Ausgang> {
  stopp(); // alles andere verstummt – auch eine laufende Stelle hier
  const a = player();
  const ergebnis = new Promise<Ausgang>((r) => (fertig = r));
  const meine = fertig;
  setze({ audio, von, bis, zustand: 'laedt', zeit: von });
  if (!a.dataset.entsperrt) {
    // iOS erlaubt Ton nur direkt im Fingertipp: Der Player läuft einmal stumm, bis die Datei da ist.
    a.dataset.entsperrt = 'ja';
    a.src = STILLE;
    a.play().catch(() => {});
  }
  try {
    const url = await lade(audio);
    if (fertig !== meine) return ergebnis;
    if (a.src !== url) {
      a.src = url;
      await new Promise<void>((ja, nein) => {
        a.addEventListener('loadedmetadata', () => ja(), { once: true });
        a.addEventListener('error', () => nein(new Error('Ton')), { once: true });
      });
      if (fertig !== meine) return ergebnis;
    }
    a.playbackRate = tempo;
    a.preservesPitch = true;
    a.currentTime = von;
    await a.play();
    if (fertig !== meine) return ergebnis;
    setze({ zustand: 'spielt' });
    laufe();
  } catch (grund) {
    if (fertig === meine) {
      const verweigert = grund instanceof DOMException && grund.name === 'NotAllowedError';
      beende(verweigert ? 'abbruch' : 'fehler');
    }
  }
  return ergebnis;
}

export function pausiere() {
  if (stand.zustand !== 'spielt') return;
  element?.pause();
  cancelAnimationFrame(bild);
  setze({ zustand: 'pause' });
}

export function spieleWeiter() {
  if (stand.zustand !== 'pause' || !element) return;
  setze({ zustand: 'spielt' });
  element.play().then(laufe, () => beende('abbruch'));
}

/** Hält an und vergisst die Stelle. */
export function halte() {
  if (!fertig) {
    if (stand.zustand === 'fehler') setze(RUHE);
    return;
  }
  element?.pause();
  beende('abbruch');
}
auchVerstummen(halte);

export const TEMPI = [0.6, 0.8, 1] as const;

export function setzeTempo(t: number) {
  tempo = t;
  if (element) element.playbackRate = t;
}

const abonnieren = (f: () => void) => {
  zuhoerer.add(f);
  return () => void zuhoerer.delete(f);
};

export const useHoerstand = () => useSyncExternalStore(abonnieren, () => stand);
