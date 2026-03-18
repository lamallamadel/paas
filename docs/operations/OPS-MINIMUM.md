# Ops Minimum

## Avant premier déploiement pilote
- [ ] namespaces plateforme créés
- [ ] namespace projet créé
- [ ] quotas appliqués
- [ ] limitrange appliqué
- [ ] deny-all appliqué
- [ ] ouverture DNS explicitée
- [ ] conventions secrets validées
- [ ] conventions config validées
- [x] conventions backups validées
- [ ] labels standard validés

## Avant passage staging
- [ ] onboarding reproductible
- [x] restauration testée
- [x] journalisation visible
- [x] métriques visibles
- [ ] health checks présents

## Stabilisation runtime dev
- [ ] probes readiness / liveness sur workloads
- [ ] securityContext pods non-root
- [ ] complétion des requests / limits standardisés
- [ ] alerting crash pods / restart loop
- [ ] rollback déploiement simple
- [ ] contrôle policy image tags
- [ ] vérification dérive secrets
