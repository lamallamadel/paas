package internal

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ResolveApp finds the contract path for an app by name.
func ResolveApp(name, contractsDir string) (string, error) {
	matches, err := scanContracts(contractsDir, ".app.yaml")
	if err != nil {
		return "", err
	}
	if path, ok := matches[name]; ok {
		return path, nil
	}
	return "", fmt.Errorf("app '%s' not found. Available: %s", name, joinNames(matches))
}

// ResolveProject finds the contract path for a project by name.
func ResolveProject(name, contractsDir string) (string, error) {
	matches, err := scanContracts(contractsDir, ".project.yaml")
	if err != nil {
		return "", err
	}
	if path, ok := matches[name]; ok {
		return path, nil
	}
	return "", fmt.Errorf("project '%s' not found. Available: %s", name, joinNames(matches))
}

// ListAppNames returns all available app names.
func ListAppNames(contractsDir string) []string {
	matches, err := scanContracts(contractsDir, ".app.yaml")
	if err != nil {
		return nil
	}
	return sortedKeys(matches)
}

// ListProjectNames returns all available project names.
func ListProjectNames(contractsDir string) []string {
	matches, err := scanContracts(contractsDir, ".project.yaml")
	if err != nil {
		return nil
	}
	return sortedKeys(matches)
}

// scanContracts reads all files matching suffix in dir, extracts name: field.
func scanContracts(dir, suffix string) (map[string]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("cannot read contracts dir %s: %w", dir, err)
	}
	result := make(map[string]string)
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), suffix) {
			continue
		}
		path := filepath.Join(dir, e.Name())
		name := extractName(path)
		if name != "" {
			result[name] = path
		}
	}
	return result, nil
}

// extractName reads the name: field from the first 10 lines of a YAML file.
func extractName(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	for i, line := range strings.Split(string(data), "\n") {
		if i > 10 {
			break
		}
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "name:") {
			val := strings.TrimPrefix(line, "name:")
			val = strings.TrimSpace(val)
			val = strings.Trim(val, "\"'")
			return val
		}
	}
	return ""
}

func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	// Simple sort
	for i := 0; i < len(keys); i++ {
		for j := i + 1; j < len(keys); j++ {
			if keys[j] < keys[i] {
				keys[i], keys[j] = keys[j], keys[i]
			}
		}
	}
	return keys
}

func joinNames(m map[string]string) string {
	names := sortedKeys(m)
	if len(names) == 0 {
		return "(none found)"
	}
	return strings.Join(names, ", ")
}
