# Étape 3 — connecter le numéro à Anna

Le flux bidirectionnel est `Twilio Media Streams → Vercel → Gemini 3.8 Live`. La conversion audio est effectuée par notre code, sans Vapi ni ElevenLabs. Le prototype navigateur n'est pas exposé sur Vercel.

## Compte et numéro

- Depuis https://console.twilio.com/, acheter un numéro disposant de la capacité Voice. Le choix et l'achat du numéro restent à la charge de Jean-Philippe.
- Copier l'Account SID et l'Auth Token du compte dans les paramètres privés du projet, jamais dans GitHub ni dans une conversation. Renseigner le numéro Twilio et le numéro personnel autorisé au format international `+33...`.
- Choisir un code PIN de six chiffres, distinct de tes autres codes. Le saisir au clavier téléphonique au début de chaque appel. Un numéro non autorisé ou un PIN incorrect est rejeté.

## Variables côté serveur

`GEMINI_API_KEY`, `GEMINI_LIVE_MODEL`, `ANNA_GEMINI_VOICE`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `ANNA_OWNER_PHONE`, `ANNA_CALL_PIN`, `ANNA_STREAM_SECRET` (secret aléatoire d'au moins 32 caractères), `ANNA_PUBLIC_URL` (origine HTTPS stable du déploiement, sans chemin), `ANNA_MAX_CALL_SECONDS` (180 par défaut, plafond 240). Ne pas recopier les secrets dans un fichier publié.

## Déploiement de test

1. Déployer les fonctions sur Vercel avec les variables ci-dessus et un domaine accessible publiquement. La signature utilise l'origine exacte. Les routes de production sont `/api/twilio-voice` et `/api/twilio-media`; le serveur d'essai local reste privé. Vérifier la prise en charge WebSocket et le délai maximal de 300 secondes par invocation sur l'offre retenue.
2. Dans le numéro Twilio, partie **Voice**, configurer *A call comes in*, Webhook (`POST`) : `https://<domaine>/api/twilio-voice`.
3. Appeler depuis le numéro personnel, entrer le PIN, attendre Anna. Tester l'interruption, le raccrochage, le refus d'un autre numéro et d'un mauvais PIN. Aucune information d'agenda n'est encore accessible : la V1 de l'agenda sera l'étape suivante.

Le code impose une durée d'appel courte pour les essais, valide les signatures Twilio sur chaque webhook et la montée WebSocket, et lie le ticket audio au CallSid pour 60 secondes. Avant les accès calendrier sensibles, prévoir en outre un contrôle persistant des tentatives et des tickets consommés entre instances Vercel.

Références : [Twilio Media Streams](https://www.twilio.com/docs/voice/media-streams), [Twilio sécurité](https://www.twilio.com/docs/usage/security), [WebSockets Vercel](https://vercel.com/changelog/websocket-support-is-now-generally-available).
