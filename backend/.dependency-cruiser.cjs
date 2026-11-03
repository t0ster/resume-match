// @ts-check
// Deep-module enforcement for dependency-cruiser.
//
// Each package under the packages root (including endpoints/*) is a DEEP MODULE: a lot of behaviour
// behind a small interface. A package's PUBLIC SURFACE is its ENTRY POINTS:
// the files at the package root. Implementation lives in SUBFOLDERS and is
// private (by convention `lib/` for implementation and `tests/` for tests,
// though any subfolder is private). A package may expose several small entry
// points (index.ts, client.ts, server.ts, …); prefer that over one giant
// barrel index.
//
// Configure PACKAGES_ROOT and PACKAGE_LAYERS below.

/** Where packages live; endpoints/ groups the API and Restate packages. */
const PACKAGES_ROOT = "src/packages";

/**
 * Highest to lowest. Imports may skip layers, but never go upward or between peers.
 * A package may always import itself; cross-package imports use public entry points.
 */
const PACKAGE_LAYERS = [
  ["endpoints/api", "endpoints/restate"],
  ["job-processing", "handjob"],
  ["profile", "job-catalog"],
  ["matching-core", "job-sources", "todos"],
  [
    "db",
    "structured-resume",
    "classify",
    "job-scraper",
    "pdf-to-markdown",
    "structured-resume-v0",
    "structured-job",
  ],
];

// Fail at config load rather than silently leaving a package outside layer enforcement.
const { readdirSync } = require("node:fs");
const { resolve } = require("node:path");
const packageDirectories = readdirSync(resolve(__dirname, PACKAGES_ROOT), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) =>
    entry.name === "endpoints"
      ? readdirSync(resolve(__dirname, PACKAGES_ROOT, entry.name), { withFileTypes: true })
          .filter((child) => child.isDirectory())
          .map((child) => `${entry.name}/${child.name}`)
      : [entry.name],
  );
const assignedPackages = PACKAGE_LAYERS.flat();
const duplicatePackages = assignedPackages.filter(
  (name, index) => assignedPackages.indexOf(name) !== index,
);
const missingPackages = packageDirectories.filter((name) => !assignedPackages.includes(name));
const unknownPackages = assignedPackages.filter((name) => !packageDirectories.includes(name));
if (duplicatePackages.length || missingPackages.length || unknownPackages.length) {
  throw new Error(
    `Invalid package layers: duplicate [${duplicatePackages.join(", ")}]; missing [${missingPackages.join(", ")}]; unknown [${unknownPackages.join(", ")}].`,
  );
}

// --- derived patterns (no need to edit) -------------------------------------
const R = PACKAGES_ROOT;
/**
 * A package's private internals: anything nested inside a package subfolder.
 * The package's root files are its entry points and are NOT matched here:
 * they stay importable from outside.
 */
// Escape literal directory names; the first capture remains the importing package ($1).
/** @param {string} value */
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PACKAGE_PATH = `^${R}/(${assignedPackages.map(escapeRegex).join("|")})`;
const PACKAGE_INTERNALS = `${PACKAGE_PATH}/[^/]+/`;
const PACKAGE_TESTS = `${PACKAGE_PATH}/tests/`;
const layerPatterns = PACKAGE_LAYERS.map(
  (packages) => `^${escapeRegex(R)}/(${packages.map(escapeRegex).join("|")})/`,
);
/** @type {import('dependency-cruiser').IForbiddenRuleType[]} */
const layerRules = layerPatterns.map((pattern, index) => ({
  name: `packages-layer-${PACKAGE_LAYERS.length - 1 - index}`,
  comment:
    "Packages may import lower layers, but not peers or higher layers. Package tests are exempt.",
  severity: "error",
  from: { path: pattern, pathNot: PACKAGE_TESTS },
  to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, ...layerPatterns.slice(index + 1)] },
}));

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "entrypoint-boundary-from-app",
      comment:
        "App/root code may import a package's entry points (its root files), but nothing inside its subfolders.",
      severity: "error",
      from: { pathNot: `^${R}/` }, // importer is NOT inside any package
      to: { path: PACKAGE_INTERNALS },
    },
    {
      name: "entrypoint-boundary-across-packages",
      comment:
        "A package's own files import each other freely, but may reach OTHER packages only through their entry points, never their internals.",
      severity: "error",
      // importer is inside a package ($1), but is not a test file
      from: { path: `${PACKAGE_PATH}/`, pathNot: PACKAGE_TESTS },
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/$1/`, // same package → intra-package freedom
      },
    },
    {
      name: "tests-through-entrypoints",
      comment:
        "A package's tests exercise it through its entry points like everyone else: they may import any package's entry points and their own tests/ fixtures, but never any package's internals, not even their own.",
      severity: "error",
      from: { path: PACKAGE_TESTS }, // a test file, in package $1
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/$1/tests/`, // own tests/ fixtures → allowed
      },
    },
    {
      name: "tests-folder-is-private",
      comment:
        "A package's tests/ folder is reachable only from tests: nothing else may import fixtures.",
      severity: "error",
      from: { pathNot: PACKAGE_TESTS }, // importer is not itself a test
      to: { path: PACKAGE_TESTS },
    },
    {
      name: "no-circular",
      comment:
        'No dependency cycles. A module re-exporting itself as a namespace (`export * as X from "./x"`) is not one. Scope to `^${R}/` if you want to allow cycles outside packages.',
      severity: "error",
      from: { path: "^(.+)$" },
      to: { circular: true, pathNot: "^$1$" },
    },

    // --- Layering ---------------------------------------------------------------
    // app (src/<app>/) → packages (src/packages/*) → lib (src/lib, infra)
    // Package tests may import any package's entry points.
    ...layerRules,
    {
      name: "lib-is-bottom-layer",
      comment: "src/lib is infrastructure: it may not import packages or app code.",
      severity: "error",
      from: { path: "^src/lib/" },
      to: { path: "^src/", pathNot: "^src/lib/" },
    },
    {
      name: "packages-not-to-app",
      comment: "Packages may not import app code (anything under src/ but packages and lib).",
      severity: "error",
      from: { path: `^${R}/` },
      to: { path: "^src/", pathNot: [`^${R}/`, "^src/lib/"] },
    },
  ],
  options: {
    // typescript@7 has no JS API yet; parse TS with swc instead. No `tsConfig`: reading it needs
    // typescript <7 (silently skipped otherwise) and tsconfig has no `paths`; `#` imports resolve
    // through package.json `imports`.
    parser: "swc",
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
    },
  },
};
