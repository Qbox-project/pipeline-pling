#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const live = args.includes("--live");
const secretsFile = join(rootDir, ".secrets");
const varsFile = join(rootDir, ".vars");
// These workflows deliberately live outside .github/workflows so GitHub never
// registers them. act is always given an explicit path, so it does not care.
const workflowsDir = join(rootDir, "scripts", "act-workflows");
const fixturesDir = join(rootDir, "fixtures");

/** @type {{ label: string; description: string; workflow: string; fixture: string; event?: string }[]} */
const scenarios = [
  {
    label: "push",
    description: "default inputs — multi-commit push with linked authors",
    workflow: "discord-push.yml",
    fixture: "push.json",
  },
  {
    label: "push-anon",
    description: "default inputs — keyword anonymization (!anon)",
    workflow: "discord-push.yml",
    fixture: "push-anon.json",
  },
  {
    label: "push-coauthors",
    description: "default inputs — co-authored commits",
    workflow: "discord-push.yml",
    fixture: "push-coauthors.json",
  },
  {
    label: "push-name-anon",
    description: "name-anon-users — sender + authors anonymized, commits visible",
    workflow: "discord-push-name-anon.yml",
    fixture: "push-name-anon.json",
  },
  {
    label: "push-full-anon",
    description: "full-anon-users — mixed push with full commit redaction",
    workflow: "discord-push-full-anon.yml",
    fixture: "push-full-anon.json",
  },
  {
    label: "push-custom",
    description: "accent-color + use-sender-avatar/use-repo-username disabled",
    workflow: "discord-push-custom.yml",
    fixture: "push.json",
  },
  {
    label: "push-repo-name",
    description: "repo-name override — webhook username and header label",
    workflow: "discord-push-repo-name.yml",
    fixture: "push.json",
  },
  {
    label: "push-hide-links",
    description: "hide-links — plain text, no View changes button",
    workflow: "discord-push-hide-links.yml",
    fixture: "push-coauthors.json",
  },
  {
    label: "push-compact",
    description: "compact-mode — consecutive commits without descriptions or authors",
    workflow: "discord-push-compact.yml",
    fixture: "push-coauthors.json",
  },
  {
    label: "push-branch-colors-main",
    description: "branch-colors — green accent for main",
    workflow: "discord-push-branch-colors.yml",
    fixture: "push.json",
  },
  {
    label: "push-branch-colors-develop",
    description: "branch-colors — red accent for develop",
    workflow: "discord-push-branch-colors.yml",
    fixture: "push-branch-develop.json",
  },
  {
    label: "push-branch-colors-fix",
    description: "branch-colors — orange accent for fix/* glob",
    workflow: "discord-push-branch-colors.yml",
    fixture: "push-branch-fix.json",
  },
  {
    label: "pull-request-opened",
    description: "default inputs — opened pull request card",
    workflow: "discord-pull-request.yml",
    fixture: "pull-request-opened.json",
    event: "pull_request_target",
  },
  {
    label: "pull-request-merged",
    description: "default inputs — merged pull request card",
    workflow: "discord-pull-request.yml",
    fixture: "pull-request-merged.json",
    event: "pull_request_target",
  },
  {
    label: "issue-opened",
    description: "default inputs — opened issue card",
    workflow: "discord-issue.yml",
    fixture: "issue-opened.json",
    event: "issues",
  },
  {
    label: "issue-closed",
    description: "default inputs — issue closed as completed",
    workflow: "discord-issue.yml",
    fixture: "issue-closed.json",
    event: "issues",
  },
  {
    label: "issue-not-planned",
    description: "default inputs — issue closed as not planned (grey accent)",
    workflow: "discord-issue.yml",
    fixture: "issue-not-planned.json",
    event: "issues",
  },
];

function fail(message) {
  throw new Error(`act:test failed: ${message}`);
}

function selectScenarios(filters) {
  if (filters.length === 0) {
    return scenarios;
  }

  const selected = scenarios.filter((scenario) =>
    filters.some((filter) => scenario.label.includes(filter)),
  );

  if (selected.length === 0) {
    fail(
      [
        `no scenario label matched ${filters.join(", ")}.`,
        "Available labels:",
        ...scenarios.map((scenario) => `  ${scenario.label}`),
      ].join("\n"),
    );
  }

  return selected;
}

function runAct(scenario, workspace) {
  const workflowFile = join(workflowsDir, scenario.workflow);
  const fixturePath = join(fixturesDir, scenario.fixture);

  console.log(`\n=== act: ${scenario.label} ===`);
  console.log(`Scenario:  ${scenario.description}`);
  console.log(`Workflow:  ${workflowFile}`);
  console.log(`Fixture:   ${fixturePath}\n`);

  const result = spawnSync(
    "act",
    [
      scenario.event ?? "push",
      "-W",
      workflowFile,
      "--eventpath",
      fixturePath,
      "--rm",
      ...(live
        ? ["--secret-file", secretsFile, ...(existsSync(varsFile) ? ["--var-file", varsFile] : [])]
        : [
            "--network", "none",
            "--secret", "DISCORD_WEBHOOK_URL=https://discord.invalid/test",
            "--env", "NODE_OPTIONS=--import=./offline-webhook.mjs",
          ]),
    ],
    {
      cwd: workspace,
      stdio: live ? "inherit" : "pipe",
      encoding: "utf8",
    },
  );

  if (result.error) {
    fail(
      `could not run act (${result.error.message}). Install act: https://github.com/nektos/act`,
    );
  }

  if (!live) {
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
  }
  if (result.status !== 0) {
    fail(`act exited with status ${result.status} for scenario "${scenario.label}"`);
  }
  if (!live && !(result.stdout + result.stderr).includes("Verified offline webhook request.")) {
    fail(`no webhook request verified for scenario "${scenario.label}"`);
  }

  console.log(`\n=== passed: ${scenario.label} ===\n`);
}

if (live && !existsSync(secretsFile)) {
  fail(
    [
      "missing .secrets file.",
      "Create one from the example and add your Discord webhook URL:",
      "  Copy-Item .secrets.example .secrets",
      "  notepad .secrets",
      "The .secrets file is gitignored; do not commit real webhook URLs.",
    ].join("\n"),
  );
}

const selectedScenarios = selectScenarios(args.filter((arg) => arg !== "--live"));

for (const scenario of selectedScenarios) {
  const workflowFile = join(workflowsDir, scenario.workflow);
  const fixturePath = join(fixturesDir, scenario.fixture);

  if (!existsSync(workflowFile)) {
    fail(`missing workflow file: ${workflowFile}`);
  }

  if (!existsSync(fixturePath)) {
    fail(`missing fixture file: ${fixturePath}`);
  }
}

console.log("Building dist...");
const buildResult = spawnSync("npm run build", { cwd: rootDir, stdio: "inherit", shell: true });

if (buildResult.error) {
  fail(`could not run npm run build (${buildResult.error.message})`);
}

if (buildResult.status !== 0) {
  fail(`npm run build exited with status ${buildResult.status}`);
}

console.log(live ? "Sending live Discord notifications." : "Checking webhook requests offline.");
console.log(`Scenarios (${selectedScenarios.length}):`);
for (const scenario of selectedScenarios) {
  console.log(`  - ${scenario.label}: ${scenario.description}`);
}

// act copies the checkout into a container. Stage only the runnable action
// and the test configuration, keeping credentials and the Git directory out.
const stagingDir = join(rootDir, ".act");
mkdirSync(stagingDir, { recursive: true });
const workspace = mkdtempSync(join(stagingDir, "run-"));
try {
  mkdirSync(join(workspace, "dist"));
  for (const file of [".actrc", "action.yml", "dist/index.js"]) {
    copyFileSync(join(rootDir, file), join(workspace, file));
  }
  if (!live) {
    copyFileSync(join(rootDir, "scripts/offline-webhook.mjs"), join(workspace, "offline-webhook.mjs"));
  }
  for (const scenario of selectedScenarios) {
    runAct(scenario, workspace);
  }
} finally {
  rmSync(workspace, { recursive: true, force: true });
}

console.log("All act scenarios passed.");
