import { useEffect } from 'react';

// Écran maintenu allumé tant que `active` (mode scène, défilement en cours)
export function useWakeLock(active) {
    useEffect(() => {
        if (!active || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
        let lock = null;
        let released = false;
        const request = async () => {
            try {
                const got = await navigator.wakeLock.request('screen');
                if (released) got.release().catch(() => {}); // arrêté pendant la demande
                else lock = got;
            } catch { /* refusé : sans gravité */ }
        };
        const onVisible = () => { if (document.visibilityState === 'visible' && !released) request(); };
        request();
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            released = true;
            document.removeEventListener('visibilitychange', onVisible);
            lock?.release?.().catch(() => {});
        };
    }, [active]);
}
