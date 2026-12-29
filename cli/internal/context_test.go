package internal

import (
	"os"
	"path/filepath"
	"testing"
)

func TestResolveKubeconfigNeverGuesses(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("KUBECONFIG", "")
	if err := os.MkdirAll(filepath.Join(home, ".kube"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".kube", "config"), []byte("leftover"), 0o600); err != nil {
		t.Fatal(err)
	}

	if got := ResolveKubeconfig("", Context{}); got != "" {
		t.Errorf("no cluster chosen, got %q", got)
	}
	if got := ResolveKubeconfig("", Context{Kubeconfig: "ctx"}); got != "ctx" {
		t.Errorf("context: got %q", got)
	}
	t.Setenv("KUBECONFIG", "env")
	if got := ResolveKubeconfig("flag", Context{Kubeconfig: "ctx"}); got != "flag" {
		t.Errorf("flag: got %q", got)
	}
}
