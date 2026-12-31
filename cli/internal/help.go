package internal

import "fmt"

// ShowHelp displays help at three levels: all topics, topic commands, or command detail.
func ShowHelp(topic string) {
	switch topic {
	case "":
		showTopics()
	case "apps":
		showAppsHelp()
	case "projects":
		showProjectsHelp()
	case "services":
		showServicesHelp()
	case "config":
		showConfigHelp()
	case "context":
		showContextHelp()
	case "auth":
		showAuthHelp()
	default:
		fmt.Printf("Unknown help topic: %s\n\n", topic)
		showTopics()
	}
}

func showTopics() {
	fmt.Print(`paas — self-hosted PaaS CLI

Usage: paas <topic[:command]> [flags]

Start:
  paas login <address>   sign in to a platform with your account, in the browser
  paas logout            close the session
  paas whoami            show the account and its rights

After "paas login", every command goes through the platform, with your own rights.
No access to the cluster is needed.

Topics:
  apps        manage apps (list, info, create, deploy, destroy)
  projects    manage projects (list, info, create, deploy, destroy)
  services    manage services/addons (add, remove, attach, detach)
  config      manage app environment variables
  context     manage CLI defaults (kubeconfig, project)
  auth        manage API authentication context
  logs        show app logs (--follow to stream them)
  operations  list the last operations (after paas login)
  ps          list running deployments
  run         execute a command in an app container

Shortcuts:
  paas info <app>       → paas apps:info <app>
  paas deploy <app>     → paas apps:deploy <app>
  paas status <app>     → paas apps:status <app>
  paas create <app>     → paas apps:create <app>
  paas destroy <app>    → paas apps:destroy <app>
  paas restart <app>    → paas apps:restart <app>
  (also: rollback, releases, events, doctor, diff)

Global flags:
  -a, --app NAME        target app
  -p, --project NAME    target project
  -k, --kubeconfig PATH kubeconfig file
  --json                output raw JSON
  --no-color            disable colors

Other:
  paas version          show version info
  paas doctor           check prerequisites
  paas setup [--force]  initialize/reset environment
  paas help <topic>     show topic help
`)
}

func showAppsHelp() {
	fmt.Print(`paas apps — manage apps

Commands:
  paas apps                      list all apps
  paas apps:info <name>          show app details
  paas apps:create <name>        create a new app contract
  paas apps:deploy <name>        deploy app to cluster
  paas apps:destroy <name>       delete app (after paas login: --confirm <name>, data kept unless --purge)
  paas apps:releases <name>      list the versions (after paas login)
  paas apps:rollback <name> v3   go back to a version (after paas login)
  paas apps:status <name>        show deployment status
  paas apps:restart <name>       restart app pods
  paas apps:diff <name>          show pending changes
  paas apps:doctor <name>        run health checks
  paas apps:events <name>        show recent events
  paas apps:validate <name>      validate contract schema
  paas apps:render <name>        render kubernetes manifests
  paas apps:url <name>           show app URL
  paas apps:open <name>          open app in browser

Flags:
  --profile <name>      app profile (default, nginx)
  --json                output raw JSON
`)
}

func showProjectsHelp() {
	fmt.Print(`paas projects — manage projects

Commands:
  paas projects                    list all projects
  paas projects:info <name>        show project details
  paas projects:create <name>      create a new project
  paas projects:deploy <name>      deploy project to cluster
  paas projects:destroy <name>     delete project and purge
  paas projects:status <name>      show project status
  paas projects:doctor <name>      run project health checks
  paas projects:diff <name>        show pending changes
  paas projects:events <name>      show recent events
  paas projects:topology <name>   show app/service topology graph
  paas projects:env <name>        show service-to-app env wiring
`)
}

func showServicesHelp() {
	fmt.Print(`paas services — manage services (addons)

Commands:
  paas services -p <project>                      list services
  paas services:info <svc> -p <project>            show service details
  paas services:add <svc> -p <project>             add service to project
  paas services:remove <svc> -p <project>          remove service
  paas services:attach <svc> -a <app> -p <project> attach service to app
  paas services:detach <svc> -a <app> -p <project> detach service from app

Flags:
  -p, --project NAME    target project (required)
  -a, --app NAME        target app (for attach/detach)
  --mode <mode>         only shared for keycloak and s3, dedicated for the others (default)
  --as <alias>          env var prefix alias
`)
}

func showConfigHelp() {
	fmt.Print(`paas config — manage app environment variables

Commands:
  paas config -a <app>                list all config vars
  paas config:get -a <app> KEY        get a single value
  paas config:set -a <app> KEY=VALUE  set one or more vars
  paas config:unset -a <app> KEY      remove one or more vars

Flags:
  -a, --app NAME    target app (required)
  --json            output as JSON
`)
}

func showContextHelp() {
	fmt.Print(`paas context — manage CLI defaults

Commands:
  paas context                              show current defaults
  paas context:set -k <kubeconfig>          set default kubeconfig
  paas context:set -p <project>             set default project
  paas context:set --contracts-dir <path>   set contracts directory
`)
}

func showAuthHelp() {
	fmt.Print(`paas auth — manage API authentication context

Commands:
  paas auth login --api-url <url> --token <token>  store static API token locally
  paas auth login --oidc --issuer <url> --client-id paas-cli --api-url <url>
                                                   login with OIDC Device Authorization Flow
  paas auth status                                 show current auth mode
  paas auth local                                  switch back to local kubeconfig mode
  paas auth logout                                 remove local API auth context
  paas auth token                                  print raw token for scripting
  paas auth whoami                                 call /api/me with stored bearer token

Environment:
  PAAS_API_URL              default API URL for login
  PAAS_TOKEN                default token for static-token login
  PAAS_OIDC_ISSUER          default OIDC issuer for --oidc login
  PAAS_OIDC_CLIENT_ID       default OIDC client id for --oidc login

Security:
  Local mode uses paas scripts, contracts, and kubeconfig.
  API token and OIDC modes store ~/.paas/auth.json with file mode 0600.
  OIDC mode uses the Device Authorization Flow; no client secret is stored.
`)
}
