# Piano2MIDI

Application SvelteKit en TypeScript pour transcrire du piano solo dans le navigateur. Importez un enregistrement, glissez-le dans la zone de dépôt ou utilisez le micro. Après conversion, téléchargez le fichier `.mid` ou ouvrez le lecteur pour écouter et éditer les notes. Pour traiter un autre morceau, déposez-le dans la zone qui réapparaît au-dessus de l’audio original.

## Brouillons locaux

Dès le lancement de la conversion, le navigateur conserve une copie de l’audio dans IndexedDB, y compris pour un enregistrement au micro. Après une interruption, vous pouvez relancer la conversion depuis cet audio. Le MIDI est enregistré à la fin de la conversion, à l’ouverture d’un fichier MIDI et après chaque série de corrections.

Le même onglet reprend automatiquement le brouillon après un rechargement. Dans un nouvel onglet, utilisez **Reprendre** ou **Supprimer** sur la page du convertisseur. Pour supprimer une transcription ouverte, retirez le fichier audio. Les brouillons de plus de sept jours sont supprimés à la prochaine ouverture de l’application.

La récupération dépend de l’espace disponible et des données du site conservées par le navigateur. Les dernières modifications peuvent manquer en cas d’arrêt brutal. L’historique d’annulation ne survit pas à un rechargement. Téléchargez le fichier `.mid` pour le conserver.

## Lecteur MIDI

Ouvrez **Lecteur MIDI** dans l’en-tête ou rendez-vous sur `/player`. L’exemple démarre avec le bouton de lecture. Pour jouer votre propre morceau, ouvrez ou déposez un fichier `.mid` ou `.midi` de type 0 ou 1. Le lecteur regroupe les pistes, suit les changements de tempo et interprète tous les instruments au piano. Les notes turquoise correspondent à la main gauche et les vertes à la main droite.

Pour comparer un MIDI à un enregistrement, cliquez sur **Ouvrir MIDI ou audio** ou déposez l’audio sur la page (100 Mo et 10 minutes maximum). L’enregistrement devient la piste **Original**. Vous pouvez la remplacer sans perdre les corrections MIDI ni l’historique d’annulation. Les deux pistes commencent ensemble et la lecture dure jusqu’à la fin de la plus longue.

Si vous ouvrez l’audio en premier, le lecteur affiche une partition vide. Vous pouvez ensuite ouvrir le MIDI correspondant ou ajouter des notes en mode **Édition**. Pour transcrire automatiquement l’audio, utilisez le **Convertisseur**.

À l’ouverture, le lecteur charge les 18,93 Mo de Salamander Grand Piano. Le lecteur affiche la progression du téléchargement. En cas d’échec, cliquez sur **Réessayer**. Vous pouvez ensuite changer de MIDI sans recharger le piano.

Après une conversion, choisissez **Ouvrir dans le lecteur**. Cliquez sur **Mix** pour alterner entre le MIDI seul et l’original seul. À 50/50, le premier clic isole le MIDI. Survolez **Mix** ou touchez ce bouton sur écran tactile pour régler le fondu vertical ou choisir directement **Original** ou **MIDI**. Le volume général apparaît de la même façon sur l’icône du haut-parleur. Les deux sources partagent la même horloge Web Audio. Utilisez les flèches gauche et droite pour reculer ou avancer de cinq secondes hors des curseurs.

Le bouton **Pédale** fait défiler trois modes d’affichage des appuis de sustain du MIDI (CC64). L’affichage est désactivé par défaut. Un premier clic active le mode **Discret**, avec une colonne ambre à droite du clavier. Un deuxième clic active le mode **Étendu**, avec une bande translucide sous les notes pendant chaque appui. Un troisième clic masque la pédale. Ces réglages ne changent ni le son ni le fichier exporté. L’exemple « Éclats d’aube » comporte des appuis de pédale.

Les contrôles **Vitesse** (métronome) et **Zoom** (loupe) vont de 5 à 300 % par pas de 5 points. Gardez **−** ou **+** enfoncé pour répéter les pas après un délai de 550 ms. Cliquez sur un pourcentage pour rétablir ce réglage à 100 %. La barre fine permet de se déplacer dans le morceau. Le bouton à droite agrandit le lecteur en plein écran. Utilisez le même bouton ou **Échap** pour en sortir.

Appuyez sur une note pour l’entendre avec sa durée et sa vélocité MIDI, même si vous relâchez immédiatement. Cela fonctionne aussi sur ses extrémités en mode édition. Sur le clavier, la durée de l’appui détermine celle du son. Maintenez le bouton de la souris ou le doigt appuyé et glissez sur les touches pour faire un glissando. Le volume général contrôle ces sons, indépendamment du réglage **Mix**.

Sur les notes, tournez la molette vers le haut ou tirez les notes vers le bas pour avancer. Inversez le geste pour revenir en arrière. Un glissement rapide se prolonge brièvement. Immobilisez le pointeur avant de le relâcher pour vous arrêter précisément. Si la lecture était en cours, elle reprend à la nouvelle position.

La **vitesse** règle ensemble la lecture du MIDI et de l’enregistrement. À 50 %, les notes durent deux fois plus longtemps et les repères de seconde sont deux fois plus espacés. Le défilement garde la même vitesse à l’écran.

Le **zoom** modifie uniquement l’échelle verticale de la partition. À 200 %, les notes occupent deux fois plus de hauteur et défilent deux fois plus vite. Leur durée reste identique. Les repères, la pédale et le spectrogramme suivent le zoom.

Le piano conserve l’accordage de ses échantillons. Pour l’enregistrement, [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch/tree/main/web) fonctionne localement en WebAssembly dans un AudioWorklet (HTTPS ou localhost). À 100 %, le lecteur joue directement l’original.

### Édition du MIDI

Activez le crayon **Édition** pour modifier un MIDI importé, une transcription ou l’exemple. La sélection d’une note met la lecture en pause.

- Double-cliquez ou touchez deux fois un espace libre pour créer une note. Le point visé détermine sa touche et son début. Le lecteur calcule la distance entre ce point et chaque note du morceau sur toute sa durée. Il reprend la durée, la vélocité, la piste et le canal de la plus proche. La nouvelle note s’arrête au plus tard à la frappe suivante de la même touche sur ce canal. Si toutes les notes ont été supprimées, la durée par défaut est de 0,5 seconde et la vélocité de 80.
- Tirez le bord inférieur d’une note pour déplacer son début, ou le bord supérieur pour déplacer sa fin. Les points sont calés sur les ticks du fichier MIDI.
- Cliquez ou touchez la note, y compris à ses extrémités, pour régler sa vélocité (volume de 1 à 127) ou la supprimer. À la souris, le clic droit supprime aussi la note directement.
- Utilisez **Ctrl+Z** pour annuler et **Ctrl+Y** pour rétablir, ou les deux flèches à côté du crayon.
- Une pastille et un halo verts signalent des changements depuis le dernier téléchargement. Téléchargez le MIDI pour conserver les modifications avant d’ouvrir un autre fichier ou de quitter le lecteur. L’historique reste disponible après le téléchargement.

### Édition de la pédale

Activez **Édition** et appuyez sur **Pédale** pour afficher la colonne ambre à droite du clavier. Les gestes se font dans cette colonne, sans aperçu sonore. En mode étendu, la bande translucide laisse les notes de piano accessibles.

- Double-cliquez ou touchez deux fois un espace libre de la colonne pour créer un appui. Il reprend la durée de l’appui le plus proche, ou 0,5 seconde pour le premier. Il s’arrête au plus tard au début du suivant.
- Tirez le bord inférieur pour déplacer le début, ou le bord supérieur pour déplacer la fin.
- Cliquez ou touchez un appui pour ouvrir son panneau de suppression. Le clic droit le supprime directement.

Les nouveaux appuis agissent sur tous les canaux de notes. Les appuis superposés de plusieurs canaux forment un seul rectangle. Déplacer un bord ajuste les intervalles concernés et supprimer le rectangle les retire ensemble. Les changements modifient la résonance à la lecture et sont enregistrés en MIDI (CC64). Ils partagent l’historique des notes.

### Spectrogramme de l’original

Lorsqu’un enregistrement est chargé, activez **Spectrogramme** (icône d’onde sonore). Il reste visible quand vous entrez en mode **Édition** ou en sortez. Le temps monte depuis le clavier et chaque fréquence est alignée sur sa touche, avec le la4 à 440 Hz. Les zones claires indiquent les fréquences les plus fortes. Les notes MIDI deviennent translucides.

La grille glisse vers la gauche pendant le calcul. Dès que la grille est sortie et que la portion visible de l’audio est prête, les sons apparaissent des plus forts aux plus faibles en 1,5 seconde. À la désactivation, les sons les plus forts disparaissent en dernier, puis la grille revient.

Pour vérifier une note manquante, écoutez l’original et cherchez une bande lumineuse sans note superposée. Une note de piano produit aussi des harmoniques plus aiguës. En mode **Édition**, double-cliquez ou touchez deux fois à la base de la bande pour ajouter la note. L’analyse se fait dans le navigateur à partir de l’enregistrement original. Un fichier MIDI ouvert seul ne contient pas cet enregistrement.

### Séparation des mains

En mode **Édition**, activez les ciseaux **Séparer les mains**. La ligne part d’un point fixe entre si3 (B3) et do4 (C4) au début du morceau. Cliquez ou touchez la zone des notes pour poser des points. Ils sont reliés dans l’ordre du morceau et la ligne continue à la verticale après le dernier point.

Faites glisser un point avec le bouton gauche ou au doigt pour le déplacer. Un clic droit ou deux appuis rapides sur un point le suppriment. Vous pouvez faire défiler les notes en glissant ailleurs et utiliser **Ctrl+Z** ou **Ctrl+Y** pour corriger le tracé.

La main dépend de la position du centre de la note par rapport à la ligne au début de la note. Désactivez les ciseaux pour modifier les notes. Dès qu’un point a été ajouté, le téléchargement produit un MIDI de type 1 avec les pistes **Main gauche** et **Main droite** et une piste commune pour le tempo, la pédale et les autres événements. Le fichier contient aussi le tracé pour reprendre la séparation dans Piano2MIDI.

Le résultat et l’enregistrement restent en mémoire pendant la navigation entre les deux pages. Un rechargement, la fermeture de l’onglet ou une nouvelle conversion efface ce résultat. Téléchargez le MIDI pour le conserver.

## Démarrage

Avec Node.js 24 et npm, exécutez les commandes suivantes à la racine du projet.

```sh
npm ci
npm run dev
```

Le premier démarrage ou build récupère environ 59 Mo de données depuis Hugging Face. Le script `npm run models` vérifie les empreintes SHA-256 et ne télécharge que les fichiers absents ou invalides. Ces fichiers restent dans `static/transkun/` et sont exclus de Git.

Le navigateur charge le modèle et ONNX Runtime depuis la même origine au moment de la conversion. Il n’envoie ni l’audio ni le MIDI à un service distant. Comptez environ 75 à 90 Mo avant compression au premier chargement. Les limites de 100 Mo et 10 minutes réduisent la consommation de mémoire. Le décodage dépend des codecs du navigateur. Le micro nécessite HTTPS ou localhost.

## Modèle et limites

[Transkun V2](https://github.com/Yujia-Yan/Transkun) est spécialisé dans le piano polyphonique. Les auteurs rapportent sur MAESTRO v3 un score F1 de 98,32 % pour les attaques et de 93,49 % en tenant compte aussi de la fin des notes. Ces résultats concernent leur évaluation. Ils ne mesurent ni cette adaptation ni votre enregistrement.

- L’audio est décodé en mono à 44,1 kHz. Un Web Worker calcule les spectrogrammes de Mel sur six fenêtres et traite des segments de 16 secondes espacés d’environ 8 secondes.
- [L’export ONNX de Tuesday Crowd](https://huggingface.co/TuesdayCrowd/transkun-onnx/tree/b44598166715a50d863973a8ecbbdbbb392f08d6) fournit le réseau, les paramètres spectraux et les prédicteurs de vélocité et de temps. Le décodage de Viterbi et le raccord des segments sont réalisés en TypeScript.
- Le navigateur tente WebGPU si un adaptateur est disponible. En cas d’échec du calcul, la transcription redémarre avec WebAssembly. Le traitement peut être long et requiert de la mémoire, surtout sur mobile.
- Le fichier MIDI de type 0 conserve le temps joué à la milliseconde, les vélocités et les contrôleurs numériques de pédale forte (CC64) et douce (CC67). La grille de 120 BPM est une base de temps fixe. L’application ne déduit ni le tempo musical ni la mesure.
- La présence de voix ou d’autres instruments, le bruit et la réverbération peuvent dégrader la transcription. Écoutez le résultat et corrigez les éventuelles erreurs dans un éditeur MIDI.

## Vérification et déploiement

```sh
npx playwright install chromium --only-shell
npm run check
npm run lint
npm test
npm run build
npm run test:conversion
npm run preview
```

Après le build, `npm run test:conversion` lance Chromium et vérifie le MIDI produit à partir de l’exemple. Pour le tester manuellement, choisissez **Essayer l’exemple**, convertissez et ouvrez le MIDI téléchargé. L’extrait de dix secondes contient 33 notes jouées, dont un accord final.

Le dossier `build/` peut être servi à la racine d’un hébergement statique en HTTPS. Servez les fichiers `.wasm` avec le type `application/wasm`. Pour activer les threads WebAssembly, appliquez les deux en-têtes définis dans `static/_headers` à **toutes les réponses**, y compris les scripts du worker. Si votre hébergeur ignore ce fichier, configurez les deux en-têtes ensemble ou laissez-les tous deux absents pour utiliser un seul thread.

## Crédits

- Transkun, Yujia Yan et contributeurs, [licence MIT](static/transkun/LICENSE). Export ONNX de Tuesday Crowd.
- L’exemple audio du convertisseur utilise [Salamander Grand Piano](https://github.com/sfzinstruments/SalamanderGrandPiano) d’Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Les [échantillons distribués par Tone.js](https://tonejs.github.io/audio/salamander/) ont été raccourcis, convertis en mono et réencodés, puis transposés et mixés.
- La banque du lecteur [SalamanderGrandPiano.sf2](static/piano/SalamanderGrandPiano.sf2) est dérivée de [Salamander Grand Piano v3](https://github.com/sfzinstruments/SalamanderGrandPiano/tree/3382bf9496bba2486f5ab0de55a264d1dfc38404) d’Alexander Holm, adaptation SFZ de kinwie, sous [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Piano2MIDI conserve 16 hauteurs par nuance (du la 0 au la 7 par pas de six demi-tons, puis do 8). Les prises v3, v8, v11 et v15 couvrent respectivement les vélocités MIDI 1–47, 48–72, 73–99 et 100–127. Les 64 prises stéréo ont été raccourcies, rééchantillonnées à 22 050 Hz en 16 bits, équilibrées et mises en boucle par fondu croisé. Le lecteur atténue progressivement les notes tenues.
