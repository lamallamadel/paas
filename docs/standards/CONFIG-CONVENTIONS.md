# Config Conventions

## Séparation
- config non sensible : ConfigMap ou équivalent
- config sensible : Secret ou équivalent
- config build-time et runtime ne doivent pas être mélangées sans raison

## Variables minimales recommandées
- APP_ENV
- APP_NAME
- APP_VERSION
- LOG_LEVEL
- HTTP_PORT

## Règles
1. toute config doit avoir un propriétaire
2. toute config doit avoir un scope clair : plateforme ou projet
3. pas de duplication sauvage des variables
4. toute variable critique doit être documentée
