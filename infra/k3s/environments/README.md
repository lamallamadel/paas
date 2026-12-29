# Environnements

`infra/k3s/projects/` décrit la plateforme avec les valeurs de dev. Chaque dossier
d’ici en est une surcouche Kustomize, qui remplace seulement ce qui dépend de
l’environnement : adresses, version des images, IP de l’API Kubernetes.

- Les valeurs viennent de `infra/environments/<env>.yaml`. `infra/scripts/ci/test_environments.py` vérifie qu’elles concordent.
- `staging/platform-certificates` n’existe pas en dev : émetteurs Let’s Encrypt et redirection vers HTTPS.
- Hors dev, un projet sans surcouche ne peut pas être déployé.
- Les scripts exigent `PAAS_ENV` et vérifient que le cluster porte le même nom, dans le ConfigMap `kube-system/paas-environment`.

```bash
export KUBECONFIG=<chemin> PAAS_ENV=staging
bash infra/scripts/deploy/apply-project.sh platform-shared
```
