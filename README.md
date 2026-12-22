# Anna — secrétaire IA personnelle

Anna est une assistante privée, exclusivement téléphonique, conçue pour Jean-Philippe. Le budget cible est de 15–20 €/mois, à valider en usage réel.

## État actuel

**Téléphonie, agenda et Gmail.** Le prototype vocal Gemini Live a été validé. Le pont Twilio et les contrôles d’accès sont testés localement. Le premier appel nécessite un numéro Twilio actif et un déploiement public. Google Agenda et Gmail sont autorisés séparément et la lecture réelle a été vérifiée pour les deux. La création et la suppression de rendez-vous ainsi que l’envoi du récapitulatif Gmail ont été testés sur des données simulées. Voir [connexion du numéro](docs/twilio.md) et [Google Agenda](docs/google-agenda.md).

## Démarrage local

Node.js 24 est requis. Aucune dépendance externe à installer pour cette première version.

```sh
node --test tests/*.test.js
node --env-file-if-exists=.env src/local-server.js
```

Ouvrir `http://127.0.0.1:3000/api/health` : la réponse attendue est `{"service":"anna","status":"ok","phase":1}`.

## Essai vocal — étape 2

1. Créer une clé de projet sur https://aistudio.google.com/apikey et vérifier les conditions de facturation Gemini.
2. Copier `.env.example` vers `.env` local et renseigner `GEMINI_API_KEY` sans la partager. Les autres secrets peuvent rester vides. Le fichier `.env` est ignoré par Git.
3. Démarrer le serveur avec la commande ci-dessus et ouvrir `http://127.0.0.1:3000/voice-test` dans Edge ou Chrome.
4. Cliquer sur « Parler à Anna », autoriser le micro, et tester la voix, le français, les interruptions et les réponses sur l'agenda. Aucun rendez-vous réel n'est modifié. Terminer l'essai au bout de trois minutes maximum.

Modèle par défaut : `gemini-3.8-live`, voix provisoire `Aoede` ; les deux sont modifiables dans `.env`. Le serveur local écoute seulement sur la boucle locale et le point de création de sessions n'est pas exposé par Vercel. Le test réel nécessite des crédits API ; les tests automatiques ne consomment rien.

Référence : [Gemini Live](https://ai.google.dev/gemini-api/docs/live-api) et [tarifs API](https://ai.google.dev/gemini-api/docs/pricing/).

## Organisation

- `src/anna.js` : identité, règles et instructions initiales.
- `api/health.js` : point de contrôle HTTP prévu pour Vercel.
- `src/local-server.js` : serveur de développement local, non destiné à la production.
- `tests/` : tests automatiques.
- `.env.example` : noms des paramètres à configurer progressivement, sans valeurs secrètes.
- `docs/roadmap.md` : périmètre, décisions et étapes suivantes.

## Mise en ligne (étape ultérieure)

Le dépôt GitHub sera privé ; Vercel sera connecté au dépôt. Les secrets seront configurés dans Vercel, jamais publiés dans Git. L'architecture ne dépend ni de Vapi ni d'ElevenLabs.

