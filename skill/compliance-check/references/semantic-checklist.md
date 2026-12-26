# Semantic Compliance Audit Checklist

Static scanning flags missing artifacts, secrets, HTTP URLs, unpinned dependencies,
and missing lockfiles. Agents MUST inspect code and documentation semantically for
the controls below before concluding an audit.

## 1. Security & Supply Chain (OWASP ASVS / NIST SSDF / CSF 2.0)

* **Authentication & Authorization:** Every non-public route or handler enforces
  authentication and object/role authorization (no client-trusted user IDs or roles).
* **Input & Output Safety:** SQL/NoSQL queries use parameterized bindings; shell
  commands avoid unsanitized string interpolation (`exec` / `shell: true`); file
  paths resolve inside intended roots (preventing path traversal); outbound URLs
  guard against SSRF.
* **Secrets & Config:** `.env` files are gitignored; no fallback default secrets or
  tokens exist in source code; `SECURITY.md` accurately describes reporting channels.
* **Dependencies:** Lockfile is up to date; no unvetted postinstall scripts or
  unpinned `*` / `latest` dependencies.

## 2. Privacy & Regional Data Protection

### India — DPDP Act, 2023 & DPDP Rules, 2025 (`jurisdiction: "IN"`)
* **Standalone Consent Notice (Sec. 5 & Rule 3):** Prior to or at collection,
  users receive an itemized, plain-language notice naming personal data collected,
  specific purposes, withdrawal link, and grievance redressal contact.
* **Consent & Legitimate Use (Sec. 4, 6, 7):** Consent is free, specific, informed,
  unconditional, and recorded; pre-ticked boxes or bundled consent are violations.
* **Data Principal Rights (Sec. 11–13):** Working mechanisms exist for access,
  correction, erasure, consent withdrawal, and grievance redressal.
* **Children's Data (Sec. 9):** If minors may use the product, verify parental
  consent checks and absence of tracking, behavioral monitoring, or targeted ads.
* **Security Safeguards & Breach Notice (Sec. 8(5)-(6)):** Encryption in transit
  and at rest, access logs, and breach notification workflow exist.

### EU / UK — GDPR & UK DPA 2018 (`jurisdiction: "EU"` / `"UK"`)
* **Transparency & Lawful Basis (Art. 6, 13, 14):** `PRIVACY.md` / privacy notice
  states controller identity, lawful basis, retention periods, and transfer safeguards.
* **Data Minimization & Retention (Art. 5):** Telemetry, analytics, and logs avoid
  capturing raw PII (emails, tokens, IPs) unnecessarily and enforce retention limits.
* **User Rights (Art. 15–22):** Export, rectification, deletion, and opt-out flows
  are implemented—not merely promised in docs.

### California — CCPA / CPRA (`jurisdiction: "US-CA"`)
* **Notice at Collection & Opt-Out (§ 7011–7014):** Discloses categories collected/shared
  and honors opt-out / "Do Not Sell or Share" signals (including GPC where applicable).

## 3. AI Governance & LLM Safety (EU AI Act / NIST AI RMF / OWASP LLM Top 10)

* **AI Transparency (EU AI Act Art. 50):** Users interacting with AI chatbots,
  synthetic media, or automated decisions are clearly informed it is AI-generated.
* **Output Handling (`LLM05`):** Model outputs passed to SQL, HTML/DOM, shell, or
  code interpreters are strictly schema-validated/sanitized—never passed to `eval()`.
* **Prompt Injection & Excessive Agency (`LLM01`, `LLM06`):** System prompts are
  separated from untrusted user/retrieved content; tool calls enforce least-privilege
  allowlists and confirmation gates on destructive actions.
* **Human Oversight & Documentation (EU AI Act Art. 9, 13, 14; NIST AI RMF):**
  `MODEL_CARD.md` accurately matches the models, datasets, limitations, and human
  override paths actually implemented in code.
