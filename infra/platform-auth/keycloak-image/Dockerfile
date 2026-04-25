FROM quay.io/keycloak/keycloak:26.1.4

COPY themes/ /opt/keycloak/themes/
COPY generated-themes/ /opt/keycloak/themes/
RUN /opt/keycloak/bin/kc.sh build
