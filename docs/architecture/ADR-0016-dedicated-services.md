# ADR-0016 — PostgreSQL, Redis et NATS dédiés à chaque projet

## Statut
Accepté le 2026-12-29.

## Contexte
Le mode `shared` des contrats désignait les instances de `platform-shared`. Il ne fonctionnait
pas : leur réseau est fermé aux projets, et aucun compte n’y était créé. L’ouvrir aurait donné
à chaque projet accès aux données de Keycloak et du control plane, qui utilisent le même compte.

## Décision
- PostgreSQL, Redis et NATS n’ont qu’un mode : `dedicated`. Chaque projet a ses propres instances.
- Keycloak et le stockage objet `s3` restent `shared` : ils sont hébergés en dehors du projet.
- Les instances de `platform-shared` ne servent qu’à la plateforme.

## Conséquences
- Un projet se sauvegarde, se restaure et se supprime sans toucher aux autres.
- Chaque base consomme de la mémoire : 128 à 512 Mi réservés selon la taille choisie.
- Un contrat qui demande `mode: shared` pour ces services est refusé.
- Le mot de passe de PostgreSQL est généré au premier déploiement. Redis et NATS n’en ont pas :
  seul le réseau du projet les protège.
