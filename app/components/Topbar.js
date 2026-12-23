'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/app/contexts/AuthContext';
import { Search, Mic2, Music, LogOut } from 'lucide-react';
import { cn } from '@/lib/utils';
import Avatar from './Avatar';
import { BorderBeam } from 'border-beam';
import {
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from '@/app/components/ui/dropdown-menu';

const days3 = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export default function Topbar() {
    const { profile, signOut } = useAuth();
    const router = useRouter();
    const [query, setQuery] = useState('');
    const [results, setResults] = useState(null);
    const [open, setOpen] = useState(false);
    const [searching, setSearching] = useState(false);
    const [now, setNow] = useState(null);
    const debounceRef = useRef(null);
    const inputRef = useRef(null);
    const [active, setActive] = useState(0);

    // « / » ou Ctrl+K (⌘K) : aller à la recherche depuis n'importe où
    useEffect(() => {
        const onKey = (e) => {
            const typing = e.target.closest?.('input, textarea, select, [contenteditable="true"]');
            if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
                if (document.querySelector('[role="dialog"]')) return; // une fenêtre est ouverte
                e.preventDefault();
                inputRef.current?.focus();
                inputRef.current?.select();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    // Date et heure, à la minute
    useEffect(() => {
        setNow(new Date());
        const t = setInterval(() => setNow(new Date()), 10000);
        return () => clearInterval(t);
    }, []);

    useEffect(() => {
        if (debounceRef.current) clearTimeout(debounceRef.current);

        const q = query.trim();
        if (q.length < 2) {
            setResults(null);
            return;
        }

        debounceRef.current = setTimeout(async () => {
            setSearching(true);
            // Caractères réservés de la syntaxe de filtre PostgREST
            const safe = q.replace(/[,()]/g, ' ').trim();
            try {
                const [groupsRes, concertsRes, songsRes] = await Promise.all([
                    supabase.from('groups').select('id, name, color, description').ilike('name', `%${safe}%`).limit(5),
                    supabase.from('concerts').select('id, name, date, location').ilike('name', `%${safe}%`).limit(5),
                    supabase.from('group_repertoire').select('id, title, artist, group_id, groups(name, color)').or(`title.ilike.%${safe}%,artist.ilike.%${safe}%`).limit(5),
                ]);
                setResults({
                    groups: groupsRes.data || [],
                    concerts: concertsRes.data || [],
                    songs: songsRes.data || [],
                });
                setActive(0);
            } catch (err) {
                console.error('Erreur recherche:', err);
                setResults({ groups: [], concerts: [], songs: [] });
            } finally {
                setSearching(false);
            }
        }, 250);

        return () => clearTimeout(debounceRef.current);
    }, [query]);

    const go = (path) => {
        setOpen(false);
        setQuery('');
        setResults(null);
        router.push(path);
    };

    const hasResults = results && (results.groups.length || results.concerts.length || results.songs.length);

    // Résultats à plat, dans l'ordre affiché : flèches + Entrée
    // (concert : ouvert directement ; morceau : sa fiche s'ouvre sur la page du groupe)
    const items = results ? [
        ...results.groups.map((g) => ({ key: `g${g.id}`, path: `/groups/${g.id}` })),
        ...results.concerts.map((c) => ({ key: `c${c.id}`, path: `/concerts?c=${c.id}` })),
        ...results.songs.map((s) => ({ key: `s${s.id}`, path: `/groups/${s.group_id}?song=${s.id}` })),
    ] : [];
    const indexOf = (key) => items.findIndex((it) => it.key === key);
    const onKeyDown = (e) => {
        if (e.key === 'Escape') { setOpen(false); setQuery(''); inputRef.current?.blur(); return; }
        if (!items.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % items.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + items.length) % items.length); }
        else if (e.key === 'Enter') { e.preventDefault(); const it = items[Math.min(active, items.length - 1)]; if (it) go(it.path); }
    };
    const rowClass = (key) => cn(
        'flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-accent',
        indexOf(key) === active && 'bg-accent'
    );

    const clock = now
        ? `${days3[now.getDay()]} ${now.getDate()} ${months[now.getMonth()]}, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        : '';

    // Barre en verre dépoli : la page défile dessous sans qu'on puisse la lire.
    // z-40 : au-dessus de la réglette horaire du calendrier (sticky z-30),
    // qui sinon recouvre la recherche au scroll. Reste sous les modales (z-50).
    return (
        <div className="sticky top-0 z-40 -mx-4 mb-6 flex h-16 items-center gap-4 surface-bar border-b border-white/[0.09] px-4 md:-mx-8 md:px-8">
            <div
                className="relative w-full max-w-xl"
                // Ne ferme le menu que si le focus SORT du bloc recherche — permet
                // d'atteindre les résultats au clavier (Tab) comme à la souris.
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
            >
                <Search className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                {/* Le wrapper BorderBeam pose overflow:hidden : le verre (ombre
                    portée) et l'état focus vivent donc sur LUI, pas sur l'input,
                    sinon ils seraient clipés. */}
                <BorderBeam
                    size="md"
                    colorVariant="sunset"
                    borderRadius={9999}
                    className="glass-float rounded-full transition-[border-color,box-shadow] focus-within:border-signal/60 focus-within:ring-2 focus-within:ring-signal/30"
                >
                    <input
                        ref={inputRef}
                        type="text"
                        role="combobox"
                        aria-expanded={Boolean(open && hasResults)}
                        aria-controls="topbar-results"
                        aria-activedescendant={open && items[active] ? `tb-${items[active].key}` : undefined}
                        aria-label="Rechercher un groupe, un concert ou un morceau"
                        spellCheck={false}
                        placeholder="Rechercher un groupe, un concert, un morceau…"
                        value={query}
                        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                        onFocus={() => setOpen(true)}
                        onKeyDown={onKeyDown}
                        className="w-full rounded-full bg-transparent py-2.5 pl-10 pr-4 truncate text-base text-cream outline-none placeholder:text-muted-foreground md:pr-16 md:text-sm"
                    />
                </BorderBeam>
                {!query && (
                    <kbd className="pointer-events-none absolute right-3.5 top-1/2 hidden -translate-y-1/2 rounded border border-white/15 px-1.5 font-mono text-[10px] text-muted-foreground md:block" aria-hidden="true">
                        Ctrl K
                    </kbd>
                )}

                {open && query.trim().length >= 2 && (
                    <div id="topbar-results" role="listbox" className="surface-pop absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-[min(420px,70dvh)] overflow-y-auto overscroll-contain rounded-xl animate-in fade-in duration-100">
                        {searching && !results && (
                            <div className="p-4 text-center text-sm text-muted-foreground">Recherche…</div>
                        )}

                        {results && !hasResults && !searching && (
                            <div className="p-4 text-center text-sm text-muted-foreground">Aucun résultat pour « {query.trim()} »</div>
                        )}

                        {results?.groups.length > 0 && (
                            <div className="border-b border-border py-2 last:border-b-0">
                                <div className="px-3 py-1 text-xs font-medium text-muted-foreground">Groupes</div>
                                {results.groups.map((g) => (
                                    <button key={g.id} id={`tb-g${g.id}`} role="option" aria-selected={indexOf(`g${g.id}`) === active} type="button" onMouseEnter={() => setActive(indexOf(`g${g.id}`))} onClick={() => go(`/groups/${g.id}`)} className={rowClass(`g${g.id}`)}>
                                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: g.color }} />
                                        <span className="max-w-[65%] shrink-0 truncate text-sm font-medium text-cream">{g.name}</span>
                                        <span className="truncate text-xs text-muted-foreground">{g.description}</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {results?.concerts.length > 0 && (
                            <div className="border-b border-border py-2 last:border-b-0">
                                <div className="px-3 py-1 text-xs font-medium text-muted-foreground">Concerts</div>
                                {results.concerts.map((c) => (
                                    <button key={c.id} id={`tb-c${c.id}`} role="option" aria-selected={indexOf(`c${c.id}`) === active} type="button" onMouseEnter={() => setActive(indexOf(`c${c.id}`))} onClick={() => go(`/concerts?c=${c.id}`)} className={rowClass(`c${c.id}`)}>
                                        <Mic2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                                        <span className="max-w-[65%] shrink-0 truncate text-sm font-medium text-cream">{c.name}</span>
                                        <span className="truncate text-xs text-muted-foreground">{c.location}</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {results?.songs.length > 0 && (
                            <div className="border-b border-border py-2 last:border-b-0">
                                <div className="px-3 py-1 text-xs font-medium text-muted-foreground">Morceaux</div>
                                {results.songs.map((s) => (
                                    <button key={s.id} id={`tb-s${s.id}`} role="option" aria-selected={indexOf(`s${s.id}`) === active} type="button" onMouseEnter={() => setActive(indexOf(`s${s.id}`))} onClick={() => go(`/groups/${s.group_id}?song=${s.id}`)} className={rowClass(`s${s.id}`)}>
                                        <Music className="h-4 w-4 shrink-0 text-muted-foreground" />
                                        <span className="max-w-[65%] shrink-0 truncate text-sm font-medium text-cream">{s.title}</span>
                                        <span className="truncate text-xs text-muted-foreground">{s.artist}{s.groups?.name ? ` · ${s.groups.name}` : ''}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            <div className="ml-auto flex items-center gap-4">
                <span className="hidden whitespace-nowrap text-sm tabular-nums text-muted-foreground lg:inline">{clock}</span>
                {profile && (
                    // téléphone : le compte est ici (sur ordinateur, il est en bas de la barre latérale)
                    <DropdownMenu>
                        <DropdownMenuTrigger className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60 md:hidden" aria-label="Mon compte">
                            <Avatar name={profile.username} size={36} />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" sideOffset={8} className="w-60">
                            <DropdownMenuLabel>
                                <span className="block truncate text-cream">{profile.username}</span>
                                <span className="block truncate text-xs font-normal text-muted-foreground">
                                    {profile.groups?.length > 0 ? profile.groups.map((g) => g.name).join(', ') : 'Sans groupe'}
                                </span>
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={signOut} className="h-10">
                                <LogOut />
                                Se déconnecter
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
            </div>
        </div>
    );
}
