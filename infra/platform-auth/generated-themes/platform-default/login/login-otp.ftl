<#import "layout.ftl" as layout>
<#assign badCode = messagesPerField.existsError('totp')>
<@layout.page title="Code de vérification">
    <div>
      <h1>Code de vérification</h1>
      <p class="intro">Saisissez le code à 6 chiffres affiché par votre application d’authentification.</p>
    </div>

    <#if badCode>
      <p id="otp-error" class="alert alert-error" role="alert">Code incorrect ou déjà utilisé. Attendez le code suivant, puis réessayez.</p>
    <#elseif message?has_content && message.type == 'error'>
      <p class="alert alert-error" role="alert">${kcSanitize(message.summary)?no_esc}</p>
    </#if>

    <form id="kc-otp-login-form" action="${url.loginAction}" method="post">
      <#if otpLogin.userOtpCredentials?size gt 1>
        <fieldset class="choices">
          <legend>Appareil</legend>
          <#list otpLogin.userOtpCredentials as credential>
            <label><input type="radio" name="selectedCredentialId" value="${credential.id}"<#if credential.id == otpLogin.selectedCredentialId> checked</#if>>${credential.userLabel!'Sans nom'}</label>
          </#list>
        </fieldset>
      </#if>
      <div>
        <label for="otp">Code</label>
        <input id="otp" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" autofocus<#if badCode> aria-invalid="true" aria-describedby="otp-error"</#if>>
      </div>
      <button id="kc-login" class="button" type="submit">Continuer</button>
    </form>
</@layout.page>
