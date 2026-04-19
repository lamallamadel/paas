package internal

import (
	"embed"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

//go:embed all:embedded
var embeddedFS embed.FS

func paasHome() string {
	if h := os.Getenv("PAAS_HOME"); h != "" {
		return h
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(os.TempDir(), ".paas")
	}
	return filepath.Join(home, ".paas")
}

func LibDir() string   { return filepath.Join(paasHome(), "lib") }
func VenvDir() string  { return filepath.Join(paasHome(), "venv") }
func stampFile() string { return filepath.Join(paasHome(), ".version") }

// EnsureBootstrapped checks if setup is needed and runs it if so.
func EnsureBootstrapped(version string) error {
	stamp, err := os.ReadFile(stampFile())
	if err != nil || strings.TrimSpace(string(stamp)) != version {
		return Bootstrap(version, false)
	}
	return nil
}

// Bootstrap extracts embedded scripts and creates the Python venv.
func Bootstrap(version string, force bool) error {
	lib := LibDir()
	venv := VenvDir()

	if force {
		os.RemoveAll(lib)
		os.RemoveAll(venv)
	}

	// Extract embedded files
	fmt.Fprintln(os.Stderr, "Extracting paas scripts...")
	if err := extractEmbedded(lib); err != nil {
		return fmt.Errorf("extract scripts: %w", err)
	}

	// Create Python venv
	fmt.Fprintln(os.Stderr, "Creating Python virtual environment...")
	pythonBin := findPython()
	if pythonBin == "" {
		return fmt.Errorf("python3 not found in PATH (requires Python 3.11+)")
	}

	if err := run(pythonBin, "-m", "venv", venv); err != nil {
		return fmt.Errorf("create venv: %w", err)
	}

	// Install dependencies
	fmt.Fprintln(os.Stderr, "Installing Python dependencies...")
	pip := venvBin(venv, "pip")
	if err := run(pip, "install", "--quiet", "pyyaml", "jsonschema"); err != nil {
		return fmt.Errorf("install deps: %w", err)
	}

	// Write version stamp
	if err := os.MkdirAll(paasHome(), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(stampFile(), []byte(version), 0o644); err != nil {
		return fmt.Errorf("write version stamp: %w", err)
	}

	fmt.Fprintln(os.Stderr, "Ready.")
	return nil
}

// Doctor checks that all required tools are available.
func Doctor() int {
	ok := true

	checks := []struct {
		name     string
		bins     []string
		required bool
	}{
		{"bash", []string{"bash"}, true},
		{"python3", []string{"python3", "python"}, true},
		{"kubectl", []string{"kubectl"}, true},
		{"docker", []string{"docker"}, false},
	}

	for _, c := range checks {
		found := false
		for _, bin := range c.bins {
			if _, err := exec.LookPath(bin); err == nil {
				fmt.Printf("  [ok]   %s (%s)\n", c.name, bin)
				found = true
				break
			}
		}
		if !found {
			tag := "warn"
			if c.required {
				tag = "FAIL"
				ok = false
			}
			fmt.Printf("  [%s] %s — not found\n", tag, c.name)
		}
	}

	// Check venv health
	venv := VenvDir()
	pip := venvBin(venv, "pip")
	if _, err := os.Stat(pip); err == nil {
		out, err := exec.Command(pip, "show", "pyyaml").Output()
		if err == nil && len(out) > 0 {
			fmt.Println("  [ok]   pyyaml (installed)")
		} else {
			fmt.Println("  [FAIL] pyyaml — not installed in venv")
			ok = false
		}
		out, err = exec.Command(pip, "show", "jsonschema").Output()
		if err == nil && len(out) > 0 {
			fmt.Println("  [ok]   jsonschema (installed)")
		} else {
			fmt.Println("  [FAIL] jsonschema — not installed in venv")
			ok = false
		}
	} else {
		fmt.Println("  [FAIL] paas venv — not found (run 'paas setup')")
		ok = false
	}

	if ok {
		fmt.Println("\nAll checks passed.")
		return 0
	}
	fmt.Println("\nSome checks failed. Run 'paas setup' to fix.")
	return 1
}

func extractEmbedded(destDir string) error {
	return fs.WalkDir(embeddedFS, "embedded", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		// Strip "embedded/" prefix to get relative path under lib/
		rel, err := filepath.Rel("embedded", path)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}

		dest := filepath.Join(destDir, rel)

		if d.IsDir() {
			return os.MkdirAll(dest, 0o755)
		}

		data, err := embeddedFS.ReadFile(path)
		if err != nil {
			return err
		}

		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return err
		}

		perm := os.FileMode(0o644)
		if strings.HasSuffix(dest, ".sh") {
			perm = 0o755
		}

		return os.WriteFile(dest, data, perm)
	})
}

func findPython() string {
	for _, name := range []string{"python3", "python"} {
		if p, err := exec.LookPath(name); err == nil {
			return p
		}
	}
	return ""
}

func venvBin(venv, name string) string {
	if runtime.GOOS == "windows" {
		return filepath.Join(venv, "Scripts", name+".exe")
	}
	return filepath.Join(venv, "bin", name)
}

func run(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Stdout = os.Stderr
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
