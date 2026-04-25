package internal

import (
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
	APIURL    string `json:"apiUrl"`
	Token     string `json:"token"`
	CreatedAt string `json:"createdAt"`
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

	parsed, err := url.Parse(apiURL)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		fmt.Fprintf(os.Stderr, "Invalid API URL: %s\n", apiURL)
		return 1
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		fmt.Fprintf(os.Stderr, "Invalid API URL scheme: %s\n", parsed.Scheme)
		return 1
	}

	auth := AuthContext{
		APIURL:    apiURL,
		Token:     token,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}

	if err := SaveAuth(auth); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to save auth context: %v\n", err)
		return 1
	}

	fmt.Println("Logged in.")
	fmt.Printf("api:   %s\n", auth.APIURL)
	fmt.Printf("token: %s\n", maskToken(auth.Token))
	return 0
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

	fmt.Println("mode:        api-token")
	fmt.Println("status:      logged in")
	fmt.Printf("api:         %s\n", auth.APIURL)
	fmt.Printf("token:       %s\n", maskToken(auth.Token))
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
		fmt.Fprintln(os.Stderr, "Use: paas auth login --api-url <url> --token <token>")
		return 1
	}

	endpoint := strings.TrimRight(auth.APIURL, "/") + "/api/me"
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
