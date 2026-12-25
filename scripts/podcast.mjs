// Podcast einlesen (Fahrplan, Phase 4c): macht aus einer Folge (MP3 + Transkript als Word-Datei)
// die Hörstücke der App.
//
//   npm run podcast -- <Folge> <Ordner mit der .mp3 und der .docx>
//   npm run podcast -- kano-talk-01 ~/Downloads/folge1
//   npm run podcast -- kano-talk-01 pruefung <Textdatei>     (Ergebnis von „Mitprüfen“ eintragen)
//
// Welche Abschnitte in die App kommen, steht in inhalte/podcast/<Folge>.json. Die deutschen
// Untertitel werden wörtlich übernommen (Auslassungen sind mit […] gekennzeichnet); Surayt-Text
// gibt es zum Podcast nicht, und es wird auch keiner geschrieben. Die Wortspuren
// (inhalte/podcast/<Folge>-wortspuren.json) findet scripts/podcast-wortspuren.py.
//
// Braucht ffmpeg. Ergebnis: src/data/podcast.json und public/podcast/*.mp3.

import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

const [folge, ordner, nurSaetze] = process.argv.slice(2);
if (!folge || !ordner) {
  console.error('Aufruf: npm run podcast -- <Folge> <Ordner mit .mp3 und .docx>');
  process.exit(1);
}
const wurzel = path.resolve(import.meta.dirname, '..');

// „Mitprüfen“ in der App liefert Zeilen wie „KT01 7:48 msakar 471.52 ja“. Sie kommen in die
// Wortspuren-Datei (`geprueft`) und gleich in die App-Daten – dafür braucht es den Ton nicht noch einmal.
if (ordner === 'pruefung') {
  const urteile = new Map(
    [...fs.readFileSync(nurSaetze, 'utf8').matchAll(/^(\S+) (\d+:\d\d) (\S+) ([\d.]+) (ja|nein)\s*$/gm)].map((m) => [`${m[1]} ${m[2]} ${m[3]} ${m[4]}`, m[5] === 'ja']),
  );
  let n = 0;
  const trage = (kennung, stelle) => {
    if (!urteile.has(kennung)) return;
    stelle.geprueft = urteile.get(kennung);
    n++;
  };
  const spurenDatei = path.join(wurzel, 'inhalte/podcast', `${folge}-wortspuren.json`);
  const id = JSON.parse(fs.readFileSync(path.join(wurzel, 'inhalte/podcast', `${folge}.json`), 'utf8')).id;
  let text = fs.readFileSync(spurenDatei, 'utf8');
  // Zeile für Zeile ersetzen, damit die Datei lesbar bleibt (eine Stelle je Zeile).
  let wort = '';
  text = text
    .split('\n')
    .map((zeile) => {
      wort = zeile.match(/^ {2}\{"id": "([^"]+)"/)?.[1] ?? wort;
      const m = zeile.match(/^( {3})(\{.*\})(,?)$/);
      if (!m) return zeile;
      const stelle = JSON.parse(m[2]);
      trage(`${id} ${stelle.untertitel} ${wort} ${stelle.von}`, stelle);
      return m[1] + JSON.stringify(stelle).replace(/","/g, '", "').replace(/":/g, '": ').replace(/,"/g, ', "') + m[3];
    })
    .join('\n');
  JSON.parse(text);
  fs.writeFileSync(spurenDatei, text);
  const app = path.join(wurzel, 'src/data/podcast.json');
  const daten = JSON.parse(fs.readFileSync(app, 'utf8'));
  for (const w of daten.folgen.find((f) => f.id === id).wortspuren) {
    for (const s of w.stellen) trage(`${id} ${s.zeit} ${w.id} ${s.quelle}`, s);
    w.stellen = w.stellen.filter((s) => s.geprueft !== false);
  }
  fs.writeFileSync(app, JSON.stringify(daten, null, 2) + '\n');
  // Einzelne Sätze, die jetzt niemand mehr braucht, verschwinden auch als Aufnahme.
  const neueDaten = JSON.stringify(daten);
  for (const name of fs.readdirSync(path.join(wurzel, 'public/podcast')))
    if (!neueDaten.includes(`podcast/${name}`)) fs.unlinkSync(path.join(wurzel, 'public/podcast', name));
  console.log(`${n / 2} Urteile eingetragen: ${[...urteile.values()].filter(Boolean).length} bestätigt, ${[...urteile.values()].filter((x) => !x).length} verworfen`);
  process.exit(0);
}

const plan = JSON.parse(fs.readFileSync(path.join(wurzel, 'inhalte/podcast', `${folge}.json`), 'utf8'));
const datei = (endung) => {
  const name = fs.readdirSync(ordner).find((n) => n.toLowerCase().endsWith(endung));
  if (!name) throw new Error(`Keine ${endung}-Datei in ${ordner}`);
  return path.join(ordner, name);
};

// --- Transkript ----------------------------------------------------------------

/** Eine Datei aus einem ZIP-Archiv (eine .docx ist eines). */
function ausZip(archiv, name) {
  const b = fs.readFileSync(archiv);
  const ende = b.lastIndexOf(Buffer.from('504b0506', 'hex'));
  let p = b.readUInt32LE(ende + 16);
  for (let i = b.readUInt16LE(ende + 10); i > 0; i--) {
    const [nameLaenge, extra, kommentar] = [28, 30, 32].map((o) => b.readUInt16LE(p + o));
    if (b.toString('utf8', p + 46, p + 46 + nameLaenge) === name) {
      const lokal = b.readUInt32LE(p + 42);
      const start = lokal + 30 + b.readUInt16LE(lokal + 26) + b.readUInt16LE(lokal + 28);
      const daten = b.subarray(start, start + b.readUInt32LE(p + 20));
      return (b.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(daten) : daten).toString('utf8');
    }
    p += 46 + nameLaenge + extra + kommentar;
  }
  throw new Error(`${name} fehlt in ${archiv}`);
}

const klartext = (xml) =>
  xml
    .replace(/<w:(?:br|cr)\b[^>]*>/g, '\n')
    .replace(/<w:tab\b[^>]*>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\u{A0}/gu, ' ');

const sekunden = (zeit) => zeit.split(':').reduce((s, t) => s * 60 + Number(t), 0);

/** Untertitel: { t, deutsch } – die Überschriften „Kapitel 3: …“ fallen weg. */
function untertitel() {
  const xml = ausZip(datei('.docx'), 'word/document.xml');
  const zeilen = [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)]
    .flatMap((m) => klartext(m[0]).split('\n'))
    .map((z) => z.trim())
    .filter(Boolean);
  const liste = [];
  for (let i = 0; i < zeilen.length; i++) {
    if (/^\d+:\d\d(:\d\d)?$/.test(zeilen[i])) {
      liste.push({ t: sekunden(zeilen[i]), deutsch: '' });
      // Darunter steht dieselbe Zeit noch einmal in Worten („2 Minuten, 30 Sekunden“).
      if (/^(\d+ (Stunden?|Minuten?|Sekunden?)(, )?)+$/.test(zeilen[i + 1] ?? '')) i++;
    } else if (!/^Kapitel\s*\d+:/.test(zeilen[i]) && liste.length) {
      const l = liste.at(-1);
      l.deutsch = `${l.deutsch} ${zeilen[i]}`.trim();
    }
  }
  return liste;
}

// --- Satzgrenzen im Ton ----------------------------------------------------------

const mp3 = datei('.mp3');
const RATE = 16000;
const SCHRITT = 160; // 10 ms

/** Sprechpausen: [Anfang, Ende] in Sekunden. */
function pausen() {
  const roh = execFileSync('ffmpeg', ['-v', 'error', '-i', mp3, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], {
    maxBuffer: 1 << 30,
  });
  const x = new Int16Array(roh.buffer, roh.byteOffset, roh.length >> 1);
  const n = Math.floor(x.length / SCHRITT);
  const pegel = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let k = i * SCHRITT; k < (i + 1) * SCHRITT; k++) e += (x[k] / 32768) ** 2;
    pegel[i] = 10 * Math.log10(e / SCHRITT + 1e-9);
  }
  const glatt = pegel.map((_, i) => {
    const s = pegel.subarray(Math.max(0, i - 2), i + 3);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
  // Schwelle aus der Umgebung (15 s): deutlich leiser als gesprochen wird.
  const schwelle = [];
  for (let m = 0; m < n; m += 100) {
    const s = Float32Array.from(glatt.subarray(Math.max(0, m - 750), m + 750)).sort();
    schwelle.push(Math.max(s[Math.floor(s.length * 0.9)] - 24, s[Math.floor(s.length * 0.05)] + 4));
  }
  const liste = [];
  for (let i = 0; i < n; i++) {
    const a = i;
    while (i < n && glatt[i] < schwelle[Math.floor(i / 100)]) i++;
    if (i - a >= 8) liste.push([a / 100, i / 100]);
  }
  return liste;
}

/** Zeit eines Untertitels (ganze Sekunden) auf die Sprechpause davor schieben. */
function satzgrenzen(saetze, stille, ende) {
  const grenzen = saetze.map(({ t }) => {
    let beste = null;
    for (const [a, b] of stille) {
      if (b < t - 1 || a > t + 2) continue;
      // Lange Pausen sind wahrscheinlicher; gesprochen wird meist innerhalb der angezeigten Sekunde.
      const wert = Math.min(b - a, 0.8) * 1.6 - Math.abs(b - (t + 0.45)) * 0.9;
      if (!beste || wert > beste.wert) beste = { wert, a, b };
    }
    return beste && beste.wert > -0.9 ? { von: Math.max(beste.a, beste.b - 0.12), davor: Math.min(beste.b, beste.a + 0.18), a: beste.a, b: beste.b } : { von: t, davor: t, a: t, b: t };
  });
  return saetze.map((s, i) => {
    const [vorher, nachher] = [grenzen[i], grenzen[i + 1] ?? { davor: ende, b: ende }];
    // `ab` und `ende`: wie weit eine Aufnahme mit diesem Satz reichen darf, ohne dass der Nachbarsatz anklingt.
    return { ...s, nr: i + 1, von: vorher.von, bis: nachher.davor, ab: Math.max(vorher.a, vorher.von - 0.1), ende: Math.min(nachher.b, nachher.davor + 0.15) };
  });
}

const roh = untertitel();
const dauer = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).toString());
const alle = satzgrenzen(roh, pausen(), dauer);

for (const [a, b] of plan.zusammen ?? []) {
  const i = alle.findIndex((s) => s.t === sekunden(a));
  if (alle[i + 1]?.t !== sekunden(b)) throw new Error(`${a} und ${b} stehen nicht hintereinander`);
  alle.splice(i, 2, { ...alle[i], deutsch: `${alle[i].deutsch} ${alle[i + 1].deutsch}`, bis: alle[i + 1].bis, ende: alle[i + 1].ende });
}
for (const [zeit, alt, neu] of plan.auslassungen ?? []) {
  const s = alle.find((x) => x.t === sekunden(zeit));
  if (!s?.deutsch.includes(alt)) throw new Error(`Auslassung passt nicht: ${zeit} „${alt}“`);
  s.deutsch = s.deutsch.replace(alt, neu);
}

if (nurSaetze) {
  // Zwischenergebnis für scripts/podcast-wortspuren.py
  fs.writeFileSync(nurSaetze, JSON.stringify(alle.map(({ ab, ende, ...s }) => s), null, 1));
  console.log(`${alle.length} Sätze → ${nurSaetze}`);
  process.exit(0);
}

// --- Hörstücke -------------------------------------------------------------------

const ziel = path.join(wurzel, 'public/podcast');
fs.mkdirSync(ziel, { recursive: true });
for (const n of fs.readdirSync(ziel)) if (n.startsWith(`${folge}-`)) fs.unlinkSync(path.join(ziel, n));

/**
 * Schneidet einen Abschnitt aus: mono, gleich laut, als MP3 (läuft in jedem Browser). Die Prüfsumme im
 * Dateinamen sorgt dafür, dass Handys einen neu geschnittenen Abschnitt nicht aus dem alten Speicher holen.
 */
const starte = promisify(execFile);
let frei = os.availableParallelism(); // so viele Schnitte gleichzeitig
const warten = [];
async function schneide(name, von, bis) {
  if (frei > 0) frei--;
  else await new Promise((r) => warten.push(r));
  const roh = path.join(ziel, `${name}.roh.mp3`);
  await starte('ffmpeg', [
    ...['-v', 'error', '-y', '-ss', von.toFixed(3), '-to', bis.toFixed(3), '-i', mp3, '-vn', '-map_metadata', '-1'],
    ...['-af', `loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100,afade=t=in:d=0.03,afade=t=out:st=${(bis - von - 0.06).toFixed(3)}:d=0.06`, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k'],
    roh,
  ]);
  if (warten.length) warten.shift()();
  else frei++;
  const datei = `${name}-${createHash('sha256').update(fs.readFileSync(roh)).digest('hex').slice(0, 8)}.mp3`;
  fs.renameSync(roh, path.join(ziel, datei));
  return `podcast/${datei}`;
}
const rund = (x) => Math.round(x * 100) / 100;

const stelleVon = new Map(); // Satz-Nummer → { audio, von, bis }
const stuecke = await Promise.all(plan.stuecke.map(async (p) => {
  const teil = alle.filter((s) => s.t >= sekunden(p.von) && s.t <= sekunden(p.bis));
  const start = teil[0].ab;
  const schluss = teil.at(-1).ende;
  const audio = await schneide(`${folge}-${p.id}`, start, schluss);
  const moderation = new Set(p.moderation.map(sekunden));
  const saetze = teil.map((s) => {
    const e = { id: `${plan.id}-${s.nr}`, von: rund(s.von - start), bis: rund(s.bis - start), deutsch: s.deutsch };
    if (moderation.has(s.t)) e.moderation = true;
    stelleVon.set(s.nr, { audio, start, satz: e });
    return e;
  });
  return { id: `${plan.id.toLowerCase()}-${p.id}`, stufe: p.stufe, titel: p.titel, worum: p.worum, audio, dauer: rund(schluss - start), saetze };
}));

// --- Wortspuren ------------------------------------------------------------------

const spurenDatei = path.join(wurzel, 'inhalte/podcast', `${folge}-wortspuren.json`);
const spuren = fs.existsSync(spurenDatei) ? JSON.parse(fs.readFileSync(spurenDatei, 'utf8')).spuren : [];
const satzZu = (f) => alle.find((x) => x.t === sekunden(f.untertitel));
const gilt = (f) => f.geprueft !== false && !plan.ohne_wortspuren?.includes(f.untertitel);

// Sätze außerhalb der Hörstücke bekommen eine eigene kleine Aufnahme.
const einzeln = new Set(spuren.flatMap((w) => w.stellen.filter(gilt).map(satzZu)).filter((s) => !stelleVon.has(s.nr)));
await Promise.all(
  [...einzeln].map(async (s) => {
    const start = s.ab;
    const audio = await schneide(`${folge}-satz-${s.nr}`, start, s.ende);
    const satz = { id: `${plan.id}-${s.nr}`, von: rund(s.von - start), bis: rund(s.bis - start), deutsch: s.deutsch };
    stelleVon.set(s.nr, { audio, start, satz });
  }),
);

const wortspuren = spuren.map((w) => ({
  id: w.id,
  wort: w.wort,
  bedeutung: w.bedeutung,
  eintraege: w.eintraege,
  stellen: w.stellen.filter(gilt).map((f) => {
    const { audio, start, satz } = stelleVon.get(satzZu(f).nr);
    return {
      satz: satz.id,
      zeit: f.untertitel,
      quelle: f.von,
      audio,
      wort: [rund(f.von - start), rund(f.bis - start)],
      ganz: [satz.von, satz.bis],
      deutsch: satz.deutsch,
      treffer: f.im_deutschen,
      ...(f.geprueft ? { geprueft: true } : {}),
    };
  }),
}));

const ausgabe = path.join(wurzel, 'src/data/podcast.json');
const bisher = fs.existsSync(ausgabe) ? JSON.parse(fs.readFileSync(ausgabe, 'utf8')) : { folgen: [] };
const neu = { id: plan.id, reihe: plan.reihe, titel: plan.titel, abgerufen: plan.abgerufen, stuecke, wortspuren };
bisher.folgen = [...bisher.folgen.filter((f) => f.id !== plan.id), neu].sort((a, b) => a.id.localeCompare(b.id));
fs.writeFileSync(ausgabe, JSON.stringify(bisher, null, 2) + '\n');

const mb = fs.readdirSync(ziel).reduce((s, n) => s + fs.statSync(path.join(ziel, n)).size, 0) / 1e6;
console.log(
  `${stuecke.length} Hörstücke, ${stuecke.reduce((n, s) => n + s.saetze.length, 0)} Sätze, ` +
    `${(stuecke.reduce((n, s) => n + s.dauer, 0) / 60).toFixed(1)} Minuten; ${wortspuren.length} Wortspuren mit ` +
    `${wortspuren.reduce((n, w) => n + w.stellen.length, 0)} Stellen; ${mb.toFixed(1)} MB Ton`,
);
