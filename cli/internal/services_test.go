package internal

import "testing"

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
