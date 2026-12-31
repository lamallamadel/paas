package internal

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type AuthContext struct {
	APIURL       string `json:"apiUrl"`
	Token        string `json:"token"`
	RefreshToken string `json:"refreshToken,omitempty"`
	Issuer       string `json:"issuer,omitempty"`
	ClientID     string `json:"clientId,omitempty"`
	Mode         string `json:"mode,omitempty"`
	ExpiresAt    string `json:"expiresAt,omitempty"`
	CreatedAt    string `json:"createdAt"`
}

func authFile() string {
	return filepath.Join(paasHome(), "auth.json")
}

func LoadAuth() (AuthContext, error) {
	var auth AuthContext

	data, err := os.ReadFile(authFile())
	if err != nil {
		if os.IsNotExist(err) {
			return auth, nil
		}
		return auth, err
	}

	if err := json.Unmarshal(data, &auth); err != nil {
		return AuthContext{}, fmt.Errorf("parse auth file: %w", err)
	}

	return auth, nil
}

func SaveAuth(auth AuthContext) error {
	if err := os.MkdirAll(paasHome(), 0o700); err != nil {
		return err
	}

	data, err := json.MarshalIndent(auth, "", "  ")
	if err != nil {
		return err
	}

	return os.WriteFile(authFile(), append(data, '\n'), 0o600)
}

func DeleteAuth() error {
	err := os.Remove(authFile())
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func dispatchAuth(action string, args []string, flags Flags) int {
	if action == "" && len(args) > 0 {
		action = args[0]
		args = args[1:]
	}

	switch action {
	case "", "status":
		return authStatus()
	case "login":
		return authLogin(append(args, flags.Extra...))
	case "local":
		return authLocal()
	case "logout":
		return authLogout()
	case "token":
		return authToken()
	case "whoami":
		return authWhoami()
	default:
		fmt.Fprintf(os.Stderr, "Unknown auth command: %s\n", action)
		ShowHelp("auth")
		return 1
	}
}

func authLogin(args []string) int {
	mode := "api-token"
	for _, arg := range args {
		if arg == "--oidc" {
			mode = "oidc"
			break
		}
	}

	if mode == "oidc" {
		return authLoginOIDC(args)
	}

	return authLoginAPIToken(args)
}

func authLoginAPIToken(args []string) int {
	apiURL := os.Getenv("PAAS_API_URL")
	token := os.Getenv("PAAS_TOKEN")

	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--api-url" && i+1 < len(args):
			apiURL = args[i+1]
			i++
		case strings.HasPrefix(args[i], "--api-url="):
			apiURL = strings.TrimPrefix(args[i], "--api-url=")
		case args[i] == "--token" && i+1 < len(args):
			token = args[i+1]
			i++
		case strings.HasPrefix(args[i], "--token="):
			token = strings.TrimPrefix(args[i], "--token=")
		default:
			fmt.Fprintf(os.Stderr, "Unknown auth login flag: %s\n", args[i])
			fmt.Fprintln(os.Stderr, "Usage: paas auth login --api-url <url> --token <token>")
			return 1
		}
	}

	apiURL = strings.TrimRight(strings.TrimSpace(apiURL), "/")
	token = strings.TrimSpace(token)

	if apiURL == "" {
		fmt.Fprintln(os.Stderr, "Missing API URL. Use --api-url <url> or PAAS_API_URL.")
		return 1
	}
	if token == "" {
		fmt.Fprintln(os.Stderr, "Missing token. Use --token <token> or PAAS_TOKEN.")
		return 1
	}

	if !validHTTPURL(apiURL) {
		fmt.Fprintf(os.Stderr, "Invalid API URL: %s\n", apiURL)
		return 1
	}

	auth := AuthContext{
		APIURL:    apiURL,
		Token:     token,
		Mode:      "api-token",
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}

	if err := SaveAuth(auth); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to save auth context: %v\n", err)
		return 1
	}

	fmt.Println("Logged in.")
	fmt.Printf("mode:  %s\n", auth.Mode)
	fmt.Printf("api:   %s\n", auth.APIURL)
	fmt.Printf("token: %s\n", maskToken(auth.Token))
	return 0
}

type oidcDiscovery struct {
	DeviceAuthorizationEndpoint string `json:"device_authorization_endpoint"`
	TokenEndpoint               string `json:"token_endpoint"`
	EndSessionEndpoint          string `json:"end_session_endpoint"`
}

type deviceAuthorizationResponse struct {
	DeviceCode              string `json:"device_code"`
	UserCode                string `json:"user_code"`
	VerificationURI         string `json:"verification_uri"`
	VerificationURIComplete string `json:"verification_uri_complete"`
	ExpiresIn               int    `json:"expires_in"`
	Interval                int    `json:"interval"`
}

type tokenResponse struct {
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	ExpiresIn        int    `json:"expires_in"`
	TokenType        string `json:"token_type"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

func authLoginOIDC(args []string) int {
	apiURL := os.Getenv("PAAS_API_URL")
	issuer := os.Getenv("PAAS_OIDC_ISSUER")
	clientID := os.Getenv("PAAS_OIDC_CLIENT_ID")
	if clientID == "" {
		clientID = "paas-cli"
	}

	for i := 0; i < len(args); i++ {
		switch {
		case args[i] == "--oidc":
			// mode marker only
		case args[i] == "--api-url" && i+1 < len(args):
			apiURL = args[i+1]
			i++
		case strings.HasPrefix(args[i], "--api-url="):
			apiURL = strings.TrimPrefix(args[i], "--api-url=")
		case args[i] == "--issuer" && i+1 < len(args):
			issuer = args[i+1]
			i++
		case strings.HasPrefix(args[i], "--issuer="):
			issuer = strings.TrimPrefix(args[i], "--issuer=")
		case args[i] == "--client-id" && i+1 < len(args):
			clientID = args[i+1]
			i++
		case strings.HasPrefix(args[i], "--client-id="):
			clientID = strings.TrimPrefix(args[i], "--client-id=")
		default:
			fmt.Fprintf(os.Stderr, "Unknown OIDC login flag: %s\n", args[i])
			fmt.Fprintln(os.Stderr, "Usage: paas auth login --oidc --issuer <url> --client-id paas-cli --api-url <url>")
			return 1
		}
	}

	apiURL = strings.TrimRight(strings.TrimSpace(apiURL), "/")
	issuer = strings.TrimRight(strings.TrimSpace(issuer), "/")
	clientID = strings.TrimSpace(clientID)

	if apiURL == "" {
		fmt.Fprintln(os.Stderr, "Missing API URL. Use --api-url <url> or PAAS_API_URL.")
		return 1
	}
	if issuer == "" {
		fmt.Fprintln(os.Stderr, "Missing OIDC issuer. Use --issuer <url> or PAAS_OIDC_ISSUER.")
		return 1
	}
	if clientID == "" {
		fmt.Fprintln(os.Stderr, "Missing OIDC client id. Use --client-id <id> or PAAS_OIDC_CLIENT_ID.")
		return 1
	}
	if !validHTTPURL(apiURL) || !validHTTPURL(issuer) {
		fmt.Fprintln(os.Stderr, "Invalid API URL or issuer.")
		return 1
	}

	client := &http.Client{Timeout: 15 * time.Second}
	discovery, err := fetchOIDCDiscovery(client, issuer)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to discover OIDC issuer: %v\n", err)
		return 1
	}
	if discovery.DeviceAuthorizationEndpoint == "" || discovery.TokenEndpoint == "" {
		fmt.Fprintln(os.Stderr, "OIDC issuer does not advertise device authorization endpoint.")
		return 1
	}

	// PKCE: only the program that started the login can finish it. Keycloak requires it.
	random := make([]byte, 32)
	if _, err := rand.Read(random); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	verifier := base64.RawURLEncoding.EncodeToString(random)

	device, err := requestDeviceAuthorization(client, discovery.DeviceAuthorizationEndpoint, clientID, verifier)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to start device authorization: %v\n", err)
		return 1
	}

	fmt.Println("Open this URL to authorize the CLI:")
	if device.VerificationURIComplete != "" {
		fmt.Printf("  %s\n", device.VerificationURIComplete)
	} else {
		fmt.Printf("  %s\n", device.VerificationURI)
		fmt.Printf("Code: %s\n", device.UserCode)
	}
	fmt.Println("Waiting for authorization...")

	token, err := pollDeviceToken(client, discovery.TokenEndpoint, clientID, verifier, device)
	if err != nil {
		fmt.Fprintf(os.Stderr, "OIDC login failed: %v\n", err)
		return 1
	}

	expiresAt := time.Now().UTC().Add(time.Duration(token.ExpiresIn) * time.Second)
	auth := AuthContext{
		APIURL:       apiURL,
		Token:        token.AccessToken,
		RefreshToken: token.RefreshToken,
		Issuer:       issuer,
		ClientID:     clientID,
		Mode:         "oidc",
		ExpiresAt:    expiresAt.Format(time.RFC3339),
		CreatedAt:    time.Now().UTC().Format(time.RFC3339),
	}

	if err := SaveAuth(auth); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to save auth context: %v\n", err)
		return 1
	}

	fmt.Println("Logged in.")
	fmt.Printf("mode:    %s\n", auth.Mode)
	fmt.Printf("api:     %s\n", auth.APIURL)
	fmt.Printf("issuer:  %s\n", auth.Issuer)
	fmt.Printf("client:  %s\n", auth.ClientID)
	fmt.Printf("expires: %s\n", auth.ExpiresAt)
	return 0
}

func fetchOIDCDiscovery(client *http.Client, issuer string) (oidcDiscovery, error) {
	var discovery oidcDiscovery
	req, err := http.NewRequest(http.MethodGet, issuer+"/.well-known/openid-configuration", nil)
	if err != nil {
		return discovery, err
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return discovery, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return discovery, fmt.Errorf("discovery returned HTTP %d", resp.StatusCode)
	}
	if err := json.NewDecoder(resp.Body).Decode(&discovery); err != nil {
		return discovery, err
	}
	return discovery, nil
}

func requestDeviceAuthorization(client *http.Client, endpoint, clientID, verifier string) (deviceAuthorizationResponse, error) {
	var device deviceAuthorizationResponse
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("scope", "openid profile email")
	challenge := sha256.Sum256([]byte(verifier))
	form.Set("code_challenge", base64.RawURLEncoding.EncodeToString(challenge[:]))
	form.Set("code_challenge_method", "S256")

	req, err := http.NewRequest(http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return device, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return device, err
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return device, fmt.Errorf("device authorization returned HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	if err := json.Unmarshal(body, &device); err != nil {
		return device, err
	}
	if device.DeviceCode == "" {
		return device, fmt.Errorf("device authorization response missing device_code")
	}
	return device, nil
}

func pollDeviceToken(client *http.Client, endpoint, clientID, verifier string, device deviceAuthorizationResponse) (tokenResponse, error) {
	interval := device.Interval
	if interval <= 0 {
		interval = 5
	}
	deadline := time.Now().Add(time.Duration(device.ExpiresIn) * time.Second)
	if device.ExpiresIn <= 0 {
		deadline = time.Now().Add(10 * time.Minute)
	}

	for {
		if time.Now().After(deadline) {
			return tokenResponse{}, fmt.Errorf("device authorization expired")
		}

		time.Sleep(time.Duration(interval) * time.Second)

		form := url.Values{}
		form.Set("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
		form.Set("device_code", device.DeviceCode)
		form.Set("code_verifier", verifier)
		form.Set("client_id", clientID)

		req, err := http.NewRequest(http.MethodPost, endpoint, strings.NewReader(form.Encode()))
		if err != nil {
			return tokenResponse{}, err
		}
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("Accept", "application/json")

		resp, err := client.Do(req)
		if err != nil {
			return tokenResponse{}, err
		}

		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()

		var token tokenResponse
		if err := json.Unmarshal(body, &token); err != nil {
			return tokenResponse{}, err
		}

		if resp.StatusCode >= 200 && resp.StatusCode < 300 && token.AccessToken != "" {
			return token, nil
		}

		switch token.Error {
		case "authorization_pending":
			continue
		case "slow_down":
			interval += 5
			continue
		case "":
			return tokenResponse{}, fmt.Errorf("token endpoint returned HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
		default:
			if token.ErrorDescription != "" {
				return tokenResponse{}, fmt.Errorf("%s: %s", token.Error, token.ErrorDescription)
			}
			return tokenResponse{}, fmt.Errorf("%s", token.Error)
		}
	}
}

func validHTTPURL(value string) bool {
	parsed, err := url.Parse(value)
	return err == nil && parsed.Scheme != "" && parsed.Host != "" && (parsed.Scheme == "http" || parsed.Scheme == "https")
}

func authStatus() int {
	auth, err := LoadAuth()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to read auth context: %v\n", err)
		return 1
	}

	fmt.Println("=== paas auth")
	if auth.APIURL == "" || auth.Token == "" {
		fmt.Println("mode:        local")
		fmt.Println("status:      using local scripts, contracts, and kubeconfig")
		fmt.Println("api:         (not configured)")
		fmt.Printf("auth file:   %s\n", authFile())
		return 0
	}

	mode := auth.Mode
	if mode == "" {
		mode = "api-token"
	}
	fmt.Printf("mode:        %s\n", mode)
	fmt.Println("status:      logged in")
	fmt.Printf("api:         %s\n", auth.APIURL)
	if auth.Issuer != "" {
		fmt.Printf("issuer:      %s\n", auth.Issuer)
	}
	if auth.ClientID != "" {
		fmt.Printf("client:      %s\n", auth.ClientID)
	}
	fmt.Printf("token:       %s\n", maskToken(auth.Token))
	if auth.ExpiresAt != "" {
		fmt.Printf("expires at:  %s\n", auth.ExpiresAt)
	}
	if auth.CreatedAt != "" {
		fmt.Printf("created at:  %s\n", auth.CreatedAt)
	}
	fmt.Printf("auth file:   %s\n", authFile())
	return 0
}

func authLocal() int {
	if err := DeleteAuth(); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to switch to local auth mode: %v\n", err)
		return 1
	}

	fmt.Println("Switched to local operator mode.")
	fmt.Println("The CLI will use local paas scripts, contracts, and kubeconfig context.")
	return 0
}

func authLogout() int {
	if auth, err := LoadAuth(); err == nil {
		endSession(auth)
	}
	if err := DeleteAuth(); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to remove auth context: %v\n", err)
		return 1
	}

	fmt.Println("Logged out.")
	return 0
}

func authToken() int {
	auth, err := LoadAuth()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to read auth context: %v\n", err)
		return 1
	}
	if auth.Token == "" {
		fmt.Fprintln(os.Stderr, "Not logged in.")
		return 1
	}

	fmt.Println(auth.Token)
	return 0
}

func authWhoami() int {
	auth, err := LoadAuth()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to read auth context: %v\n", err)
		return 1
	}
	if auth.APIURL == "" || auth.Token == "" {
		fmt.Fprintln(os.Stderr, "Not logged in to an API token context.")
		fmt.Fprintln(os.Stderr, "Use: paas login <address of the dashboard>")
		return 1
	}

	endpoint := strings.TrimRight(auth.APIURL, "/") + "/api/me"
	if auth, err = freshAuth(auth); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	request, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Invalid API endpoint: %v\n", err)
		return 1
	}
	request.Header.Set("Authorization", "Bearer "+auth.Token)
	request.Header.Set("Accept", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	response, err := client.Do(request)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to connect to API: %v\n", err)
		return 1
	}
	defer response.Body.Close()

	body, err := io.ReadAll(response.Body)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to read API response: %v\n", err)
		return 1
	}

	if response.StatusCode < 200 || response.StatusCode >= 300 {
		fmt.Fprintf(os.Stderr, "API returned HTTP %d\n%s\n", response.StatusCode, strings.TrimSpace(string(body)))
		return 1
	}

	var payload map[string]interface{}
	if err := json.Unmarshal(body, &payload); err != nil {
		fmt.Println(strings.TrimSpace(string(body)))
		return 0
	}

	fmt.Println("=== paas identity")
	fmt.Printf("api:           %s\n", auth.APIURL)
	fmt.Printf("mode:          %v\n", payload["mode"])
	fmt.Printf("authenticated: %v\n", payload["authenticated"])

	if user, ok := payload["user"].(map[string]interface{}); ok {
		if name, ok := user["name"].(string); ok && name != "" {
			fmt.Printf("user:          %s\n", name)
		}
		if email, ok := user["email"].(string); ok && email != "" {
			fmt.Printf("email:         %s\n", email)
		}
		if sub, ok := user["sub"].(string); ok && sub != "" {
			fmt.Printf("sub:           %s\n", sub)
		}
	}

	if roles, ok := payload["roles"].([]interface{}); ok {
		fmt.Printf("roles:         %s\n", joinInterfaceStrings(roles))
	}
	if permissions, ok := payload["permissions"].([]interface{}); ok {
		fmt.Printf("permissions:   %s\n", joinInterfaceStrings(permissions))
	}

	return 0
}

func joinInterfaceStrings(values []interface{}) string {
	items := make([]string, 0, len(values))
	for _, value := range values {
		if text, ok := value.(string); ok {
			items = append(items, text)
		}
	}
	if len(items) == 0 {
		return "-"
	}
	return strings.Join(items, ", ")
}

func maskToken(token string) string {
	if token == "" {
		return "(empty)"
	}
	if len(token) <= 10 {
		return strings.Repeat("*", len(token))
	}
	return token[:6] + "…" + token[len(token)-4:]
}
