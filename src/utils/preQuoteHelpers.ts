import { ComponentMatrix, Job, JobQuoteStep, isJobManualComponent } from '../types';

export function findMatrixForJob(
  job: Job | null,
  componentsList: ComponentMatrix[]
): ComponentMatrix | undefined {
  if (!componentsList || componentsList.length === 0) return undefined;
  if (!job) return undefined;

  if (isJobManualComponent(job, componentsList)) {
    return undefined;
  }

  const targetType = (job.componentType || '').trim();
  const targetModel = (job.modelName || '').trim();

  let matched = componentsList.find(c => c.id === targetType || c.name === targetType);
  if (matched) return matched;

  const cleanType = targetType.toLowerCase().replace(/\s+/g, '');
  if (cleanType) {
    matched = componentsList.find(
      c =>
        c.id.toLowerCase().replace(/\s+/g, '') === cleanType ||
        (c.name && c.name.toLowerCase().replace(/\s+/g, '') === cleanType) ||
        c.id.toLowerCase().includes(cleanType) ||
        (c.name && c.name.toLowerCase().includes(cleanType))
    );
    if (matched) return matched;
  }

  if (targetModel) {
    const cleanModel = targetModel.toLowerCase().replace(/\s+/g, '');
    matched = componentsList.find(
      c => c.models && c.models.some(m => m.toLowerCase().replace(/\s+/g, '') === cleanModel)
    );
    if (matched) return matched;
  }

  return componentsList[0];
}

export function getMatrixStepPrice(
  stepObj: { stepName: string; prices: Record<string, number> } | undefined,
  modelName: string
): number {
  if (!stepObj || !stepObj.prices) return 0;
  if (!modelName) {
    const firstVal = Object.values(stepObj.prices)[0];
    return typeof firstVal === 'number' ? firstVal : 0;
  }

  if (stepObj.prices[modelName] !== undefined) return stepObj.prices[modelName];

  const cleanModel = modelName.trim().toLowerCase();
  const exactKey = Object.keys(stepObj.prices).find(k => k.trim().toLowerCase() === cleanModel);
  if (exactKey !== undefined) return stepObj.prices[exactKey];

  const partialKey = Object.keys(stepObj.prices).find(
    k => k.trim().toLowerCase().includes(cleanModel) || cleanModel.includes(k.trim().toLowerCase())
  );
  if (partialKey !== undefined) return stepObj.prices[partialKey];

  const firstVal = Object.values(stepObj.prices)[0];
  return typeof firstVal === 'number' ? firstVal : 0;
}

const KNOWN_JOB_PREFIX_REGEX = /^(C\d+|J\d+|JOB[-_]?\d+|comp[-_A-Za-z0-9]+)\s*-\s*/i;

/**
 * Strips a leading `<jobId> - ` prefix when displaying a step under its component.
 */
export function stripJobPrefixFromStepName(stepName: string, jobId?: string): string {
  const trimmed = (stepName || '').trim();
  if (jobId) {
    const exactPrefix = `${jobId} - `;
    if (trimmed.startsWith(exactPrefix)) {
      return trimmed.substring(exactPrefix.length).trim();
    }
  }
  const match = trimmed.match(KNOWN_JOB_PREFIX_REGEX);
  if (match) {
    return trimmed.substring(match[0].length).trim();
  }
  return trimmed;
}

/**
 * Filters a job's `preQuoteDetails.steps` strictly to steps belonging to `jobId`.
 * Prevents steps prefixed with another job ID (e.g. from legacy shared-array saves)
 * from leaking onto other components in documents, job cards, enquiries, or worksheets.
 */
export function filterStepsForJob(
  steps: JobQuoteStep[] | undefined,
  jobId: string,
  contextJobs: Job[] = []
): JobQuoteStep[] {
  if (!steps || steps.length === 0 || !jobId) return [];

  const exactPrefix = `${jobId} - `;
  const exactMatches = steps.filter(s => (s.stepName || '').startsWith(exactPrefix));
  if (exactMatches.length > 0) {
    return exactMatches;
  }

  const otherJobIds = contextJobs.map(j => j.id).filter(id => id && id !== jobId);

  // Keep only genuinely unprefixed steps; discard any step prefixed for another job ID
  return steps.filter(s => {
    const name = (s.stepName || '').trim();
    if (!name) return false;
    if (otherJobIds.some(otherId => name.startsWith(`${otherId} - `))) {
      return false;
    }
    const prefixMatch = name.match(KNOWN_JOB_PREFIX_REGEX);
    if (prefixMatch && prefixMatch[1].toLowerCase() !== jobId.toLowerCase()) {
      return false;
    }
    return true;
  });
}

/**
 * Computes the true Excl-VAT pre-quote total for a single component/job,
 * preventing legacy multi-job shared totals from inflating or leaking onto components with no steps.
 */
export function computeJobPreQuoteCost(job: Job, contextJobs: Job[] = []): number {
  const rawSteps = job.preQuoteDetails?.steps || [];
  const componentSteps = filterStepsForJob(rawSteps, job.id, contextJobs);

  if (componentSteps.length > 0) {
    return componentSteps.reduce((sum, s) => sum + (Number(s.price) || 0) * Math.max(1, Number(s.quantity) || 1), 0);
  }

  // If rawSteps existed on this job (or sibling jobs in the same PreQuote had steps),
  // then this component genuinely had 0 steps assigned to it.
  if (rawSteps.length > 0) {
    return 0;
  }

  const pqId = job.preQuoteDetails?.preQuoteId;
  if (pqId && contextJobs.length > 0) {
    const siblingHasSteps = contextJobs.some(
      o => o.id !== job.id && o.preQuoteDetails?.preQuoteId === pqId && (o.preQuoteDetails?.steps?.length || 0) > 0
    );
    if (siblingHasSteps) {
      return 0;
    }
  }

  return job.preQuoteDetails?.totalCost || 0;
}

/**
 * Reconstructs the consolidated quote line items from all jobs in a PreQuoteGroup
 * without duplicating steps when older multi-job PreQuotes saved the combined steps array onto every job.
 */
export function extractConsolidatedQuoteSteps(groupedJobs: Job[]): JobQuoteStep[] {
  const seen = new Set<string>();
  const consolidated: JobQuoteStep[] = [];
  const validJobIds = new Set(groupedJobs.map(j => j.id));

  groupedJobs.forEach(job => {
    const steps = job.preQuoteDetails?.steps || [];
    steps.forEach(step => {
      const normalizedKey = step.stepName.trim().toLowerCase();
      if (seen.has(normalizedKey)) return;

      // If step is prefixed with a Job ID that is in this group, keep it as-is
      // If unprefixed (legacy), prefix it with the current job ID so editing stays scoped cleanly
      const matchesAnyGroupJob = Array.from(validJobIds).some(id =>
        step.stepName.startsWith(`${id} - `)
      );
      const stepName = matchesAnyGroupJob ? step.stepName : `${job.id} - ${step.stepName}`;
      const finalKey = stepName.trim().toLowerCase();
      if (seen.has(finalKey)) return;

      seen.add(normalizedKey);
      seen.add(finalKey);
      consolidated.push({
        stepName,
        price: Number(step.price) || 0,
        quantity: Math.max(1, Number(step.quantity) || 1),
        ...(step.isCustom !== undefined ? { isCustom: step.isCustom } : {})
      });
    });
  });

  return consolidated;
}

/**
 * Returns the steps and excl-VAT subtotal specifically belonging to a given job within a consolidated quote.
 */
export function getStepsForJobInGroup(
  quoteSteps: JobQuoteStep[],
  job: Job,
  allGroupJobs: Job[]
): { steps: JobQuoteStep[]; totalCost: number } {
  const prefix = `${job.id} - `;
  const otherPrefixes = allGroupJobs.filter(j => j.id !== job.id).map(j => `${j.id} - `);

  const matched = quoteSteps.filter(s => {
    if (s.stepName.startsWith(prefix)) return true;
    // Assign unprefixed fallback steps only to the first job in the group
    const hasAnyPrefix = s.stepName.startsWith(prefix) || otherPrefixes.some(p => s.stepName.startsWith(p));
    return !hasAnyPrefix && allGroupJobs[0]?.id === job.id;
  });

  const cleanSteps = matched.map(s => ({
    stepName: s.stepName,
    price: Number(s.price) || 0,
    quantity: Math.max(1, Number(s.quantity) || 1),
    ...(s.isCustom !== undefined ? { isCustom: s.isCustom } : {})
  }));

  const totalCost = cleanSteps.reduce((sum, s) => sum + s.price * (s.quantity || 1), 0);
  return { steps: cleanSteps, totalCost };
}

/**
 * Computes consolidated Excl-VAT total across a PreQuoteGroup without double-counting
 * older multi-job records where all combined steps were saved onto each job.
 */
export function computePreQuoteGroupTotalCost(groupedJobs: Job[]): number {
  const seen = new Set<string>();
  let stepsTotal = 0;
  let hasAnySteps = false;

  groupedJobs.forEach(job => {
    const steps = job.preQuoteDetails?.steps || [];
    if (steps.length > 0) {
      hasAnySteps = true;
      steps.forEach(step => {
        const key = step.stepName.trim().toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        stepsTotal += (Number(step.price) || 0) * Math.max(1, Number(step.quantity) || 1);
      });
    }
  });

  if (hasAnySteps) {
    return stepsTotal;
  }

  return groupedJobs.reduce((sum, j) => sum + (j.preQuoteDetails?.totalCost || 0), 0);
}
