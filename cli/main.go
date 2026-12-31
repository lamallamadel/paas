package main

import (
	"fmt"
	"os"
	"strings"

	"github.com/lamallamadel/paas/cli/internal"
)

var (
	version = "dev"
	commit  = "none"
)

func main() {
	if len(os.Args) < 2 {
		internal.ShowHelp("")
		return
	}

	// Check for meta commands first (before flag parsing)
	switch os.Args[1] {
	case "version", "--version", "-v":
		internal.PrintVersion(version, commit)
		return
	case "doctor":
		os.Exit(internal.Doctor())
	case "setup":
		force := len(os.Args) > 2 && os.Args[2] == "--force"
		if err := internal.Bootstrap(version, force); err != nil {
			fmt.Fprintf(os.Stderr, "Setup failed: %v\n", err)
			os.Exit(1)
		}
		fmt.Println("paas environment is ready.")
		return
	}

	// The scripts are only for the local mode: a platform needs neither Python nor kubectl.
	positional, flags := internal.ParseFlags(os.Args[1:])
	if internal.WithoutScripts(positional, flags) {
		os.Exit(internal.Dispatch(positional, flags))
	}

	// Ensure bootstrapped before any command
	if err := internal.EnsureBootstrapped(version); err != nil {
		fmt.Fprintf(os.Stderr, "Bootstrap failed: %v\n", err)
		fmt.Fprintln(os.Stderr, "Run 'paas setup --force' to re-initialize.")
		os.Exit(1)
	}

	// Check for legacy mode: first arg contains "/" or ends with ".yaml"
	firstArg := os.Args[1]
	isLegacy := false
	for _, a := range os.Args[1:] {
		if strings.Contains(a, "/") || strings.HasSuffix(a, ".yaml") || strings.HasSuffix(a, ".yml") {
			isLegacy = true
			break
		}
		// Stop checking after a flag starts
		if strings.HasPrefix(a, "-") {
			break
		}
	}

	// Also treat known paas.sh-only commands as legacy
	legacyCommands := map[string]bool{
		"validate": true, "render": true, "deploy": false,
		"diff": false, "delete": true, "exec": true,
		"pod": true, "describe": true, "build": true,
		"refresh": true, "url": false, "open": false,
	}
	if _, isKnownLegacy := legacyCommands[firstArg]; isKnownLegacy && isLegacy {
		os.Exit(internal.RunPaas(os.Args[1:]))
		return
	}

	if isLegacy {
		os.Exit(internal.RunPaas(os.Args[1:]))
		return
	}

	// Dispatch topic:command
	os.Exit(internal.Dispatch(positional, flags))
}
