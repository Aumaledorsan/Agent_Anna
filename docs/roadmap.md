# Feuille de route Anna

## Périmètre accepté

- Seul Jean-Philippe appelle Anna sur un numéro Twilio dédié ; accès à authentifier (numéro seul insuffisant pour les opérations sensibles).
- Français, voix féminine naturelle, ton professionnel et décontracté.
- Un agenda Google : lecture, disponibilité, création, déplacement et suppression à la demande.
- Conflits : avertissement puis décision explicite de Jean-Philippe ; re-vérifier avant écriture.
- Durée manquante : demander ; supprimer uniquement après confirmation.
- Mémoire d'habitudes : préférée, reportable si elle bloque la V1. Résumé par e-mail : secondaire et non bloquant.
- Ni tableau de bord ni appels sortants. Usage prévu : un appel par jour, budget cible 15–20 €/mois.

## Plan

1. [x] Fondations locales : règles, configuration, point de vérification et tests.
2. [x] Prototype voix Gemini Live : essai micro validé par Jean-Philippe.
3. [ ] Twilio : pont audio et sécurité codés, tests locaux réussis, connexion Gemini serveur-à-serveur vérifiée. Restent le numéro et les identifiants Twilio, un premier déploiement HTTPS/WSS sur Vercel et un appel réel. La durée de conversation est limitée à 180 secondes par défaut.
4. [x] Google Agenda : client OAuth créé, compte autorisé et lecture réelle vérifiée depuis Anna. Le rendez-vous Audiocode du 2 février 2027 à 12 h 30 a été retrouvé. [Procédure](google-agenda.md).
5. [ ] Outils calendrier : consultation, vérification du créneau, création et suppression codées. Confirmation par clavier pour les conflits et suppressions. Restent le déplacement et les essais de bout en bout.
6. [ ] Règles métier côté serveur indépendantes des instructions IA ; sécurité et limitation de consommation.
7. [ ] Mémoire persistante des préférences utiles, modifiable/révocable ; facultative.
8. [ ] Gmail : API activée et autorisation distincte enregistrée. Recherche et lecture réelles vérifiées depuis Anna, accès Agenda préservé. Envoi du récapitulatif simulé, à valider après un appel réel.
9. [ ] Dépôt GitHub privé et déploiement Vercel ; secrets gérés séparément.
10. [ ] Appels réels, tests de sécurité et mesure du budget avant mise en service.

Les tests de l'étape 1 vérifient les fondations ; ils ne prouvent pas encore le fonctionnement d'un appel réel. Le filtre d'appel, les protections du calendrier et la mémoire ne sont implémentés qu'aux étapes correspondantes.

