'use client';

// Accès au répertoire (table group_repertoire) + compatibilité de schéma.
//
// La migration 20261222120000_repertoire_v2 ajoute tonalité, BPM, capo,
// statut, notes, pochette… Tant qu'elle n'est pas appliquée sur une base,
// l'app continue de marcher : on détecte les colonnes une fois, et on retire
// les champs « v2 » des écritures. Les réglages perso (transposition) passent
// alors par le navigateur (localStorage).

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { latinChord } from '@/lib/chords';

export const V2_FIELDS = ['song_key', 'transpose', 'capo', 'bpm', 'status', 'notes', 'album', 'cover_url'];

export const STATUSES = [
    { value: 'to_learn', label: 'À apprendre', short: 'À apprendre', color: '#4A9DD6' },
    { value: 'learning', label: 'En cours', short: 'En cours', color: '#FFAA2B' },
    { value: 'ready', label: 'Prêt pour la scène', short: 'Prêt', color: '#5BB98C' },
];
export const statusOf = (value) => STATUSES.find((s) => s.value === value) || STATUSES[0];

let v2Promise = null;
export function hasRepertoireV2() {
    if (!v2Promise) {
        v2Promise = (async () => {
            // 1. Sans bruit : une ligne existante dit déjà quelles colonnes existent.
            const { data, error } = await supabase.from('group_repertoire').select('*').limit(1);
            if (error) return false;
            if (data?.length) return 'status' in data[0];
            // 2. Table vide : on sonde la colonne (une erreur 400 = pas encore migré).
            const probe = await supabase.from('group_repertoire').select('status').limit(1);
            return !probe.error;
        })().catch(() => false);
    }
    return v2Promise;
}

export function useRepertoireV2() {
    const [v2, setV2] = useState(null);
    useEffect(() => {
        let alive = true;
        hasRepertoireV2().then((ok) => alive && setV2(ok));
        return () => { alive = false; };
    }, []);
    return v2;
}

async function clean(fields) {
    const v2 = await hasRepertoireV2();
    if (v2) return fields;
    const out = { ...fields };
    for (const f of V2_FIELDS) delete out[f];
    return out;
}

export async function insertSong(fields) {
    const payload = await clean(fields);
    return supabase.from('group_repertoire').insert(payload).select().single();
}

export async function updateSong(id, fields) {
    const payload = await clean(fields);
    if (!Object.keys(payload).length) return { data: null, error: null };
    return supabase.from('group_repertoire').update(payload).eq('id', id).select().single();
}

export async function deleteSong(id) {
    return supabase.from('group_repertoire').delete().eq('id', id);
}

// ---- tonalité choisie par le groupe : en base si migrée, sinon sur l'appareil

export function transposeOf(song, v2) {
    if (!song) return 0;
    return v2 ? song.transpose || 0 : readLocal(`transpose:${song.id}`, 0);
}

export async function saveTransposeOf(song, steps, v2) {
    if (v2) {
        const { error } = await updateSong(song.id, { transpose: steps });
        if (error) throw error;
    } else {
        writeLocal(`transpose:${song.id}`, steps);
    }
}

// ---- réglages locaux (repli sans migration, et préférences d'affichage)

export function readLocal(key, fallback) {
    if (typeof window === 'undefined') return fallback;
    try {
        const raw = window.localStorage.getItem(`mecazic:${key}`);
        return raw == null ? fallback : JSON.parse(raw);
    } catch {
        return fallback;
    }
}

export function writeLocal(key, value) {
    try {
        window.localStorage.setItem(`mecazic:${key}`, JSON.stringify(value));
    } catch {
        /* stockage plein ou désactivé : sans gravité */
    }
    // les autres composants qui lisent ce réglage se mettent à jour (hors rendu)
    if (typeof window !== 'undefined') queueMicrotask(() => window.dispatchEvent(new CustomEvent('mecazic:local', { detail: key })));
}

// ---- pochettes : les anciens morceaux n'en ont pas, on les retrouve une fois
// (file d'attente : iTunes limite à ~20 requêtes/minute), puis cache local et,
// si la base le permet, enregistrement pour tout le groupe.

const coverQueue = [];
let coverBusy = false;
function runCoverQueue() {
    if (coverBusy || !coverQueue.length) return;
    coverBusy = true;
    const job = coverQueue.shift();
    job().finally(() => {
        setTimeout(() => { coverBusy = false; runCoverQueue(); }, 350);
    });
}

const coverKey = (song) => `cover2:${(song.artist || '').toLowerCase()}|${(song.title || '').toLowerCase()}`;

export function useCover(song, { persist = false } = {}) {
    const [cover, setCover] = useState(song?.cover_url || '');
    const id = song?.id;
    const title = song?.title;
    const artist = song?.artist;
    const stored = song?.cover_url;

    useEffect(() => {
        if (!title) return undefined;
        if (stored) { setCover(stored); return undefined; }
        const cached = readLocal(coverKey({ title, artist }), null);
        if (cached) { setCover(cached.cover || ''); return undefined; }
        let alive = true;
        coverQueue.push(async () => {
            if (!alive) return;
            try {
                const { findCover } = await import('@/lib/music');
                const found = await findCover({ title, artist });
                writeLocal(coverKey({ title, artist }), { cover: found?.cover || '', album: found?.album || '' });
                if (alive && found?.cover) setCover(found.cover);
                if (found?.cover && persist && id) {
                    await updateSong(id, { cover_url: found.cover, ...(found.album ? { album: found.album } : {}) });
                }
            } catch {
                /* hors ligne : on réessaiera à la prochaine visite */
            }
        });
        runCoverQueue();
        return () => { alive = false; };
    }, [id, title, artist, stored, persist]);

    return cover;
}

// ---- tempo : cherché sur internet quand le groupe ne l'a pas saisi, puis gardé
// comme les pochettes (cache local et, si la base le permet, pour tout le groupe).

const tempoKey = (song) => `tempo:${(song.artist || '').toLowerCase()}|${(song.title || '').toLowerCase()}`;
const TEMPO_RETRY = 30 * 24 * 3600 * 1000; // « introuvable » : nouvel essai après un mois

// Tempo connu tout de suite (saisi, ou déjà trouvé), sans lancer de recherche
export function tempoOf(song) {
    if (!song) return null;
    return song.bpm || (song.title && song.artist ? readLocal(tempoKey(song), null)?.bpm : null) || null;
}

let tempoLast = Promise.resolve();
const tempoJobs = new Map(); // recherche en cours par morceau : une seule pour toute la page
function lookUpTempo(song) {
    const key = tempoKey(song);
    if (!tempoJobs.has(key)) {
        const job = tempoLast.then(async () => {
            const { findTempo } = await import('@/lib/tempo');
            const bpm = await findTempo(song);
            writeLocal(key, { bpm, at: Date.now() });
            return bpm;
        }).catch(() => null) // hors ligne : on réessaiera à la prochaine visite
            .finally(() => tempoJobs.delete(key));
        tempoJobs.set(key, job);
        tempoLast = job; // un morceau à la fois
    }
    return tempoJobs.get(key);
}

// Enregistre le tempo trouvé, sans jamais écraser celui que le groupe a saisi
const tempoSaved = new Set();
async function shareTempo(id, bpm) {
    if (tempoSaved.has(id)) return;
    tempoSaved.add(id);
    if (!(await hasRepertoireV2())) return;
    const { error } = await supabase.from('group_repertoire').update({ bpm }).eq('id', id).is('bpm', null);
    if (error) tempoSaved.delete(id);
}

export function useTempo(song, { persist = false } = {}) {
    const [found, setFound] = useState(null); // { key, bpm }
    const id = song?.id;
    const title = song?.title;
    const artist = song?.artist;
    const stored = song?.bpm;
    const key = title && artist ? tempoKey({ title, artist }) : null;

    useEffect(() => {
        if (stored || !key) return undefined;
        let alive = true;
        const use = (bpm) => {
            if (!bpm || !alive) return;
            setFound({ key, bpm });
            if (persist && id) shareTempo(id, bpm).catch(() => {});
        };
        const cached = readLocal(key, null);
        if (cached?.bpm) use(cached.bpm);
        else if (!cached || Date.now() - cached.at > TEMPO_RETRY) lookUpTempo({ title, artist }).then(use);
        return () => { alive = false; };
    }, [id, title, artist, stored, key, persist]);

    // found.key : le tempo du morceau précédent ne s'affiche jamais sur le suivant
    return stored || (found && found.key === key ? found.bpm : null);
}

export function useLocalState(key, initial) {
    const [value, setValue] = useState(initial);
    useEffect(() => {
        setValue(readLocal(key, initial));
        const sync = (e) => { if (e.detail === key) setValue(readLocal(key, initial)); };
        window.addEventListener('mecazic:local', sync);
        return () => window.removeEventListener('mecazic:local', sync);
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    const set = (v) => {
        setValue((prev) => {
            const next = typeof v === 'function' ? v(prev) : v;
            writeLocal(key, next);
            return next;
        });
    };
    return [value, set];
}

// Notation choisie sur la grille (« Do Ré » ou « C D ») : les tonalités
// affichées ailleurs (répertoire, setlist, fiche) la suivent.
export function useKeyName() {
    const [latin] = useLocalState('sheet:latin', null);
    return (k) => (latin && k ? latinChord(k) : k);
}
