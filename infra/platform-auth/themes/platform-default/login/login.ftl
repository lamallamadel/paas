<#import "layout.ftl" as layout>
<#assign badCredentials = messagesPerField.existsError('username', 'password')>
<#assign hasProviders = realm.password && social.providers?? && social.providers?size gt 0>
<@layout.page title="Connexion">
    <div>
      <h1>Connexion</h1>
      <p class="intro">Accédez à vos projets et à vos applications.</p>
    </div>

    <#if badCredentials>
      <p id="login-error" class="alert alert-error" role="alert">Identifiant ou mot de passe incorrect. Après plusieurs échecs, le compte est bloqué quelques minutes.</p>
    <#elseif message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
      <p class="alert<#if message.type == 'error'> alert-error</#if>" role="alert">${kcSanitize(message.summary)?no_esc}</p>
    </#if>

    <#if social.providers?? && social.providers?size gt 0>
      <div class="providers">
        <#list social.providers as p>
          <a id="social-${p.alias}" class="button button-alt" href="${p.loginUrl}">Continuer avec ${p.displayName!p.alias}</a>
        </#list>
      </div>
    </#if>
    <#if hasProviders>
      <div class="separator">ou avec un mot de passe</div>
    </#if>

    <#if realm.password>
      <form id="kc-form-login" action="${url.loginAction}" method="post">
        <#if !usernameHidden??>
          <div>
            <label for="username"><#if !realm.loginWithEmailAllowed>Identifiant<#elseif !realm.registrationEmailAsUsername>Identifiant ou e-mail<#else>E-mail</#if></label>
            <input id="username" name="username" type="text" value="${(login.username!'')}" autocomplete="username" autocapitalize="none" spellcheck="false" autofocus<#if badCredentials> aria-invalid="true" aria-describedby="login-error"</#if>>
          </div>
        </#if>
        <div>
          <label for="password">Mot de passe</label>
          <input id="password" name="password" type="password" autocomplete="current-password"<#if badCredentials> aria-invalid="true" aria-describedby="login-error"</#if>>
        </div>
        <button id="kc-login" class="button" type="submit">Se connecter</button>
      </form>
    </#if>
</@layout.page>
