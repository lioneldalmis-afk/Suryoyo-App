#!/usr/bin/env python3
"""Findet Lehrbuch-Wörter in einer Podcast-Folge (Fahrplan, Phase 4c).

    npm run podcast -- <Folge> <Ordner mit .mp3/.docx> saetze.json      (nur die Sätze mit Zeiten)
    python scripts/podcast-wortspuren.py <Folge> <Folge.mp3> saetze.json <Modell.pth> <Arbeitsordner>
    npm run podcast -- <Folge> <Ordner mit .mp3/.docx>                  (App-Daten bauen)

Zum Podcast gibt es keinen Surayt-Text. Gesucht wird deshalb nur, was im Lehrbuch steht
(inhalte/podcast/wortliste.json), und nur in Sätzen, deren Untertitel die Bedeutung enthält.
Zwei Hinweise müssen zusammenpassen:

1. Aussprache: espeak-ng spricht die Umschrift des Lehrbuchs (arabische Laute); die Stelle im
   Satz, die am ähnlichsten klingt, ist der Kandidat.
2. Wiederkehr: Kommt das Wort in mehreren Sätzen vor, müssen sich die Stellen auch
   untereinander ähneln – mehr als Stellen in Sätzen ohne diese Bedeutung.

Ähnlichkeit messen die Merkmale eines Sprachmodells, das viele Sprachen gehört hat (XLS-R 300M,
Schicht 12). Als Gegenprobe läuft jedes Wort sechsmal mit zufälligen Sätzen ohne die Bedeutung;
was dabei durchkommt, ist die Fehlerquote, die am Ende steht.

Das Ergebnis ist ein Vorschlag, kein Beweis: In der App trägt jede Stelle das Schild
„Nicht geprüft“, bis ein Muttersprachler sie bestätigt.

Braucht: ffmpeg, espeak-ng, Python mit torch, torchaudio, numpy, scipy, soundfile und das Modell
https://s3.amazonaws.com/pytorch/torchaudio/models/wav2vec2_xlsr_300m.pth (1,2 GB).
Dauer für 40 Minuten Ton: einige Minuten; Zwischenergebnisse bleiben im Arbeitsordner.
"""

import io
import json
import os
import re
import subprocess
import sys
import unicodedata

os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
from multiprocessing import Pool  # noqa: E402

import numpy as np  # noqa: E402

WURZEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SCHICHT = 12
RATE = 25  # Merkmale je Sekunde nach dem Zusammenfassen
BLOCK, RAND = 20 * 16000, 2 * 16000

# --- Lehrbuch -------------------------------------------------------------------


def kopf(latein):
    return re.split(r'\s*[,;(\[]', latein)[0].strip()


def lehrbuch():
    """Wort → (Kennungen, Bedeutung), wörtlich aus Wortschatz und Glossar."""
    daten = os.path.join(WURZEL, 'src/data')
    woerter = {}
    for name in sorted(n for n in os.listdir(daten) if re.fullmatch(r'lektion-\d+\.json', n)):
        with open(os.path.join(daten, name)) as f:
            for w in json.load(f)['wortschatz']:
                woerter.setdefault(w['latein'], []).append((w['id'], w['deutsch']))
    with open(os.path.join(daten, 'glossar.json')) as f:
        for g in json.load(f)['eintraege']:
            if g['sinne'] and not g.get('unter'):
                woerter.setdefault(kopf(g['latein']), []).append((g['id'], ' · '.join(s['deutsch'].strip() for s in g['sinne'])))
    ergebnis = {}
    for wort, eintraege in woerter.items():
        aus_lektion = list(dict.fromkeys(d for i, d in eintraege if i.startswith('L')))
        ergebnis[wort] = ([i for i, _ in eintraege], ' · '.join(aus_lektion[:2]) if aus_lektion else eintraege[0][1])
    return ergebnis


# --- Merkmale --------------------------------------------------------------------


def modell(pfad):
    import torch
    from torchaudio.models import wav2vec2_xlsr_300m

    torch.set_num_threads(os.cpu_count() or 4)
    m = wav2vec2_xlsr_300m()
    m.load_state_dict(torch.load(pfad, map_location='cpu'))
    m.encoder.transformer.layers = m.encoder.transformer.layers[:SCHICHT]
    return m.eval()


def merkmale(m, x):
    import torch

    y = torch.tensor(x)
    y = (y - y.mean()) / (y.std() + 1e-5)
    with torch.inference_mode(), torch.autocast('cpu', dtype=torch.bfloat16):
        return m.extract_features(y[None])[0][SCHICHT - 1][0].float().numpy()


def merkmale_der_folge(m, mp3):
    roh = subprocess.run(['ffmpeg', '-v', 'error', '-i', mp3, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(roh, np.float32)
    teile = []
    for s in range(0, len(x), BLOCK):
        a = max(0, s - RAND)
        laenge = min(BLOCK, len(x) - s) // 320
        teile.append(merkmale(m, x[a : s + BLOCK + RAND])[(s - a) // 320 :][:laenge].astype(np.float16))
        print(f'\rTon: {min(100, 100 * (s + BLOCK) // len(x))} %', end='', flush=True)
    print()
    return np.concatenate(teile)


def raum(f):
    """Normieren, auf 25 je Sekunde zusammenfassen und auf 160 entrauschte Richtungen verkürzen."""
    f = f.astype(np.float32)
    f = (f - f.mean(0)) / f.std(0)
    f = f[: len(f) // 2 * 2].reshape(-1, 2, f.shape[1]).mean(1)
    w, v = np.linalg.eigh(np.cov(f[::7].T))
    P = v[:, -160:] / np.sqrt(w[-160:] + 1.0)
    Z = f @ P
    return (Z / np.linalg.norm(Z, axis=1, keepdims=True)).astype(np.float32), P


# Umschrift des Lehrbuchs → Lautschrift von espeak-ng (arabische Stimme)
LAUTE = {
    'š': 'S', 'ṭ': 't[', 'ḥ': 'H', 'ṯ': 'T', 'ḏ': 'D', 'ġ': 'Q', 'x': 'X', 'c': 'A', 'ṣ': 's[', 'j': 'dZ', 'č': 'tS',
    'ž': 'Z', 'y': 'j', 'ë': 'I', 'ä': 'a', 'o': 'o:', 'u': 'u:', 'i': 'i:', 'e': 'e:', ' ': '_:',
}  # fmt: skip


def sprich(wort):
    import soundfile as sf
    from scipy.signal import resample_poly

    laute = ''.join(LAUTE.get(z, z if z.isalpha() else '') for z in re.sub(r'(.)\1', r'\1', wort.lower()))
    wav = subprocess.run(['espeak-ng', '-v', 'ar', '-s', '160', '-p', '38', '--stdout', f'[[{laute}]]'], capture_output=True, check=True).stdout
    x, sr = sf.read(io.BytesIO(wav), dtype='float32')
    x = resample_poly(x, 160, round(sr / 100))
    laut = np.where(np.abs(x) > 0.02)[0]
    return x[laut[0] : laut[-1]] if len(laut) else None


def vorlagen(m, woerter, P):
    rng = np.random.default_rng(0)
    roh = {}
    for w in woerter:
        x = sprich(w)
        if x is None:
            print(f'espeak-ng kann „{w}“ nicht sprechen – übersprungen')
            continue
        y = np.concatenate([np.zeros(4000), x, np.zeros(4000)]) + 1e-4 * rng.standard_normal(len(x) + 8000)
        roh[w] = merkmale(m, y.astype(np.float32))[12 : max(16, 12 + len(x) // 320)]
    alle = np.concatenate(list(roh.values()))
    mittel, streuung = alle.mean(0), alle.std(0)
    return {w: ((g - mittel) / streuung @ P).astype(np.float32) for w, g in roh.items()}


# --- Suche -------------------------------------------------------------------------

Z = S = T = FENSTER = LAENGEN = OK = None


def bereite_vor(z, saetze, vorlage):
    global Z, S, T, FENSTER, LAENGEN, OK
    Z, S, T = z, saetze, vorlage
    FENSTER = [(max(0, int((s['von'] - 0.4) * RATE)), min(len(Z), int((s['bis'] + 0.4) * RATE) + 1)) for s in S]
    LAENGEN = np.array([b - a for a, b in FENSTER])
    OK = LAENGEN > 12


def strecke(g, laenge):
    ix = np.linspace(0, len(g) - 1, laenge)
    u = np.floor(ix).astype(int)
    o = np.minimum(u + 1, len(g) - 1)
    h = g[u] * (1 - (ix - u))[:, None] + g[o] * (ix - u)[:, None]
    return (h / np.linalg.norm(h, axis=1, keepdims=True)).astype(np.float32)


def kurve(g, grundlaenge, tempi):
    """Wie ähnlich klingt die Folge ab jeder Stelle – beim besten Sprechtempo?"""
    n = len(Z)
    aus, laengen = np.full(n, -1, np.float32), np.zeros(n, np.int16)
    for r in tempi:
        laenge = max(5, int(round(grundlaenge * r)))
        M = strecke(g, laenge) @ Z.T
        summe = np.zeros(n - laenge, np.float32)
        for k in range(laenge):
            summe += M[k, k : n - laenge + k]
        summe /= laenge
        besser = summe > aus[: n - laenge]
        aus[: n - laenge][besser] = summe[besser]
        laengen[: n - laenge][besser] = laenge
    return aus, laengen


def je_satz(c):
    k = np.array([a + int(c[a:b].argmax()) if o else 0 for (a, b), o in zip(FENSTER, OK)])
    return c[k], k


def ohne_laenge(s):
    """In langen Sätzen findet sich eher zufällig etwas Ähnliches – das wird herausgerechnet."""
    q = np.polyfit(np.log(LAENGEN[OK]), s[OK], 1)
    r = s - np.polyval(q, np.log(np.maximum(LAENGEN, 1)))
    return r / r[OK].std()


def trennschaerfe(r, p):
    rang = np.argsort(np.argsort(r[OK]))
    q = p[OK]
    return float((rang[q].mean() - (q.sum() - 1) / 2) / max(1, (~q).sum()))


def pruefe(wort, saetze):
    p = np.zeros(len(S), bool)
    p[saetze] = True
    p &= OK
    P = np.where(p)[0]
    if len(P) < 2:
        return None
    g = T[wort]
    c, laengen = kurve(g, len(g) / 2, (0.65, 0.8, 0.95, 1.1))
    s, k = je_satz(c)
    r = ohne_laenge(s)
    # Echte Stellen: die ähnlichste Gruppe unter den besten Stellen der passenden Sätze
    pos = [(int(k[i]), int(laengen[k[i]]), i) for i in P]
    laenge = max(6, int(np.median([x for _, x, _ in pos])))
    X = np.stack([strecke(Z[a : a + x], laenge).ravel() for a, x, _ in pos]) / np.sqrt(laenge)
    nah = X @ X.T
    np.fill_diagonal(nah, -1)
    m = max(1, min(len(P) - 1, int(np.ceil(len(P) * 0.35))))
    kern = int((np.sort(nah, 1)[:, ::-1][:, :m].mean(1) + 0.10 * r[P]).argmax())
    muster = []
    for j in [kern] + [int(j) for j in np.argsort(-nah[kern])[: min(m, 6)]]:
        a, x, i = pos[j]
        muster.append((i, *kurve(Z[a : a + x], x, (0.8, 1.0, 1.25))))
    summe, anzahl = np.zeros(len(Z)), np.zeros(len(Z))
    for i, cc, _ in muster:
        w = np.ones(len(Z))
        w[FENSTER[i][0] : FENSTER[i][1]] = 0  # nie mit sich selbst vergleichen
        summe += cc * w
        anzahl += w
    s2, k2 = je_satz((summe / np.maximum(anzahl, 1)).astype(np.float32))
    cz = (c - c.mean()) / c.std()
    aussprache = np.array([cz[max(0, q - 4) : q + 5].max() for q in k2])
    wert = ohne_laenge(s2) + 0.5 * (aussprache - aussprache[OK].mean()) / aussprache[OK].std()
    fremde = np.sort(wert[OK & ~p])
    schwelle = fremde[int(len(fremde) * 0.98)]
    treffer = [(int(i), k2[i] / RATE, muster[0][2][k2[i]] / RATE, float(wert[i] - schwelle), float(aussprache[i])) for i in P if wert[i] > schwelle]
    return {'n': len(P), 'schaerfe': trennschaerfe(r, p), 'treffer': treffer}


def gilt(t):
    """Entweder klingt es sehr nach dem Wort, oder es kehrt sehr deutlich wieder."""
    return (t[3] >= 0.3 and t[4] >= 3.0) or (t[3] >= 1.5 and t[4] >= 2.5)


def suche(auftrag):
    wort, ausdruck = auftrag
    rx = re.compile(f'(?<![a-zäöüß])(?:{ausdruck})(?![a-zäöüß])', re.I)
    passend = [i for i, s in enumerate(S) if rx.search(s['deutsch'])]
    r = pruefe(wort, passend)
    if not r:
        return wort, [], 0, 0, 0
    rng = np.random.default_rng(7)
    frei = [i for i in range(len(S)) if i not in set(passend) and OK[i]]
    n = falsch = 0
    for _ in range(6):
        q = pruefe(wort, sorted(rng.choice(frei, min(r['n'], 60), replace=False).tolist()))
        n += q['n']
        falsch += sum(gilt(t) for t in q['treffer'])
    stellen = []
    for i, von, dauer, sicherheit, aussprache in filter(gilt, r['treffer']):
        s = S[i]
        if not s['von'] - 0.1 <= von + dauer / 2 <= s['bis'] + 0.1:
            continue
        stellen.append({
            'untertitel': f"{s['t'] // 60}:{s['t'] % 60:02d}",
            'von': round(von - 0.06, 2),
            'bis': round(von + dauer + 0.1, 2),
            'sicherheit': round(sicherheit, 2),
            'aussprache': round(aussprache, 1),
            'im_deutschen': rx.search(s['deutsch']).group(0),
        })  # fmt: skip
    return wort, stellen, r['schaerfe'], n, falsch


def hauptteil():
    if len(sys.argv) != 6:
        sys.exit(__doc__)
    folge, mp3, saetze_datei, modell_datei, arbeit = sys.argv[1:]
    os.makedirs(arbeit, exist_ok=True)
    with open(saetze_datei) as f:
        saetze = json.load(f)
    with open(os.path.join(WURZEL, 'inhalte/podcast/wortliste.json')) as f:
        liste = json.load(f)['woerter']
    buch = lehrbuch()
    fehlt = [w for w in liste if w not in buch]
    if fehlt:
        sys.exit(f'Nicht im Lehrbuch: {", ".join(fehlt)}')

    m = modell(modell_datei)
    ablage = os.path.join(arbeit, f'{folge}-merkmale.npy')
    if not os.path.exists(ablage):
        np.save(ablage, merkmale_der_folge(m, mp3))
    z, P = raum(np.load(ablage))
    bereite_vor(z, saetze, vorlagen(m, liste, P))
    with Pool(os.cpu_count()) as pool:
        ergebnis = pool.map(suche, [(w, a) for w, a in liste.items() if w in T], chunksize=1)

    # Dieselbe Tonstelle nur einmal vergeben: Das sicherere Wort behält sie.
    belegt = []
    for wort, s in sorted(((w, s) for w, st, *_ in ergebnis for s in st), key=lambda x: -(x[1]['sicherheit'] + 0.3 * x[1]['aussprache'])):
        mitte = (s['von'] + s['bis']) / 2
        if all(abs(mitte - b) >= 0.22 for b, _ in belegt):
            belegt.append((mitte, id(s)))
    behalten = {k for _, k in belegt}

    spuren = []
    for wort, stellen, schaerfe, _, _ in ergebnis:
        stellen = [s for s in stellen if id(s) in behalten]
        # Eine einzelne Stelle oder ein Wort, das insgesamt kaum trennt, ist zu unsicher.
        if len(stellen) < 2 or schaerfe < 0.6:
            continue
        kennung = re.sub('[^a-z]', '', unicodedata.normalize('NFD', wort).lower())
        eintraege, bedeutung = buch[wort]
        spuren.append(({'id': kennung, 'wort': wort, 'bedeutung': bedeutung, 'eintraege': eintraege}, sorted(stellen, key=lambda s: s['von'])))
    spuren.sort(key=lambda x: -len(x[1]))

    schreibe = lambda x: json.dumps(x, ensure_ascii=False)  # noqa: E731
    zeilen = ['{', ' "hinweis": ' + schreibe(HINWEIS) + ',', ' "spuren": [']
    for i, (kopfteil, stellen) in enumerate(spuren):
        zeilen.append('  ' + schreibe(kopfteil)[:-1] + ', "stellen": [')
        zeilen += ['   ' + schreibe(s) + (',' if j < len(stellen) - 1 else '') for j, s in enumerate(stellen)]
        zeilen.append('  ]}' + (',' if i < len(spuren) - 1 else ''))
    ziel = os.path.join(WURZEL, 'inhalte/podcast', f'{folge}-wortspuren.json')
    if os.path.exists(ziel):  # von Hand geprüfte Stellen nie überschreiben
        ziel = ziel.replace('.json', '.neu.json')
    with open(ziel, 'w') as f:
        f.write('\n'.join(zeilen + [' ]', '}']) + '\n')
    n, falsch = sum(e[3] for e in ergebnis), sum(e[4] for e in ergebnis)
    print(f'{len(spuren)} Wörter, {sum(len(s) for _, s in spuren)} Stellen → {os.path.relpath(ziel, WURZEL)}')
    print(f'Gegenprobe mit falscher Bedeutung: {falsch} von {n} Sätzen ({100 * falsch / max(1, n):.1f} %) kämen fälschlich durch.')
    print('Vor dem Einbauen durchsehen: Passt die Bedeutung im Satz? Gehört der Satz in die App?')


HINWEIS = (
    'Vom Computer gefundene Stellen (scripts/podcast-wortspuren.py): Hier klingt der Podcast wie das Lehrbuch-Wort, und die '
    'Übersetzung passt. Nicht von einem Menschen geprüft. Ein Muttersprachler kann an jeder Stelle „geprueft“: true (stimmt) oder '
    'false (stimmt nicht, fällt aus der App) ergänzen – am einfachsten in der App unter „Hilf beim Prüfen“. „von“ und „bis“ sind '
    'Sekunden in der Folge, „untertitel“ ist die Zeit im Transkript.'
)

if __name__ == '__main__':
    hauptteil()
