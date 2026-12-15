import type { Messages } from './types.ts'

export const fr: Messages = {
  app: { name: 'Quoi regarder' },
  common: { close: 'Fermer', sampleData: 'Aperçu · données d’exemple' },
  nav: {
    label: 'Navigation principale',
    forYou: 'Pour vous',
    browse: 'Parcourir',
    search: 'Recherche',
    me: 'Moi',
  },
  feed: {
    because: 'Parce que vous avez vu {title}',
    play: 'Lecture',
    addToList: 'Ajouter à ma liste',
    notInterested: 'Pas intéressé',
    mute: 'Couper le son',
    unmute: 'Activer le son',
    trailerProgress: 'Progression de la bande-annonce',
    details: 'Détails',
  },
  browse: {
    title: 'Parcourir',
    loading: 'Chargement de votre bibliothèque',
    railBecause: 'Parce que vous avez vu Arrival',
    railRecent: 'Ajouts récents',
  },
  search: {
    title: 'Rechercher dans votre bibliothèque',
    description:
      'Trouvez un film ou une série sur votre serveur Jellyfin. Disponible à la phase 1.',
  },
  me: {
    title: 'Moi',
    language: 'Langue',
    deployment: 'Déploiement',
    target: 'Cible',
    mediaMode: 'Médias',
    mediaProxy: 'Via ce serveur',
    mediaDirect: 'Directement depuis Jellyfin',
    server: 'Serveur Jellyfin',
    serverChosenAtSignIn: 'Choisi à la connexion',
    version: 'Version',
    loading: 'Chargement…',
    error: 'Impossible de joindre le serveur de l’application.',
    playground: 'Ouvrir le terrain de jeu du kit UI',
  },
  language: { en: 'English', fr: 'Français' },
}
