# Mecazic

Plateforme web de gestion de l'association musique **Mecazic** de l'ISAE-Supmeca : réservation de la salle de répétition, organisation des groupes et planification des concerts.

## Fonctionnalités

### Calendrier de réservation
- Grille hebdomadaire (8h-23h) de la salle de musique
- Sur téléphone, la semaine en cours s'ouvre directement sur la colonne d'aujourd'hui (la grille défile horizontalement)
- Réservation d'un clic sur un créneau (30 min, 1h, 2h ou 4h), code couleur par groupe
- Répét' chaque semaine : série de 2 à 12 semaines, disponibilité de chaque semaine affichée avant de réserver, créneaux déjà pris sautés
- Détection des conflits de créneaux (vérification côté client **et** contrainte anti-chevauchement en base)
- Annulation par le créateur de la réservation ou un admin

### Groupes
- Création de groupe (nom, style musical, couleur) avec adhésion multi-groupes
- Page de groupe : membres, réservations à venir, répertoire musical
- Toujours à jour sans recharger : au retour sur l'onglet (ou téléphone rallumé), et toutes les 2 min tant que la page est affichée, la page du groupe, la liste des concerts et la fiche d'un concert relisent les données ; un morceau modifié par un autre membre s'allume dans la liste. Jamais pendant une saisie (la fiche ouverte garde ce qu'on tape), un glisser-déposer ou une fenêtre ouverte ; une coupure réseau ne vide rien
- Prochaine répét' : ce qu'il y a à travailler, dans l'ordre utile (morceaux pas encore prêts des prochains concerts, setlist par setlist, puis « en cours », puis « à apprendre » ; 12 au plus) ; un clic sur un morceau ouvre sa fiche, « Séance » les enchaîne en mode scène, « Copier » donne le message à coller dans le groupe (date, horaire, morceaux avec tonalité jouée et capo, lien vers la page)
- « Agenda » sur la page du groupe : toutes ses répét' à venir dans un seul fichier .ics (Google Agenda, Apple Calendrier, Outlook ; réimporter ne crée pas de doublon)
- Ajout d'un morceau en tapant quelques lettres : pochette, album, durée et paroles récupérées automatiquement (iTunes Search + LRCLIB, lyrics.ovh en secours), rangées toutes seules en Couplet / Pré-refrain / Refrain / Pont / Outro (refrains repris avec variantes, couplet et refrain collés dans un même bloc, pauses « ♪ ») ; dans l'éditeur, « Ranger en sections » (avec « Défaire ») pour des paroles brutes déjà enregistrées ou collées ; « Autres paroles » pour choisir une autre version (live, traduction, homonyme) ou chercher librement
- Grille paroles + accords : ChordPro (`[Am]paroles`) ou copier-coller Ultimate Guitar converti tout seul (en-tête « Capo: 2nd fret », « Key: », « Tonalité : Lam » ou accordage spécial repris dans la grille ; ligne « … Chords by … » retirée), lignes de tablature (« e|--0--3--| », blocs ChordPro {sot}…{eot}) gardées alignées dans un bloc qui défile, masquées en « paroles seules », sections Couplet/Refrain, transposition (enregistrable pour le groupe), mode « paroles seules », défilement automatique calé sur la durée, ou sur la vidéo YouTube du morceau quand elle joue (suit pause et retours en arrière ; ligne par ligne avec la ligne chantée surlignée quand LRCLIB a les paroles synchronisées ; clip décalé : toucher la ligne qu'on entend chanter recale tout d'un coup, ± 0,5 s pour affiner, réglage retenu par vidéo), diagrammes de doigtés guitare ou clavier piano (accords réels, capo déduit ; basse des accords « slash » signalée)
- Statut par morceau (à apprendre / en cours / prêt), tonalité, tempo (tap tempo), capo, notes du groupe ; recherche (titre, artiste, et aussi les paroles : « tu sais je n ai jamais » retrouve « Tu sais, je n’ai jamais… », passage surligné sous le morceau ; casse, accents et ponctuation ignorés), filtres (statut, « Sans accords » : les grilles à écrire) et tri du répertoire (gardé d'une visite à l'autre) ; reste fluide avec un gros répertoire (150 morceaux et leurs paroles : la frappe ne bloque pas, la liste suit juste après) ; « Compléter les paroles » pour tous les morceaux qui n'en ont pas (arrêtable ; les introuvables restent listés, un clic ouvre leur fiche ; si le service de paroles sature, les morceaux concernés sont mis de côté avec un bouton « Réessayer » au lieu d'être annoncés introuvables)
- Recherche de paroles tolérante : faute dans l'artiste (« Cranberies »), « ACDC » pour AC/DC, apostrophe oubliée ; jamais les paroles d'un homonyme d'un autre artiste
- « Carnet » du répertoire : les grilles des morceaux affichés (après filtre et tri) imprimées d'un coup, une par page, dans la tonalité du groupe
- Diagrammes imprimés : quand ils sont affichés dans les fiches, la grille imprimée et les carnets les reprennent en tête de chaque morceau, pour le même instrument (guitare, piano, basse, ukulélé), en noir sur blanc
- Mode scène : plein écran pour jouer en répét, écran maintenu allumé, morceau suivant aux flèches ou en balayant sur téléphone, pédale tourne-page en mode flèches ou pages (Page ↓ : un écran plus loin, puis le morceau suivant au bout de la grille), raccourcis clavier
- Import d'une liste collée (note, message, tableur, playlist YouTube : « (Official Video) », « (Clip officiel) », « [4K] », « feat. … » sont retirés avant de chercher) : chaque ligne est cherchée (pochette, album, durée), on vérifie ou change la version proposée, les doublons sont écartés, puis tout est ajouté avec les paroles
- Liens YouTube (mini-lecteur qui continue pendant la navigation), Songsterr et Ultimate Guitar
- Lien direct vers la fiche d'un morceau (bouton à côté de « Mode scène ») : copié, ou partage du téléphone sur écran tactile ; ouvert, il affiche la fiche dans la page du groupe

### Concerts
- Planification des événements (galas, afterworks, concerts)
- Programme des passages par groupe : horaire, durée, ordre de passage
- Setlist détaillée par passage : chansons, durées, répartition des rôles (« qui joue quoi »)
- Heure prévue de chaque morceau (début du passage + durées cumulées) et « fin vers 21:42 » ; setlist plus longue que le passage signalée en rouge (« dépasse de 5:25 ») ; heures reprises dans le texte WhatsApp et la feuille de scène
- Setlist montée depuis le répertoire du groupe (cases à cocher dans l'ordre, total face à la durée du passage, temps qui reste ; « Compléter avec les prêts » coche les morceaux prêts qui tiennent encore sans dépasser ; un morceau sans durée compte 3 min, comme à l'enregistrement) et jouée en mode scène
- Doigtés guitare pour tous les accords : formes connues d'abord, sinon cherchés sur le manche (C6, E7#9, Cm9, C13, dim7…) ; basse imposée respectée (D/F# = 200232, C/G = 332010) ; ukulélé (Sol Do Mi La) avec les doigtés classiques
- Diagrammes guitare, piano, basse ou ukulélé : pour la basse, manche à 4 cordes (cases 0 à 7) avec la note de basse (fondamentale, ou basse imposée : G/B → B) et sa quinte (juste, diminuée ou augmentée selon l'accord)
- « Copier la grille » : la grille telle qu'affichée (tonalité choisie, capo, Do Ré Mi, accords simplifiés ou paroles seules) en texte, accords alignés au-dessus des paroles, prête à coller dans WhatsApp, Discord ou une note
- Notation française : « Do Ré » affiche les grilles en Lam, Do, Sol (diagrammes, tonalités du répertoire et de la setlist, carnets imprimés compris) ; une grille peut aussi être écrite ou collée directement en `[Lam]` / « Lam Fa Do Sol » au-dessus des paroles, et la tonalité saisie en « Rém » ; transposition et capo marchent pareil
- « Simples » : accords simplifiés pour débuter (Am7 → Am, G/B → G, Cadd9 → C, Dsus4 → D), grille, liste et diagrammes compris ; mémorisé sur l'appareil
- Sections de la grille (« Couplet 1 · Refrain · Pont ») : un clic pour y aller, la section en cours s'allume pendant la lecture (défilement auto compris) ; en mode scène, R = refrain suivant
- Éditeur de grille : palette d'accords (ceux de la grille + ceux de la tonalité, ou un accord tapé) ; on clique dans les paroles puis sur l'accord, il est posé au curseur (Ctrl+Z pour annuler)
- Tonalité déduite des accords quand elle n'est pas saisie (un clic pour l'enregistrer) ; toujours la tonalité qui sonne : grille en Em avec capo 2 → F#m
- Capodastre : jouer la grille avec un capo (les accords et diagrammes deviennent les formes à jouer) et suggestion du capo aux formes les plus faciles (Bb Eb F Gm → « Capo 3 ? » : G C D Em)
- Ordre de la setlist au glisser-déposer (souris, tactile, clavier) ; état de préparation par passage (« 2 à travailler ») ; setlist copiable (WhatsApp) et imprimable
- Chanson de setlist hors répertoire : « + Répertoire » l'ajoute (recherche lancée avec son titre, pochette, durée, paroles) et la ligne s'y rattache aussitôt (tonalité, statut, mode scène ; titre aligné sur celui du répertoire)
- Carnet du set : toutes les grilles d'un passage imprimées d'un coup, une par page, dans l'ordre de la setlist et dans la tonalité du groupe (capo, BPM, « qui joue quoi » ; morceaux sans grille listés à la fin)
- Page de chaque groupe : ses prochains concerts, avec lien direct (`/concerts?c=<id>`) ; le bouton retour du navigateur revient à la liste
- « Ajouter à mon agenda » (fichier .ics : Google Agenda, Apple Calendrier, Outlook, avec ton heure de passage) et « Copier le programme » du concert entier
- Chaque passage montre la prochaine répét' du groupe (réservations de la salle d'ici le concert), ou propose de réserver ; cartes « Tu joues à 21:00 » et compte à rebours dans la liste
- Timeline visuelle et compteurs automatiques (groupes, chansons, minutes totales)

### Recherche
- Barre du haut : groupes, concerts et morceaux ; « / » ou Ctrl+K pour y aller depuis n'importe quelle page, flèches + Entrée
- Un concert s'ouvre directement sur sa fiche, un morceau sur sa fiche dans la page de son groupe

### Comptes et rôles
- Inscription par email avec confirmation
- **Membre** : réserver, gérer ses groupes, organiser des concerts
- **Admin** : supprimer n'importe quelle réservation, groupe ou concert

## Stack technique

| Couche | Technologie |
|--------|-------------|
| Frontend | Next.js 16 (App Router) + React 19 |
| Backend | Supabase (PostgreSQL, Auth, Row Level Security) |
| Hébergement | Vercel |

Toutes les tables sont protégées par RLS : modification du rôle impossible via l'API (anti-escalade de privilèges), emails non exposés aux visiteurs anonymes, chevauchement de réservations bloqué par contrainte `tsrange` en base.

## Installation locale

```bash
git clone https://github.com/Mecazic/mecazic-app.git
cd mecazic-app
npm install
cp .env.example .env.local   # puis remplir avec les clés Supabase
npm run dev
```

L'app tourne sur [http://localhost:3000](http://localhost:3000).

Avant de committer : `npm run lint` (ESLint + règles Next et React Hooks ; 0 erreur attendue, les avertissements sont des conseils de performance).

## Base de données

La structure de la base vit dans **un seul endroit** : `supabase/migrations/`. Chaque fichier est une étape, appliquée dans l'ordre de son numéro (date). Pour changer la base, on ajoute un nouveau fichier ; on ne modifie jamais un fichier déjà appliqué.

| Fichier | Rôle |
|---------|------|
| `supabase/migrations/` | Tables, règles de sécurité (RLS), droits, stockage photos |
| `supabase/seed.sql` | Données de démo, **local uniquement** |
| `supabase/config.toml` | Réglages du Supabase local (Docker) |

Projet en ligne : `xuokfvfwgwosclzkchrx` (région EU). Son historique des migrations est tenu dans `supabase_migrations.schema_migrations`.

Appliquer une nouvelle migration sur le projet en ligne (après `npx supabase login`) :

```bash
npx supabase link --project-ref <project-ref>   # une seule fois
npx supabase db query --linked -f supabase/migrations/<fichier>.sql
```

puis l'inscrire dans l'historique :

```sql
INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('<numéro>', '<nom>');
```

## Setup Supabase (nouveau projet)

1. Créer un projet sur [supabase.com](https://supabase.com/dashboard) (région EU conseillée)
2. **SQL Editor** → coller et exécuter **dans l'ordre** chaque fichier de `supabase/migrations/`
3. **Project Settings → API Keys** : copier l'URL du projet et la clé `anon public` dans `.env.local` :
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
4. Créer son compte via l'app, puis se promouvoir admin dans le SQL Editor :
   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'ton.email@exemple.fr';
   ```

## Déploiement (Vercel)

1. Connecter le repo GitHub à Vercel
2. Renseigner les variables d'environnement `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. Dans Supabase : **Authentication → URL Configuration → Site URL** = l'URL Vercel de l'app (sinon les liens de confirmation par email pointent vers localhost)

> **Note free tier Supabase** : le projet se met en pause après ~1 semaine sans requête, et est supprimé après ~90 jours de pause. Le réveiller depuis le dashboard si besoin (typiquement à la rentrée).
