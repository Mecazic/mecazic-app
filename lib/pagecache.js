// Dernières données affichées par chaque page, gardées en mémoire le temps de
// la session : en revenant sur une page, on les montre tout de suite et on les
// rafraîchit en arrière-plan (pas de squelette ni de saut à chaque clic).
// Vidé à la déconnexion ; les clés incluent l'utilisateur.

const store = new Map();

export function readCache(key) {
    return key ? store.get(key) : undefined;
}

export function writeCache(key, value) {
    if (key) store.set(key, value);
}

// clearCache() : tout ; clearCache('resa:') : seulement les clés qui commencent ainsi
export function clearCache(prefix) {
    if (!prefix) { store.clear(); return; }
    for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}
