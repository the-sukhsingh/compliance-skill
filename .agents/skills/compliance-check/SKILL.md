---
name: compliance-check
description: >-
  Check any product directory or code change for security, privacy, AI governance,
  and regulatory compliance violations (EU AI Act, GDPR, India DPDP, CCPA, UK DPA,
  NIST SSDF/CSF/AI RMF, OWASP) using the local CLI and policy packs without needing
  an MCP server. Use when asked to audit a product, check compliance or policy
  violations, generate SARIF/Markdown compliance reports, or author custom rules.
---

# Compliance Check Skill

Use this workflow to assess any product directory or change payload for compliance
risk indicators using the repository's deterministic CLI and policy packs.

## 1. Scan a Product Directory

Run the CLI scanner against the target product root:

```sh
node src/cli.mjs --scan <product-dir> --format json
```

Useful flags:
* `--packs <a,b>` — limit to specific packs under `policies/packs/`:
  * `product-security` (`SEC-001`..`SEC-005`, `SSDF-001`..`SSDF-002`)
  * `ai-governance` (`AI-001`..`AI-003`, `LLM-001`)
  * `data-privacy` (`PRIV-001`..`PRIV-003`, `DPDP-001`..`DPDP-002`, `GDPR-001`, `CCPA-001`, `UK-DPA-001`)
* `--policies <dir>` — load custom policy JSON files from another directory
* `--format json|markdown|sarif` — choose output format
* `--fail-on low|medium|high` — exit with code `2` when findings meet or exceed threshold (exit `1` = invalid input/options)

If the target product uses `.compliance.json` in its root, the scanner automatically
applies its `packs`, `jurisdiction` (`IN`, `EU`, `US-CA`, `UK`), `systemRole`,
`riskTier`, `ignorePaths`, `evidence`, and time-bounded `waivers`.

## 2. Check a Single Change Payload (PR / CI / IDE)

Pipe a JSON change matching `schemas/change.schema.json` into stdin:

```sh
node src/cli.mjs --stdin --format json <<'EOF'
{
  "schemaVersion": "1.0",
  "id": "pr-42",
  "source": "pull_request",
  "repository": "org/product",
  "jurisdiction": "IN",
  "author": "alice",
  "reviewer": "bob",
  "changedPaths": ["src/auth/login.js"],
  "evidence": {
    "reviewReference": "PR-42",
    "changeSummaryReference": "CHANGELOG.md"
  }
}
EOF
```

## 3. Interpret Findings & Perform Semantic Verification

1. Review each item in `findings[]`:
   * `ruleId`, `severity`, `title`, `rationale`
   * `remediation.action` (advisory step to fix the gap)
   * `sourceRefs` (`sourceId` + `locator` linking to `sources/registry.json`)
2. Verify what static checks cannot prove alone:
   * Confirm any `PRIVACY.md`, `SECURITY.md`, or `MODEL_CARD.md` actually matches the product's real data flows, consent notices, and model usage.
   * Confirm `reviewReference` / `ciRunReference` correspond to real reviews or passing CI runs.
   * Check `metadata.waiversApplied` to verify active waivers are justified and not expired.
3. Re-run `node src/cli.mjs --scan <product-dir> --format json` after fixes to confirm the findings clear.

## 4. Look Up Sources or Author Custom Rules

* **Refresh & inspect tracked sources:**
  Run `npm run sources:refresh` to cache documents from `sources/registry.json` under `.cache/sources/`.
  Query cached NIST OSCAL, OWASP ASVS, or HTML sources with `searchSourceControls` in `src/sources/search.mjs`:
  ```sh
  node --input-type=module -e "import { searchSourceControls } from './src/sources/search.mjs'; console.log(JSON.stringify(await searchSourceControls({ sourceId: 'nist-ssdf', query: 'lockfile', limit: 5 }), null, 2));"
  ```
* **Author a new rule:**
  Follow `schemas/policy.schema.json` and validate with `compilePolicy` / `loadPolicy` (`src/policies/compile.mjs`) and `npm test`.
