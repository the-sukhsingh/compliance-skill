# Policy Authoring Reference

Policies live as JSON files conforming to `schemas/policy.schema.json`.
Place core rules in `policies/` or product-pack rules in `policies/packs/<pack>/`.

## Required Top-Level Fields

```json
{
  "schemaVersion": "1.0",
  "id": "CUSTOM-001",
  "version": "1.0.0",
  "status": "active",
  "name": "Short rule name",
  "description": "What the rule flags.",
  "basis": "internal_policy",
  "sourceRefs": [],
  "check": { ... },
  "finding": {
    "severity": "medium",
    "title": "Finding headline",
    "rationale": "Why this matters.",
    "remediation": "Actionable fix."
  }
}
```

* `status`: `"draft" | "active" | "retired"` (only `"active"` rules run).
* `basis`: `"internal_example" | "internal_policy" | "framework_guidance" | "legal_mapping"`.
  If `framework_guidance` or `legal_mapping`, `sourceRefs` MUST be non-empty and
  every `sourceId` must exist in `sources/registry.json`.

## Supported Check Predicates (`check`)

A rule emits a finding when its `check` predicate evaluates to `true`:

* **Leaf operators:**
  * `missing_or_blank`: `{ "field": "...", "operator": "missing_or_blank" }`
  * `equals` / `not_equal`: `{ "field": "...", "operator": "equals", "value": ... }` or `"otherField": "..."`
  * `in_set`: `{ "field": "...", "operator": "in_set", "value": ["high"] }`
  * `matches_regex`: `{ "field": "...", "operator": "matches_regex", "value": "^src/auth/" }` (matches string or any array element)
  * `min_length`: `{ "field": "...", "operator": "min_length", "value": 8 }`
* **Boolean combinators:**
  * `{ "allOf": [ ... ] }`, `{ "anyOf": [ ... ] }`, `{ "not": { ... } }`

## Supported Fields

* **Change & Evidence:** `source`, `repository`, `author`, `reviewer`, `aiAssisted`, `riskTier`, `jurisdiction`, `systemRole`, `changedPaths`, `evidence.reviewReference`, `evidence.changeSummaryReference`, `evidence.ciRunReference`, `evidence.reviewScope`
* **Product Scanner:** `product.files`, `product.dependencies`, `product.aiDetected`, `product.telemetryDetected`, `product.artifacts.readme`, `product.artifacts.license`, `product.artifacts.securityPolicy`, `product.artifacts.privacyPolicy`, `product.artifacts.modelCard`, `product.artifacts.ciConfig`, `product.artifacts.tests`, `product.artifacts.lockfile`, `product.signals.hardcodedSecrets`, `product.signals.insecureHttpUrls`, `product.signals.dynamicCodeExec`, `product.signals.committedEnvFiles`, `product.signals.unpinnedDependencies`

## Optional `applicability` Scope

```json
"applicability": {
  "sources": ["ide", "cli", "ci", "pull_request"],
  "jurisdictions": ["IN", "EU", "US-CA", "UK"],
  "systemRoles": ["provider", "deployer", "importer", "distributor", "internal"],
  "repositories": ["org/*", "org/specific-repo"],
  "effectiveFrom": "2026-01-01T00:00:00Z",
  "effectiveUntil": "2027-01-01T00:00:00Z"
}
```

## Registered `sourceId` Values (`sources/registry.json`)

`eu-ai-act`, `eu-gdpr`, `in-dpdp-act`, `in-dpdp-rules`, `us-ca-ccpa`, `uk-dpa-2018`,
`nist-ai-rmf`, `nist-csf-2`, `nist-ssdf`, `owasp-asvs`, `owasp-llm-top-10`.
