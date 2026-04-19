package internal

import (
	"bytes"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func paasScript() string {
	return filepath.Join(LibDir(), "infra", "scripts", "paas", "paas.sh")
}

// RunPaasCapture runs paas.sh and captures stdout/stderr. Returns stdout, stderr, exit code.
func RunPaasCapture(args []string) ([]byte, []byte, int) {
	script := paasScript()
	if _, err := os.Stat(script); err != nil {
		return nil, []byte("paas scripts not found. Run 'paas setup' to initialize.\n"), 1
	}

	bashBin := findBash()
	if bashBin == "" {
		return nil, []byte("bash not found in PATH\n"), 1
	}

	var stdout, stderr bytes.Buffer
	cmd := exec.Command(bashBin, append([]string{script}, args...)...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	cmd.Env = buildEnv(LibDir(), VenvDir())

	err := cmd.Run()
	exitCode := 0
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = 1
		}
	}
	return stdout.Bytes(), stderr.Bytes(), exitCode
}

// RunPaasPassthrough runs paas.sh with stdin/stdout/stderr connected directly.
// Used for interactive commands (run, open, logs --follow).
func RunPaasPassthrough(args []string) int {
	script := paasScript()
	if _, err := os.Stat(script); err != nil {
		fmt.Fprintln(os.Stderr, "paas scripts not found. Run 'paas setup' to initialize.")
		return 1
	}

	bashBin := findBash()
	if bashBin == "" {
		fmt.Fprintln(os.Stderr, "bash not found in PATH")
		return 1
	}

	cmd := exec.Command(bashBin, append([]string{script}, args...)...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	cmd.Env = buildEnv(LibDir(), VenvDir())

	if err := cmd.Run(); err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			return exitErr.ExitCode()
		}
		fmt.Fprintf(os.Stderr, "command failed: %v\n", err)
		return 1
	}
	return 0
}

// RunPaas is the legacy passthrough mode (backward compat).
func RunPaas(args []string) int {
	return RunPaasPassthrough(args)
}

func buildEnv(lib, venv string) []string {
	env := os.Environ()
	env = setEnv(env, "PAAS_ROOT", lib)

	home, _ := os.UserHomeDir()
	extraPaths := []string{
		venvBinDir(venv),
		filepath.Join(home, "bin"),
	}
	for i, e := range env {
		if strings.HasPrefix(e, "PATH=") {
			existing := strings.TrimPrefix(e, "PATH=")
			env[i] = "PATH=" + strings.Join(extraPaths, string(os.PathListSeparator)) + string(os.PathListSeparator) + existing
			break
		}
	}
	return env
}

func setEnv(env []string, key, value string) []string {
	prefix := key + "="
	for i, e := range env {
		if strings.HasPrefix(e, prefix) {
			env[i] = prefix + value
			return env
		}
	}
	return append(env, prefix+value)
}

func venvBinDir(venv string) string {
	if runtime.GOOS == "windows" {
		return filepath.Join(venv, "Scripts")
	}
	return filepath.Join(venv, "bin")
}

func findBash() string {
	if p, err := exec.LookPath("bash"); err == nil {
		return p
	}
	if runtime.GOOS == "windows" {
		if p, err := exec.LookPath("wsl.exe"); err == nil {
			return p
		}
		gitBash := `C:\Program Files\Git\bin\bash.exe`
		if _, err := os.Stat(gitBash); err == nil {
			return gitBash
		}
	}
	return ""
}
