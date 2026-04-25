package dev.paas.keycloak.theme;

import org.keycloak.models.ClientModel;
import org.keycloak.models.KeycloakSession;
import org.keycloak.sessions.AuthenticationSessionModel;
import org.keycloak.theme.Theme;
import org.keycloak.theme.ThemeSelectorProvider;

public class PaaSThemeSelectorProvider implements ThemeSelectorProvider {

    private final KeycloakSession session;

    public PaaSThemeSelectorProvider(KeycloakSession session) {
        this.session = session;
    }

    @Override
    public String getThemeName(Theme.Type type) {
        if (type != Theme.Type.LOGIN) {
            return null; // Let Keycloak fall back to its defaults for other types
        }

        if (session.getContext() == null) {
            return null;
        }

        AuthenticationSessionModel authSession = session.getContext().getAuthenticationSession();
        if (authSession == null) {
            return null;
        }

        ClientModel client = authSession.getClient();
        if (client == null) {
            return null;
        }

        String theme = client.getAttribute("paas.theme.login");
        if (theme != null && !theme.isBlank()) {
            return theme;
        }

        return null;
    }

    @Override
    public void close() {
        // Nothing to close
    }
}
