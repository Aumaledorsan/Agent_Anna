# Connecter Google Agenda à Anna

Anna peut consulter, créer et supprimer des événements dans l’agenda configuré après authentification téléphonique. Le prototype navigateur sert toujours à l’essai vocal seul.

## Autorisation initiale

1. Dans [Google Cloud Console](https://console.cloud.google.com/), sélectionner le projet Anna ou en créer un, puis activer **Google Calendar API**.
2. Dans **Google Auth Platform**, configurer l’application et son audience. Si elle est en mode test, ajouter ton compte Google Agenda à la liste des utilisateurs de test.
3. Créer un client OAuth de type **Application de bureau**. Télécharger son fichier JSON dans Téléchargements. Le garder hors du dépôt.
4. Depuis le dossier Agent IA, lancer `node scripts/authorize-calendar.js "C:/chemin/vers/le-client-oauth.json"`. Ouvrir le lien affiché, choisir le compte Google et autoriser la gestion des événements. Le programme conserve les identifiants et le jeton dans le fichier privé `.env`. Le périmètre demandé est `calendar.events.owned`. Relancer cette autorisation si le compte a précédemment accordé la lecture seule.
5. Vérifier la connexion depuis Agent IA avec `node --env-file=.env scripts/check-calendar.js 2027-02-02T00:00:00+01:00 2027-02-03T00:00:00+01:00`. Le programme affiche le nombre de rendez-vous retrouvés dans la période.

Les scripts utilisent l’agenda principal par défaut. Le modèle reçoit le titre, le créneau et le statut des événements utiles à sa réponse. Pour créer, Anna vérifie d’abord le créneau. Si une réservation entre en conflit, elle demande une confirmation. Pour supprimer, elle identifie l’événement et énonce son titre et son créneau avant de demander une confirmation. Appuyer sur **1** pour confirmer ou **2** pour annuler dans les 45 secondes. Le déplacement sera ajouté ultérieurement.

[Autorisation OAuth pour applications de bureau](https://developers.google.com/identity/protocols/oauth2/native-app) · [Lecture des événements Google Agenda](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)
