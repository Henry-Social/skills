// Generates every client's plugin manifest and MCP config from
// plugin.config.json, so one edit reaches Claude Code, Codex, Cursor and
// Devin. `bun scripts/build.ts` writes them; `--zip` instead packs each skill
// into dist/henry-<skill>.zip for upload to Claude.ai and ChatGPT.
// validate.ts calls renderFiles() and fails when a checked-in file is stale.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

interface PluginConfig {
  name: string;
  displayName: string;
  marketplace: string;
  marketplaceDescription: string;
  version: string;
  description: string;
  shortDescription: string;
  longDescription: string;
  author: { name: string; email: string; url: string };
  homepage: string;
  repository: string;
  license: string;
  keywords: string[];
  category: string;
  defaultPrompts: string[];
  mcp: { server: string; url: string; keyEnv: string };
}

/**
 * Reads plugin.config.json, the single source for plugin metadata.
 */
export function readConfig(): PluginConfig {
  return JSON.parse(
    readFileSync(join(root, "plugin.config.json"), "utf8"),
  ) as PluginConfig;
}

/**
 * Renders every generated file as repo-relative path → file contents.
 */
export function renderFiles(
  c: PluginConfig = readConfig(),
): Map<string, string> {
  const owner = { name: c.author.name, email: c.author.email };
  const files: Record<string, unknown> = {
    // Claude Code. No version: updates key off the git SHA, so every mirror
    // sync reaches installed users.
    ".claude-plugin/plugin.json": {
      name: c.name,
      description: c.description,
      license: c.license,
      author: c.author,
    },
    ".claude-plugin/marketplace.json": {
      name: c.marketplace,
      metadata: { description: c.marketplaceDescription },
      owner,
      plugins: [
        {
          name: c.name,
          source: "./",
          description: c.description,
          author: owner,
          homepage: c.homepage,
          repository: c.repository,
          license: c.license,
          keywords: c.keywords,
          category: c.category,
        },
      ],
    },
    // Claude Code: empty key falls back to the server's OAuth sign-in.
    ".mcp.json": {
      mcpServers: {
        [c.mcp.server]: {
          type: "http",
          url: c.mcp.url,
          headers: { "x-api-key": `\${${c.mcp.keyEnv}:-}` },
        },
      },
    },
    // Codex.
    ".codex-plugin/plugin.json": {
      name: c.name,
      version: c.version,
      description: c.description,
      author: c.author,
      homepage: c.homepage,
      repository: c.repository,
      license: c.license,
      keywords: c.keywords,
      skills: "./skills/",
      mcpServers: "./.mcp.codex.json",
      interface: {
        displayName: c.displayName,
        shortDescription: c.shortDescription,
        longDescription: c.longDescription,
        developerName: c.author.name,
        category: c.category,
        websiteURL: c.author.url,
        defaultPrompt: c.defaultPrompts,
      },
    },
    ".agents/plugins/marketplace.json": {
      name: c.marketplace,
      interface: { displayName: c.displayName },
      plugins: [
        {
          name: c.name,
          // Same-repo plugin: Codex resolves it inside the marketplace clone.
          source: { source: "local", path: "./" },
          // Codex accepts ON_INSTALL or ON_USE.
          policy: { installation: "AVAILABLE", authentication: "ON_USE" },
          category: c.category,
        },
      ],
    },
    ".mcp.codex.json": {
      [c.mcp.server]: { url: c.mcp.url, bearer_token_env_var: c.mcp.keyEnv },
    },
    // Cursor auto-discovers skills/ and mcp.json.
    ".cursor-plugin/plugin.json": {
      name: c.name,
      version: c.version,
      description: c.description,
      author: owner,
      homepage: c.homepage,
      repository: c.repository,
      license: c.license,
      keywords: c.keywords,
    },
    ".cursor-plugin/marketplace.json": {
      name: c.marketplace,
      owner,
      metadata: { description: c.marketplaceDescription },
      plugins: [{ name: c.name, source: "./", description: c.description }],
    },
    "mcp.json": {
      mcpServers: {
        [c.mcp.server]: {
          url: c.mcp.url,
          headers: { "x-api-key": `\${env:${c.mcp.keyEnv}}` },
        },
      },
    },
    // Devin auto-discovers skills/; the ${NAME} header becomes a credential
    // field on the install form.
    ".devin-plugin/plugin.json": {
      name: c.name,
      displayName: c.displayName,
      description: c.longDescription,
      shortDescription: c.shortDescription,
      setup: {
        notice:
          "Needs a Henry API key: create an app at app.henrylabs.ai and copy its key from Developer settings. Start with a sandbox key.",
      },
      homepage: c.homepage,
      repository: c.repository,
      keywords: c.keywords,
      mcpServers: {
        [c.mcp.server]: {
          url: c.mcp.url,
          headers: { "x-api-key": `\${${c.mcp.keyEnv}}` },
        },
      },
    },
  };
  return new Map(
    Object.entries(files).map(([path, json]) => [
      path,
      `${JSON.stringify(json, null, 2)}\n`,
    ]),
  );
}

/**
 * Packs each skill folder into dist/<plugin>-<skill>.zip, the shape Claude.ai
 * and ChatGPT skill upload expect (one top-level folder holding SKILL.md).
 */
function zipSkills(name: string): void {
  const dist = join(root, "dist");
  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist);
  const skills = readdirSync(join(root, "skills"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const staging = join(dist, ".staging");
  for (const skill of skills) {
    cpSync(join(root, "skills", skill), join(staging, skill), {
      recursive: true,
    });
    // Claude.ai rejects frontmatter keys outside the Agent Skills spec;
    // disable-model-invocation is Claude Code-only.
    const skillMd = join(staging, skill, "SKILL.md");
    writeFileSync(
      skillMd,
      readFileSync(skillMd, "utf8").replace(
        /^disable-model-invocation:.*\n/m,
        "",
      ),
    );
    execFileSync("zip", ["-qrX", join(dist, `${name}-${skill}.zip`), skill], {
      cwd: staging,
    });
  }
  rmSync(staging, { recursive: true, force: true });
}

if (import.meta.main) {
  const config = readConfig();
  if (process.argv.includes("--zip")) {
    zipSkills(config.name);
  } else {
    for (const [path, contents] of renderFiles(config)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
  }
}
