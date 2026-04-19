package internal

import (
	"fmt"
	"os"
	"strings"
)

// ReadConfig parses env vars from an app contract YAML.
func ReadConfig(contractPath string) ([]EnvVar, error) {
	data, err := os.ReadFile(contractPath)
	if err != nil {
		return nil, fmt.Errorf("read contract: %w", err)
	}

	lines := strings.Split(string(data), "\n")
	var vars []EnvVar
	inEnv := false

	for i := 0; i < len(lines); i++ {
		line := lines[i]
		trimmed := strings.TrimSpace(line)

		if trimmed == "env:" {
			inEnv = true
			continue
		}

		if inEnv {
			// End of env block: non-indented line that isn't a list item
			if trimmed != "" && !strings.HasPrefix(line, " ") && !strings.HasPrefix(line, "\t") {
				break
			}

			if strings.HasPrefix(trimmed, "- name:") {
				name := strings.TrimSpace(strings.TrimPrefix(trimmed, "- name:"))
				name = strings.Trim(name, "\"'")
				ev := EnvVar{Name: name}

				// Look ahead for value or valueFrom
				for j := i + 1; j < len(lines); j++ {
					next := strings.TrimSpace(lines[j])
					if strings.HasPrefix(next, "value:") {
						ev.Value = strings.TrimSpace(strings.TrimPrefix(next, "value:"))
						ev.Value = strings.Trim(ev.Value, "\"'")
					} else if strings.HasPrefix(next, "- name:") || (next != "" && !strings.HasPrefix(lines[j], " ") && !strings.HasPrefix(lines[j], "\t")) {
						break
					}
				}
				vars = append(vars, ev)
			}
		}
	}
	return vars, nil
}

// SetConfig adds or updates an env var in the contract YAML.
func SetConfig(contractPath, key, value string) error {
	data, err := os.ReadFile(contractPath)
	if err != nil {
		return err
	}

	content := string(data)
	lines := strings.Split(content, "\n")

	// Find existing env var and update it
	inEnv := false
	for i := 0; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])

		if trimmed == "env:" {
			inEnv = true
			continue
		}

		if inEnv {
			if trimmed != "" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
				break
			}

			if strings.HasPrefix(trimmed, "- name:") {
				name := strings.TrimSpace(strings.TrimPrefix(trimmed, "- name:"))
				name = strings.Trim(name, "\"'")
				if name == key {
					// Found it — update value on next line
					for j := i + 1; j < len(lines); j++ {
						next := strings.TrimSpace(lines[j])
						if strings.HasPrefix(next, "value:") {
							// Determine indentation
							indent := lines[j][:len(lines[j])-len(strings.TrimLeft(lines[j], " \t"))]
							lines[j] = indent + "value: " + quoteIfNeeded(value)
							return os.WriteFile(contractPath, []byte(strings.Join(lines, "\n")), 0o644)
						}
						if strings.HasPrefix(next, "- name:") || (next != "" && !strings.HasPrefix(lines[j], " ") && !strings.HasPrefix(lines[j], "\t")) {
							break
						}
					}
				}
			}
		}
	}

	// Not found — need to append to env block (or create it)
	envIdx := -1
	for i, line := range lines {
		if strings.TrimSpace(line) == "env:" {
			envIdx = i
			break
		}
	}

	entry := fmt.Sprintf("  - name: %s\n    value: %s", key, quoteIfNeeded(value))

	if envIdx == -1 {
		// No env block — add it at the end
		content = strings.TrimRight(content, "\n") + "\nenv:\n" + entry + "\n"
	} else {
		// Find insertion point: after last env entry
		insertAt := envIdx + 1
		for insertAt < len(lines) {
			trimmed := strings.TrimSpace(lines[insertAt])
			if trimmed == "" || strings.HasPrefix(lines[insertAt], " ") || strings.HasPrefix(lines[insertAt], "\t") {
				insertAt++
			} else {
				break
			}
		}
		// Insert before insertAt
		before := strings.Join(lines[:insertAt], "\n")
		after := strings.Join(lines[insertAt:], "\n")
		content = before + "\n" + entry + "\n" + after
	}

	return os.WriteFile(contractPath, []byte(content), 0o644)
}

// UnsetConfig removes an env var from the contract YAML.
func UnsetConfig(contractPath, key string) error {
	data, err := os.ReadFile(contractPath)
	if err != nil {
		return err
	}

	lines := strings.Split(string(data), "\n")
	var result []string
	inEnv := false
	skip := false

	for i := 0; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])

		if trimmed == "env:" {
			inEnv = true
			result = append(result, lines[i])
			continue
		}

		if inEnv {
			if trimmed != "" && !strings.HasPrefix(lines[i], " ") && !strings.HasPrefix(lines[i], "\t") {
				inEnv = false
			}
		}

		if inEnv && strings.HasPrefix(trimmed, "- name:") {
			name := strings.TrimSpace(strings.TrimPrefix(trimmed, "- name:"))
			name = strings.Trim(name, "\"'")
			if name == key {
				skip = true
				continue
			}
			skip = false
		}

		if skip && inEnv && !strings.HasPrefix(trimmed, "- name:") {
			continue
		}
		if skip && strings.HasPrefix(trimmed, "- name:") {
			skip = false
		}

		result = append(result, lines[i])
	}

	// Remove empty env: block if no entries remain
	var cleaned []string
	for i, line := range result {
		trimmed := strings.TrimSpace(line)
		if trimmed == "env:" {
			// Check if next non-empty line is indented (an entry)
			hasEntries := false
			for j := i + 1; j < len(result); j++ {
				next := strings.TrimSpace(result[j])
				if next == "" {
					continue
				}
				if strings.HasPrefix(result[j], " ") || strings.HasPrefix(result[j], "\t") {
					hasEntries = true
				}
				break
			}
			if !hasEntries {
				continue // skip empty env: line
			}
		}
		cleaned = append(cleaned, line)
	}

	return os.WriteFile(contractPath, []byte(strings.Join(cleaned, "\n")), 0o644)
}

func quoteIfNeeded(s string) string {
	if strings.ContainsAny(s, " :{}[]#&*!|>'\",@`") {
		return `"` + strings.ReplaceAll(s, `"`, `\"`) + `"`
	}
	return s
}
