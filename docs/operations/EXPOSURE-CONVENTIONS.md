# Exposure Conventions

## Règle générale
Toute exposition externe passe par l’ingress standard de plateforme.

## Règles
1. pas de NodePort exposé directement pour les projets
2. pas de LoadBalancer sauvage par projet sans validation
3. toute route externe est décrite par host + service cible
4. l’entrée standard passe par Traefik
5. le TLS réel vient ensuite, une fois la convention validée

## Convention dev locale
Format recommandé :
- <project>.dev.local

Exemple :
- pilot.dev.local
