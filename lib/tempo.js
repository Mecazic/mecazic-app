// Tempo (BPM) d'un morceau, trouvé sur internet, côté navigateur et sans clé :
//   - Deezer : tempo publié avec le morceau (précis, mais absent pour une partie
//     du catalogue, et parfois au double : « Hotel California » à 147 au lieu de 74)
//   - extrait audio de 30 s (Deezer, sinon iTunes) : tempo calculé ici, qui comble
//     les trous de Deezer et tranche entre un tempo et son double
// Le tempo saisi par le groupe prime toujours.

import { cleanTitle } from './songlist.js';
import { sameArtist, sameTitle } from './match.js';

const DEEZER = 'https://api.deezer.com';
const ITUNES = 'https://itunes.apple.com/search';

// autre version que l'original : son tempo ne vaut pas pour le morceau
const OTHER_VERSION = /\b(live|remix|mix|acoustic|acoustique|unplugged|demo|karaok\w*|instrumental|sped up|slowed|cover|tribute|made famous|in the style of)\b/i;

// Deezer n'autorise pas fetch depuis une autre page (pas de CORS), mais propose
// officiellement le JSONP : la réponse arrive par une balise <script>.
let calls = 0;
function deezer(path, params = {}, timeout = 7000) {
    return new Promise((resolve, reject) => {
        calls += 1;
        const name = `mecazicDeezer${Date.now()}_${calls}`;
        const script = document.createElement('script');
        const finish = (fn, value) => {
            clearTimeout(timer);
            script.remove();
            // une réponse tardive ne doit pas lever d'erreur
            window[name] = () => { delete window[name]; };
            fn(value);
        };
        const timer = setTimeout(() => finish(reject, new Error('Deezer ne répond pas')), timeout);
        window[name] = (data) => {
            if (data?.error) finish(reject, new Error(data.error.message || 'Deezer'));
            else finish(resolve, data);
        };
        script.onerror = () => finish(reject, new Error('Deezer injoignable'));
        script.src = `${DEEZER}${path}?${new URLSearchParams({ ...params, output: 'jsonp', callback: name })}`;
        document.head.appendChild(script);
    });
}

const validBpm = (n) => (Number.isFinite(n) && n >= 40 && n <= 250 ? Math.round(n) : null);

// → { bpm, preview } : tempo publié (ou null) et adresse de l'extrait audio
async function fromDeezer({ title, artist }) {
    const res = await deezer('/search', { q: `${artist} ${title}`, limit: 15 });
    const wantsOther = OTHER_VERSION.test(title);
    const hits = (res?.data || []).filter((r) => sameTitle(r.title, title) && sameArtist(r.artist?.name, artist)
        && (wantsOther || !OTHER_VERSION.test(`${r.title} ${r.album?.title || ''}`)));
    const preview = hits.find((r) => r.preview)?.preview || '';
    // la même chanson existe en plusieurs éditions, dont certaines sans tempo
    for (const hit of hits.slice(0, 5)) {
        const track = await deezer(`/track/${hit.id}`);
        const bpm = validBpm(track?.bpm);
        if (bpm) return { bpm, preview };
    }
    return { bpm: null, preview };
}

async function itunesPreview({ title, artist }) {
    const url = `${ITUNES}?term=${encodeURIComponent(`${artist} ${title}`)}&entity=song&limit=15&country=FR`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const wantsOther = OTHER_VERSION.test(title);
    const hit = ((await res.json()).results || []).find((r) => r.previewUrl
        && sameTitle(r.trackName, title) && sameArtist(r.artistName, artist)
        && (wantsOther || !OTHER_VERSION.test(`${r.trackName} ${r.collectionName || ''}`)));
    return hit?.previewUrl || '';
}

async function listen(url) {
    const audio = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!audio.ok) throw new Error(`HTTP ${audio.status}`);
    // contexte hors ligne : décode sans rien jouer, ramené à 22 050 Hz
    const ctx = new OfflineAudioContext(1, 1, 22050);
    const buffer = await ctx.decodeAudioData(await audio.arrayBuffer());
    return tempoOfSamples(buffer.getChannelData(0), buffer.sampleRate);
}

const FRAME = 1024;
const BANDS = 40;

// transformée de Fourier rapide, sur place
function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i += 1) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const half = len >> 1;
        for (let k = 0; k < half; k += 1) {
            const c = Math.cos((-2 * Math.PI * k) / len);
            const s = Math.sin((-2 * Math.PI * k) / len);
            for (let i = k; i < n; i += len) {
                const a = i + half;
                const x = re[a] * c - im[a] * s;
                const y = re[a] * s + im[a] * c;
                re[a] = re[i] - x;
                im[a] = im[i] - y;
                re[i] += x;
                im[i] += y;
            }
        }
    }
}

// Tempo d'un signal audio. → { bpm, fit } (fit : netteté de la pulsation) ou null
//   1. attaques : hausses d'énergie dans 40 bandes de fréquences, 100 fois/s
//   2. tempo : l'écart qui relie le mieux ces attaques entre elles
export async function tempoOfSamples(samples, sampleRate) {
    const hop = Math.round(sampleRate / 100);
    const rate = sampleRate / hop;
    const n = Math.floor((samples.length - FRAME) / hop);
    if (n < rate * 10) return null; // moins de 10 s : trop court pour être sûr

    // bandes triangulaires réparties comme l'oreille (échelle mel)
    const mel = (f) => 2595 * Math.log10(1 + f / 700);
    const [lo, hi] = [mel(30), mel(10000)];
    const edges = Array.from({ length: BANDS + 2 }, (_, i) => (700 * (10 ** ((lo + ((hi - lo) * i) / (BANDS + 1)) / 2595) - 1) * FRAME) / sampleRate);
    const bands = Array.from({ length: BANDS }, (_, m) => {
        const [l, c, h] = [edges[m], edges[m + 1], edges[m + 2]];
        const bins = [];
        for (let k = Math.max(1, Math.floor(l)); k <= Math.ceil(h); k += 1) {
            const w = Math.min((k - l) / (c - l), (h - k) / (h - c));
            if (w > 0) bins.push([k, w]);
        }
        return bins;
    });
    const win = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));

    const onset = new Float64Array(n);
    const past = [];
    const re = new Float64Array(FRAME);
    const im = new Float64Array(FRAME);
    for (let t = 0; t < n; t += 1) {
        // rend la main au navigateur : l'écran ne se fige pas pendant le calcul
        if (t % 100 === 99) await new Promise((r) => { setTimeout(r, 0); });
        for (let i = 0; i < FRAME; i += 1) re[i] = samples[t * hop + i] * win[i];
        im.fill(0);
        fft(re, im);
        const level = bands.map((bins) => Math.log10(1 + 1000 * bins.reduce((sum, [k, w]) => sum + w * (re[k] ** 2 + im[k] ** 2), 0)));
        if (past.length === 2) {
            const before = past.shift();
            onset[t] = level.reduce((sum, v, m) => sum + Math.max(0, v - before[m]), 0);
        }
        past.push(level);
    }

    // enlève le niveau moyen local, pour ne garder que les attaques franches
    const half = Math.round(rate * 0.4);
    const sharp = onset.map((v, i) => {
        const near = onset.subarray(Math.max(0, i - half), Math.min(n, i + half));
        return Math.max(0, v - near.reduce((a, b) => a + b, 0) / near.length);
    });
    const mean = sharp.reduce((a, b) => a + b, 0) / n;
    const x = sharp.map((v) => v - mean);
    const energy = x.reduce((a, v) => a + v * v, 0) / n;
    if (!energy) return null;

    // ressemblance du signal avec lui-même, décalé de lag
    const ac = new Float64Array(Math.ceil(rate * 4) + 3); // 4 temps à 60 BPM
    for (let lag = 0; lag < ac.length; lag += 1) {
        let sum = 0;
        for (let i = 0; i + lag < n; i += 1) sum += x[i] * x[i + lag];
        ac[lag] = sum / (n - lag) / energy;
    }
    const at = (lag) => {
        const i = Math.floor(lag);
        return i + 1 < ac.length ? ac[i] + (ac[i + 1] - ac[i]) * (lag - i) : 0;
    };

    let best = null;
    for (let bpm = 60; bpm <= 190; bpm += 0.25) {
        const beat = (60 * rate) / bpm;
        // un vrai tempo se retrouve au demi-temps, au temps, et 2 et 4 temps plus loin
        const fit = (at(beat / 2) + at(beat) + at(2 * beat) + at(4 * beat)) / 4;
        // entre un tempo et son double, on préfère le plus courant (autour de 115)
        const score = fit * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.7) ** 2);
        if (!best || score > best.score) best = { bpm, score, fit };
    }
    return best.fit > 0 ? { bpm: Math.round(best.bpm), fit: best.fit } : null;
}

const near = (a, b) => Math.abs(a - b) <= b * 0.05;

// Met d'accord les deux sources (l'une ou l'autre peut manquer).
export function mergeTempo(published, heard) {
    if (!heard || heard.fit < 0.2) { // pas de pulsation nette : l'extrait ne tranche rien
        if (!published) return null;
        return published >= 190 ? Math.round(published / 2) : published;
    }
    if (!published) return heard.bpm;
    for (const k of [1, 0.5, 2]) {
        if (near(published * k, heard.bpm)) return Math.round(published * k);
    }
    return heard.bpm;
}

// → BPM, ou null si aucune source ne connaît le morceau. Lève une erreur si on
// n'a rien trouvé parce qu'une source n'a pas répondu : à réessayer plus tard.
export async function findTempo({ title, artist }) {
    const song = { title: cleanTitle(title || ''), artist: (artist || '').trim() };
    if (!song.title || !song.artist) return null; // compo du groupe : rien à chercher
    let down = null;
    const attempt = (promise) => promise.catch((err) => { down = err; return null; });

    const published = await attempt(fromDeezer(song));
    let heard = published?.preview ? await attempt(listen(published.preview)) : null;
    if (!heard) {
        const url = await attempt(itunesPreview(song));
        if (url) heard = await attempt(listen(url));
    }
    const bpm = mergeTempo(published?.bpm || null, heard);
    if (!bpm && down) throw down;
    return bpm;
}
