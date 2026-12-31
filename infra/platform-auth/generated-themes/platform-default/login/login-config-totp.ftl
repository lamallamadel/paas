<#import "layout.ftl" as layout>
<#assign badCode = messagesPerField.existsError('totp')>
<@layout.page title="Protéger votre compte">
    <div>
      <h1>Protéger votre compte</h1>
      <p class="intro">Votre rôle demande un second facteur : un code changeant, affiché par votre téléphone.</p>
    </div>

    <#if badCode>
      <p id="otp-error" class="alert alert-error" role="alert">Code incorrect. Vérifiez que l’heure de votre téléphone est réglée automatiquement.</p>
    <#elseif message?has_content && message.type == 'error'>
      <p class="alert alert-error" role="alert">${kcSanitize(message.summary)?no_esc}</p>
    </#if>

    <ol>
      <li>Installez une application d’authentification, comme Google Authenticator, Microsoft Authenticator ou FreeOTP.</li>
      <li>
        Scannez ce code avec elle.
        <img class="qr" src="data:image/png;base64,${totp.totpSecretQrCode}" alt="QR code à scanner">
        <details>
          <summary>Je ne peux pas le scanner</summary>
          Saisissez cette clé dans l’application :
          <code id="kc-totp-secret-key" class="secret">${totp.totpSecretEncoded}</code>
        </details>
      </li>
      <li>Saisissez le code à 6 chiffres qu’elle affiche.</li>
    </ol>

    <form id="kc-totp-settings-form" action="${url.loginAction}" method="post">
      <input type="hidden" name="totpSecret" value="${totp.totpSecret}">
      <div>
        <label for="totp">Code</label>
        <input id="totp" name="totp" type="text" inputmode="numeric" autocomplete="one-time-code"<#if badCode> aria-invalid="true" aria-describedby="otp-error"</#if>>
      </div>
      <div>
        <label for="userLabel">Nom de l’appareil<#if totp.otpCredentials?size == 0> (facultatif)</#if></label>
        <input id="userLabel" name="userLabel" type="text" autocomplete="off">
      </div>
      <button id="saveTOTPBtn" class="button" type="submit">Activer et continuer</button>
    </form>
</@layout.page>
