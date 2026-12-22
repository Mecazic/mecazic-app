'use client';

// <img> qui se replie sur `fallback` si l'image ne charge pas (fichier supprimé,
// lien mort…) au lieu d'afficher l'icône d'image cassée du navigateur.
import { useEffect, useState } from 'react';

export function SafeImg({ src, fallback = null, alt = '', ...props }) {
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [src]);
    if (!src || failed) return fallback;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt} onError={() => setFailed(true)} {...props} />;
}
