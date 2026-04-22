package internal

import (
	"encoding/json"
	"fmt"
	"strings"
)

// FormatTable prints a simple aligned table.
func FormatTable(headers []string, rows [][]string) string {
	if len(rows) == 0 {
		return ""
	}

	widths := make([]int, len(headers))
	for i, h := range headers {
		widths[i] = len(h)
	}
	for _, row := range rows {
		for i, cell := range row {
			if i < len(widths) && len(cell) > widths[i] {
				widths[i] = len(cell)
			}
		}
	}

	var b strings.Builder
	for i, h := range headers {
		if i > 0 {
			b.WriteString("  ")
		}
		b.WriteString(pad(h, widths[i]))
	}
	b.WriteByte('\n')

	for _, row := range rows {
		for i, cell := range row {
			if i > 0 {
				b.WriteString("  ")
			}
			if i < len(widths) {
				b.WriteString(pad(cell, widths[i]))
			} else {
				b.WriteString(cell)
			}
		}
		b.WriteByte('\n')
	}
	return b.String()
}

func pad(s string, width int) string {
	if len(s) >= width {
		return s
	}
	return s + strings.Repeat(" ", width-len(s))
}

// FormatKeyValue prints key-value pairs aligned.
func FormatKeyValue(pairs [][2]string) string {
	maxKey := 0
	for _, p := range pairs {
		if len(p[0]) > maxKey {
			maxKey = len(p[0])
		}
	}
	var b strings.Builder
	for _, p := range pairs {
		b.WriteString(pad(p[0]+":", maxKey+1))
		b.WriteString("  ")
		b.WriteString(p[1])
		b.WriteByte('\n')
	}
	return b.String()
}

// ── Formatters for specific command outputs ──

func FormatPs(data []byte) string {
	var payload struct {
		Items []struct {
			Name              string `json:"name"`
			Namespace         string `json:"namespace"`
			Replicas          int    `json:"replicas"`
			ReadyReplicas     int    `json:"readyReplicas"`
			AvailableReplicas int    `json:"availableReplicas"`
			Image             string `json:"image"`
			Status            string `json:"status"`
		} `json:"items"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}

	headers := []string{"NAME", "NAMESPACE", "READY", "STATUS", "IMAGE"}
	var rows [][]string
	for _, item := range payload.Items {
		ready := fmt.Sprintf("%d/%d", item.ReadyReplicas, item.Replicas)
		img := shortImage(item.Image)
		rows = append(rows, []string{item.Name, item.Namespace, ready, item.Status, img})
	}
	return FormatTable(headers, rows)
}

func FormatAppInfo(data []byte) string {
	var info map[string]interface{}
	if err := json.Unmarshal(data, &info); err != nil {
		return string(data)
	}

	var pairs [][2]string
	addPair := func(key, jkey string) {
		if v, ok := info[jkey]; ok && v != nil {
			pairs = append(pairs, [2]string{key, fmt.Sprintf("%v", v)})
		}
	}

	name, _ := info["name"].(string)
	var b strings.Builder
	b.WriteString("=== " + name + "\n")

	addPair("Namespace", "namespace")
	addPair("Image", "image")
	addPair("Port", "port")
	addPair("Replicas", "replicas")
	addPair("Status", "status")
	addPair("URL", "url")
	addPair("Profile", "profile")
	addPair("Health Path", "healthPath")
	addPair("Contract", "contract")

	b.WriteString(FormatKeyValue(pairs))

	if warnings, ok := info["warnings"].([]interface{}); ok && len(warnings) > 0 {
		b.WriteString("\n=== Warnings\n")
		for _, w := range warnings {
			b.WriteString("  ! " + fmt.Sprintf("%v", w) + "\n")
		}
	}

	return b.String()
}

func FormatProjects(data []byte) string {
	var payload struct {
		Items []struct {
			Name              string `json:"name"`
			Scope             string `json:"scope"`
			ProjectName       string `json:"projectName"`
			CreationTimestamp  string `json:"creationTimestamp"`
		} `json:"items"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}

	headers := []string{"NAME", "SCOPE", "NAMESPACE"}
	var rows [][]string
	for _, item := range payload.Items {
		scope := item.Scope
		if scope == "" {
			scope = "-"
		}
		ns := item.ProjectName
		if ns == "" {
			ns = item.Name
		}
		rows = append(rows, []string{item.Name, scope, ns})
	}
	return FormatTable(headers, rows)
}

func FormatProjectInfo(data []byte) string {
	var info map[string]interface{}
	if err := json.Unmarshal(data, &info); err != nil {
		return string(data)
	}

	name, _ := info["name"].(string)
	var b strings.Builder
	b.WriteString("=== " + name + "\n")

	var pairs [][2]string
	addPair := func(label, key string) {
		if v, ok := info[key]; ok && v != nil {
			pairs = append(pairs, [2]string{label, fmt.Sprintf("%v", v)})
		}
	}
	addPair("Namespace", "namespace")
	addPair("Scope", "scope")
	addPair("Status", "status")
	addPair("Contract", "contract")
	b.WriteString(FormatKeyValue(pairs))

	if apps, ok := info["apps"].([]interface{}); ok && len(apps) > 0 {
		b.WriteString("\n=== Apps\n")
		for _, a := range apps {
			b.WriteString("  - " + fmt.Sprintf("%v", a) + "\n")
		}
	}

	if services, ok := info["services"].(map[string]interface{}); ok && len(services) > 0 {
		b.WriteString("\n=== Services\n")
		for svc, mode := range services {
			b.WriteString(fmt.Sprintf("  %-15s %v\n", svc, mode))
		}
	}

	return b.String()
}

func FormatServiceInfo(data []byte) string {
	var info map[string]interface{}
	if err := json.Unmarshal(data, &info); err != nil {
		return string(data)
	}

	label, _ := info["label"].(string)
	var b strings.Builder
	b.WriteString("=== " + label + "\n")

	var pairs [][2]string
	addPair := func(l, key string) {
		if v, ok := info[key]; ok && v != nil {
			pairs = append(pairs, [2]string{l, fmt.Sprintf("%v", v)})
		}
	}
	addPair("Category", "category")
	addPair("Mode", "mode")
	addPair("Status", "status")
	addPair("Namespace", "namespace")
	b.WriteString(FormatKeyValue(pairs))

	if conn, ok := info["connection"].(map[string]interface{}); ok {
		b.WriteString("\n=== Connection\n")
		var cp [][2]string
		for k, v := range conn {
			cp = append(cp, [2]string{k, fmt.Sprintf("%v", v)})
		}
		b.WriteString(FormatKeyValue(cp))
	}

	if vars, ok := info["connectionVars"].([]interface{}); ok && len(vars) > 0 {
		b.WriteString("\n=== Environment Variables\n")
		for _, v := range vars {
			b.WriteString("  " + fmt.Sprintf("%v", v) + "\n")
		}
	}

	if attached, ok := info["attachedApps"].([]interface{}); ok && len(attached) > 0 {
		b.WriteString("\n=== Attached Apps\n")
		for _, a := range attached {
			b.WriteString("  - " + fmt.Sprintf("%v", a) + "\n")
		}
	}

	return b.String()
}

func FormatServices(data []byte) string {
	var info map[string]interface{}
	if err := json.Unmarshal(data, &info); err != nil {
		return string(data)
	}

	services, ok := info["services"].(map[string]interface{})
	if !ok || len(services) == 0 {
		return "No services configured.\n"
	}

	headers := []string{"SERVICE", "MODE"}
	var rows [][]string
	for svc, val := range services {
		mode := "-"
		if m, ok := val.(string); ok {
			mode = m
		} else if m, ok := val.(map[string]interface{}); ok {
			if md, ok := m["mode"].(string); ok {
				mode = md
			}
		}
		rows = append(rows, []string{svc, mode})
	}
	return FormatTable(headers, rows)
}

func FormatDoctor(data []byte) string {
	var payload struct {
		Name          string `json:"name"`
		OverallStatus string `json:"overallStatus"`
		Steps         []struct {
			Name    string `json:"name"`
			Status  string `json:"status"`
			Message string `json:"message"`
		} `json:"steps"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}

	var b strings.Builder
	b.WriteString("=== " + payload.Name + " doctor (" + payload.OverallStatus + ")\n\n")
	for _, s := range payload.Steps {
		icon := "ok"
		switch s.Status {
		case "warn":
			icon = "!!"
		case "error":
			icon = "FAIL"
		}
		b.WriteString(fmt.Sprintf("  [%-4s] %s — %s\n", icon, s.Name, s.Message))
	}
	return b.String()
}

func FormatEvents(data []byte) string {
	var payload struct {
		Events []struct {
			Type      string `json:"type"`
			Reason    string `json:"reason"`
			Message   string `json:"message"`
			Count     int    `json:"count"`
			Timestamp string `json:"lastTimestamp"`
		} `json:"events"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}
	if len(payload.Events) == 0 {
		return "No events.\n"
	}

	headers := []string{"TYPE", "REASON", "MESSAGE", "COUNT"}
	var rows [][]string
	for _, e := range payload.Events {
		typ := e.Type
		if typ == "" {
			typ = "-"
		}
		msg := e.Message
		if len(msg) > 80 {
			msg = msg[:77] + "..."
		}
		rows = append(rows, []string{typ, e.Reason, msg, fmt.Sprintf("%d", e.Count)})
	}
	return FormatTable(headers, rows)
}

func FormatDiff(data []byte) string {
	var payload struct {
		HasChanges bool   `json:"hasChanges"`
		Diff       string `json:"diff"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}
	if !payload.HasChanges {
		return "No changes.\n"
	}
	return payload.Diff + "\n"
}

func FormatStatus(data []byte) string {
	var info struct {
		Name   string `json:"name"`
		Status string `json:"status"`
		Pods   []struct {
			Name            string `json:"name"`
			Phase           string `json:"phase"`
			ReadyContainers int    `json:"readyContainers"`
			TotalContainers int    `json:"totalContainers"`
			RestartCount    int    `json:"restartCount"`
			NodeName        string `json:"nodeName"`
		} `json:"pods"`
		Deployments []struct {
			Name          string `json:"name"`
			Replicas      int    `json:"replicas"`
			ReadyReplicas int    `json:"readyReplicas"`
			Image         string `json:"image"`
		} `json:"deployments"`
		Services []struct {
			Name string `json:"name"`
			Type string `json:"type"`
		} `json:"services"`
		Ingresses []struct {
			Name  string   `json:"name"`
			Hosts []string `json:"hosts"`
		} `json:"ingresses"`
	}
	if err := json.Unmarshal(data, &info); err != nil {
		return string(data)
	}

	var b strings.Builder
	b.WriteString("=== " + info.Name + " (" + info.Status + ")\n\n")

	if len(info.Deployments) > 0 {
		headers := []string{"DEPLOYMENT", "READY", "IMAGE"}
		var rows [][]string
		for _, d := range info.Deployments {
			ready := fmt.Sprintf("%d/%d", d.ReadyReplicas, d.Replicas)
			rows = append(rows, []string{d.Name, ready, shortImage(d.Image)})
		}
		b.WriteString(FormatTable(headers, rows))
		b.WriteByte('\n')
	}

	if len(info.Pods) > 0 {
		headers := []string{"POD", "STATUS", "READY", "RESTARTS", "NODE"}
		var rows [][]string
		for _, p := range info.Pods {
			ready := fmt.Sprintf("%d/%d", p.ReadyContainers, p.TotalContainers)
			rows = append(rows, []string{p.Name, p.Phase, ready, fmt.Sprintf("%d", p.RestartCount), p.NodeName})
		}
		b.WriteString(FormatTable(headers, rows))
		b.WriteByte('\n')
	}

	if len(info.Services) > 0 {
		for _, s := range info.Services {
			b.WriteString(fmt.Sprintf("Service: %s (%s)\n", s.Name, s.Type))
		}
	}

	if len(info.Ingresses) > 0 {
		for _, ing := range info.Ingresses {
			b.WriteString(fmt.Sprintf("Ingress: %s → %s\n", ing.Name, strings.Join(ing.Hosts, ", ")))
		}
	}

	return b.String()
}

func FormatAction(data []byte) string {
	var payload map[string]interface{}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}

	// Handle validate response: {"valid": true/false, "errors": [...]}
	if valid, ok := payload["valid"]; ok {
		if v, _ := valid.(bool); v {
			return "Valid.\n"
		}
		if errs, ok := payload["errors"].([]interface{}); ok && len(errs) > 0 {
			var b strings.Builder
			b.WriteString("Validation errors:\n")
			for _, e := range errs {
				b.WriteString("  - " + fmt.Sprintf("%v", e) + "\n")
			}
			return b.String()
		}
		return "Invalid.\n"
	}

	// Handle standard action response: {"success": true/false, "output": "...", "error": "..."}
	if success, ok := payload["success"]; ok {
		if s, _ := success.(bool); s {
			if output, ok := payload["output"].(string); ok && output != "" {
				return output + "\n"
			}
			return "Done.\n"
		}
	}
	if errMsg, ok := payload["error"].(string); ok && errMsg != "" {
		return "Error: " + errMsg + "\n"
	}

	// Handle render response: {"files": [...]}
	if files, ok := payload["files"].([]interface{}); ok {
		return fmt.Sprintf("Rendered %d file(s).\n", len(files))
	}

	return "Done.\n"
}

func FormatLogs(data []byte) string {
	var payload struct {
		Lines []string `json:"lines"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return string(data)
	}
	if len(payload.Lines) == 0 {
		return "No log entries.\n"
	}
	return strings.Join(payload.Lines, "\n") + "\n"
}

func FormatConfig(envVars []EnvVar) string {
	if len(envVars) == 0 {
		return "No config vars set.\n"
	}
	var b strings.Builder
	b.WriteString("=== Config Vars\n")
	for _, e := range envVars {
		if e.Value != "" {
			b.WriteString(fmt.Sprintf("%-30s %s\n", e.Name+":", e.Value))
		} else if e.SecretRef != "" {
			b.WriteString(fmt.Sprintf("%-30s (from secret %s.%s)\n", e.Name+":", e.SecretRef, e.SecretKey))
		}
	}
	return b.String()
}

// EnvVar represents an env entry from contract YAML.
type EnvVar struct {
	Name      string
	Value     string
	SecretRef string
	SecretKey string
}

// FormatTopology prints an ASCII topology graph for a project.
func FormatTopology(topo *ProjectTopology) string {
	var b strings.Builder
	b.WriteString("=== " + topo.Name + " (" + topo.Namespace + ")\n\n")

	if len(topo.Apps) == 0 && len(topo.Services) == 0 {
		b.WriteString("  No apps or services configured.\n")
		return b.String()
	}

	// Find max app name length for alignment
	maxName := 0
	for _, app := range topo.Apps {
		if len(app.Name) > maxName {
			maxName = len(app.Name)
		}
	}

	// Apps section
	if len(topo.Apps) > 0 {
		for _, app := range topo.Apps {
			exposure := app.Exposure
			line := fmt.Sprintf("  %-*s (%s)", maxName, app.Name, exposure)

			var connections []string
			for _, dep := range app.DependsOn {
				connections = append(connections, "depends: "+dep)
			}
			for _, svc := range app.AttachedServices {
				// Find mode
				mode := ""
				for _, s := range topo.Services {
					if s.Name == svc {
						mode = s.Mode
						break
					}
				}
				if mode != "" {
					connections = append(connections, svc+" ("+mode+")")
				} else {
					connections = append(connections, svc)
				}
			}

			if len(connections) > 0 {
				line += "  --> " + strings.Join(connections, ", ")
			}
			b.WriteString(line + "\n")
		}
	}

	// Services section
	if len(topo.Services) > 0 {
		b.WriteString("\n  Services:\n")
		for _, svc := range topo.Services {
			b.WriteString(fmt.Sprintf("    %-15s %s\n", svc.Name, svc.Mode))
		}
	}

	return b.String()
}

// FormatProjectEnv prints resolved env var wiring from services to apps.
func FormatProjectEnv(topo *ProjectTopology) string {
	wiring := BuildEnvWiring(topo)

	if len(wiring) == 0 {
		if len(topo.Services) == 0 {
			return "No services configured.\n"
		}
		return "No apps attached to services.\n"
	}

	// Group by app
	appWiring := make(map[string][]ServiceEnvWiring)
	var appOrder []string
	seen := make(map[string]bool)
	for _, w := range wiring {
		if !seen[w.AppName] {
			appOrder = append(appOrder, w.AppName)
			seen[w.AppName] = true
		}
		appWiring[w.AppName] = append(appWiring[w.AppName], w)
	}

	var b strings.Builder
	for i, appName := range appOrder {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(appName + ":\n")
		for _, w := range appWiring[appName] {
			hint := ServiceConnectionHint(w.Service, w.Mode, topo.Namespace)
			source := fmt.Sprintf("(from: %s/%s)", w.Service, w.Mode)
			for _, v := range w.Vars {
				b.WriteString(fmt.Sprintf("  %-25s = %s %s\n", v, hint, source))
			}
		}
	}

	return b.String()
}

func shortImage(img string) string {
	// Shorten ghcr.io/org/name:tag → name:tag
	parts := strings.Split(img, "/")
	if len(parts) > 2 {
		return strings.Join(parts[len(parts)-1:], "/")
	}
	return img
}
