FROM maven:3.9.6-eclipse-temurin-17 AS builder

WORKDIR /app
COPY keycloak-provider/pom.xml .
COPY keycloak-provider/src ./src
RUN mvn clean package

FROM quay.io/keycloak/keycloak:26.1.4

COPY themes/ /opt/keycloak/themes/
COPY --from=builder /app/target/paas-theme-selector-1.0.0.jar /opt/keycloak/providers/

RUN /opt/keycloak/bin/kc.sh build
