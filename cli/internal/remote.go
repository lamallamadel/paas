package internal

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Remote runs the commands through the platform, with the account and the rights of the person.
type Remote struct {
	auth   AuthContext
	client *http.Client
}

var (
	pollEvery   = 2 * time.Second
	deployLimit = 30 * time.Minute
	validName   = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`)
)

// currentRemote returns nil in local mode. A cluster chosen on the command line wins over the session.
func currentRemote(flags Flags) *Remote {
	auth, err := LoadAuth()
	if err != nil || auth.APIURL == "" || auth.Token == "" || flags.Kubeconfig != "" {
		return nil
	}
	return &Remote{auth: auth, client: &http.Client{
		Timeout: 60 * time.Second,
		// A redirection leads to the login page, never to an answer.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}

// WithoutScripts tells which commands do not need the local scripts.
func WithoutScripts(positional []string, flags Flags) bool {
	if len(positional) == 0 {
		return false
	}
	topic, _, _ := strings.Cut(positional[0], ":")
	switch topic {
	case "login", "logout", "whoami", "auth", "help":
		return true
	case "context":
		return false
	}
	return currentRemote(flags) != nil
}

func freshAuth(auth AuthContext) (AuthContext, error) {
	expires, err := time.Parse(time.RFC3339, auth.ExpiresAt)
	if auth.RefreshToken == "" || err != nil || time.Until(expires) > 30*time.Second {
		return auth, nil
	}
	client := &http.Client{Timeout: 15 * time.Second}
	discovery, err := fetchOIDCDiscovery(client, auth.Issuer)
	if err != nil {
		return auth, fmt.Errorf("the login server does not answer: %w", err)
	}
	response, err := client.PostForm(discovery.TokenEndpoint, url.Values{
		"grant_type": {"refresh_token"}, "refresh_token": {auth.RefreshToken}, "client_id": {auth.ClientID}})
	if err != nil {
		return auth, fmt.Errorf("the login server does not answer: %w", err)
	}
	defer response.Body.Close()
	var token tokenResponse
	if err := json.NewDecoder(response.Body).Decode(&token); err != nil || token.AccessToken == "" {
		return auth, fmt.Errorf("your session has ended: run \"paas login %s\"", auth.APIURL)
	}
	auth.Token = token.AccessToken
	if token.RefreshToken != "" {
		auth.RefreshToken = token.RefreshToken
	}
	auth.ExpiresAt = time.Now().UTC().Add(time.Duration(token.ExpiresIn) * time.Second).Format(time.RFC3339)
	return auth, SaveAuth(auth)
}

// endSession also closes the session on the login server. Best effort: the local one is always removed.
func endSession(auth AuthContext) {
	if auth.RefreshToken == "" || auth.Issuer == "" {
		return
	}
	client := &http.Client{Timeout: 10 * time.Second}
	if discovery, err := fetchOIDCDiscovery(client, auth.Issuer); err == nil && discovery.EndSessionEndpoint != "" {
		if response, err := client.PostForm(discovery.EndSessionEndpoint, url.Values{
			"client_id": {auth.ClientID}, "refresh_token": {auth.RefreshToken}}); err == nil {
			response.Body.Close()
		}
	}
}

// authLoginPlatform asks the platform where to sign in: only its address is needed.
func authLoginPlatform(args []string) int {
	address := os.Getenv("PAAS_API_URL")
	if len(args) > 0 {
		address = args[0]
	}
	if address != "" && !strings.Contains(address, "://") {
		address = "https://" + address
	}
	address = strings.TrimRight(address, "/")
	if !validHTTPURL(address) {
		fmt.Fprintln(os.Stderr, "Usage: paas login <address of the dashboard>")
		return 1
	}
	if err := requireEncryption(address); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	client := &http.Client{Timeout: 15 * time.Second}
	response, err := client.Get(address + "/api/auth/cli")
	if err != nil {
		fmt.Fprintf(os.Stderr, "Cannot reach %s: %v\n", address, err)
		return 1
	}
	defer response.Body.Close()
	var settings struct{ Issuer, ClientID string }
	if json.NewDecoder(response.Body).Decode(&settings) != nil || settings.Issuer == "" {
		fmt.Fprintf(os.Stderr, "%s does not accept the CLI.\n", address)
		return 1
	}
	if err := requireEncryption(settings.Issuer); err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return authLoginOIDC([]string{"--api-url", address, "--issuer", settings.Issuer, "--client-id", settings.ClientID})
}

func requireEncryption(address string) error {
	parsed, err := url.Parse(address)
	if err != nil {
		return err
	}
	host := parsed.Hostname()
	if ip := net.ParseIP(host); parsed.Scheme == "https" || host == "localhost" || strings.HasSuffix(host, ".dev.local") || (ip != nil && ip.IsLoopback()) {
		return nil
	}
	return fmt.Errorf("%s must use https: the session would travel in clear text", address)
}

func (r *Remote) request(method, path string, body any) (*http.Response, error) {
	auth, err := freshAuth(r.auth)
	if err != nil {
		return nil, err
	}
	r.auth = auth
	var content io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		content = bytes.NewReader(data)
	}
	request, err := http.NewRequest(method, r.auth.APIURL+"/api/"+path, content)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", "Bearer "+r.auth.Token)
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := r.client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("the platform does not answer: %w", err)
	}
	if response.StatusCode < 300 {
		return response, nil
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(response.Body, 1<<16))
	if response.StatusCode == 401 || response.StatusCode < 400 {
		return nil, fmt.Errorf("the platform refuses this session: run \"paas login %s\"", r.auth.APIURL)
	}
	var refusal struct{ Error, Output string }
	if json.Unmarshal(data, &refusal) == nil && refusal.Error+refusal.Output != "" {
		if refusal.Error == "" {
			refusal.Error = refusal.Output
		}
		return nil, fmt.Errorf("%s", refusal.Error)
	}
	return nil, fmt.Errorf("the platform answered HTTP %d", response.StatusCode)
}

func (r *Remote) call(method, path string, body any) ([]byte, error) {
	response, err := r.request(method, path, body)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	return io.ReadAll(response.Body)
}

func fail(err error) int {
	fmt.Fprintf(os.Stderr, "Error: %v\n", err)
	return 1
}

func (r *Remote) show(path string, flags Flags, formatter func([]byte) string) int {
	data, err := r.call(http.MethodGet, path, nil)
	if err != nil {
		return fail(err)
	}
	if flags.JSON {
		fmt.Println(strings.TrimSpace(string(data)))
	} else {
		fmt.Print(formatter(data))
	}
	return 0
}

// change sends a request, then waits for the end of the operation that it starts.
func (r *Remote) change(method, path string, body any, flags Flags) int {
	data, err := r.call(method, path, body)
	if err != nil {
		return fail(err)
	}
	var operation struct {
		OperationID string `json:"operationId"`
		Status      string `json:"status"`
		Error       any    `json:"error"`
		Result      struct {
			Output string `json:"output"`
			Error  string `json:"error"`
		} `json:"result"`
	}
	if err := json.Unmarshal(data, &operation); err != nil {
		return fail(err)
	}
	if id := operation.OperationID; id != "" {
		fmt.Fprintf(os.Stderr, "Operation %s…\n", id)
		misses := 0
		for started := time.Now(); operation.Status != "succeeded" && operation.Status != "failed"; {
			if time.Since(started) > deployLimit {
				return fail(fmt.Errorf("still running: see \"paas operations\""))
			}
			time.Sleep(pollEvery)
			// A short cut of the network does not stop what the platform is doing.
			next, err := r.call(http.MethodGet, "operations/"+id, nil)
			if err != nil {
				if misses++; misses > 5 {
					return fail(fmt.Errorf("%w. The operation goes on: see \"paas operations\"", err))
				}
				continue
			}
			misses, data = 0, next
			if err := json.Unmarshal(data, &operation); err != nil {
				return fail(err)
			}
		}
	}
	if flags.JSON {
		fmt.Println(strings.TrimSpace(string(data)))
	}
	if operation.Status == "failed" {
		reason := operation.Result.Error
		if operation.Error != nil {
			reason = fmt.Sprint(operation.Error)
		}
		if reason == "" {
			reason = operation.Result.Output
		}
		return fail(fmt.Errorf("%s", reason))
	}
	if !flags.JSON {
		if operation.Result.Output != "" {
			fmt.Println(operation.Result.Output)
		}
		fmt.Println("Done.")
	}
	return 0
}

func (r *Remote) logs(app string, flags Flags) int {
	if !flags.Follow && !flags.Tail {
		return r.show("apps/"+app+"/logs", flags, FormatLogs)
	}
	client := *r.client
	client.Timeout = 0
	stream := Remote{auth: r.auth, client: &client}
	response, err := stream.request(http.MethodGet, "apps/"+app+"/logs?follow=true", nil)
	if err != nil {
		return fail(err)
	}
	defer response.Body.Close()
	scanner := bufio.NewScanner(response.Body)
	scanner.Buffer(nil, 1<<20)
	for scanner.Scan() {
		data, found := strings.CutPrefix(scanner.Text(), "data: ")
		if !found {
			continue
		}
		var event struct {
			Line    *string `json:"line"`
			Message string  `json:"message"`
		}
		if json.Unmarshal([]byte(data), &event) != nil {
			continue
		}
		if event.Line != nil {
			fmt.Println(*event.Line)
		} else if event.Message != "" {
			return fail(fmt.Errorf("%s", event.Message))
		}
	}
	if err := scanner.Err(); err != nil {
		return fail(err)
	}
	return 0
}

func extraFlag(flags Flags, name string) string {
	for i, value := range flags.Extra {
		if value == name && i+1 < len(flags.Extra) {
			return flags.Extra[i+1]
		}
		if found, ok := strings.CutPrefix(value, name+"="); ok {
			return found
		}
	}
	return ""
}

func (r *Remote) dispatch(topic, action string, args []string, flags Flags) int {
	switch topic {
	case "ps":
		return r.show("apps", flags, formatRemoteApps)
	case "operations":
		return r.show("operations?limit=20", flags, formatOperations)
	case "logs":
		topic, action = "apps", "logs"
	}
	if (topic == "apps" || topic == "projects") && (action == "" || action == "list") {
		if topic == "apps" {
			return r.show("apps", flags, formatRemoteApps)
		}
		return r.show("projects", flags, FormatProjects)
	}

	name := firstOrFlag(args, flags.App)
	formatters := map[string]func([]byte) string{
		"info": FormatAppInfo, "status": FormatStatus, "events": FormatEvents, "doctor": FormatDoctor, "diff": FormatDiff,
	}
	if topic == "projects" {
		name = firstOrFlag(args, ResolveProjectName(flags.Project, LoadContext()))
		formatters["info"] = FormatProjectInfo
	} else if topic != "apps" {
		return notRemote(topic, action)
	}
	formatter := formatters[action]
	known := formatter != nil || action == "deploy" || action == "destroy" ||
		(topic == "apps" && (action == "logs" || action == "restart" || action == "releases" || action == "rollback"))
	if !known {
		return notRemote(topic, action)
	}
	if !validName.MatchString(name) {
		fmt.Fprintf(os.Stderr, "Usage: paas %s:%s <name>\n", topic, action)
		return 1
	}
	path := topic + "/" + name

	switch action {
	case "info":
		return r.show(path, flags, formatter)
	case "logs":
		return r.logs(name, flags)
	case "releases":
		return r.show(path+"/revisions", flags, formatReleases)
	case "deploy", "restart":
		return r.change(http.MethodPost, path+"/"+action, map[string]any{}, flags)
	case "rollback":
		version := ""
		if len(args) > 1 {
			version = args[1]
		}
		revision, err := strconv.Atoi(strings.TrimPrefix(version, "v"))
		if err != nil || revision < 1 {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:rollback <name> <version>, from \"paas apps:releases <name>\"")
			return 1
		}
		return r.change(http.MethodPost, path+"/rollback", map[string]any{"revision": revision}, flags)
	case "destroy":
		if extraFlag(flags, "--confirm") != name {
			fmt.Fprintf(os.Stderr, "This deletes %s. To go on: paas %s:destroy %s --confirm %s\n", name, topic, name, name)
			fmt.Fprintln(os.Stderr, "Its data is kept, unless you add --purge.")
			return 1
		}
		return r.change(http.MethodDelete, path, map[string]any{"confirmName": name, "purge": flags.Purge}, flags)
	}
	return r.show(path+"/"+action, flags, formatter)
}

func notRemote(topic, action string) int {
	command := topic
	if action != "" {
		command += ":" + action
	}
	fmt.Fprintf(os.Stderr, "\"%s\" is not available through the platform yet. Use the dashboard, or \"paas auth local\" with an access to the cluster.\n", command)
	return 1
}

func formatRemoteApps(data []byte) string {
	var apps []struct {
		Name, Namespace, Status, Image string
		Replicas                       int
		Live                           struct{ Deployments []struct{ ReadyReplicas int } }
	}
	if err := json.Unmarshal(data, &apps); err != nil {
		return string(data)
	}
	if len(apps) == 0 {
		return "No app in your projects.\n"
	}
	var rows [][]string
	for _, app := range apps {
		ready := 0
		for _, deployment := range app.Live.Deployments {
			ready += deployment.ReadyReplicas
		}
		rows = append(rows, []string{app.Name, app.Namespace, fmt.Sprintf("%d/%d", ready, app.Replicas), app.Status, shortImage(app.Image)})
	}
	return FormatTable([]string{"NAME", "NAMESPACE", "READY", "STATUS", "IMAGE"}, rows)
}

func formatOperations(data []byte) string {
	var payload struct {
		Operations []struct {
			OperationID, Type, Status, ActorName, CreatedAt string
			Target                                          struct{ Name string }
		}
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}
	var rows [][]string
	for _, o := range payload.Operations {
		rows = append(rows, []string{o.CreatedAt, o.Type, o.Target.Name, o.Status, o.ActorName, o.OperationID})
	}
	return FormatTable([]string{"DATE", "TYPE", "TARGET", "STATUS", "BY", "ID"}, rows)
}

func formatReleases(data []byte) string {
	var payload struct {
		Revisions []struct {
			Revision                int
			Image, Actor, CreatedAt string
		}
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}
	if len(payload.Revisions) == 0 {
		return "No release yet.\n"
	}
	var rows [][]string
	for _, v := range payload.Revisions {
		rows = append(rows, []string{fmt.Sprintf("v%d", v.Revision), v.CreatedAt, shortImage(v.Image), v.Actor})
	}
	return FormatTable([]string{"VERSION", "DATE", "IMAGE", "BY"}, rows)
}
