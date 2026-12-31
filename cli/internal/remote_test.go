package internal

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// platform imitates the dashboard and its Keycloak.
type platform struct {
	*httptest.Server
	calls     []string
	bodies    []string
	refresh   int
	refused   bool
	failing   bool
	challenge string
}

func startPlatform(t *testing.T) *platform {
	t.Helper()
	t.Setenv("PAAS_HOME", t.TempDir())
	p := &platform{}
	mux := http.NewServeMux()
	mux.HandleFunc("/realm/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"token_endpoint":"%s/token","device_authorization_endpoint":"%s/device","end_session_endpoint":"%s/logout"}`, p.URL, p.URL, p.URL)
	})
	mux.HandleFunc("/device", func(w http.ResponseWriter, r *http.Request) {
		p.challenge = r.FormValue("code_challenge")
		if r.FormValue("code_challenge_method") != "S256" || p.challenge == "" {
			w.WriteHeader(400)
			io.WriteString(w, `{"error":"invalid_request","error_description":"Missing parameter: code_challenge_method"}`)
			return
		}
		fmt.Fprintf(w, `{"device_code":"d","user_code":"ABCD","verification_uri":"%s/ok","expires_in":60,"interval":1}`, p.URL)
	})
	mux.HandleFunc("/logout", func(w http.ResponseWriter, r *http.Request) { p.calls = append(p.calls, "logout") })
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		p.refresh++
		if r.FormValue("grant_type") != "refresh_token" {
			sum := sha256.Sum256([]byte(r.FormValue("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(sum[:]) != p.challenge {
				w.WriteHeader(400)
				io.WriteString(w, `{"error":"invalid_grant"}`)
				return
			}
		}
		if p.refused {
			w.WriteHeader(400)
			io.WriteString(w, `{"error":"invalid_grant"}`)
			return
		}
		io.WriteString(w, `{"access_token":"fresh","refresh_token":"next","expires_in":300}`)
	})
	mux.HandleFunc("/api/auth/cli", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"issuer":"%s/realm","clientId":"paas-cli"}`, p.URL)
	})
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer fresh" {
			w.WriteHeader(401)
			io.WriteString(w, `{"error":"Unauthorized"}`)
			return
		}
		body, _ := io.ReadAll(r.Body)
		p.calls = append(p.calls, r.Method+" "+r.URL.RequestURI())
		p.bodies = append(p.bodies, string(body))
		switch {
		case r.URL.Path == "/api/apps":
			io.WriteString(w, `{"items":[{"name":"web","namespace":"project-acme","replicas":2,"status":"ready","image":"acme/web:1","live":{"deployments":[{"readyReplicas":2,"replicas":2}]}}]}`)
		case strings.HasSuffix(r.URL.Path, "/deploy"), strings.HasSuffix(r.URL.Path, "/restart"), strings.HasSuffix(r.URL.Path, "/rollback"), r.Method == "DELETE":
			w.WriteHeader(202)
			io.WriteString(w, `{"success":true,"operationId":"op_1","status":"queued"}`)
		case r.URL.Path == "/api/operations/op_1":
			if p.failing {
				io.WriteString(w, `{"operationId":"op_1","status":"failed","error":"image not found"}`)
				return
			}
			io.WriteString(w, `{"operationId":"op_1","status":"succeeded","result":{"success":true,"output":"rolled out"}}`)
		case strings.HasSuffix(r.URL.Path, "/logs") && r.URL.Query().Get("follow") == "true":
			io.WriteString(w, "event: open\ndata: {\"name\":\"web\"}\n\nevent: line\ndata: {\"line\":\"one\"}\n\nevent: line\ndata: {\"line\":\"two\"}\n\nevent: done\ndata: {\"code\":0}\n\n")
		case strings.HasSuffix(r.URL.Path, "/logs"):
			io.WriteString(w, `{"lines":["hello"]}`)
		default:
			w.WriteHeader(404)
			io.WriteString(w, `{"error":"app not found"}`)
		}
	})
	p.Server = httptest.NewServer(mux)
	t.Cleanup(p.Close)
	return p
}

func (p *platform) signIn(t *testing.T, token string, expires time.Time) {
	t.Helper()
	if err := SaveAuth(AuthContext{APIURL: p.URL, Issuer: p.URL + "/realm", ClientID: "paas-cli", Mode: "oidc",
		Token: token, RefreshToken: "first", ExpiresAt: expires.Format(time.RFC3339)}); err != nil {
		t.Fatal(err)
	}
}

func cli(t *testing.T, args ...string) (int, string, string) {
	t.Helper()
	outR, outW, _ := os.Pipe()
	errR, errW, _ := os.Pipe()
	oldOut, oldErr, oldPoll := os.Stdout, os.Stderr, pollEvery
	os.Stdout, os.Stderr, pollEvery = outW, errW, time.Millisecond
	positional, flags := ParseFlags(args)
	code := Dispatch(positional, flags)
	os.Stdout, os.Stderr, pollEvery = oldOut, oldErr, oldPoll
	outW.Close()
	errW.Close()
	out, _ := io.ReadAll(outR)
	errs, _ := io.ReadAll(errR)
	return code, string(out), string(errs)
}

func TestLoginOnlyNeedsTheAddress(t *testing.T) {
	p := startPlatform(t)
	code, out, errs := cli(t, "login", p.URL)
	if code != 0 || !strings.Contains(out, "ABCD") {
		t.Fatalf("%d %s %s", code, out, errs)
	}
	auth, _ := LoadAuth()
	if auth.Token != "fresh" || auth.Mode != "oidc" || auth.APIURL != p.URL {
		t.Fatalf("%+v", auth)
	}
	info, _ := os.Stat(authFile())
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("the session is readable by others: %v", info.Mode())
	}
}

func TestLoginRefusesAnAddressWithoutEncryption(t *testing.T) {
	startPlatform(t)
	if code, _, errs := cli(t, "login", "http://paas.example.com"); code == 0 || !strings.Contains(errs, "https") {
		t.Fatalf("%d %s", code, errs)
	}
}

func TestCommandsUseThePlatform(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	code, out, errs := cli(t, "ps")
	if code != 0 || !strings.Contains(out, "2/2") || !strings.Contains(out, "web") {
		t.Fatalf("%d %s %s", code, out, errs)
	}
	if code, out, _ = cli(t, "logs", "web"); code != 0 || out != "hello\n" {
		t.Fatalf("%d %q", code, out)
	}
	if code, out, _ = cli(t, "logs", "web", "--follow"); code != 0 || out != "one\ntwo\n" {
		t.Fatalf("%d %q", code, out)
	}
}

func TestADeploymentWaitsForItsResult(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	if code, out, errs := cli(t, "deploy", "web"); code != 0 || !strings.Contains(out, "rolled out") {
		t.Fatalf("%d %s %s", code, out, errs)
	}
	p.failing = true
	if code, _, errs := cli(t, "deploy", "web"); code != 1 || !strings.Contains(errs, "image not found") {
		t.Fatalf("%d %s", code, errs)
	}
}

func TestAnExpiredSessionIsRenewedOnce(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "old", time.Now().Add(-time.Minute))
	cli(t, "ps")
	cli(t, "ps")
	auth, _ := LoadAuth()
	if p.refresh != 1 || auth.Token != "fresh" || auth.RefreshToken != "next" {
		t.Fatalf("%d %+v", p.refresh, auth)
	}
	p.refused = true
	p.signIn(t, "old", time.Now().Add(-time.Minute))
	if code, _, errs := cli(t, "ps"); code != 1 || !strings.Contains(errs, "paas login") {
		t.Fatalf("%d %s", code, errs)
	}
}

func TestDestroyNeedsTheName(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	if code, _, errs := cli(t, "destroy", "web"); code != 1 || !strings.Contains(errs, "--confirm web") || len(p.calls) != 0 {
		t.Fatalf("%d %s %v", code, errs, p.calls)
	}
	if code, _, errs := cli(t, "destroy", "web", "--confirm", "web"); code != 0 {
		t.Fatal(errs)
	}
	var body map[string]any
	json.Unmarshal([]byte(p.bodies[0]), &body)
	if body["confirmName"] != "web" || body["purge"] != false {
		t.Fatalf("the data must be kept without --purge: %v", body)
	}
}

func TestErrorsAreReadable(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	if code, _, errs := cli(t, "status", "nothing"); code != 1 || !strings.Contains(errs, "app not found") {
		t.Fatalf("%d %s", code, errs)
	}
	if code, _, errs := cli(t, "info", "../projects/acme"); code != 1 || len(p.calls) != 1 {
		t.Fatalf("a name must stay a name: %d %s %v", code, errs, p.calls)
	}
	if code, _, errs := cli(t, "run", "web", "sh"); code != 1 || !strings.Contains(errs, "paas auth local") {
		t.Fatalf("%d %s", code, errs)
	}
}

func TestLogoutClosesTheSession(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	code, _, _ := cli(t, "logout")
	auth, _ := LoadAuth()
	if code != 0 || auth.Token != "" || len(p.calls) != 1 || p.calls[0] != "logout" {
		t.Fatalf("%d %+v %v", code, auth, p.calls)
	}
}

func TestShortCommands(t *testing.T) {
	p := startPlatform(t)
	p.signIn(t, "fresh", time.Now().Add(time.Hour))
	for _, args := range [][]string{{"restart", "web"}, {"rollback", "web", "v3"}} {
		if code, _, errs := cli(t, args...); code != 0 {
			t.Errorf("%v: %s", args, errs)
		}
	}
	for _, name := range []string{"releases", "events", "doctor", "diff"} {
		if _, _, errs := cli(t, name, "web"); strings.Contains(errs, "not available") {
			t.Errorf("%s: %s", name, errs)
		}
	}
}
