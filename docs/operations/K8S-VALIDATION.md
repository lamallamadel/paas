# K8s Validation

## Apply
./infra/scripts/k8s/apply-project-pilot.sh

## Validate
./infra/scripts/k8s/check-project-pilot.sh

## Delete
./infra/scripts/k8s/delete-project-pilot.sh

## Ce que valide le check
- namespace présent
- ressources présentes
- ingress présent
- deployment rolled out
- service présent
- endpoints présents
- logs accessibles
