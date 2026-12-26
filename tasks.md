# Tasks

Prioritized implementation roadmap for the Universal Compliance Intelligence Layer.

## Phase 1: Core Engine & Validation Hardening

- [x] **Task 1 — Report contract validation (`validateReport`)**
  - Implement `validateReport(report)` in `src/contracts/validation.mjs` matching `schemas/report.schema.json`.
  - Enforce report validity in `runPipeline()` so custom rule sets cannot emit malformed reports.
  - Add unit tests covering valid reports and invalid finding/remediation shapes.

- [x] **Task 2 — Lazy registry loading & cached source registry lookup**
  - Replace import-time `loadRegistry()` side effects in `src/engine/pipeline.mjs` with lazy cached loading (`getDefaultRules`) and add an optional `policiesDir` option to `runPipeline(input, { rules, policiesDir })`.
  - Pass preloaded `sourceIds` from `loadRegistry()` into `loadPolicy()` so `sources/registry.json` is read once instead of once per active policy.
  - Add tests for `policiesDir`, `loadPolicy` `sourceRefs` validation, and `isUtcTimestamp` edge cases.

- [x] **Task 3 — CLI ergonomics (`--stdin`, `--policies`, `--fail-on`, `--help`)**
  - Support reading JSON input from `stdin` (`-` or piped input), `--policies <dir>`, `--fail-on <low|medium|high>` (exit code `2` when findings meet or exceed threshold), and `--help` in `src/cli.mjs`.
  - Keep existing `node src/cli.mjs <change.json>` default behavior unchanged.
  - Add CLI integration tests in `test/cli.test.mjs`.

- [x] **Task 4 — Schema parity & repository cleanup**
  - Add automated tests verifying `examples/change.json`, `policies/*.json`, and generated reports conform to `schemas/*.schema.json`.
  - Remove unused empty `src/engine/rules/` directory or document its intended use.

## Phase 2: Policy Language & Evidence Model

- [x] **Task 5 — Additional policy check operators**
  - Extend `schemas/policy.schema.json` and `src/policies/compile.mjs` with `equals`, `not_equal`, `in_set`, `matches_regex`, `min_length`, and composite `allOf`/`anyOf`/`not` checks.

- [x] **Task 6 — Expanded change & evidence contract**
  - Extend `schemas/change.schema.json`, `src/contracts/validation.mjs`, and `src/integration/json-adapter.mjs` with provenance fields (`author`, `reviewer`, `aiAssisted`, `ciRunReference`, `reviewScope`, `changedPaths`, `riskTier`).

- [x] **Task 7 — Extended applicability & source traceability**
  - Add `jurisdictions`, `systemRoles`, and `repositories` filters to `applicability` (`src/policies/applicability.mjs`).
  - Surface `sourceRefs` (`sourceId`, `locator`) and rule evaluation metadata in findings/reports.

## Phase 3: Integration Adapters & Reporting Formats

- [x] **Task 8 — Source-specific integration adapters**
  - Add dedicated adapters in `src/integration/` for pull requests, CI environments, and IDE/agent hooks with contract fixtures.

- [x] **Task 9 — Alternative report output formats**
  - Add SARIF 2.1.0 and Markdown PR summary formatters and expose `--format json|sarif|markdown` in `src/cli.mjs`.

## Phase 4: Source Refresh & CI Quality Gates

- [x] **Task 10 — Conditional HTTP & retention in source refresh**
  - Add `ETag` / `If-Modified-Since` support, content normalization, snapshot pruning/retention limits, and diff summaries in `src/sources/refresh.mjs`.

- [x] **Task 11 — Static type checking & CI workflow**
  - Add `jsconfig.json` for JSDoc type checking, `scripts/check.mjs` (`npm run check`), and `.github/workflows/ci.yml` running checks, tests, and schema validation.

## Phase 5: Product Scanning, MCP Server & Governance Packs

- [x] **Task 12 — Local product scanner & built-in policy packs**
  - Add `src/scanner/product-scanner.mjs`, `--scan` CLI mode, and `product-security` + `ai-governance` policy packs.

- [x] **Task 13 — Stdio MCP server for AI agents**
  - Add `src/mcp/server.mjs` (`npm run mcp`) exposing `check_product`, `check_change`, `list_policies`, and `get_source_registry` over JSON-RPC 2.0 stdio.

- [x] **Task 14 — Per-product `.compliance.json` & time-bounded waivers**
  - Support `.compliance.json` (`packs`, `ignorePaths`, `waivers`, scope defaults) in `src/scanner/product-scanner.mjs` and active waiver tracking (`metadata.waiversApplied`) in `src/engine/pipeline.mjs`.

- [x] **Task 15 — MCP resources, `validate_policy`, and `explain_policy`**
  - Add MCP `resources/list` + `resources/read` and the `validate_policy` and `explain_policy` tools in `src/mcp/server.mjs`.

- [x] **Task 16 — `data-privacy` pack & repository `SECURITY.md`**
  - Add `policies/packs/data-privacy/` (`PRIV-001`..`PRIV-003`) for committed `.env` files, telemetry SDK privacy notices, and `LICENSE` checks, plus `SECURITY.md`.

- [x] **Task 17 — Live regulatory & machine-readable source registry**
  - Replace WAF-blocked/catalog links in `sources/registry.json` with verified full-text regulations, official DPDP PDFs, NIST OSCAL JSON catalogs, and OWASP ASVS / LLM Top 10.

- [x] **Task 18 — Supply-chain checks & regional/AI policies**
  - Add `product.artifacts.lockfile` and `product.signals.unpinnedDependencies` checks, plus `SSDF-001`, `SSDF-002`, `LLM-001`, `CCPA-001`, and `UK-DPA-001`.

- [x] **Task 19 — MCP `search_source_controls` over cached snapshots**
  - Add `src/sources/search.mjs` and the `search_source_controls` MCP tool to query cached NIST OSCAL, OWASP ASVS, and HTML regulatory texts.

- [x] **Task 20 — Portable `compliance-check` agent skill (`SKILL.md`)**
  - Add `.agents/skills/compliance-check/SKILL.md` so agents can run product/change compliance checks directly via CLI without requiring MCP hosting.
