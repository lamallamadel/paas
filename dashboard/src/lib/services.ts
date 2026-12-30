export const SERVICES: Record<string, { label: string; description: string }> = {
  postgres: { label: "PostgreSQL", description: "Base de données relationnelle" },
  redis: { label: "Redis", description: "Cache et sessions" },
  s3: { label: "Stockage objet", description: "Fichiers, compatible S3, hébergés par OVHcloud" },
  nats: { label: "NATS", description: "Messagerie entre applications" },
  keycloak: { label: "Keycloak", description: "Connexion et gestion des comptes" },
};

export function serviceLabel(service: string): string {
  return SERVICES[service]?.label ?? service;
}
