// @ts-check
// Deep-module enforcement for dependency-cruiser.
//
// Each package under the packages root is a DEEP MODULE: a lot of behaviour
// behind a small interface. A package's PUBLIC SURFACE is its ENTRY POINTS:
// the files at the package root. Implementation lives in SUBFOLDERS and is
// private (by convention `lib/` for implementation and `tests/` for tests,
// though any subfolder is private). A package may expose several small entry
// points (index.ts, client.ts, server.ts, …); prefer that over one giant
// barrel index.
//
// Configure PACKAGES_ROOT and LAYER_5_PACKAGES through LAYER_0_PACKAGES below.

/** Where packages live. One immediate child dir per package (flat, no nesting). */
const PACKAGES_ROOT = "src/packages";

/**
 * Six explicit package layers: layer 5 → layer 4 → layer 3 → layer 2 → layer 1 → layer 0.
 * Imports may skip layers, but never go upward or between peers.
 * A package may always import itself; cross-package imports use public entry points.
 */
const LAYER_5_PACKAGES = ["api"];
const LAYER_4_PACKAGES = ["restate-endpoint"];
const LAYER_3_PACKAGES = ["usecase-v0", "profile", "job-processing"];
const LAYER_2_PACKAGES = ["match-store"];
const LAYER_1_PACKAGES = ["matching-core", "crawler"];
const LAYER_0_PACKAGES = [
  "db",
  "eventbus",
  "structured-candidate",
  "classify",
  "crawler-core",
  "pdf-to-markdown",
  "structured-candidate-v0",
  "structured-job",
];

// --- derived patterns (no need to edit) -------------------------------------
const R = PACKAGES_ROOT;
/**
 * A package's private internals: anything nested inside a package subfolder.
 * The package's root files are its entry points and are NOT matched here:
 * they stay importable from outside.
 */
const PACKAGE_INTERNALS = `^${R}/[^/]+/[^/]+/`;
const PACKAGE_TESTS = `^${R}/[^/]+/tests/`;
const LAYER_5 = `^${R}/(${LAYER_5_PACKAGES.join("|")})/`;
const LAYER_4 = `^${R}/(${LAYER_4_PACKAGES.join("|")})/`;
const LAYER_3 = `^${R}/(${LAYER_3_PACKAGES.join("|")})/`;
const LAYER_2 = `^${R}/(${LAYER_2_PACKAGES.join("|")})/`;
const LAYER_1 = `^${R}/(${LAYER_1_PACKAGES.join("|")})/`;
const LAYER_0 = `^${R}/(${LAYER_0_PACKAGES.join("|")})/`;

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
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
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
      from: { path: `^${R}/([^/]+)/tests/` }, // a test file, in package $1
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
      from: { pathNot: `^${R}/[^/]+/tests/` }, // importer is not itself a test
      to: { path: `^${R}/[^/]+/tests/` },
    },
    {
      name: "no-circular",
      comment:
        "No dependency cycles. Scope to `^${R}/` if you want to allow cycles outside packages.",
      severity: "error",
      from: {},
      to: { circular: true },
    },

    // --- Layering ---------------------------------------------------------------
    // app (src/<app>/) → packages (src/packages/*) → lib (src/lib, infra)
    // Dependencies point down only: layer 5 → layer 4 → layer 3 → layer 2 → layer 1 → layer 0.
    // Skipping layers is allowed.
    // Package tests may import any package.
    {
      name: "packages-layer-0",
      comment: "Layer 0 packages may not import other packages.",
      severity: "error",
      from: { path: LAYER_0, pathNot: PACKAGE_TESTS },
      to: { path: `^${R}/`, pathNot: `^${R}/$1/` },
    },
    {
      name: "packages-layer-1",
      comment: "Layer 1 packages may import layer 0 packages, but not peers or higher layers.",
      severity: "error",
      from: {
        path: LAYER_1,
        pathNot: PACKAGE_TESTS,
      },
      to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, LAYER_0] },
    },
    {
      name: "packages-layer-2",
      comment: "Layer 2 packages may import lower layers, but not peers or higher layers.",
      severity: "error",
      from: { path: LAYER_2, pathNot: PACKAGE_TESTS },
      to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, LAYER_1, LAYER_0] },
    },
    {
      name: "packages-layer-3",
      comment: "Layer 3 packages may import lower layers, but not peers or higher layers.",
      severity: "error",
      from: { path: LAYER_3, pathNot: PACKAGE_TESTS },
      to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, LAYER_2, LAYER_1, LAYER_0] },
    },
    {
      name: "packages-layer-4",
      comment: "Layer 4 packages may import lower layers, but not peers or higher layers.",
      severity: "error",
      from: { path: LAYER_4, pathNot: PACKAGE_TESTS },
      to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, LAYER_3, LAYER_2, LAYER_1, LAYER_0] },
    },
    {
      name: "packages-layer-5",
      comment: "Layer 5 packages may import lower layers, but not peers.",
      severity: "error",
      from: { path: LAYER_5, pathNot: PACKAGE_TESTS },
      to: { path: `^${R}/`, pathNot: [`^${R}/$1/`, LAYER_4, LAYER_3, LAYER_2, LAYER_1, LAYER_0] },
    },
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
    // typescript@7 has no JS API yet; parse TS with swc instead.
    parser: "swc",
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      extensions: [".ts", ".tsx", ".js", ".jsx", ".json"],
    },
  },
};
