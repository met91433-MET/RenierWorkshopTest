import React, { useState, useEffect, useMemo } from 'react';
import {
  Job,
  ComponentMatrix,
  JobQuoteStep,
  isJobManualComponent
} from '../types';
import { PreQuoteGroup } from './PreQuoteDocumentModal';
import {
  findMatrixForJob,
  getMatrixStepPrice,
  extractConsolidatedQuoteSteps,
  getStepsForJobInGroup,
  stripJobPrefixFromStepName
} from '../utils/preQuoteHelpers';
import {
  Layers,
  X,
  Unlink,
  Link,
  AlertCircle,
  Wrench,
  Plus,
  Trash2,
  Search,
  CheckCircle
} from 'lucide-react';

interface EditPreQuoteModalProps {
  group: PreQuoteGroup;
  allJobs: Job[];
  componentsList: ComponentMatrix[];
  currentUser: any;
  onUpdateJob: (job: Job) => Promise<void>;
  onClose: () => void;
}

const formatCurrency = (amount: number) =>
  'R ' + (amount || 0).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function EditPreQuoteModal({
  group,
  allJobs,
  componentsList,
  currentUser,
  onUpdateJob,
  onClose
}: EditPreQuoteModalProps) {
  const [editingJobs, setEditingJobs] = useState<Job[]>(() => group.jobs);
  const [selectedJobForMatrix, setSelectedJobForMatrix] = useState<Job | null>(() => group.jobs[0] || null);
  const [quoteSteps, setQuoteSteps] = useState<JobQuoteStep[]>(() =>
    extractConsolidatedQuoteSteps(group.jobs)
  );
  const [lineItemsScopeFilter, setLineItemsScopeFilter] = useState<'all' | 'selected'>('all');
  const [quoterName, setQuoterName] = useState<string>(
    () => group.quotedBy || currentUser?.displayName || currentUser?.email || ''
  );
  const [externalQuoteMade, setExternalQuoteMade] = useState<boolean>(
    () => Boolean(group.externalQuoteCreated)
  );

  // Step adder state
  const [selectedMatrixId, setSelectedMatrixId] = useState<string>('');
  const [selectedPredefinedStep, setSelectedPredefinedStep] = useState<string>('');
  const [predefinedStepQty, setPredefinedStepQty] = useState<number>(1);

  const [customStepName, setCustomStepName] = useState<string>('');
  const [customStepPrice, setCustomStepPrice] = useState<number | ''>('');
  const [customStepQty, setCustomStepQty] = useState<number>(1);

  const [manualStepName, setManualStepName] = useState<string>('');
  const [manualStepPrice, setManualStepPrice] = useState<number | ''>('');
  const [manualStepQty, setManualStepQty] = useState<number>(1);

  // Link other inspected jobs sub-modal
  const [isLinkPickerOpen, setIsLinkPickerOpen] = useState<boolean>(false);
  const [linkSearchTerm, setLinkSearchTerm] = useState<string>('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Esc key handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isLinkPickerOpen) {
          setIsLinkPickerOpen(false);
        } else if (!isSaving) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLinkPickerOpen, isSaving, onClose]);

  // Reset per-component inputs when switching active component scope
  useEffect(() => {
    setSelectedMatrixId('');
    setSelectedPredefinedStep('');
    setPredefinedStepQty(1);
    setManualStepName('');
    setManualStepPrice('');
    setManualStepQty(1);
  }, [selectedJobForMatrix?.id]);

  const isSelectedJobManual = isJobManualComponent(selectedJobForMatrix, componentsList);

  const activeMatrix = isSelectedJobManual
    ? undefined
    : selectedMatrixId
      ? componentsList.find(c => c.id === selectedMatrixId) ||
        findMatrixForJob(selectedJobForMatrix, componentsList)
      : findMatrixForJob(selectedJobForMatrix, componentsList);

  const availablePredefinedSteps = (activeMatrix ? activeMatrix.steps.map(s => s.stepName) : []).filter(
    name =>
      selectedJobForMatrix
        ? !quoteSteps.some(qs => qs.stepName === `${selectedJobForMatrix.id} - ${name}`)
        : true
  );

  // Eligible inspected jobs from any delivery not already in this quote
  const otherEligibleJobs = useMemo(
    () =>
      allJobs.filter(
        j => j.status === 'Inspected' && !editingJobs.some(selected => selected.id === j.id)
      ),
    [allJobs, editingJobs]
  );

  const filteredLinkableJobs = useMemo(() => {
    const q = linkSearchTerm.toLowerCase().trim();
    if (!q) return otherEligibleJobs;
    return otherEligibleJobs.filter(
      j =>
        j.id.toLowerCase().includes(q) ||
        (j.deliveryNoteNumber && j.deliveryNoteNumber.toLowerCase().includes(q)) ||
        (j.customerName && j.customerName.toLowerCase().includes(q)) ||
        (j.componentType && j.componentType.toLowerCase().includes(q)) ||
        (j.modelName && j.modelName.toLowerCase().includes(q)) ||
        (j.serialNumber && j.serialNumber.toLowerCase().includes(q))
    );
  }, [otherEligibleJobs, linkSearchTerm]);

  const deliveryNotes = useMemo(
    () => Array.from(new Set(editingJobs.map(j => j.deliveryNoteNumber).filter(Boolean))),
    [editingJobs]
  );

  const totalCost = quoteSteps.reduce(
    (sum, step) => sum + (Number(step.price) || 0) * (step.quantity || 1),
    0
  );

  const handleLinkJob = (jobToLink: Job) => {
    if (editingJobs.some(j => j.id === jobToLink.id)) return;
    setEditingJobs(prev => [...prev, jobToLink]);
    setErrorMsg(null);
  };

  const handleUnlinkJob = (jobToRemove: Job) => {
    if (editingJobs.length <= 1) {
      setErrorMsg('A Pre-Quote must contain at least one component.');
      return;
    }
    if (
      Boolean(jobToRemove.jobCardDetails?.jobCardNumber) ||
      jobToRemove.status === 'JobCardCreated' ||
      jobToRemove.status === 'Closed'
    ) {
      setErrorMsg(`Job ${jobToRemove.id} already has a Job Card issued and cannot be unlinked.`);
      return;
    }

    const remaining = editingJobs.filter(j => j.id !== jobToRemove.id);
    setEditingJobs(remaining);
    setQuoteSteps(prev => prev.filter(s => !s.stepName.startsWith(`${jobToRemove.id} - `)));
    if (selectedJobForMatrix?.id === jobToRemove.id) {
      setSelectedJobForMatrix(remaining[0] || null);
    }
    setErrorMsg(null);
  };

  const addPredefinedStep = () => {
    if (!selectedJobForMatrix || !selectedPredefinedStep) return;
    setErrorMsg(null);

    const fullStepName = `${selectedJobForMatrix.id} - ${selectedPredefinedStep}`;
    if (quoteSteps.some(s => s.stepName.toLowerCase() === fullStepName.toLowerCase())) {
      setErrorMsg('This step has already been added to the quote.');
      return;
    }

    let calculatedPrice = 0;
    if (activeMatrix) {
      const stepObj = activeMatrix.steps.find(s => s.stepName === selectedPredefinedStep);
      calculatedPrice = stepObj ? getMatrixStepPrice(stepObj, selectedJobForMatrix.modelName) : 0;
    }

    setQuoteSteps(prev => [
      ...prev,
      { stepName: fullStepName, price: calculatedPrice, quantity: Math.max(1, predefinedStepQty || 1) }
    ]);
    setSelectedPredefinedStep('');
    setPredefinedStepQty(1);
  };

  const addCustomStep = () => {
    if (!selectedJobForMatrix || !customStepName.trim() || customStepPrice === '') {
      if (customStepPrice === '') {
        setErrorMsg('Please enter a manual price for this custom step.');
      }
      return;
    }
    setErrorMsg(null);

    const fullStepName = `${selectedJobForMatrix.id} - ${customStepName.trim()}`;
    if (quoteSteps.some(s => s.stepName.toLowerCase() === fullStepName.toLowerCase())) {
      setErrorMsg('A step with this name already exists.');
      return;
    }

    setQuoteSteps(prev => [
      ...prev,
      {
        stepName: fullStepName,
        price: Number(customStepPrice),
        quantity: Math.max(1, customStepQty || 1),
        isCustom: true
      }
    ]);
    setCustomStepName('');
    setCustomStepPrice('');
    setCustomStepQty(1);
  };

  const addManualStep = () => {
    if (!selectedJobForMatrix || !manualStepName.trim()) {
      setErrorMsg('Please enter a step description.');
      return;
    }
    setErrorMsg(null);

    const fullStepName = `${selectedJobForMatrix.id} - ${manualStepName.trim()}`;
    if (quoteSteps.some(s => s.stepName.toLowerCase() === fullStepName.toLowerCase())) {
      setErrorMsg('A step with this name has already been added to the quote.');
      return;
    }

    const price =
      typeof manualStepPrice === 'number' && !isNaN(manualStepPrice) ? manualStepPrice : 0;

    setQuoteSteps(prev => [
      ...prev,
      {
        stepName: fullStepName,
        price,
        quantity: Math.max(1, manualStepQty || 1),
        isCustom: true
      }
    ]);
    setManualStepName('');
    setManualStepPrice('');
    setManualStepQty(1);
  };

  const removeStep = (idx: number) => {
    setQuoteSteps(prev => prev.filter((_, i) => i !== idx));
  };

  const handlePriceChange = (idx: number, newPrice: number) => {
    setQuoteSteps(prev =>
      prev.map((step, i) => (i === idx ? { ...step, price: Math.max(0, newPrice || 0) } : step))
    );
  };

  const handleQuantityChange = (idx: number, newQty: number) => {
    setQuoteSteps(prev =>
      prev.map((step, i) => (i === idx ? { ...step, quantity: Math.max(1, newQty || 1) } : step))
    );
  };

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingJobs.length === 0) {
      setErrorMsg('At least one component must remain in this Pre-Quote.');
      return;
    }
    if (quoteSteps.length === 0) {
      setErrorMsg('Please keep or add at least one repair step in the quote.');
      return;
    }
    if (!quoterName.trim()) {
      setErrorMsg('Please enter the Quoted By estimator name.');
      return;
    }

    setErrorMsg(null);
    setIsSaving(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const actorName = currentUser?.displayName || currentUser?.email || quoterName.trim();
      const nowIso = new Date().toISOString();

      // Identify any jobs that were unlinked during editing
      const removedJobs = group.jobs.filter(
        orig => !editingJobs.some(curr => curr.id === orig.id)
      );

      const updatePromises: Promise<void>[] = [];

      editingJobs.forEach(job => {
        const { steps: jobSteps, totalCost: jobTotalCost } = getStepsForJobInGroup(
          quoteSteps,
          job,
          editingJobs
        );

        const nextStatus =
          job.status === 'JobCardCreated' || job.status === 'Closed' ? job.status : 'PreQuoted';

        const updatedJob: Job = {
          ...job,
          status: nextStatus,
          preQuoteDetails: {
            ...(job.preQuoteDetails || {}),
            preQuoteId: group.preQuoteId,
            steps: jobSteps,
            totalCost: jobTotalCost,
            quotedAt: job.preQuoteDetails?.quotedAt || group.quotedAt || todayStr,
            quotedBy: quoterName.trim(),
            externalQuoteCreated: externalQuoteMade,
            externalQuoteCreatedAt: externalQuoteMade
              ? job.preQuoteDetails?.externalQuoteCreatedAt ||
                group.externalQuoteCreatedAt ||
                todayStr
              : undefined,
            externalQuoteCreatedBy: externalQuoteMade
              ? job.preQuoteDetails?.externalQuoteCreatedBy ||
                group.externalQuoteCreatedBy ||
                actorName
              : undefined
          },
          updatedAt: nowIso
        };
        updatePromises.push(onUpdateJob(updatedJob));
      });

      removedJobs.forEach(removedJob => {
        const revertedJob: Job = {
          ...removedJob,
          status: 'Inspected',
          preQuoteDetails: undefined,
          updatedAt: nowIso
        };
        updatePromises.push(onUpdateJob(revertedJob));
      });

      await Promise.all(updatePromises);
      onClose();
    } catch (err) {
      console.error('Failed to update Pre-Quote:', err);
      setErrorMsg('Could not save changes to Firestore. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 z-50 animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Pre-Quote ${group.preQuoteId}`}
    >
      <form
        onSubmit={handleSaveChanges}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden my-auto text-left"
      >
        {/* Worksheet Header (mirrors Capture Worksheet header) */}
        <div className="p-5 sm:p-6 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-md border border-purple-200 uppercase flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" />
                Edit Pre-Quote
              </span>
              <span className="text-xs font-mono font-black text-purple-950 bg-white border border-purple-200 px-2.5 py-0.5 rounded-md">
                {group.preQuoteId}
              </span>
              {deliveryNotes.length > 0 && (
                <span className="text-xs text-slate-500 font-mono font-bold">
                  Delivery: {deliveryNotes.join(', ')}
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-800 font-display mt-1.5">
              Order Pricing for {editingJobs.length} Component(s) · {group.customerName}
            </h2>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-center">
            <div className="text-right text-xs hidden sm:block">
              <p className="font-bold text-slate-700">Combined Order</p>
              <p className="text-slate-400 mt-0.5 font-semibold font-mono max-w-[220px] truncate">
                {editingJobs.map(j => j.id).join(', ')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="text-slate-400 hover:text-slate-700 p-2 rounded-xl hover:bg-slate-200/60 transition-colors cursor-pointer disabled:opacity-50"
              title="Close editor"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          {group.hasJobCard && (
            <div className="mx-6 mt-5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Job Card(s) already issued ({group.jobCardNumbers.join(', ')}). Price &amp; step edits will update the Pre-Quote record cleanly without unlinking existing Job Cards.
              </span>
            </div>
          )}

          {/* Components in this Quote */}
          <div className="px-6 pt-5 space-y-3 text-left">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Components in this Quote ({editingJobs.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-44 overflow-y-auto pr-1">
              {editingJobs.map(job => {
                const lockedByCard =
                  Boolean(job.jobCardDetails?.jobCardNumber) ||
                  job.status === 'JobCardCreated' ||
                  job.status === 'Closed';
                return (
                  <div
                    key={job.id}
                    className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-800 font-mono">{job.id}</span>
                        <span className="text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded-sm truncate">
                          {job.componentType} {job.modelName ? `(${job.modelName})` : ''}
                        </span>
                        {lockedByCard && (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-sm">
                            {job.jobCardDetails?.jobCardNumber || 'Job Card'}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 font-semibold font-mono truncate">
                        SN: {job.serialNumber || 'N/A'} · DN: {job.deliveryNoteNumber || 'N/A'}
                      </p>
                    </div>

                    {editingJobs.length > 1 && !lockedByCard && (
                      <button
                        type="button"
                        onClick={() => handleUnlinkJob(job)}
                        className="text-slate-400 hover:text-red-500 p-1.5 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                        title="Remove component from this pre-quote"
                      >
                        <Unlink className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Active Component Scope & Step Adding */}
            <div className="space-y-4 bg-slate-50 p-4.5 rounded-xl border border-slate-200">
              <div className="space-y-2 text-left">
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Active Component Scope <span className="font-normal normal-case text-slate-400">(steps added below apply only to the selected component)</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {editingJobs.map(job => {
                    const isJobManual = isJobManualComponent(job, componentsList);
                    const compStepCount = quoteSteps.filter(s => s.stepName.startsWith(`${job.id} - `)).length;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => setSelectedJobForMatrix(job)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                          selectedJobForMatrix?.id === job.id
                            ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            selectedJobForMatrix?.id === job.id ? 'bg-white' : 'bg-purple-500'
                          }`}
                        ></span>
                        <span>{job.id} {job.modelName ? `(${job.modelName})` : ''}</span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.2 rounded ${
                            selectedJobForMatrix?.id === job.id
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {compStepCount} {compStepCount === 1 ? 'step' : 'steps'}
                        </span>
                        {isJobManual && (
                          <span
                            className={`text-[9px] px-1.5 py-0.2 rounded font-extrabold uppercase ${
                              selectedJobForMatrix?.id === job.id
                                ? 'bg-amber-400 text-amber-950'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            Manual
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {selectedJobForMatrix && (
                  <div className="p-3 bg-amber-50/90 border border-amber-200/80 rounded-xl flex items-start gap-2.5 text-left text-xs mt-2 shadow-2xs">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="font-bold text-amber-950">
                          Inspection Findings for{' '}
                          <span className="underline">{selectedJobForMatrix.id}</span> (
                          {selectedJobForMatrix.componentType}
                          {selectedJobForMatrix.modelName
                            ? ` - ${selectedJobForMatrix.modelName}`
                            : ''}
                          ):
                        </p>
                        {selectedJobForMatrix.inspectionDetails?.inspectorName && (
                          <span className="text-[10px] font-semibold text-amber-800 bg-amber-100/90 px-2 py-0.5 rounded-md border border-amber-200">
                            Inspector: {selectedJobForMatrix.inspectionDetails.inspectorName}
                          </span>
                        )}
                      </div>
                      <p className="text-amber-900 mt-1 italic font-medium">
                        "
                        {selectedJobForMatrix.inspectionDetails?.findings ||
                          'No specific findings recorded during inspection.'}
                        "
                      </p>
                      {selectedJobForMatrix.inspectionDetails?.customerInstructions && (
                        <p className="text-amber-900 mt-1 text-[11px]">
                          <strong className="text-amber-950 font-bold">
                            Customer Instructions:
                          </strong>{' '}
                          {selectedJobForMatrix.inspectionDetails.customerInstructions}
                        </p>
                      )}
                      {selectedJobForMatrix.inspectionDetails?.inspectorNotes && (
                        <p className="text-amber-900 mt-1 text-[11px]">
                          <strong className="text-amber-950 font-bold">Inspector Notes:</strong>{' '}
                          {selectedJobForMatrix.inspectionDetails.inspectorNotes}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {isSelectedJobManual ? (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 text-left space-y-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-amber-700" />
                          Manual Component Quoting
                        </span>
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md">
                          No Matrix Linked
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        This component was signed manually. Add repair steps and manual pricing below.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Quick-Select Common Workshop Steps:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Strip & Assess',
                        'Clean & Degrease',
                        'Crack Test & Measure',
                        'Machining / Turning',
                        'Boring / Grinding',
                        'Weld & Re-Machine',
                        'Assemble & Fit',
                        'Final Test & Quality Check'
                      ].map(suggestion => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => setManualStepName(suggestion)}
                          className="text-[11px] font-semibold bg-white hover:bg-amber-100/70 text-slate-700 hover:text-amber-900 border border-slate-200 hover:border-amber-300 rounded-lg px-2.5 py-1 transition-all cursor-pointer shadow-2xs"
                        >
                          + {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-1">
                    <div className="sm:col-span-6 space-y-1">
                      <label className="block text-[11px] font-bold text-slate-600">
                        Step Description *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Strip & Assess, Cylinder Honing..."
                        value={manualStepName}
                        onChange={(e) => setManualStepName(e.target.value)}
                        className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-hidden text-slate-800"
                      />
                    </div>

                    <div className="sm:col-span-3 space-y-1">
                      <label className="block text-[11px] font-bold text-slate-600">
                        Price (R)
                      </label>
                      <div className="flex items-center gap-1.5 bg-white border border-slate-300 focus-within:border-amber-500 rounded-xl px-3 py-2">
                        <span className="text-xs font-bold text-slate-400">R</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={manualStepPrice}
                          onChange={(e) =>
                            setManualStepPrice(e.target.value === '' ? '' : Number(e.target.value))
                          }
                          className="w-full bg-transparent text-xs font-bold text-slate-800 focus:outline-hidden"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-1 space-y-1">
                      <label className="block text-[11px] font-bold text-slate-600">Qty</label>
                      <input
                        type="number"
                        min="1"
                        value={manualStepQty}
                        onChange={(e) => setManualStepQty(Math.max(1, Number(e.target.value)))}
                        className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-2 py-2 text-xs font-bold text-center focus:outline-hidden text-slate-800"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={addManualStep}
                        disabled={!manualStepName.trim()}
                        className="w-full h-[38px] bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-bold rounded-xl px-3 py-2 text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Step</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  {/* Add Step from Matrix */}
                  <div className="space-y-2 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                        Add Step from Matrix{' '}
                        {activeMatrix ? `(${activeMatrix.name || activeMatrix.id})` : ''}
                      </label>
                      {componentsList.length > 1 && (
                        <select
                          value={selectedMatrixId || activeMatrix?.id || ''}
                          onChange={(e) => setSelectedMatrixId(e.target.value)}
                          className="text-[11px] font-bold text-purple-700 bg-purple-50 border border-purple-200 rounded-lg px-2 py-0.5 focus:outline-hidden shrink-0 max-w-[150px] truncate"
                          title="Switch Matrix Source"
                        >
                          {componentsList.map(m => (
                            <option key={m.id} value={m.id}>
                              Matrix: {m.name || m.id}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="flex gap-2 items-center">
                      <select
                        value={selectedPredefinedStep}
                        onChange={(e) => setSelectedPredefinedStep(e.target.value)}
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-hidden font-medium truncate"
                      >
                        <option value="">-- Choose step from matrix --</option>
                        {availablePredefinedSteps.map((name, idx) => {
                          const originalStep = activeMatrix?.steps.find(s => s.stepName === name);
                          const price =
                            selectedJobForMatrix && originalStep
                              ? getMatrixStepPrice(originalStep, selectedJobForMatrix.modelName)
                              : null;
                          return (
                            <option key={`${name}-${idx}`} value={name}>
                              {name} {price !== null ? `(R${price})` : ''}
                            </option>
                          );
                        })}
                        {availablePredefinedSteps.length === 0 && (
                          <option value="" disabled>
                            All workshop steps already added
                          </option>
                        )}
                      </select>
                      <div
                        className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shrink-0"
                        title="Quantity (Default 1)"
                      >
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Qty</span>
                        <input
                          type="number"
                          min="1"
                          value={predefinedStepQty}
                          onChange={(e) =>
                            setPredefinedStepQty(Math.max(1, Number(e.target.value)))
                          }
                          className="w-12 bg-transparent text-xs text-slate-800 font-bold text-center focus:outline-hidden"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={addPredefinedStep}
                        disabled={!selectedPredefinedStep}
                        className="shrink-0 whitespace-nowrap min-w-[75px] h-[36px] bg-purple-600 hover:bg-purple-700 disabled:opacity-55 text-white rounded-xl px-4 py-2 text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>

                  {/* Add Custom Step */}
                  <div className="space-y-2 text-left">
                    <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                      Add Custom Step
                    </label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Step description (e.g. Specialized Boring)"
                        value={customStepName}
                        onChange={(e) => setCustomStepName(e.target.value)}
                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                      />
                      <input
                        type="number"
                        placeholder="Price"
                        value={customStepPrice}
                        onChange={(e) =>
                          setCustomStepPrice(e.target.value === '' ? '' : Number(e.target.value))
                        }
                        className="w-20 shrink-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                      />
                      <div
                        className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shrink-0"
                        title="Quantity (Default 1)"
                      >
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Qty</span>
                        <input
                          type="number"
                          min="1"
                          value={customStepQty}
                          onChange={(e) => setCustomStepQty(Math.max(1, Number(e.target.value)))}
                          className="w-12 bg-transparent text-xs text-slate-800 font-bold text-center focus:outline-hidden"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={addCustomStep}
                        disabled={!customStepName.trim() || customStepPrice === ''}
                        className="shrink-0 whitespace-nowrap min-w-[75px] h-[36px] bg-slate-700 hover:bg-slate-800 disabled:opacity-55 text-white rounded-xl px-4 py-2 text-xs font-bold transition-colors flex items-center justify-center gap-1 cursor-pointer shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Consolidated Quote Line Items Table */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider text-left">
                  Quote Line Items ({quoteSteps.length})
                </h3>
                {editingJobs.length > 1 && selectedJobForMatrix && (
                  <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setLineItemsScopeFilter('all')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                        lineItemsScopeFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All Components ({quoteSteps.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setLineItemsScopeFilter('selected')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                        lineItemsScopeFilter === 'selected'
                          ? 'bg-white text-purple-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Only {selectedJobForMatrix.id} ({quoteSteps.filter(s => s.stepName.startsWith(`${selectedJobForMatrix.id} - `)).length})
                    </button>
                  </div>
                )}
              </div>
              <div className="border border-slate-200 rounded-xl overflow-hidden overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-400 uppercase font-semibold border-b border-slate-200 text-[9px] tracking-wider">
                      <th className="p-3 pl-4">Component</th>
                      <th className="p-3">Step Description</th>
                      <th className="p-3">Source</th>
                      <th className="p-3 w-20 text-center">Qty</th>
                      <th className="p-3 w-28">Price/Each (R)</th>
                      <th className="p-3 w-28 text-right">Subtotal</th>
                      <th className="p-3 text-right pr-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const visibleItems = quoteSteps
                        .map((step, idx) => ({ step, idx }))
                        .filter(({ step }) => {
                          if (lineItemsScopeFilter !== 'selected' || !selectedJobForMatrix) return true;
                          return step.stepName.startsWith(`${selectedJobForMatrix.id} - `);
                        });

                      if (visibleItems.length === 0) {
                        return (
                          <tr>
                            <td colSpan={7} className="p-6 text-center text-slate-400 italic">
                              {quoteSteps.length === 0
                                ? 'No repair steps added. Select matrix steps or add custom ones above.'
                                : `No repair steps assigned yet for ${selectedJobForMatrix?.id || 'selected component'}.`}
                            </td>
                          </tr>
                        );
                      }

                      return visibleItems.map(({ step, idx }) => {
                        const qty = step.quantity || 1;
                        const subtotal = (Number(step.price) || 0) * qty;
                        const stepJobId = step.stepName.split(' - ')[0];
                        const matchedJob = editingJobs.find(j => j.id === stepJobId);
                        const isStepJobManual = isJobManualComponent(matchedJob, componentsList);
                        const cleanDesc = stripJobPrefixFromStepName(step.stepName, matchedJob?.id);

                        return (
                          <tr key={`${step.stepName}-${idx}`} className="hover:bg-slate-50/40">
                            <td className="p-3 pl-4 text-left whitespace-nowrap">
                              <div className="font-mono font-bold text-purple-900 text-[11px]">
                                {matchedJob ? matchedJob.id : stepJobId}
                              </div>
                              {matchedJob && (
                                <div className="text-[10px] text-slate-500 truncate max-w-[130px]">
                                  {matchedJob.componentType}
                                </div>
                              )}
                            </td>
                            <td className="p-3 font-medium text-slate-800 text-left">
                              {cleanDesc}
                            </td>
                            <td className="p-3 text-left">
                              {isStepJobManual ? (
                                <span className="bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 w-fit">
                                  <Wrench className="w-2.5 h-2.5 text-amber-700" />
                                  Manual Step
                                </span>
                              ) : step.isCustom ? (
                                <span className="bg-amber-50 text-amber-700 border border-amber-100 px-2 py-0.5 rounded text-[10px]">
                                  Custom
                                </span>
                              ) : (
                                <span className="bg-blue-50 text-blue-700 border border-blue-100 px-2 py-0.5 rounded text-[10px]">
                                  Pricing Matrix
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              <input
                                type="number"
                                min="1"
                                value={qty}
                                onChange={(e) => handleQuantityChange(idx, Number(e.target.value))}
                                className="w-14 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 focus:outline-hidden font-bold text-center bg-white"
                              />
                            </td>
                            <td className="p-3">
                              <div className="flex items-center gap-1.5 border border-slate-200 rounded-lg px-2 py-1 max-w-[110px] bg-white">
                                <span className="text-slate-400 font-semibold font-sans text-xs">
                                  R
                                </span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={step.price}
                                  onChange={(e) => handlePriceChange(idx, Number(e.target.value))}
                                  className="w-full bg-transparent border-0 p-0 text-xs text-slate-700 focus:ring-0 focus:outline-hidden font-bold text-right"
                                />
                              </div>
                            </td>
                            <td className="p-3 text-right font-bold font-mono text-slate-900 tabular-nums">
                              {formatCurrency(subtotal)}
                            </td>
                            <td className="p-3 text-right pr-4">
                              <button
                                type="button"
                                onClick={() => removeStep(idx)}
                                className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 cursor-pointer"
                                title="Remove repair step"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Link additional inspected components */}
            <div className="pt-1 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setLinkSearchTerm('');
                  setIsLinkPickerOpen(prev => !prev);
                }}
                className="w-full py-3 px-4 bg-purple-50/80 hover:bg-purple-100/80 text-purple-700 font-bold rounded-xl border border-purple-200 transition-all flex items-center justify-between group cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center font-extrabold">
                    <Link className="w-4 h-4" />
                  </div>
                  <div className="text-left">
                    <p className="text-xs font-bold text-slate-800">
                      Link Components from Other Deliveries
                    </p>
                    <p className="text-[10px] text-slate-500 font-normal">
                      Add inspected jobs to this pre-quote order
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] bg-purple-200/70 text-purple-900 font-extrabold px-2.5 py-0.5 rounded-full">
                    {otherEligibleJobs.length} available
                  </span>
                  <Plus className="w-4 h-4 text-purple-600" />
                </div>
              </button>

              {isLinkPickerOpen && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={linkSearchTerm}
                        onChange={(e) => setLinkSearchTerm(e.target.value)}
                        placeholder="Search by Job ID, DN #, customer, component, serial #..."
                        className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:border-purple-500"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsLinkPickerOpen(false)}
                      className="px-3 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-xl cursor-pointer"
                    >
                      Close
                    </button>
                  </div>

                  <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                    {filteredLinkableJobs.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-4">
                        {otherEligibleJobs.length === 0
                          ? 'No other inspected components available.'
                          : 'No inspected components match your search.'}
                      </p>
                    ) : (
                      filteredLinkableJobs.map(job => (
                        <div
                          key={job.id}
                          className="p-2.5 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 truncate">
                              {job.id} · {job.customerName || 'No Customer'}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono truncate">
                              DN: {job.deliveryNoteNumber || 'N/A'} · {job.componentType}{' '}
                              {job.modelName ? `(${job.modelName})` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleLinkJob(job)}
                            className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Link Job</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Quoted By & Totals Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 text-left">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Quoted By *
                </label>
                <input
                  type="text"
                  required
                  value={quoterName}
                  onChange={(e) => setQuoterName(e.target.value)}
                  placeholder="Enter estimator name"
                  className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2 text-xs focus:outline-hidden focus:border-purple-500"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col justify-between text-right">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Total Combined Order Quote
                </span>
                <span className="text-2xl font-black text-slate-800 font-display mt-1 flex items-center justify-end gap-1 tabular-nums">
                  <span className="text-sm font-semibold text-slate-400 font-sans">R</span>
                  {totalCost.toLocaleString('en-ZA', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}
                </span>
                <span className="text-[11px] text-slate-500 font-mono mt-0.5 tabular-nums">
                  Incl 15% VAT: {formatCurrency(totalCost * 1.15)}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-5 sm:px-6 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
          <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={externalQuoteMade}
              onChange={(e) => setExternalQuoteMade(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
            />
            <span>Quote already made in external software</span>
          </label>

          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm hover:shadow-md disabled:opacity-55 cursor-pointer"
            >
              <CheckCircle className="w-4 h-4" />
              <span>{isSaving ? 'Saving Changes...' : 'Save Pre-Quote Changes'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
