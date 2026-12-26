const sarifLevel = { low: 'note', medium: 'warning', high: 'error' };
const escapeCell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function formatSarif(report) {
  const seen = new Map();
  for (const finding of report.findings) {
    if (!seen.has(finding.ruleId)) {
      seen.set(finding.ruleId, {
        id: finding.ruleId,
        name: finding.title,
        shortDescription: { text: finding.title },
        fullDescription: { text: finding.rationale },
        defaultConfiguration: { level: sarifLevel[finding.severity] ?? 'warning' },
        ...(finding.policyVersion ? { properties: { policyVersion: finding.policyVersion } } : {})
      });
    }
  }
  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'universal-compliance-intelligence-layer',
            version: '0.1.0',
            rules: [...seen.values()]
          }
        },
        results: report.findings.map(finding => ({
          ruleId: finding.ruleId,
          level: sarifLevel[finding.severity] ?? 'warning',
          message: { text: `${finding.title}: ${finding.rationale} Remediation: ${finding.remediation.action}` },
          properties: {
            severity: finding.severity,
            remediation: finding.remediation,
            sourceRefs: finding.sourceRefs ?? []
          }
        }))
      }
    ]
  };
  return JSON.stringify(sarif, null, 2);
}

function formatMarkdown(report) {
  const lines = [
    `## Compliance Risk Report: \`${report.repository}\` (\`${report.changeId}\`)`,
    '',
    `- **Assessment:** \`${report.assessment}\``
  ];
  if (report.metadata) {
    lines.push(`- **Rules evaluated:** ${report.metadata.evaluatedRules}`);
    lines.push(`- **Findings:** ${report.metadata.findingsCount}`);
    if (report.metadata.assessedAt) lines.push(`- **Assessed at:** \`${report.metadata.assessedAt}\``);
  }
  lines.push('');
  if (!report.findings.length) {
    lines.push('No risk indicators detected.');
    return lines.join('\n');
  }
  lines.push('| Rule | Severity | Title | Remediation | Sources |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const finding of report.findings) {
    const sources = (finding.sourceRefs ?? []).map(ref => `${ref.sourceId}:${ref.locator}`).join(', ') || '—';
    lines.push(`| ${escapeCell(finding.ruleId)} | ${escapeCell(finding.severity)} | ${escapeCell(finding.title)} | ${escapeCell(finding.remediation.action)} | ${escapeCell(sources)} |`);
  }
  return lines.join('\n');
}

/** Format a compliance report as json, sarif, or markdown. */
export function formatReport(report, format = 'json') {
  switch (format) {
    case 'json':
      return JSON.stringify(report, null, 2);
    case 'sarif':
      return formatSarif(report);
    case 'markdown':
      return formatMarkdown(report);
    default:
      throw new TypeError(`Unsupported report format: ${format}`);
  }
}
