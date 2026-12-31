package internal

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

// Dispatch routes a topic:command to the appropriate paas.sh invocation.
func Dispatch(positional []string, flags Flags) int {
	if len(positional) == 0 {
		ShowHelp("")
		return 0
	}

	cmd := positional[0]
	args := positional[1:]

	switch cmd {
	case "login":
		return authLoginPlatform(args)
	case "logout":
		return authLogout()
	case "whoami":
		return authWhoami()
	}

	// Top-level aliases
	switch cmd {
	case "info":
		cmd = "apps:info"
	case "deploy":
		cmd = "apps:deploy"
	case "status":
		cmd = "apps:status"
	case "create":
		cmd = "apps:create"
	case "destroy":
		cmd = "apps:destroy"
	case "restart", "rollback", "releases", "events", "doctor", "diff":
		cmd = "apps:" + cmd
	}

	topic, action, _ := strings.Cut(cmd, ":")

	if topic != "auth" && topic != "context" && topic != "help" {
		if remote := currentRemote(flags); remote != nil {
			return remote.dispatch(topic, action, args, flags)
		}
	}

	switch topic {
	case "apps":
		return dispatchApps(action, args, flags)
	case "projects":
		return dispatchProjects(action, args, flags)
	case "services":
		return dispatchServices(action, args, flags)
	case "config":
		return dispatchConfig(action, args, flags)
	case "context":
		return dispatchContext(action, flags)
	case "auth":
		return dispatchAuth(action, args, flags)
	case "logs":
		return dispatchLogs(args, flags)
	case "ps":
		return dispatchPs(flags)
	case "run":
		return dispatchRun(args, flags)
	case "help":
		topic := ""
		if len(args) > 0 {
			topic = args[0]
		}
		ShowHelp(topic)
		return 0
	default:
		// Unknown topic — try as app name for apps:info shortcut
		ShowHelp("")
		return 1
	}
}

func dispatchApps(action string, args []string, flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	cdir := ResolveContractsDir(ctx)

	switch action {
	case "", "list":
		// paas apps → ps
		return runFormatted(flags, FormatPs, "ps", kube, "--output", "json")

	case "info":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:info <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatAppInfo, "info", path, kube, "--output", "json")

	case "create":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:create <name> [flags]")
			return 1
		}
		paasArgs := []string{"create", args[0]}
		paasArgs = append(paasArgs, flags.Extra...)
		if flags.Profile != "" {
			paasArgs = append(paasArgs, "--profile", flags.Profile)
		}
		paasArgs = append(paasArgs, "--output", "json")
		return runFormatted(flags, FormatAction, paasArgs...)

	case "destroy":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:destroy <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatAction, "rm", path, kube, "--purge", "--output", "json")

	case "deploy":
		return appCommand(action, "deploy", args, flags, kube, cdir)
	case "status":
		return appCommandFmt(args, flags, kube, cdir, "status", FormatStatus)
	case "diff":
		return appCommandFmt(args, flags, kube, cdir, "diff", FormatDiff)
	case "doctor":
		return appCommandFmt(args, flags, kube, cdir, "doctor", FormatDoctor)
	case "events":
		return appCommandFmt(args, flags, kube, cdir, "events", FormatEvents)
	case "restart":
		return appCommand(action, "restart", args, flags, kube, cdir)
	case "validate":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:validate <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatAction, "validate", path, "--output", "json")

	case "render":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:render <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatAction, "render", path, "--output", "json")

	case "url":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:url <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, nil, "url", path, "--output", "json")

	case "open":
		name := firstOrFlag(args, flags.App)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas apps:open <name>")
			return 1
		}
		path, err := ResolveApp(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return RunPaasPassthrough([]string{"open", path})

	default:
		fmt.Fprintf(os.Stderr, "Unknown apps command: %s\n", action)
		ShowHelp("apps")
		return 1
	}
}

func appCommand(action, paasCmd string, args []string, flags Flags, kube, cdir string) int {
	name := firstOrFlag(args, flags.App)
	if name == "" {
		fmt.Fprintf(os.Stderr, "Usage: paas apps:%s <name>\n", action)
		return 1
	}
	path, err := ResolveApp(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return runFormatted(flags, FormatAction, paasCmd, path, kube, "--output", "json")
}

func appCommandFmt(args []string, flags Flags, kube, cdir, paasCmd string, formatter func([]byte) string) int {
	name := firstOrFlag(args, flags.App)
	if name == "" {
		fmt.Fprintf(os.Stderr, "Usage: paas apps:%s <name>\n", paasCmd)
		return 1
	}
	path, err := ResolveApp(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return runFormatted(flags, formatter, paasCmd, path, kube, "--output", "json")
}

func dispatchProjects(action string, args []string, flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	cdir := ResolveContractsDir(ctx)

	switch action {
	case "", "list":
		return runFormatted(flags, FormatProjects, "project", "list", kube, "--output", "json")

	case "info":
		name := firstOrFlag(args, flags.Project)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas projects:info <name>")
			return 1
		}
		path, err := ResolveProject(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatProjectInfo, "project", "info", path, kube, "--output", "json")

	case "create":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas projects:create <name> [flags]")
			return 1
		}
		paasArgs := []string{"project", "create", args[0]}
		paasArgs = append(paasArgs, flags.Extra...)
		if flags.Profile != "" {
			paasArgs = append(paasArgs, "--profile", flags.Profile)
		}
		paasArgs = append(paasArgs, "--output", "json")
		return runFormatted(flags, FormatAction, paasArgs...)

	case "deploy":
		return projectCommand("deploy", args, flags, kube, cdir)
	case "destroy":
		name := firstOrFlag(args, flags.Project)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas projects:destroy <name>")
			return 1
		}
		path, err := ResolveProject(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return runFormatted(flags, FormatAction, "project", "rm", path, kube, "--purge", "--output", "json")

	case "status":
		return projectCommandFmt("status", args, flags, kube, cdir, FormatStatus)
	case "doctor":
		return projectCommandFmt("doctor", args, flags, kube, cdir, FormatDoctor)
	case "diff":
		return projectCommandFmt("diff", args, flags, kube, cdir, FormatDiff)
	case "events":
		return projectCommandFmt("events", args, flags, kube, cdir, FormatEvents)

	case "topology":
		name := firstOrFlag(args, flags.Project)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas projects:topology <name>")
			return 1
		}
		path, err := ResolveProject(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		topo, err := ParseProjectTopology(path)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Failed to parse project contract: %v\n", err)
			return 1
		}
		if flags.JSON {
			printTopologyJSON(topo)
		} else {
			fmt.Print(FormatTopology(topo))
		}
		return 0

	case "env":
		name := firstOrFlag(args, flags.Project)
		if name == "" {
			fmt.Fprintln(os.Stderr, "Usage: paas projects:env <name>")
			return 1
		}
		path, err := ResolveProject(name, cdir)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		topo, err := ParseProjectTopology(path)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Failed to parse project contract: %v\n", err)
			return 1
		}
		if flags.JSON {
			printEnvJSON(topo)
		} else {
			fmt.Print(FormatProjectEnv(topo))
		}
		return 0

	default:
		fmt.Fprintf(os.Stderr, "Unknown projects command: %s\n", action)
		ShowHelp("projects")
		return 1
	}
}

func projectCommand(paasCmd string, args []string, flags Flags, kube, cdir string) int {
	name := firstOrFlag(args, flags.Project)
	if name == "" {
		fmt.Fprintf(os.Stderr, "Usage: paas projects:%s <name>\n", paasCmd)
		return 1
	}
	path, err := ResolveProject(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return runFormatted(flags, FormatAction, "project", paasCmd, path, kube, "--output", "json")
}

func projectCommandFmt(paasCmd string, args []string, flags Flags, kube, cdir string, formatter func([]byte) string) int {
	name := firstOrFlag(args, flags.Project)
	if name == "" {
		fmt.Fprintf(os.Stderr, "Usage: paas projects:%s <name>\n", paasCmd)
		return 1
	}
	path, err := ResolveProject(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return runFormatted(flags, formatter, "project", paasCmd, path, kube, "--output", "json")
}

func dispatchServices(action string, args []string, flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	cdir := ResolveContractsDir(ctx)
	projName := ResolveProjectName(flags.Project, ctx)

	if projName == "" {
		fmt.Fprintln(os.Stderr, "Project required. Use -p <project> or set default: paas context:set -p <project>")
		return 1
	}

	projPath, err := ResolveProject(projName, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	switch action {
	case "", "list":
		return runFormatted(flags, FormatServices, "project", "info", projPath, kube, "--output", "json")

	case "info":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas services:info <service> -p <project>")
			return 1
		}
		return runFormatted(flags, FormatServiceInfo, "project", "service-info", projPath, args[0], kube, "--output", "json")

	case "add":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas services:add <service> -p <project>")
			return 1
		}
		mode := flags.Mode
		if mode == "" {
			mode = defaultServiceMode(args[0])
		}
		paasArgs := []string{"project", "service-add", projPath, args[0], mode, kube, "--output", "json"}
		paasArgs = append(paasArgs, flags.Extra...)
		return runFormatted(flags, FormatAction, paasArgs...)

	case "remove":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas services:remove <service> -p <project>")
			return 1
		}
		return runFormatted(flags, FormatAction, "project", "service-remove", projPath, args[0], kube, "--output", "json")

	case "attach":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas services:attach <service> -a <app> -p <project>")
			return 1
		}
		app := flags.App
		if app == "" {
			fmt.Fprintln(os.Stderr, "App required. Use -a <app>")
			return 1
		}
		paasArgs := []string{"project", "service-attach", projPath, args[0], app, kube, "--output", "json"}
		if flags.As != "" {
			paasArgs = append(paasArgs, "--as="+flags.As)
		}
		return runFormatted(flags, FormatAction, paasArgs...)

	case "detach":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas services:detach <service> -a <app> -p <project>")
			return 1
		}
		app := flags.App
		if app == "" {
			fmt.Fprintln(os.Stderr, "App required. Use -a <app>")
			return 1
		}
		return runFormatted(flags, FormatAction, "project", "service-detach", projPath, args[0], app, kube, "--output", "json")

	default:
		fmt.Fprintf(os.Stderr, "Unknown services command: %s\n", action)
		ShowHelp("services")
		return 1
	}
}

func dispatchConfig(action string, args []string, flags Flags) int {
	ctx := LoadContext()
	cdir := ResolveContractsDir(ctx)
	appName := flags.App
	if appName == "" {
		fmt.Fprintln(os.Stderr, "App required. Use -a <app>")
		return 1
	}

	path, err := ResolveApp(appName, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	switch action {
	case "", "list":
		vars, err := ReadConfig(path)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		if flags.JSON {
			printConfigJSON(vars)
		} else {
			fmt.Print(FormatConfig(vars))
		}
		return 0

	case "set":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas config:set -a <app> KEY=VALUE [KEY=VALUE ...]")
			return 1
		}
		for _, arg := range args {
			k, v, ok := strings.Cut(arg, "=")
			if !ok {
				fmt.Fprintf(os.Stderr, "Invalid format: %s (expected KEY=VALUE)\n", arg)
				return 1
			}
			if err := SetConfig(path, k, v); err != nil {
				fmt.Fprintln(os.Stderr, err)
				return 1
			}
			fmt.Fprintf(os.Stderr, "Setting %s... done\n", k)
		}
		return 0

	case "unset":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas config:unset -a <app> KEY [KEY ...]")
			return 1
		}
		for _, key := range args {
			if err := UnsetConfig(path, key); err != nil {
				fmt.Fprintln(os.Stderr, err)
				return 1
			}
			fmt.Fprintf(os.Stderr, "Unsetting %s... done\n", key)
		}
		return 0

	case "get":
		if len(args) == 0 {
			fmt.Fprintln(os.Stderr, "Usage: paas config:get -a <app> KEY")
			return 1
		}
		vars, err := ReadConfig(path)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		for _, v := range vars {
			if v.Name == args[0] {
				fmt.Println(v.Value)
				return 0
			}
		}
		fmt.Fprintf(os.Stderr, "Config var '%s' not found\n", args[0])
		return 1

	default:
		fmt.Fprintf(os.Stderr, "Unknown config command: %s\n", action)
		return 1
	}
}

func dispatchContext(action string, flags Flags) int {
	switch action {
	case "", "show":
		ctx := LoadContext()
		PrintContext(ctx, flags)
		return 0
	case "set":
		if err := HandleContextSet(flags); err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return 0
	default:
		fmt.Fprintf(os.Stderr, "Unknown context command: %s\n", action)
		return 1
	}
}

func dispatchLogs(args []string, flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	cdir := ResolveContractsDir(ctx)

	name := firstOrFlag(args, flags.App)
	if name == "" {
		fmt.Fprintln(os.Stderr, "Usage: paas logs <name> [--tail]")
		return 1
	}
	path, err := ResolveApp(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	paasArgs := []string{"logs", path, kube}
	if flags.Tail || flags.Follow {
		paasArgs = append(paasArgs, "--follow")
		return RunPaasPassthrough(paasArgs)
	}
	paasArgs = append(paasArgs, "--output", "json")
	return runFormatted(flags, FormatLogs, paasArgs...)
}

func dispatchPs(flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	return runFormatted(flags, FormatPs, "ps", kube, "--output", "json")
}

func dispatchRun(args []string, flags Flags) int {
	ctx := LoadContext()
	kube := ResolveKubeconfig(flags.Kubeconfig, ctx)
	cdir := ResolveContractsDir(ctx)

	name := firstOrFlag(args, flags.App)
	if name == "" {
		fmt.Fprintln(os.Stderr, "Usage: paas run <name> [command]")
		return 1
	}
	path, err := ResolveApp(name, cdir)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}

	paasArgs := []string{"exec", path, kube}
	// remaining args after the name become the command
	remaining := args
	if len(remaining) > 0 && remaining[0] == name {
		remaining = remaining[1:]
	}
	if len(remaining) > 0 {
		paasArgs = append(paasArgs, "--")
		paasArgs = append(paasArgs, remaining...)
	}
	return RunPaasPassthrough(paasArgs)
}

// ── helpers ──

// runFormatted runs a paas.sh command, captures JSON output, and formats it.
// If flags.JSON is true or formatter is nil, prints raw JSON.
func runFormatted(flags Flags, formatter func([]byte) string, paasArgs ...string) int {
	// Filter out empty args (e.g., empty kubeconfig)
	var filtered []string
	for _, a := range paasArgs {
		if a != "" {
			filtered = append(filtered, a)
		}
	}

	stdout, stderr, exitCode := RunPaasCapture(filtered)

	if len(stderr) > 0 {
		os.Stderr.Write(stderr)
	}

	if len(stdout) == 0 {
		return exitCode
	}

	if flags.JSON || formatter == nil {
		os.Stdout.Write(stdout)
		return exitCode
	}

	// Try to format; if parsing fails, print raw
	formatted := formatter(stdout)
	fmt.Print(formatted)
	return exitCode
}

func firstOrFlag(args []string, flag string) string {
	if len(args) > 0 {
		return args[0]
	}
	return flag
}

func printTopologyJSON(topo *ProjectTopology) {
	type jsonApp struct {
		Name             string   `json:"name"`
		Exposure         string   `json:"exposure"`
		Ingress          string   `json:"ingress,omitempty"`
		Port             string   `json:"port,omitempty"`
		AttachedServices []string `json:"attachedServices,omitempty"`
		DependsOn        []string `json:"dependsOn,omitempty"`
	}
	type jsonService struct {
		Name string `json:"name"`
		Mode string `json:"mode"`
	}
	type jsonTopo struct {
		Name      string        `json:"name"`
		Namespace string        `json:"namespace"`
		Apps      []jsonApp     `json:"apps"`
		Services  []jsonService `json:"services"`
	}

	out := jsonTopo{Name: topo.Name, Namespace: topo.Namespace}
	for _, a := range topo.Apps {
		out.Apps = append(out.Apps, jsonApp{
			Name: a.Name, Exposure: a.Exposure, Ingress: a.Ingress,
			Port: a.Port, AttachedServices: a.AttachedServices, DependsOn: a.DependsOn,
		})
	}
	for _, s := range topo.Services {
		out.Services = append(out.Services, jsonService{Name: s.Name, Mode: s.Mode})
	}
	data, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(data))
}

func printEnvJSON(topo *ProjectTopology) {
	wiring := BuildEnvWiring(topo)
	type jsonVar struct {
		Var    string `json:"var"`
		Hint   string `json:"connection"`
		Source string `json:"source"`
	}
	type jsonAppEnv struct {
		App  string    `json:"app"`
		Vars []jsonVar `json:"vars"`
	}

	appMap := make(map[string]*jsonAppEnv)
	var order []string
	for _, w := range wiring {
		ae, ok := appMap[w.AppName]
		if !ok {
			ae = &jsonAppEnv{App: w.AppName}
			appMap[w.AppName] = ae
			order = append(order, w.AppName)
		}
		hint := ServiceConnectionHint(w.Service, w.Mode, topo.Namespace)
		source := w.Service + "/" + w.Mode
		for _, v := range w.Vars {
			ae.Vars = append(ae.Vars, jsonVar{Var: v, Hint: hint, Source: source})
		}
	}

	var out []jsonAppEnv
	for _, name := range order {
		out = append(out, *appMap[name])
	}
	data, _ := json.MarshalIndent(out, "", "  ")
	fmt.Println(string(data))
}

func printConfigJSON(vars []EnvVar) {
	fmt.Println("{")
	for i, v := range vars {
		comma := ","
		if i == len(vars)-1 {
			comma = ""
		}
		fmt.Printf("  %q: %q%s\n", v.Name, v.Value, comma)
	}
	fmt.Println("}")
}

// defaultServiceMode returns the only mode that the platform accepts for a service.
func defaultServiceMode(service string) string {
	if service == "keycloak" || service == "s3" {
		return "shared"
	}
	return "dedicated"
}
