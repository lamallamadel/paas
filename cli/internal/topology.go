package internal

import (
	"os"
	"slices"
	"strings"
)

// ProjectTopology represents the parsed topology from a project contract.
type ProjectTopology struct {
	Name      string
	Scope     string
	Namespace string
	Apps      []TopologyApp
	Services  []TopologyService
}

// TopologyApp represents an app in the topology.
type TopologyApp struct {
	Name             string
	Exposure         string // public, internal, none
	Ingress          string
	Port             string
	AttachedServices []string
	DependsOn        []string
}

// TopologyService represents a service in the topology.
type TopologyService struct {
	Name string
	Mode string // shared, dedicated, none
}

// ServiceEnvWiring represents the env var wiring from a service to an app.
type ServiceEnvWiring struct {
	AppName  string
	Service  string
	Mode     string
	Vars     []string
}

// SERVICE_ENV_VARS maps service types to the environment variables they inject.
var serviceEnvVars = map[string][]string{
	"postgres": {"DATABASE_URL", "POSTGRES_HOST", "POSTGRES_PORT", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD"},
	"redis":    {"REDIS_URL", "REDIS_HOST", "REDIS_PORT"},
	"s3":       {"S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"},
	"nats":     {"NATS_URL", "NATS_HOST", "NATS_PORT"},
	"keycloak": {"KEYCLOAK_URL", "KEYCLOAK_REALM", "KEYCLOAK_CLIENT_ID", "KEYCLOAK_CLIENT_SECRET"},
}

// ParseProjectTopology reads a project contract YAML and extracts topology info.
func ParseProjectTopology(contractPath string) (*ProjectTopology, error) {
	data, err := os.ReadFile(contractPath)
	if err != nil {
		return nil, err
	}

	lines := strings.Split(string(data), "\n")
	topo := &ProjectTopology{}

	// First pass: extract top-level fields
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "name:") && !strings.HasPrefix(line, " ") && !strings.HasPrefix(line, "\t") {
			topo.Name = trimYamlValue(trimmed, "name:")
		}
		if strings.HasPrefix(trimmed, "scope:") && !strings.HasPrefix(line, " ") && !strings.HasPrefix(line, "\t") {
			topo.Scope = trimYamlValue(trimmed, "scope:")
		}
	}

	if topo.Scope == "" {
		topo.Scope = "project"
	}
	if topo.Scope == "platform" {
		topo.Namespace = "platform-" + topo.Name
	} else {
		topo.Namespace = "project-" + topo.Name
	}

	// Parse services block
	topo.Services = parseServices(lines)

	// Parse apps block
	topo.Apps = parseApps(lines)

	return topo, nil
}

func parseServices(lines []string) []TopologyService {
	var services []TopologyService
	inServices := false

	for i := 0; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])

		// Detect top-level "services:" block
		if trimmed == "services:" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
			inServices = true
			continue
		}

		if inServices {
			// End of services block: non-indented, non-empty line
			if trimmed != "" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
				break
			}

			// Service name: indented exactly 2 spaces, ends with ":"
			if strings.HasSuffix(trimmed, ":") && isIndent(lines[i], 2) {
				svcName := strings.TrimSuffix(trimmed, ":")
				mode := "none"

				// Look ahead for mode:
				for j := i + 1; j < len(lines); j++ {
					nextTrimmed := strings.TrimSpace(lines[j])
					if nextTrimmed == "" {
						continue
					}
					// Still in this service's block?
					if !isIndentAtLeast(lines[j], 4) {
						break
					}
					if strings.HasPrefix(nextTrimmed, "mode:") {
						mode = trimYamlValue(nextTrimmed, "mode:")
						break
					}
				}

				if mode != "none" {
					services = append(services, TopologyService{Name: svcName, Mode: mode})
				}
			}
		}
	}
	return services
}

func parseApps(lines []string) []TopologyApp {
	var apps []TopologyApp
	inApps := false

	for i := 0; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])

		// Detect top-level "apps:" block
		if trimmed == "apps:" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
			inApps = true
			continue
		}

		if inApps {
			// End of apps block: non-indented, non-empty line
			if trimmed != "" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
				break
			}

			// App entry: "  - name: <appname>" — must be at indent level 2 (direct child of apps:)
			if strings.HasPrefix(trimmed, "- name:") && isIndent(lines[i], 2) {
				app := TopologyApp{
					Name: trimYamlValue(trimmed, "- name:"),
				}

				// Look ahead for app properties at indent level 4+ (direct children of this app)
				for j := i + 1; j < len(lines); j++ {
					nextLine := lines[j]
					nextTrimmed := strings.TrimSpace(nextLine)

					// Next app entry at indent level 2 or end of block
					if nextTrimmed != "" && isIndent(nextLine, 2) && (strings.HasPrefix(nextTrimmed, "- name:") || strings.HasPrefix(nextTrimmed, "- ref:")) {
						break
					}
					if nextTrimmed != "" && !strings.HasPrefix(nextLine, " ") && !strings.HasPrefix(nextLine, "\t") {
						break
					}

					// Only process direct properties at indent level 4
					if !isIndentAtLeast(nextLine, 4) {
						continue
					}

					if strings.HasPrefix(nextTrimmed, "exposure:") && isIndent(nextLine, 4) {
						app.Exposure = trimYamlValue(nextTrimmed, "exposure:")
					}
					if strings.HasPrefix(nextTrimmed, "port:") && isIndent(nextLine, 4) {
						app.Port = trimYamlValue(nextTrimmed, "port:")
					}
					// host: lives under ingress: at indent 6
					if strings.HasPrefix(nextTrimmed, "host:") && isIndent(nextLine, 6) {
						app.Ingress = trimYamlValue(nextTrimmed, "host:")
					}
					if strings.HasPrefix(nextTrimmed, "dependsOn:") && isIndent(nextLine, 4) {
						// Parse inline array or look ahead for list items
						val := trimYamlValue(nextTrimmed, "dependsOn:")
						if val != "" {
							app.DependsOn = parseInlineArray(val)
						} else {
							for k := j + 1; k < len(lines); k++ {
								depLine := strings.TrimSpace(lines[k])
								if strings.HasPrefix(depLine, "- ") && !strings.Contains(depLine, ":") {
									dep := strings.TrimPrefix(depLine, "- ")
									dep = strings.TrimSpace(dep)
									dep = strings.Trim(dep, "\"'")
									app.DependsOn = append(app.DependsOn, dep)
								} else if depLine != "" {
									break
								}
							}
						}
					}
					// requires and attachedServices entries: "- service: <name>" at indent 6
					if strings.HasPrefix(nextTrimmed, "- service:") && isIndent(nextLine, 6) {
						svc := trimYamlValue(nextTrimmed, "- service:")
						if !slices.Contains(app.AttachedServices, svc) {
							app.AttachedServices = append(app.AttachedServices, svc)
						}
					}
				}

				// Determine exposure from ingress if not explicitly set
				if app.Exposure == "" {
					if app.Ingress != "" {
						app.Exposure = "public"
					} else {
						app.Exposure = "internal"
					}
				}

				apps = append(apps, app)
			}
		}
	}
	return apps
}

func trimYamlValue(line, prefix string) string {
	val := strings.TrimPrefix(line, prefix)
	val = strings.TrimSpace(val)
	val = strings.Trim(val, "\"'")
	return val
}

func isIndent(line string, spaces int) bool {
	if len(line) < spaces {
		return false
	}
	prefix := strings.Repeat(" ", spaces)
	return strings.HasPrefix(line, prefix) && (len(line) == spaces || line[spaces] != ' ')
}

func isIndentAtLeast(line string, spaces int) bool {
	prefix := strings.Repeat(" ", spaces)
	return strings.HasPrefix(line, prefix)
}

func parseInlineArray(s string) []string {
	// Handle [a, b, c] format
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "[") && strings.HasSuffix(s, "]") {
		s = s[1 : len(s)-1]
		parts := strings.Split(s, ",")
		var result []string
		for _, p := range parts {
			p = strings.TrimSpace(p)
			p = strings.Trim(p, "\"'")
			if p != "" {
				result = append(result, p)
			}
		}
		return result
	}
	return nil
}

// BuildEnvWiring builds the service-to-app env var wiring for a project.
func BuildEnvWiring(topo *ProjectTopology) []ServiceEnvWiring {
	// Build service mode lookup
	svcModes := make(map[string]string)
	for _, svc := range topo.Services {
		svcModes[svc.Name] = svc.Mode
	}

	var wiring []ServiceEnvWiring
	for _, app := range topo.Apps {
		for _, svc := range app.AttachedServices {
			mode := svcModes[svc]
			if mode == "" {
				mode = defaultServiceMode(svc)
			}
			vars := serviceEnvVars[svc]
			if vars == nil {
				vars = []string{strings.ToUpper(svc) + "_URL"}
			}
			wiring = append(wiring, ServiceEnvWiring{
				AppName: app.Name,
				Service: svc,
				Mode:    mode,
				Vars:    vars,
			})
		}
	}
	return wiring
}

// ServiceConnectionHint returns a human-readable connection hint for a service.
func ServiceConnectionHint(svc, mode, namespace string) string {
	switch {
	case svc == "keycloak":
		return "auth.platform-shared.svc"
	case mode == "shared":
		return "external"
	default:
		project := strings.TrimPrefix(strings.TrimPrefix(namespace, "project-"), "platform-")
		return project + "-" + svc + "." + namespace + ".svc"
	}
}
