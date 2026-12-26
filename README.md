# Universal Compliance Intelligence Layer

AI Coding Agent Integration | Risk Detection & Remediation (Not Legal Certification)

## Stack and structure

Node.js 22+ with native ES modules, JSON, JSON Schema 2020-12 contracts and the built-in test runner. This dependency-free baseline keeps integration contracts portable. For a larger team, consider TypeScript with runtime schema validation and a schema validator in CI.

| HLD layer | Initial location |
| --- | --- |
| Developer and AI coding agents | `src/cli.mjs`, `src/mcp/server.mjs`, `examples/` |
| Product scanner | `src/scanner/product-scanner.mjs` |
| Universal Integration Layer | `src/integration/` |
| Core Compliance Intelligence Engine | `src/engine/pipeline.mjs` |
| Risk Detection, Remediation & Reporting | `src/policies/`, `src/reporting/`, `policies/` |
| Shared contracts | `schemas/`, `src/contracts/` |

## Run

```sh
npm run check
npm test
npm start
npm run analyze -- examples/change.json
npm run analyze -- --scan . --format markdown
npm run mcp
```

The CLI reads a JSON change (or scans a product directory with `--scan <dir>`) and writes a JSON, SARIF, or Markdown report to stdout. Invalid input exits with status `1` and an error on stderr. Passing `--fail-on <low|medium|high>` exits with status `2` when findings meet or exceed that severity.

## Agent Skill (Zero-Setup Default)

This repository includes a self-contained agent skill at [.agents/skills/compliance-check/SKILL.md](.agents/skills/compliance-check/SKILL.md) (with bundled runner `scripts/audit.mjs`, semantic checklists, policy authoring reference, and `.compliance.json` template) for Antigravity, Codex, Claude Code, and Cursor. Agents can run compliance scans, policy validation, and source lookups directly via CLI without configuring an MCP server.

## MCP Server (Optional)

If your agent client prefers MCP tools over shell execution, start the stdio MCP server with `npm run mcp` (or `node src/mcp/server.mjs`). Example MCP client config:

```json
{
  "mcpServers": {
    "compliance": {
      "command": "node",
      "args": ["/absolute/path/to/gfg-codex/src/mcp/server.mjs"]
    }
  }
}
```

Exposed tools:
* `check_product` — scans a local product directory (files, dependencies, security/privacy signals, AI SDK usage, governance docs, `.compliance.json`) and checks all policy packs.
* `check_change` — evaluates a structured change envelope from git, PR, CI, or IDE events.
* `list_policies` — lists active/draft/retired policies and available packs (`product-security`, `ai-governance`, `data-privacy`).
* `get_source_registry` — lists tracked regulatory/framework sources and their cached refresh status.
* `validate_policy` — validates a candidate policy JSON document against the compiler and source registry.
* `explain_policy` — returns the full rule definition, check predicate, and resolved `sourceRefs` for a rule ID.
* `search_source_controls` — searches controls, requirements, or legal sections inside cached regulatory and framework snapshots (`npm run sources:refresh`).

Exposed MCP resources:
* `compliance://schemas/change`, `compliance://schemas/policy`, `compliance://schemas/report`, `compliance://sources/registry`

A product root can optionally include `.compliance.json` to configure `packs`, `jurisdiction`, `systemRole`, `riskTier`, `ignorePaths`, and time-bounded `waivers` (`{ ruleId, reason, approvedBy, expiresAt }`).

## Interfaces

* `normalizeChange(input)` validates the envelope and returns a normalized change, or throws a `TypeError`.
* A rule exposes `id` and synchronous `evaluate(change)`, returning an array of findings. Rules should be deterministic and side-effect free.
* `runPipeline(input, { rules })` normalizes input, evaluates rules in order and returns a report. Omitting `rules` loads active policies from `policies/` in ID order.
* `schemas/change.schema.json` and `schemas/report.schema.json` define the external contracts. Runtime input validation is implemented in `src/contracts/validation.mjs`; output validation is a future integration task.

IDE, CLI, CI and pull-request integrations currently share one JSON envelope. Only the CLI adapter is executable today. Unknown fields are ignored during normalization.

## Interpretation

PROCESS-001 flags a missing review reference. A supplied reference does not establish that a review occurred or was sufficient. An empty findings array means no configured rule reported an indicator. Reports provide decision support and do not certify legal compliance. Remediation is returned as an advisory action with no approval step in the pipeline.

## Next steps

1. Define applicable governance policies, evidence requirements, owners and rule versioning with stakeholders.
2. Add source-specific IDE, CI and PR adapters and contract fixtures.
3. Expand evidence schemas with provenance, timestamps and review scope, and define handling for unavailable evidence.
4. Implement a rule registry with policy identifiers, configurable severity and traceable rationales.
5. Add deterministic remediation workflows, tracking and reporting formats.
6. Add schema validation for reports, compatibility tests and CI execution.

## Policy format

Read [policies/process-001.json](policies/process-001.json) alongside
[schemas/policy.schema.json](schemas/policy.schema.json). The schema defines the shape,
and the policy document contains the actual human-readable rule. Agents can read the
same JSON. The compiler supports one check today, `missing_or_blank` on
`evidence.reviewReference` or `evidence.changeSummaryReference`. Unknown checks are rejected.
The registry skips draft and retired policies and rejects duplicate IDs.
Add a JSON file to `policies/` to register a rule. The registry loads at process startup.

The sample is active for demonstration. It has no legal source mapping.
For real policies, bind `sourceRefs` to registry entries with a precise location, for
example `{"sourceId":"nist-ai-rmf","locator":"Govern function"}`. This illustrates
the format and does not establish that a particular rule follows from the source.
The loader checks that source IDs exist. Optional applicability can constrain a
policy by integration source and UTC time, for example

```json
{
  "sources": ["ci", "pull_request"],
  "effectiveFrom": "2026-01-01T00:00:00Z",
  "effectiveUntil": "2027-01-01T00:00:00Z"
}
```

Place this object in the policy's `applicability` field. The start is inclusive
and the end is exclusive. Omitted constraints are unrestricted. For time-scoped
policies, the input must include `assessedAt` in UTC with seconds and optional
three-digit milliseconds. Missing required time causes an error instead of an
empty report. Source constraints are checked first. Jurisdiction and system-role
applicability remain future extensions.

## Source refresh

The curated [source registry](sources/registry.json) tracks direct full-text statutes, regulations, and machine-readable rule catalogs including the EU AI Act, EU GDPR, India DPDP Act 2023 & DPDP Rules 2025 (official PDFs), California CCPA/CPRA, UK DPA 2018, NIST AI RMF / CSF 2.0 / SSDF (OSCAL JSON catalogs), OWASP ASVS (JSON), and OWASP Top 10 for LLM Applications. Obtain schemas from the project maintainers and version them in `schemas/`. Authorities publish source documents in their own formats, which require interpretation before creating policy rules.

Run `npm run sources:refresh` to retrieve registered pages. The job stores content
snapshots and timestamps under `.cache/sources/` and reports whether content changed.
It never modifies policies. Failed requests produce a nonzero exit status.
The first fetch counts as a change. Page layout changes can cause false alarms.
Use official structured feeds or document APIs where available for better change tracking.
The cache is local and ignored by Git. Production needs durable storage, alerting,
automated monitoring and retention management.

For a Linux host with Node and npm installed, a daily cron entry can run from the
repository directory. Replace the path with the deployed location and ensure npm is
on the scheduler's PATH.

```cron
0 2 * * * cd /path/to/project && npm run sources:refresh >> source-refresh.log 2>&1
```

On Windows, use Task Scheduler to run `npm.cmd run sources:refresh` daily with the
repository as the working directory. No schedule is installed automatically.

The pipeline runs active, versioned policies automatically without a human approval
step. Source refresh is also automated. New source text does not automatically change
policy semantics. Policy updates can be delivered as versioned JSON using a separate
trusted publishing process with automated validation and tests. The starter does not
yet generate executable policies from arbitrary legal text.
