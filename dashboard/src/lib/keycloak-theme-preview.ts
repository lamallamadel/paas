import fs from "fs";
import path from "path";
import yaml from "js-yaml";
import { getProjectContractPath } from "./contracts";
import { repoRoot } from "./runtime-config";

type Dict = Record<string, unknown>;

export interface KeycloakThemePreviewPayload {
  project: string;
  appName?: string | null;
  themeName: string;
  realmTheme: {
    login?: string | null;
    account?: string | null;
    email?: string | null;
  };
  clientTheme: {
    login?: string | null;
  };
  palette: {
    primary: string;
    accent: string;
  };
  assets: {
    logo?: {
      path: string;
      dataUrl: string;
    } | null;
    favicon?: {
      path: string;
      dataUrl: string;
    } | null;
  };
  source: {
    type?: string | null;
    path?: string | null;
  };
  warnings: string[];
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_IMAGE_EXTENSIONS: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function asDict(value: unknown): Dict {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Dict)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeRepoPath(relativePath: string): string | null {
  const resolved = path.resolve(repoRoot, relativePath);
  const root = path.resolve(repoRoot);

  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    return null;
  }

  return resolved;
}

function readAssetDataUrl(
  relativePath: string | null,
  field: string,
  warnings: string[]
): { path: string; dataUrl: string } | null {
  if (!relativePath) return null;

  const resolved = safeRepoPath(relativePath);

  if (!resolved) {
    warnings.push(`${field}: path escapes repo root`);
    return null;
  }

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    warnings.push(`${field}: file not found: ${relativePath}`);
    return null;
  }

  const ext = path.extname(resolved).toLowerCase();
  const mime = SAFE_IMAGE_EXTENSIONS[ext];

  if (!mime) {
    warnings.push(`${field}: unsupported preview asset extension ${ext}`);
    return null;
  }

  const data = fs.readFileSync(resolved).toString("base64");

  return {
    path: relativePath,
    dataUrl: `data:${mime};base64,${data}`,
  };
}

function findApp(project: Dict, appName?: string | null): Dict | null {
  if (!appName) return null;

  const apps = Array.isArray(project.apps) ? project.apps : [];

  for (const app of apps) {
    const appDict = asDict(app);
    if (asString(appDict.name) === appName) {
      return appDict;
    }
  }

  return null;
}

function findAttachedKeycloakTheme(app: Dict | null): string | null {
  if (!app) return null;

  const attachedServices = Array.isArray(app.attachedServices)
    ? app.attachedServices
    : [];

  for (const attached of attachedServices) {
    const attachedDict = asDict(attached);

    if (asString(attachedDict.service) !== "keycloak") {
      continue;
    }

    const params = asDict(attachedDict.params);
    const theme = asDict(params.theme);

    return asString(theme.login);
  }

  return null;
}

export function getKeycloakThemePreview(
  projectName: string,
  options: { appName?: string | null } = {}
): KeycloakThemePreviewPayload {
  const contractPath = getProjectContractPath(projectName);

  if (!contractPath) {
    throw new Error(`Project contract not found: ${projectName}`);
  }

  const absoluteContractPath = path.resolve(repoRoot, contractPath);
  const raw = fs.readFileSync(absoluteContractPath, "utf-8");
  const project = asDict(yaml.load(raw));
  const services = asDict(project.services);
  const keycloak = asDict(services.keycloak);
  const theme = asDict(keycloak.theme);
  const palette = asDict(theme.palette);
  const assets = asDict(theme.assets);
  const source = asDict(theme.source);
  const warnings: string[] = [];

  const projectValue = asString(project.name) || projectName;
  const realmLoginTheme = asString(theme.login);
  const app = findApp(project, options.appName || null);
  const clientLoginTheme = findAttachedKeycloakTheme(app);

  if (options.appName && !app) {
    warnings.push(`app not found in project contract: ${options.appName}`);
  }

  const primaryCandidate = asString(palette.primary) || "#1f2937";
  const accentCandidate = asString(palette.accent) || "#2563eb";

  const primary = HEX_RE.test(primaryCandidate) ? primaryCandidate : "#1f2937";
  const accent = HEX_RE.test(accentCandidate) ? accentCandidate : "#2563eb";

  if (primary !== primaryCandidate) {
    warnings.push("services.keycloak.theme.palette.primary is invalid; preview used fallback");
  }

  if (accent !== accentCandidate) {
    warnings.push("services.keycloak.theme.palette.accent is invalid; preview used fallback");
  }

  const logoPath = asString(assets.logo);
  const faviconPath = asString(assets.favicon);
  const themeName = clientLoginTheme || realmLoginTheme || `${projectValue}-theme`;

  return {
    project: projectValue,
    appName: options.appName || null,
    themeName,
    realmTheme: {
      login: realmLoginTheme,
      account: asString(theme.account),
      email: asString(theme.email),
    },
    clientTheme: {
      login: clientLoginTheme,
    },
    palette: {
      primary,
      accent,
    },
    assets: {
      logo: readAssetDataUrl(logoPath, "services.keycloak.theme.assets.logo", warnings),
      favicon: readAssetDataUrl(faviconPath, "services.keycloak.theme.assets.favicon", warnings),
    },
    source: {
      type: asString(source.type),
      path: asString(source.path),
    },
    warnings,
  };
}
