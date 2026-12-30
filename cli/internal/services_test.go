package internal

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestDefaultServiceMode(t *testing.T) {
	want := map[string]string{
		"postgres": "dedicated", "redis": "dedicated", "nats": "dedicated",
		"keycloak": "shared", "s3": "shared",
	}
	for service, mode := range want {
		if got := defaultServiceMode(service); got != mode {
			t.Errorf("%s: got %s, want %s", service, got, mode)
		}
	}
}

func TestServiceConnectionHint(t *testing.T) {
	for _, c := range [][3]string{
		{"postgres", "dedicated", "acme-postgres.project-acme.svc"},
		{"keycloak", "shared", "auth.platform-shared.svc"},
		{"s3", "shared", "external"},
	} {
		if got := ServiceConnectionHint(c[0], c[1], "project-acme"); got != c[2] {
			t.Errorf("%s: got %s, want %s", c[0], got, c[2])
		}
	}
}

func TestTopologyReadsDeclaredNeeds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "acme.project.yaml")
	contract := `name: acme
apps:
  - name: api
    requires:
      - service: postgres
        variables:
          DB_HOST: host
    attachedServices:
      - service: postgres
      - service: redis
    port: 80
`
	if err := os.WriteFile(path, []byte(contract), 0o600); err != nil {
		t.Fatal(err)
	}
	topology, err := ParseProjectTopology(path)
	if err != nil {
		t.Fatal(err)
	}
	app := topology.Apps[0]
	if want := []string{"postgres", "redis"}; !reflect.DeepEqual(app.AttachedServices, want) || app.Port != "80" {
		t.Errorf("got %v on port %q", app.AttachedServices, app.Port)
	}
}
