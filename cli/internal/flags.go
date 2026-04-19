package internal

import "strings"

// Flags holds parsed global flags.
type Flags struct {
	App        string   // -a, --app
	Project    string   // -p, --project
	Kubeconfig string   // -k, --kubeconfig
	JSON       bool     // --json
	NoColor    bool     // --no-color
	Tail       bool     // --tail, -t
	Follow     bool     // --follow, -f
	Mode       string   // --mode (services:add)
	As         string   // --as (services:attach)
	Purge      bool     // --purge
	Force      bool     // --force
	Profile    string   // --profile
	Extra      []string // remaining flags to pass through
}

// ParseFlags extracts known global flags and returns positional args + flags.
func ParseFlags(args []string) ([]string, Flags) {
	var positional []string
	var f Flags

	i := 0
	for i < len(args) {
		arg := args[i]

		switch {
		case arg == "-a" || arg == "--app":
			if i+1 < len(args) {
				f.App = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "-a="):
			f.App = strings.TrimPrefix(arg, "-a=")
			i++
		case strings.HasPrefix(arg, "--app="):
			f.App = strings.TrimPrefix(arg, "--app=")
			i++

		case arg == "-p" || arg == "--project":
			if i+1 < len(args) {
				f.Project = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "-p="):
			f.Project = strings.TrimPrefix(arg, "-p=")
			i++
		case strings.HasPrefix(arg, "--project="):
			f.Project = strings.TrimPrefix(arg, "--project=")
			i++

		case arg == "-k" || arg == "--kubeconfig":
			if i+1 < len(args) {
				f.Kubeconfig = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "-k="):
			f.Kubeconfig = strings.TrimPrefix(arg, "-k=")
			i++
		case strings.HasPrefix(arg, "--kubeconfig="):
			f.Kubeconfig = strings.TrimPrefix(arg, "--kubeconfig=")
			i++

		case arg == "--json":
			f.JSON = true
			i++
		case arg == "--no-color":
			f.NoColor = true
			i++
		case arg == "--tail" || arg == "-t":
			f.Tail = true
			i++
		case arg == "--follow" || arg == "-f":
			f.Follow = true
			i++
		case arg == "--purge":
			f.Purge = true
			i++
		case arg == "--force":
			f.Force = true
			i++

		case arg == "--mode":
			if i+1 < len(args) {
				f.Mode = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "--mode="):
			f.Mode = strings.TrimPrefix(arg, "--mode=")
			i++

		case arg == "--as":
			if i+1 < len(args) {
				f.As = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "--as="):
			f.As = strings.TrimPrefix(arg, "--as=")
			i++

		case arg == "--profile":
			if i+1 < len(args) {
				f.Profile = args[i+1]
				i += 2
			} else {
				i++
			}
		case strings.HasPrefix(arg, "--profile="):
			f.Profile = strings.TrimPrefix(arg, "--profile=")
			i++

		case arg == "--output":
			// Backward compat: --output json → --json
			if i+1 < len(args) && args[i+1] == "json" {
				f.JSON = true
				i += 2
			} else {
				i += 2
			}

		case strings.HasPrefix(arg, "-") && !strings.HasPrefix(arg, "--"):
			// Unknown short flag — pass through as extra
			f.Extra = append(f.Extra, arg)
			i++
		case strings.HasPrefix(arg, "--"):
			// Unknown long flag — pass through with value if next arg isn't a flag
			f.Extra = append(f.Extra, arg)
			i++
			if i < len(args) && !strings.HasPrefix(args[i], "-") {
				f.Extra = append(f.Extra, args[i])
				i++
			}
		default:
			positional = append(positional, arg)
			i++
		}
	}

	return positional, f
}
