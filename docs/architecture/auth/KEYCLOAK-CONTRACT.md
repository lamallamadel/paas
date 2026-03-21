# Keycloak Contract — PaaS

## Realm

- name: `paas`

## Issuer

- dev/public issuer: `http://auth.paas.local/realms/paas`

## Client

- clientId: `paas-dashboard`
- protocol: OIDC
- type: confidential
- standard flow: enabled
- direct access grants: disabled
- service accounts: disabled
- default scopes:
  - `web-origins`
  - `roles`
  - `profile`
  - `email`

## Redirect

- `/api/auth/callback/keycloak`
- callback absolute URL (dev): `http://localhost:3000/api/auth/callback/keycloak`
- callback absolute URL (cluster/dev ingress): `http://dashboard.paas.local/api/auth/callback/keycloak`

## Web origins

- `http://localhost:3000`
- `http://dashboard.paas.local`

## Post logout redirects

- `http://localhost:3000/*`
- `http://dashboard.paas.local/*`

## Roles

- platform-admin
- operator
- auditor
- viewer

## Token expectation

The dashboard expects:

- realm_access.roles
- optional resource_access

## Notes

- This file is the **source of truth**
- No assumption that Keycloak is provisioned automatically


## Token mapping guarantees

The dashboard requires:

- `realm_access.roles` to be present in the ID token or access token.

This is ensured by:

- enabling the built-in `roles` client scope;
- keeping `fullScopeAllowed=true` on the client.

If roles are missing in tokens, verify:

- client scopes include `roles`
- no custom protocol mapper overrides role mapping
