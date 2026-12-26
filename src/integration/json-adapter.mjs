import { validateChange } from '../contracts/validation.mjs';

/** Normalize a JSON integration envelope into the engine's change contract. */
export function normalizeChange(input) {
  const errors = validateChange(input);
  if (errors.length) throw new TypeError(`Invalid change: ${errors.join('; ')}`);
  return {
    schemaVersion: '1.0',
    id: input.id,
    source: input.source,
    repository: input.repository,
    assessedAt: input.assessedAt ?? null,
    author: input.author ?? null,
    reviewer: input.reviewer ?? null,
    aiAssisted: input.aiAssisted ?? null,
    riskTier: input.riskTier ?? null,
    jurisdiction: input.jurisdiction ?? null,
    systemRole: input.systemRole ?? null,
    changedPaths: input.changedPaths ? [...input.changedPaths] : [],
    evidence: {
      reviewReference: input.evidence?.reviewReference ?? null,
      changeSummaryReference: input.evidence?.changeSummaryReference ?? null,
      ciRunReference: input.evidence?.ciRunReference ?? null,
      reviewScope: input.evidence?.reviewScope ?? null
    },
    product: input.product ? {
      files: input.product.files ? [...input.product.files] : [],
      dependencies: input.product.dependencies ? [...input.product.dependencies] : [],
      aiDetected: Boolean(input.product.aiDetected),
      telemetryDetected: Boolean(input.product.telemetryDetected),
      artifacts: {
        readme: Boolean(input.product.artifacts?.readme),
        license: Boolean(input.product.artifacts?.license),
        securityPolicy: Boolean(input.product.artifacts?.securityPolicy),
        privacyPolicy: Boolean(input.product.artifacts?.privacyPolicy),
        modelCard: Boolean(input.product.artifacts?.modelCard),
        ciConfig: Boolean(input.product.artifacts?.ciConfig),
        tests: Boolean(input.product.artifacts?.tests),
        lockfile: Boolean(input.product.artifacts?.lockfile)
      },
      signals: {
        hardcodedSecrets: input.product.signals?.hardcodedSecrets ? [...input.product.signals.hardcodedSecrets] : [],
        insecureHttpUrls: input.product.signals?.insecureHttpUrls ? [...input.product.signals.insecureHttpUrls] : [],
        dynamicCodeExec: input.product.signals?.dynamicCodeExec ? [...input.product.signals.dynamicCodeExec] : [],
        committedEnvFiles: input.product.signals?.committedEnvFiles ? [...input.product.signals.committedEnvFiles] : [],
        unpinnedDependencies: input.product.signals?.unpinnedDependencies ? [...input.product.signals.unpinnedDependencies] : []
      }
    } : null
  };
}
