'use client';

// Métronome Web Audio : clics planifiés à l'avance sur l'horloge audio (précis
// même si l'onglet rame), premier temps accentué, beat exposé pour l'affichage.

import { useCallback, useEffect, useRef, useState } from 'react';

const LOOKAHEAD = 0.12; // s d'avance de planification
const TICK_MS = 25;

export function useMetronome(bpm, beatsPerBar = 4) {
    const [running, setRunning] = useState(false);
    const [beat, setBeat] = useState(-1);
    const ctxRef = useRef(null);
    const timerRef = useRef(null);
    const nextRef = useRef(0);
    const countRef = useRef(0);
    const bpmRef = useRef(bpm);
    const timeouts = useRef([]);
    // le planificateur lit le tempo courant au prochain temps
    useEffect(() => { bpmRef.current = bpm; }, [bpm]);

    const click = (ctx, time, accent) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = accent ? 1500 : 1000;
        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.55, time + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
        osc.connect(gain).connect(ctx.destination);
        osc.start(time);
        osc.stop(time + 0.06);
    };

    const stop = useCallback(() => {
        clearInterval(timerRef.current);
        timerRef.current = null;
        timeouts.current.forEach(clearTimeout);
        timeouts.current = [];
        setRunning(false);
        setBeat(-1);
    }, []);

    const start = useCallback(async () => {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!ctxRef.current || ctxRef.current.state === 'closed') ctxRef.current = new AC();
        const ctx = ctxRef.current;
        if (ctx.state === 'suspended') await ctx.resume();
        countRef.current = 0;
        nextRef.current = ctx.currentTime + 0.06;
        timerRef.current = setInterval(() => {
            const spb = 60 / Math.max(20, bpmRef.current || 100);
            while (nextRef.current < ctx.currentTime + LOOKAHEAD) {
                const n = countRef.current % beatsPerBar;
                click(ctx, nextRef.current, n === 0);
                // affichage synchronisé sur l'instant du clic
                const delay = Math.max(0, (nextRef.current - ctx.currentTime) * 1000);
                const t = setTimeout(() => {
                    setBeat(n);
                    timeouts.current = timeouts.current.filter((x) => x !== t);
                }, delay);
                timeouts.current.push(t);
                nextRef.current += spb;
                countRef.current += 1;
            }
        }, TICK_MS);
        setRunning(true);
    }, [beatsPerBar]);

    const toggle = useCallback(() => (timerRef.current ? stop() : start()), [start, stop]);

    useEffect(() => () => {
        stop();
        const ctx = ctxRef.current;
        ctxRef.current = null;
        if (ctx && ctx.state !== 'closed') ctx.close?.().catch?.(() => {});
    }, [stop]);

    return { running, beat, toggle, stop };
}
