# Backup Policy

## Objectif
Garantir la restauration des données critiques de plateforme et de projets.

## Cibles minimales
- PostgreSQL
- stockage objet critique
- manifestes/configuration critique
- métadonnées d’exploitation utiles

## Règles
1. toute donnée critique doit avoir une stratégie de backup
2. un backup non testé n’est pas considéré fiable
3. les restaurations doivent être testées périodiquement
4. les backups doivent être chiffrés si sensibles
5. les rétentions doivent être explicites

## Niveaux
### dev
- snapshots simples
- restauration testable
- rétention courte acceptable

### staging
- procédure proche prod
- restauration plus rigoureuse

### prod
- politique documentée
- fréquence documentée
- tests de restauration réguliers
