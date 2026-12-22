'use client';

// Carnet du set : toutes les grilles d'un passage, une par page, dans l'ordre
// de la setlist et dans la tonalité choisie par le groupe. Pour la répét' ou
// le pupitre : on imprime une fois, chacun a son carnet.

import PrintPortal from '@/app/components/PrintPortal';
import { DiagramStrip } from '@/app/components/ChordDiagram';
import SheetBody from '@/app/components/SheetBody';
import { sheetView } from '@/lib/chords';
import { readLocal } from '@/lib/repertoire';
import { cn } from '@/lib/utils';

// songs : [{ id, title, artist, lyrics, song_key, capo, bpm, steps, note }]
export default function PrintSongbook({ groupName, subtitle, songs, auto = true, onDone }) {
    const withSheet = songs.filter((s) => (s.lyrics || '').trim());
    const without = songs.filter((s) => !(s.lyrics || '').trim());
    const latin = readLocal('sheet:latin', null); // même notation qu'à l'écran
    // diagrammes : imprimés si on les affiche dans les fiches, pour le même instrument
    const diagrams = readLocal('sheet:diagrams', false) === true;
    const instrument = readLocal('sheet:instrument', 'guitar');

    return (
        <PrintPortal auto={auto} onDone={onDone}>
            {withSheet.map((song, i) => {
                const v = sheetView(song.lyrics, { songKey: song.song_key, capo: song.capo, steps: song.steps || 0, latin });
                const long = v.lineCount > 46;
                // guitare : les formes (capo compris) ; piano, basse, ukulélé : ce qui sonne
                const items = diagrams
                    ? [...new Map(v.sheet.chords.slice(0, 24).map((c) => {
                        const name = instrument === 'guitar' ? v.raw(c) : v.sound(c);
                        return [name, { name, label: v.name(name) }];
                    })).values()]
                    : [];
                const isLast = i === withSheet.length - 1;
                return (
                    <article key={song.id ?? i} className={cn('print-sheet print-page')}>
                        <header className="print-head">
                            <div>
                                <div className="print-group">{song.title}</div>
                                {song.artist && <div className="print-meta" style={{ textAlign: 'left' }}>{song.artist}</div>}
                            </div>
                            <div className="print-meta">
                                <div>{[v.key && `Tonalité ${v.key}`, v.capo > 0 && `Capo ${v.capo}`, song.bpm && `${song.bpm} BPM`].filter(Boolean).join('  ·  ')}</div>
                                <div className="print-folio">{[groupName, subtitle, `${i + 1}/${withSheet.length}`].filter(Boolean).join(' · ')}</div>
                            </div>
                        </header>
                        {song.note && <p className="print-note">{song.note}</p>}
                        {items.length > 0 && (
                            <div className="print-diagrams">
                                <DiagramStrip items={items} instrument={instrument} noteName={v.name} />
                            </div>
                        )}
                        <div className={cn('print-chords', long && 'print-cols-2')}>
                            <SheetBody sheet={v.sheet} tx={v.tx} fontSize={long ? '10.5pt' : '12.5pt'} />
                        </div>
                        {isLast && without.length > 0 && (
                            <p className="print-note print-missing">
                                Sans grille dans le répertoire : {without.map((s) => s.title).join(', ')}
                            </p>
                        )}
                    </article>
                );
            })}
        </PrintPortal>
    );
}
