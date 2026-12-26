---
name: compliance-check
description: >-
  End-to-end compliance auditing skill for checking any product directory or code
  change against security, privacy, AI governance, and regulatory rules (India DPDP
  Act 2023 & Rules 2025, EU AI Act, EU GDPR, CCPA/CPRA, UK DPA 2018, NIST
  SSDF/CSF/AI RMF, OWASP ASVS & LLM Top 10) using the local CLI and bundled runner
  without needing an MCP server. Use when asked to audit a product, check policy
  or regulatory violations, generate SARIF/Markdown reports, configure .compliance.json
  waivers, search regulatory controls, or author custom policies.
---

# Compliance Check

Run deterministic policy checks and deep semantic code/documentation audits for
any product without requiring an MCP server.

## End-to-End Audit Workflow

### Step 1: Identify Scope & Jurisdiction

Determine from the user or target repository:
* **Target path:** `<product-dir>` (codebase, app, or service root)
* **Jurisdiction(s):** `IN` (India DPDP), `EU` (GDPR / EU AI Act), `US-CA` (CCPA/CPRA), `UK` (UK DPA 2018)
* **AI role & risk tier (if applicable):** `provider | deployer | importer | distributor | internal` and `low | medium | high`
* Check if `<product-dir>/.compliance.json` already exists. To initialize one, see
  [examples/compliance.config.example.json](./examples/compliance.config.example.json)
  or run `node .agents/skills/compliance-check/scripts/audit.mjs --init-config <product-dir>`.

### Step 2: Run the Deterministic Scanner

Use the bundled runner [scripts/audit.mjs](./scripts/audit.mjs) (or `src/cli.mjs` directly):

```sh
node .agents/skills/compliance-check/scripts/audit.mjs --scan <product-dir> --format json
```

Pass regional/role context directly when scanning:

```sh
node .agents/skills/compliance-check/scripts/audit.mjs --scan <product-dir> --jurisdiction IN --system-role provider --format markdown
```

Common flags:
* `--packs <a,b>` — select packs (`product-security`, `ai-governance`, `data-privacy`)
* `--policies <dir>` — load custom policy JSONs from another directory
* `--format json|markdown|sarif` — output report format
* `--fail-on low|medium|high` — exit code `2` when findings meet/exceed threshold (`1` = invalid input/config)
* `--change <file | ->` — evaluate a single change JSON envelope instead of scanning a directory

### Step 3: Perform Deep Semantic & Code Verification

Static scanning catches missing artifacts, hardcoded secrets, unencrypted `http://`,
`eval`/`exec`, committed `.env` files, unpinned dependencies, and missing lockfiles.
It **cannot** prove business-logic or documentation accuracy.

Inspect the target product against [references/semantic-checklist.md](./references/semantic-checklist.md)
for the active frameworks/jurisdictions (auth/authz, SQL/command/path safety, DPDP
standalone notice & withdrawal/grievance flows, GDPR lawful basis & PII redaction,
CCPA opt-out, EU AI Act transparency & `LLM01`/`LLM05`/`LLM06` protections).

### Step 4: Remediate, Waive, or Author Custom Rules

* **Fix violations directly** when asked, or present exact file paths, `sourceRefs`,
  and `remediation.action` steps.
* **Waivers:** Never silently suppress findings. If an exception is approved, record
  a time-bounded waiver (`ruleId`, `reason`, `approvedBy`, `expiresAt` UTC) in
  `<product-dir>/.compliance.json`.
* **Custom rules:** Follow [references/policy-authoring.md](./references/policy-authoring.md)
  and validate before use:
  ```sh
  node .agents/skills/compliance-check/scripts/audit.mjs --validate-policy <rule.json>
  ```

### Step 5: Look Up Authoritative Controls & Re-Verify

* **Consult [references/sources.md](./references/sources.md)** for all 11 tracked regulations
  and standards (`in-dpdp-act`, `in-dpdp-rules`, `eu-ai-act`, `eu-gdpr`, `us-ca-ccpa`,
  `uk-dpa-2018`, `nist-ai-rmf`, `nist-csf-2`, `nist-ssdf`, `owasp-asvs`, `owasp-llm-top-10`).
* **List, refresh, and search cached sources:**
  ```sh
  node .agents/skills/compliance-check/scripts/audit.mjs --list-sources
  node .agents/skills/compliance-check/scripts/audit.mjs --refresh-sources --source nist-ssdf
  node .agents/skills/compliance-check/scripts/audit.mjs --search-source nist-ssdf --query "third-party" --limit 5
  node .agents/skills/compliance-check/scripts/audit.mjs --explain AI-002
  ```
* **Re-run `--scan`** after all edits and verify:
  1. Deterministic findings cleared (or have valid active waivers in `metadata.waiversApplied`).
  2. Semantic audit items from [references/semantic-checklist.md](./references/semantic-checklist.md) are verified.
  3. Final report states exact `ruleId`s, `sourceRefs`, and remaining manual gaps (this tool provides risk indicators, not legal certification).

## Optional Ecosystem Extensions

If the user wants additional specialized audit checklists beyond this repository,
use `find-skills` (`npx skills find ...`)—for example:
* `cloudflare/security-audit-skill@security-audit` or `addyosmani/agent-skills@security-and-hardening` for deeper application security hardening
* `wshobson/agents@gdpr-data-handling` for GDPR implementation patterns
