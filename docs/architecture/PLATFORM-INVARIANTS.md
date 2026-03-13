# PLATFORM INVARIANTS

## Invariants structurants
1. Tout projet déployé appartient à un namespace dédié.
2. Aucun projet ne consomme les secrets d’un autre projet.
3. Toute exposition externe passe par le frontal standard.
4. Toute application déployée expose un health check.
5. Tout service produit des logs structurés.
6. Toute application expose des métriques minimales.
7. Toute donnée persistante critique est sauvegardée.
8. Toute restauration doit être testable.
9. Toute ressource mutualisée a une convention de nommage.
10. Toute intégration propriétaire est documentée contractuellement.

## Invariants d’exploitation
1. Pas de composant avancé sans besoin réel démontré.
2. Pas de service partagé sans frontière d’accès explicite.
3. Pas de montée de phase sans critères de sortie.
4. Pas de durcissement théorique sans base exploitable.
5. Pas de dépendance implicite entre plateforme et projet.

## Invariants de sécurité
1. Réseau privé entre nœuds.
2. RBAC minimal par namespace.
3. Secrets centralisés.
4. Chiffrement des flux sensibles.
5. Audit des opérations administratives.
