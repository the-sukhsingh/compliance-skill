# Regulatory & Framework Sources Reference

All 11 authoritative sources in `sources/registry.json` are directly fetchable
and searchable (for JSON/HTML catalogs) via `scripts/audit.mjs`.

| `sourceId` | Name | Kind | Key Citations / Locators | URL |
| --- | --- | --- | --- | --- |
| `in-dpdp-act` | India DPDP Act, 2023 (Official PDF) | `legislation` | Sec. 4–7 (Consent & Notice), Sec. 8 (Safeguards), Sec. 9 (Children), Sec. 11–13 (Rights) | https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf |
| `in-dpdp-rules` | India DPDP Rules, 2025 (Official PDF) | `regulation` | Rule 3 (Standalone Notice), Security Safeguards, Breach Intimation, Verifiable Parental Consent | https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf |
| `eu-ai-act` | EU Artificial Intelligence Act | `legislation` | Art. 9 (Risk Mgmt), Art. 13–14 (Transparency & Oversight), Art. 50 (AI Disclosure) | https://artificialintelligenceact.eu/the-act/ |
| `eu-gdpr` | EU General Data Protection Regulation | `legislation` | Art. 5–6 (Principles & Lawful Basis), Art. 13–14 (Notice), Art. 15–22 (Rights), Art. 32 (Security) | https://gdpr-info.eu/ |
| `us-ca-ccpa` | California CCPA/CPRA Regulations | `regulation` | 11 CCR § 7011–7014 (Privacy Policy, Notice at Collection, Opt-Out) | https://cppa.ca.gov/regulations/ |
| `uk-dpa-2018` | UK Data Protection Act 2018 & UK GDPR | `legislation` | Part 2 & UK GDPR Art. 13 (Transparency & Lawful Processing) | https://www.gov.uk/data-protection |
| `nist-ai-rmf` | NIST AI RMF 1.0 (OSCAL JSON) | `voluntary_guidance` | Govern, Map, Measure, Manage subcategories | https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/AI100-1/ver1/json/NIST_AI-RMF_v1_catalog.json |
| `nist-csf-2` | NIST CSF 2.0 (OSCAL JSON) | `voluntary_guidance` | GV (Govern), ID (Identify), PR (Protect), DE (Detect), RS, RC | https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/CSF/v2.0/json/NIST_CSF_v2.0_catalog.json |
| `nist-ssdf` | NIST SSDF SP 800-218 (OSCAL JSON) | `voluntary_guidance` | PO (Prepare), PS (Protect), PW (Produce Well-Secured Software), RV (Respond) | https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-218/ver1/json/NIST_SP800-218_ver1_catalog.json |
| `owasp-asvs` | OWASP ASVS 4.0.3 (JSON Rules) | `voluntary_guidance` | V1–V14 verification controls (L1/L2/L3) | https://raw.githubusercontent.com/OWASP/ASVS/master/4.0/docs_en/OWASP%20Application%20Security%20Verification%20Standard%204.0.3-en.json |
| `owasp-llm-top-10` | OWASP Top 10 for LLM Applications | `voluntary_guidance` | LLM01 (Prompt Injection), LLM05 (Improper Output Handling), LLM06 (Excessive Agency) | https://genai.owasp.org/llm-top-10/ |

## Agent Source Commands

```sh
# List all sources and their local cache timestamps/hashes
node .agents/skills/compliance-check/scripts/audit.mjs --list-sources

# Refresh all sources (or one source with --source <id>) into .cache/sources/
node .agents/skills/compliance-check/scripts/audit.mjs --refresh-sources --source nist-ssdf

# Search cached OSCAL JSON, OWASP ASVS JSON, or HTML legal sections
node .agents/skills/compliance-check/scripts/audit.mjs --search-source nist-ssdf --query "PW.4" --limit 5
node .agents/skills/compliance-check/scripts/audit.mjs --search-source eu-gdpr --query "Article 13" --limit 5
```
