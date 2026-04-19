package internal

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Context holds persistent CLI defaults.
type Context struct {
	Kubeconfig   string
	Project      string
	ContractsDir string
}

func contextFile() string {
	return filepath.Join(paasHome(), "context.yaml")
}

// LoadContext reads ~/.paas/context.yaml.
func LoadContext() Context {
	var ctx Context
	data, err := os.ReadFile(contextFile())
	if err != nil {
		return ctx
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if k, v, ok := strings.Cut(line, ": "); ok {
			v = strings.TrimSpace(v)
			switch k {
			case "kubeconfig":
				ctx.Kubeconfig = v
			case "project":
				ctx.Project = v
			case "contractsDir":
				ctx.ContractsDir = v
			}
		}
	}
	return ctx
}

// SaveContext writes ~/.paas/context.yaml.
func SaveContext(ctx Context) error {
	if err := os.MkdirAll(paasHome(), 0o755); err != nil {
		return err
	}
	var lines []string
	if ctx.Kubeconfig != "" {
		lines = append(lines, "kubeconfig: "+ctx.Kubeconfig)
	}
	if ctx.Project != "" {
		lines = append(lines, "project: "+ctx.Project)
	}
	if ctx.ContractsDir != "" {
		lines = append(lines, "contractsDir: "+ctx.ContractsDir)
	}
	return os.WriteFile(contextFile(), []byte(strings.Join(lines, "\n")+"\n"), 0o644)
}

// ResolveKubeconfig returns the kubeconfig path from flags → env → context → default.
func ResolveKubeconfig(flagValue string, ctx Context) string {
	if flagValue != "" {
		return flagValue
	}
	if v := os.Getenv("KUBECONFIG"); v != "" {
		return v
	}
	if ctx.Kubeconfig != "" {
		return ctx.Kubeconfig
	}
	home, _ := os.UserHomeDir()
	def := filepath.Join(home, ".kube", "config")
	if _, err := os.Stat(def); err == nil {
		return def
	}
	return ""
}

// ResolveProjectName returns the project name from flags → env → context.
func ResolveProjectName(flagValue string, ctx Context) string {
	if flagValue != "" {
		return flagValue
	}
	if v := os.Getenv("PAAS_PROJECT"); v != "" {
		return v
	}
	return ctx.Project
}

// ResolveContractsDir returns the contracts directory from flags → env → context → default.
func ResolveContractsDir(ctx Context) string {
	if v := os.Getenv("PAAS_CONTRACTS_DIR"); v != "" {
		return v
	}
	if ctx.ContractsDir != "" {
		return ctx.ContractsDir
	}
	// Default: look relative to PAAS_ROOT (extracted lib) or cwd
	lib := LibDir()
	def := filepath.Join(lib, "infra", "platform-contract", "examples")
	if _, err := os.Stat(def); err == nil {
		return def
	}
	// Try cwd-relative
	if cwd, err := os.Getwd(); err == nil {
		rel := filepath.Join(cwd, "infra", "platform-contract", "examples")
		if _, err := os.Stat(rel); err == nil {
			return rel
		}
	}
	return def
}

// PrintContext displays the current context.
func PrintContext(ctx Context, flags Flags) {
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	proj := ResolveProjectName(flags.Project, ctx)
	cdir := ResolveContractsDir(ctx)

	fmt.Println("=== paas context")
	if kube != "" {
		fmt.Printf("kubeconfig:   %s\n", kube)
	} else {
		fmt.Println("kubeconfig:   (not set)")
	}
	if proj != "" {
		fmt.Printf("project:      %s\n", proj)
	} else {
		fmt.Println("project:      (not set)")
	}
	fmt.Printf("contracts:    %s\n", cdir)
}

// HandleContextSet processes context:set flags.
func HandleContextSet(flags Flags) error {
	ctx := LoadContext()
	changed := false

	if flags.Kubeconfig != "" {
		ctx.Kubeconfig = flags.Kubeconfig
		changed = true
	}
	if flags.Project != "" {
		ctx.Project = flags.Project
		changed = true
	}

	// Check for --contracts-dir in extra flags
	for i, e := range flags.Extra {
		if e == "--contracts-dir" && i+1 < len(flags.Extra) {
			ctx.ContractsDir = flags.Extra[i+1]
			changed = true
		}
		if strings.HasPrefix(e, "--contracts-dir=") {
			ctx.ContractsDir = strings.TrimPrefix(e, "--contracts-dir=")
			changed = true
		}
	}

	if !changed {
		return fmt.Errorf("specify at least one of: -k/--kubeconfig, -p/--project, --contracts-dir")
	}

	if err := SaveContext(ctx); err != nil {
		return err
	}
	PrintContext(ctx, Flags{})
	return nil
}
