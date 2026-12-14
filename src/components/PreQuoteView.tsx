import React, { useState, useEffect, useMemo } from 'react';
import { Job, ComponentMatrix, JobQuoteStep, getPreQuoteId, isJobManualComponent } from '../types';
import PreQuoteDocumentModal, { PreQuoteGroup } from './PreQuoteDocumentModal';
import EditPreQuoteModal from './EditPreQuoteModal';
import { computePreQuoteGroupTotalCost, getStepsForJobInGroup, stripJobPrefixFromStepName } from '../utils/preQuoteHelpers';
import { 
  Calculator, 
  Search, 
  Plus, 
  Trash2, 
  CheckCircle, 
  AlertCircle, 
  ArrowRight,
  RefreshCw,
  Lock,
  Link,
  Unlink,
  Layers,
  Check,
  Clock,
  X,
  Wrench,
  FileText,
  Eye,
  Printer,
  Edit2,
  CheckSquare,
  Square
} from 'lucide-react';

interface PreQuoteViewProps {
  jobs: Job[];
  componentsList: ComponentMatrix[];
  onUpdateJob: (job: Job) => Promise<void>;
  currentUser: any;
  initialJob?: Job | null;
}

const formatCurrency = (amount: number) => 'R ' + (amount || 0).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PreQuoteView({
  jobs,
  componentsList,
  onUpdateJob,
  currentUser,
  initialJob
}: PreQuoteViewProps) {
  // Top banner mode slider: 'create' (Pre Quote) | 'issued' (Issued PreQuotes)
  const [activeTopTab, setActiveTopTab] = useState<'create' | 'issued'>('create');
  const [issuedSearchTerm, setIssuedSearchTerm] = useState('');
  const [issuedTickFilter, setIssuedTickFilter] = useState<'all' | 'pending' | 'quoted'>('all');
  const [selectedIssuedGroupForDoc, setSelectedIssuedGroupForDoc] = useState<PreQuoteGroup | null>(null);
  const [selectedIssuedGroupForEdit, setSelectedIssuedGroupForEdit] = useState<PreQuoteGroup | null>(null);
  const [togglingPreQuoteId, setTogglingPreQuoteId] = useState<string | null>(null);
  const [externalQuoteMadeOnSubmit, setExternalQuoteMadeOnSubmit] = useState(false);

  // Helpers to group and manage deliveries
  const [selectedGroupJobs, setSelectedGroupJobs] = useState<Job[]>([]);
  const [selectedDeliveryNote, setSelectedDeliveryNote] = useState<string | null>(null);
  const [selectedJobForMatrix, setSelectedJobForMatrix] = useState<Job | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeLeftTab, setActiveLeftTab] = useState<'ready' | 'pending' | 'waiting'>('ready');

  // Sync initialJob
  useEffect(() => {
    if (initialJob) {
      if (initialJob.status === 'PreQuoted' || Boolean(initialJob.preQuoteDetails?.steps?.length)) {
        setActiveTopTab('issued');
      } else {
        setActiveTopTab('create');
      }
      if (initialJob.deliveryNoteNumber) {
        setSelectedDeliveryNote(initialJob.deliveryNoteNumber);
        const group = jobs.filter(j => j.deliveryNoteNumber === initialJob.deliveryNoteNumber);
        setSelectedGroupJobs(group.length > 0 ? group : [initialJob]);
      } else {
        setSelectedGroupJobs([initialJob]);
      }
    }
  }, [initialJob?.id, jobs]);

  useEffect(() => {
    if (initialJob) {
      setSelectedJobForMatrix(initialJob);
    }
  }, [initialJob?.id]);

  // Active Quote Draft
  const [quoteSteps, setQuoteSteps] = useState<JobQuoteStep[]>([]);
  const [lineItemsScopeFilter, setLineItemsScopeFilter] = useState<'all' | 'selected'>('all');
  const [quoterName, setQuoterName] = useState(currentUser?.displayName || currentUser?.email || '');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Selector for adding predefined steps
  const [selectedPredefinedStep, setSelectedPredefinedStep] = useState('');
  const [predefinedStepQty, setPredefinedStepQty] = useState<number>(1);

  // Modal for Linking Jobs from Other Deliveries
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [linkSearchTerm, setLinkSearchTerm] = useState('');
  const [customStepName, setCustomStepName] = useState('');
  const [customStepPrice, setCustomStepPrice] = useState<number | ''>('');
  const [customStepQty, setCustomStepQty] = useState<number>(1);

  // Inputs for adding steps & prices manually to manual/unlisted components
  const [manualStepName, setManualStepName] = useState('');
  const [manualStepPrice, setManualStepPrice] = useState<number | ''>('');
  const [manualStepQty, setManualStepQty] = useState<number>(1);

  // Grouping logic for the sidebar
  const getDeliveryGroups = () => {
    const groups: {
      [dn: string]: {
        deliveryNoteNumber: string;
        customerName: string;
        jobs: Job[];
        isBlocked: boolean;
        pendingInspectionCount: number;
        inspectedJobs: Job[];
      }
    } = {};

    jobs.forEach(job => {
      const dn = job.deliveryNoteNumber;
      if (!dn) return;

      if (!groups[dn]) {
        groups[dn] = {
          deliveryNoteNumber: dn,
          customerName: job.customerName,
          jobs: [],
          isBlocked: false,
          pendingInspectionCount: 0,
          inspectedJobs: []
        };
      }

      groups[dn].jobs.push(job);
      if (job.status === 'Received') {
        groups[dn].isBlocked = true;
        groups[dn].pendingInspectionCount += 1;
      } else if (job.status === 'Inspected') {
        groups[dn].inspectedJobs.push(job);
      }
    });

    return Object.values(groups);
  };

  const allGroups = getDeliveryGroups();

  // Filter groups that have at least one Inspected job
  const relevantGroups = allGroups.filter(g => g.jobs.some(j => j.status === 'Inspected'));

  // Apply search term
  const filteredGroups = relevantGroups.filter(g => 
    g.deliveryNoteNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
    g.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
    g.jobs.some(j => 
      j.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      j.componentType.toLowerCase().includes(searchTerm.toLowerCase()) ||
      j.modelName.toLowerCase().includes(searchTerm.toLowerCase())
    )
  );

  const readyGroups = filteredGroups.filter(g => !g.isBlocked);
  const blockedGroups = filteredGroups.filter(g => g.isBlocked);

  // Jobs still to be inspected (status === 'Received')
  const waitingInspectionJobs = jobs.filter(j => j.status === 'Received');
  const filteredWaitingJobs = waitingInspectionJobs.filter(j => 
    j.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (j.deliveryNoteNumber && j.deliveryNoteNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (j.customerName && j.customerName.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (j.componentType && j.componentType.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (j.modelName && j.modelName.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (j.serialNumber && j.serialNumber.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // Other eligible ready jobs from different deliveries that are NOT in the active quote group
  const otherEligibleJobs = jobs.filter(j => 
    j.status === 'Inspected' && 
    !selectedGroupJobs.some(selected => selected.id === j.id)
  );

  const filteredLinkableJobs = otherEligibleJobs.filter(j => {
    const q = linkSearchTerm.toLowerCase().trim();
    if (!q) return true;
    return (
      j.id.toLowerCase().includes(q) ||
      (j.deliveryNoteNumber && j.deliveryNoteNumber.toLowerCase().includes(q)) ||
      (j.customerName && j.customerName.toLowerCase().includes(q)) ||
      (j.componentType && j.componentType.toLowerCase().includes(q)) ||
      (j.modelName && j.modelName.toLowerCase().includes(q)) ||
      (j.serialNumber && j.serialNumber.toLowerCase().includes(q))
    );
  });

  // Check if current active job was signed/entered manually
  const isSelectedJobManual = isJobManualComponent(selectedJobForMatrix, componentsList);

  // Get pricing matrix for the job currently selected as the active matrix source
  const [selectedMatrixId, setSelectedMatrixId] = useState<string>('');

  const findMatrixForJob = (job: Job | null): ComponentMatrix | undefined => {
    if (!componentsList || componentsList.length === 0) return undefined;
    if (!job) return undefined;

    // If component is signed or entered manually, do NOT link a pricing matrix to it
    if (isJobManualComponent(job, componentsList)) {
      return undefined;
    }

    const targetType = (job.componentType || '').trim();
    const targetModel = (job.modelName || '').trim();

    // 1. Direct match on ID or Name
    let matched = componentsList.find(c => c.id === targetType || c.name === targetType);
    if (matched) return matched;

    // 2. Case and whitespace insensitive match
    const cleanType = targetType.toLowerCase().replace(/\s+/g, '');
    if (cleanType) {
      matched = componentsList.find(c => 
        c.id.toLowerCase().replace(/\s+/g, '') === cleanType || 
        (c.name && c.name.toLowerCase().replace(/\s+/g, '') === cleanType) ||
        c.id.toLowerCase().includes(cleanType) ||
        (c.name && c.name.toLowerCase().includes(cleanType))
      );
      if (matched) return matched;
    }

    // 3. Match by model name in matrix models list
    if (targetModel) {
      const cleanModel = targetModel.toLowerCase().replace(/\s+/g, '');
      matched = componentsList.find(c => 
        c.models && c.models.some(m => m.toLowerCase().replace(/\s+/g, '') === cleanModel)
      );
      if (matched) return matched;
    }

    // Fallback to first available pricing matrix only for standard catalog components
    return componentsList[0];
  };

  const activeMatrix = isSelectedJobManual
    ? undefined
    : (selectedMatrixId 
        ? componentsList.find(c => c.id === selectedMatrixId) || findMatrixForJob(selectedJobForMatrix)
        : findMatrixForJob(selectedJobForMatrix));

  // Helper to safely extract step price for a specific modelName
  const getStepPrice = (stepObj: { stepName: string; prices: Record<string, number> } | undefined, modelName: string): number => {
    if (!stepObj || !stepObj.prices) return 0;
    if (!modelName) {
      const firstVal = Object.values(stepObj.prices)[0];
      return typeof firstVal === 'number' ? firstVal : 0;
    }

    // Direct key match
    if (stepObj.prices[modelName] !== undefined) return stepObj.prices[modelName];

    // Case / trim match
    const cleanModel = modelName.trim().toLowerCase();
    const exactKey = Object.keys(stepObj.prices).find(k => k.trim().toLowerCase() === cleanModel);
    if (exactKey !== undefined) return stepObj.prices[exactKey];

    // Substring match
    const partialKey = Object.keys(stepObj.prices).find(k => 
      k.trim().toLowerCase().includes(cleanModel) || cleanModel.includes(k.trim().toLowerCase())
    );
    if (partialKey !== undefined) return stepObj.prices[partialKey];

    // Fallback to first available model price
    const firstVal = Object.values(stepObj.prices)[0];
    return typeof firstVal === 'number' ? firstVal : 0;
  };

  // Reset selected matrix override and manual inputs when selected job changes
  useEffect(() => {
    setSelectedMatrixId('');
    setSelectedPredefinedStep('');
    setManualStepName('');
    setManualStepPrice('');
    setManualStepQty(1);
  }, [selectedJobForMatrix]);

  // Sync selected job for matrix helper when group changes
  useEffect(() => {
    if (selectedGroupJobs.length > 0) {
      setQuoterName(currentUser?.displayName || currentUser?.email || '');
      
      // Default matrix source helper to the first job if not set or not in the current group
      if (!selectedJobForMatrix || !selectedGroupJobs.some(j => j.id === selectedJobForMatrix.id)) {
        setSelectedJobForMatrix(selectedGroupJobs[0]);
      }
    } else {
      setQuoteSteps([]);
      setSelectedJobForMatrix(null);
    }
  }, [selectedGroupJobs, currentUser]);

  const handleSelectGroup = (deliveryNoteNumber: string, inspectedJobs: Job[]) => {
    setSelectedDeliveryNote(deliveryNoteNumber);
    setSelectedGroupJobs(inspectedJobs);
    setQuoteSteps([]); // Start with a completely clean slate
    setSelectedPredefinedStep('');
    setCustomStepName('');
    setCustomStepPrice('');
    setManualStepName('');
    setManualStepPrice('');
    setManualStepQty(1);
    setExternalQuoteMadeOnSubmit(false);
  };

  const handleLinkJob = (jobToLink: Job) => {
    if (selectedGroupJobs.some(j => j.id === jobToLink.id)) return;
    
    // Add to group without prepopulating steps automatically
    setSelectedGroupJobs(prev => [...prev, jobToLink]);
  };

  const handleUnlinkJob = (jobId: string) => {
    setSelectedGroupJobs(prev => prev.filter(j => j.id !== jobId));
    // Filter out steps belonging to this unlinked job
    setQuoteSteps(prev => prev.filter(s => !s.stepName.startsWith(`${jobId} - `)));
    
    if (selectedJobForMatrix?.id === jobId) {
      const remaining = selectedGroupJobs.filter(j => j.id !== jobId);
      setSelectedJobForMatrix(remaining.length > 0 ? remaining[0] : null);
    }
  };

  // Add a step from the predefined pricing table
  const addPredefinedStep = () => {
    if (!selectedJobForMatrix || !selectedPredefinedStep) return;

    const fullStepName = `${selectedJobForMatrix.id} - ${selectedPredefinedStep}`;

    // Check if step is already added
    if (quoteSteps.some(s => s.stepName === fullStepName)) {
      alert("This step has already been added to the quote.");
      return;
    }

    let calculatedPrice = 0;
    if (activeMatrix) {
      const stepObj = activeMatrix.steps.find(s => s.stepName === selectedPredefinedStep);
      calculatedPrice = stepObj ? getStepPrice(stepObj, selectedJobForMatrix.modelName) : 0;
    }

    setQuoteSteps(prev => [
      ...prev,
      { stepName: fullStepName, price: calculatedPrice, quantity: Math.max(1, predefinedStepQty || 1) }
    ]);
    setSelectedPredefinedStep('');
    setPredefinedStepQty(1);
  };

  // Add a fully custom step
  const addCustomStep = () => {
    if (!selectedJobForMatrix || !customStepName.trim() || customStepPrice === '') {
      if (customStepPrice === '') {
        alert("Please enter a manual price for this custom step.");
      }
      return;
    }

    const fullStepName = `${selectedJobForMatrix.id} - ${customStepName.trim()}`;

    if (quoteSteps.some(s => s.stepName.toLowerCase() === fullStepName.toLowerCase())) {
      alert("A step with this name already exists.");
      return;
    }

    setQuoteSteps(prev => [
      ...prev,
      { stepName: fullStepName, price: Number(customStepPrice), quantity: Math.max(1, customStepQty || 1), isCustom: true }
    ]);
    setCustomStepName('');
    setCustomStepPrice('');
    setCustomStepQty(1);
  };

  // Add a repair step and manual price for manual / unlisted components
  const addManualStep = () => {
    if (!selectedJobForMatrix || !manualStepName.trim()) {
      alert("Please enter a step description.");
      return;
    }

    const fullStepName = `${selectedJobForMatrix.id} - ${manualStepName.trim()}`;

    if (quoteSteps.some(s => s.stepName.toLowerCase() === fullStepName.toLowerCase())) {
      alert("A step with this name has already been added to the quote.");
      return;
    }

    const price = typeof manualStepPrice === 'number' && !isNaN(manualStepPrice) ? manualStepPrice : 0;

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
    setQuoteSteps(prev => {
      const updated = [...prev];
      updated[idx].price = newPrice;
      return updated;
    });
  };

  const handleQuantityChange = (idx: number, newQty: number) => {
    setQuoteSteps(prev => {
      const updated = [...prev];
      updated[idx].quantity = Math.max(1, newQty);
      return updated;
    });
  };

  const totalCost = quoteSteps.reduce((sum, step) => sum + (step.price * (step.quantity || 1)), 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedGroupJobs.length === 0) return;

    if (quoteSteps.length === 0) {
      alert("Please add at least one repair step to the quote.");
      return;
    }

    setIsSubmitting(true);
    try {
      // Ensure all jobs in this pre-quote group share the EXACT same preQuoteId
      const existingPqId = selectedGroupJobs.find(j => j.preQuoteDetails?.preQuoteId)?.preQuoteDetails?.preQuoteId;
      const sharedPqId = existingPqId || getPreQuoteId(selectedGroupJobs[0], jobs);

      // Save pre-quote to all jobs in the quote group (per-job scoped steps & subtotal)
      const todayStr = new Date().toISOString().split('T')[0];
      const updatePromises = selectedGroupJobs.map(job => {
        const { steps: jobSteps, totalCost: jobTotalCost } = getStepsForJobInGroup(
          quoteSteps,
          job,
          selectedGroupJobs
        );
        const updatedJob: Job = {
          ...job,
          status: 'PreQuoted',
          preQuoteDetails: {
            preQuoteId: sharedPqId,
            steps: jobSteps,
            totalCost: jobTotalCost,
            quotedAt: todayStr,
            quotedBy: quoterName,
            externalQuoteCreated: externalQuoteMadeOnSubmit,
            externalQuoteCreatedAt: externalQuoteMadeOnSubmit ? todayStr : undefined,
            externalQuoteCreatedBy: externalQuoteMadeOnSubmit ? quoterName : undefined
          },
          updatedAt: new Date().toISOString()
        };
        return onUpdateJob(updatedJob);
      });

      await Promise.all(updatePromises);
      setSelectedGroupJobs([]);
      setSelectedDeliveryNote(null);
      setExternalQuoteMadeOnSubmit(false);
      alert(`Quote approved and applied to ${selectedGroupJobs.length} components.`);
    } catch (error) {
      console.error(error);
      alert("Error saving consolidated pre-quote pricing.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Predefined steps available for current active matrix source
  const availablePredefinedSteps = (
    activeMatrix
      ? activeMatrix.steps.map(s => s.stepName)
      : []
  ).filter(name => selectedJobForMatrix ? !quoteSteps.some(qs => qs.stepName === `${selectedJobForMatrix.id} - ${name}`) : true);

  // Issued PreQuotes grouping & filtering
  const readyForQuoteTotalCount = useMemo(
    () => relevantGroups.filter(g => !g.isBlocked).length,
    [relevantGroups]
  );

  const issuedPreQuoteGroups: PreQuoteGroup[] = useMemo(() => {
    const preQuotedJobs = jobs.filter(
      j => j.status === 'PreQuoted' || Boolean(j.preQuoteDetails?.steps && j.preQuoteDetails.steps.length > 0)
    );
    const map = new Map<string, Job[]>();
    preQuotedJobs.forEach(job => {
      const pqId = getPreQuoteId(job, jobs);
      if (!map.has(pqId)) {
        map.set(pqId, []);
      }
      map.get(pqId)!.push(job);
    });

    const groups: PreQuoteGroup[] = [];
    map.forEach((groupedJobs, pqId) => {
      const customerName = groupedJobs[0]?.customerName || 'Unknown Customer';
      const deliveryNotes = Array.from(new Set(groupedJobs.map(j => j.deliveryNoteNumber).filter(Boolean)));
      const totalCost = computePreQuoteGroupTotalCost(groupedJobs);
      const quotedBy = groupedJobs.find(j => j.preQuoteDetails?.quotedBy)?.preQuoteDetails?.quotedBy || 'Estimator';
      const quotedAt = groupedJobs.find(j => j.preQuoteDetails?.quotedAt)?.preQuoteDetails?.quotedAt || groupedJobs[0]?.dateReceived || '';
      const hasJobCard = groupedJobs.some(
        j => Boolean(j.jobCardDetails?.jobCardNumber) || j.status === 'JobCardCreated' || j.status === 'Closed'
      );
      const jobCardNumbers = Array.from(new Set(groupedJobs.map(j => j.jobCardDetails?.jobCardNumber).filter(Boolean))) as string[];
      const externalQuoteCreated = groupedJobs.some(j => Boolean(j.preQuoteDetails?.externalQuoteCreated));
      const externalQuoteCreatedAt = groupedJobs.find(j => j.preQuoteDetails?.externalQuoteCreatedAt)?.preQuoteDetails?.externalQuoteCreatedAt;
      const externalQuoteCreatedBy = groupedJobs.find(j => j.preQuoteDetails?.externalQuoteCreatedBy)?.preQuoteDetails?.externalQuoteCreatedBy;

      groups.push({
        preQuoteId: pqId,
        jobs: groupedJobs,
        customerName,
        deliveryNotes,
        totalCost,
        quotedBy,
        quotedAt,
        hasJobCard,
        jobCardNumbers,
        externalQuoteCreated,
        externalQuoteCreatedAt,
        externalQuoteCreatedBy
      });
    });

    return groups.sort((a, b) => {
      const dateCmp = (b.quotedAt || '').localeCompare(a.quotedAt || '');
      if (dateCmp !== 0) return dateCmp;
      return b.preQuoteId.localeCompare(a.preQuoteId);
    });
  }, [jobs]);

  const issuedQuotedTickCount = useMemo(
    () => issuedPreQuoteGroups.filter(g => Boolean(g.externalQuoteCreated)).length,
    [issuedPreQuoteGroups]
  );

  const issuedPendingTickCount = issuedPreQuoteGroups.length - issuedQuotedTickCount;

  const filteredIssuedPreQuotes = useMemo(() => {
    const q = issuedSearchTerm.trim().toLowerCase();
    return issuedPreQuoteGroups.filter(group => {
      if (issuedTickFilter === 'pending' && group.externalQuoteCreated) return false;
      if (issuedTickFilter === 'quoted' && !group.externalQuoteCreated) return false;
      if (!q) return true;
      return (
        group.preQuoteId.toLowerCase().includes(q) ||
        group.customerName.toLowerCase().includes(q) ||
        group.quotedBy.toLowerCase().includes(q) ||
        group.deliveryNotes.some(dn => dn.toLowerCase().includes(q)) ||
        group.jobs.some(
          j =>
            j.id.toLowerCase().includes(q) ||
            (j.componentType || '').toLowerCase().includes(q) ||
            (j.modelName || '').toLowerCase().includes(q) ||
            (j.serialNumber || '').toLowerCase().includes(q)
        )
      );
    });
  }, [issuedPreQuoteGroups, issuedSearchTerm, issuedTickFilter]);

  const handleToggleExternalQuoteTick = async (group: PreQuoteGroup) => {
    const nextTicked = !group.externalQuoteCreated;
    const todayStr = new Date().toISOString().split('T')[0];
    const actorName = currentUser?.displayName || currentUser?.email || 'Estimator';
    setTogglingPreQuoteId(group.preQuoteId);
    try {
      await Promise.all(
        group.jobs.map(job => {
          const updatedJob: Job = {
            ...job,
            preQuoteDetails: {
              ...(job.preQuoteDetails || {}),
              preQuoteId: job.preQuoteDetails?.preQuoteId || group.preQuoteId,
              externalQuoteCreated: nextTicked,
              externalQuoteCreatedAt: nextTicked ? todayStr : undefined,
              externalQuoteCreatedBy: nextTicked ? actorName : undefined
            },
            updatedAt: new Date().toISOString()
          };
          return onUpdateJob(updatedJob);
        })
      );
    } catch (err) {
      console.error('Error toggling external quote status:', err);
      alert('Failed to save quote tick status. Please try again.');
    } finally {
      setTogglingPreQuoteId(null);
    }
  };

  return (
    <div className="space-y-6" id="prequote-view-root">
      {/* Header with Top Slider between Pre Quote and Issued PreQuotes */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-600 shrink-0">
            <Calculator className="w-5 h-5" />
          </div>
          <div className="text-center md:text-left">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-800 font-display">
              Pre Quote
            </h1>
            <p className="text-xs text-slate-500">
              {activeTopTab === 'create'
                ? 'Build repair estimates for inspected deliveries and pass them to Job Cards'
                : 'View all issued pre-quotes and tick once the formal quote has been made on your quoting software'}
            </p>
          </div>
        </div>

        {/* Top Banner Mode Slider */}
        <div
          className="bg-slate-100 p-1 rounded-xl border border-slate-200 inline-grid grid-cols-2 w-full sm:w-auto min-w-[300px]"
          role="tablist"
          aria-label="Pre Quote Mode Slider"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTopTab === 'create'}
            onClick={() => setActiveTopTab('create')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTopTab === 'create'
                ? 'bg-white text-purple-700 shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calculator className="w-3.5 h-3.5 shrink-0" />
            <span>Pre Quote</span>
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
              activeTopTab === 'create' ? 'bg-purple-100 text-purple-800' : 'bg-slate-200 text-slate-700'
            }`}>
              {readyForQuoteTotalCount}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTopTab === 'issued'}
            onClick={() => setActiveTopTab('issued')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
              activeTopTab === 'issued'
                ? 'bg-white text-purple-700 shadow-xs border border-slate-200/80'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Issued PreQuotes</span>
            <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full ${
              activeTopTab === 'issued' ? 'bg-purple-100 text-purple-800' : 'bg-slate-200 text-slate-700'
            }`}>
              {issuedPreQuoteGroups.length}
            </span>
          </button>
        </div>
      </div>

      {activeTopTab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Delivery Queues */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm lg:col-span-1 space-y-5 text-left">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Waiting Pre Quote
            </h2>
            <span className="text-[10px] font-bold bg-purple-50 text-purple-700 px-2.5 py-1 rounded-full border border-purple-200 uppercase">
              Stage 3
            </span>
          </div>

          {/* Search bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search delivery notes, customer..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 pr-4 py-2 w-full text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:border-blue-500"
            />
          </div>

          {/* Tab Slider Control */}
          <div className="bg-slate-100 p-1 rounded-xl grid grid-cols-3 gap-1 border border-slate-200 w-full min-w-0">
            <button
              type="button"
              onClick={() => setActiveLeftTab('ready')}
              className={`min-w-0 w-full py-1.5 px-1 rounded-lg text-[10px] sm:text-[11px] font-bold transition-all flex items-center justify-center gap-1 ${
                activeLeftTab === 'ready'
                  ? 'bg-white text-emerald-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Ready to Quote"
            >
              <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />
              <span className="truncate">
                Ready<span className="hidden xl:inline"> to Quote</span>
              </span>
              <span className={`text-[9px] px-1 py-0.2 rounded-full font-extrabold shrink-0 ${
                activeLeftTab === 'ready' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
              }`}>
                {readyGroups.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveLeftTab('pending')}
              className={`min-w-0 w-full py-1.5 px-1 rounded-lg text-[10px] sm:text-[11px] font-bold transition-all flex items-center justify-center gap-1 ${
                activeLeftTab === 'pending'
                  ? 'bg-white text-amber-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Pending Inspection"
            >
              <Lock className="w-3 h-3 text-amber-500 shrink-0" />
              <span className="truncate">
                Pending<span className="hidden xl:inline"> Insp.</span>
              </span>
              <span className={`text-[9px] px-1 py-0.2 rounded-full font-extrabold shrink-0 ${
                activeLeftTab === 'pending' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'
              }`}>
                {blockedGroups.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveLeftTab('waiting')}
              className={`min-w-0 w-full py-1.5 px-1 rounded-lg text-[10px] sm:text-[11px] font-bold transition-all flex items-center justify-center gap-1 ${
                activeLeftTab === 'waiting'
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200/80'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Waiting Inspection"
            >
              <Clock className="w-3 h-3 text-blue-500 shrink-0" />
              <span className="truncate">
                Waiting<span className="hidden xl:inline"> Insp.</span>
              </span>
              <span className={`text-[9px] px-1 py-0.2 rounded-full font-extrabold shrink-0 ${
                activeLeftTab === 'waiting' ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-600'
              }`}>
                {filteredWaitingJobs.length}
              </span>
            </button>
          </div>

          {/* TAB 1: Ready to Quote Deliveries */}
          {activeLeftTab === 'ready' && (
            <div className="space-y-3">
              <h3 className="text-[11px] font-bold text-emerald-600 uppercase tracking-widest flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" />
                Ready to Quote ({readyGroups.length})
              </h3>
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {readyGroups.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-xs font-medium">No deliveries ready to quote.</p>
                    <p className="text-[11px] text-slate-400 mt-1">Check Pending or Waiting Inspection tabs.</p>
                  </div>
                ) : (
                  readyGroups.map(group => {
                    const isSelected = selectedDeliveryNote === group.deliveryNoteNumber;
                    return (
                      <button
                        key={group.deliveryNoteNumber}
                        type="button"
                        onClick={() => handleSelectGroup(group.deliveryNoteNumber, group.inspectedJobs)}
                        className={`w-full text-left p-4 rounded-xl border transition-all flex flex-col gap-2 ${
                          isSelected
                            ? 'border-purple-500 bg-purple-50/20 shadow-xs ring-2 ring-purple-500/20'
                            : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/50 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-800 font-display">DN: {group.deliveryNoteNumber}</span>
                          <span className="text-[10px] text-emerald-600 bg-emerald-50 border border-emerald-150 px-2 py-0.5 rounded-md font-bold">Passed QC</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-600">
                          {group.customerName}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {group.inspectedJobs.map(job => (
                            <span key={job.id} className="text-[9px] font-bold bg-slate-100 text-slate-600 border border-slate-200 px-1.5 py-0.5 rounded-sm">
                              {job.id} ({job.modelName})
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Pending Inspection Deliveries */}
          {activeLeftTab === 'pending' && (
            <div className="space-y-3">
              <h3 className="text-[11px] font-bold text-amber-600 uppercase tracking-widest flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                Pending Inspection ({blockedGroups.length})
              </h3>
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {blockedGroups.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-xs font-medium">No active deliveries are pending inspection.</p>
                  </div>
                ) : (
                  blockedGroups.map(group => (
                    <div
                      key={group.deliveryNoteNumber}
                      className="w-full p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col gap-2 text-left"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 font-display">DN: {group.deliveryNoteNumber}</span>
                        <span className="text-[9px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md font-bold uppercase flex items-center gap-0.5">
                          <Lock className="w-2.5 h-2.5" />
                          Locked
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-600">
                        {group.customerName}
                      </div>
                      <div className="bg-amber-50 border border-amber-100 rounded-lg p-2.5 flex items-start gap-1.5 mt-1">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0 mt-0.5" />
                        <div className="text-[10px] text-amber-800 leading-normal">
                          <p className="font-bold">Awaiting Inspector Quality Pass</p>
                          <p className="text-slate-600 font-normal mt-0.5">
                            {group.pendingInspectionCount} of {group.jobs.length} components must be inspected before you can estimate this delivery.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {group.jobs.map(job => (
                          <span
                            key={job.id}
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-sm border ${
                              job.status === 'Received'
                                ? 'bg-amber-50 text-amber-600 border-amber-150'
                                : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {job.id}: {job.status === 'Received' ? 'Pending' : 'Inspected'}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Waiting Inspection (All jobs still to be inspected) */}
          {activeLeftTab === 'waiting' && (
            <div className="space-y-3">
              <h3 className="text-[11px] font-bold text-blue-600 uppercase tracking-widest flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Waiting Inspection ({filteredWaitingJobs.length})
              </h3>
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {filteredWaitingJobs.length === 0 ? (
                  <div className="text-center py-8 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                    <p className="text-xs font-medium">No components currently waiting for inspection.</p>
                    <p className="text-[11px] text-slate-400 mt-1">All received jobs have completed quality inspection.</p>
                  </div>
                ) : (
                  filteredWaitingJobs.map(job => (
                    <div
                      key={job.id}
                      className="w-full p-4 rounded-xl border border-blue-100 bg-blue-50/30 hover:bg-blue-50/60 transition-all flex flex-col gap-2 text-left"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 font-display">{job.id}</span>
                        <span className="text-[9px] text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md font-bold uppercase flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5 text-blue-500" />
                          Awaiting Inspection
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-slate-700">
                        {job.customerName || 'No Customer Specified'}
                      </div>
                      <div className="text-xs text-slate-600 space-y-0.5">
                        <div><span className="font-semibold text-slate-400">DN:</span> {job.deliveryNoteNumber || 'N/A'}</div>
                        <div><span className="font-semibold text-slate-400">Component:</span> {job.componentType} {job.modelName ? `(${job.modelName})` : ''}</div>
                        {job.serialNumber && <div><span className="font-semibold text-slate-400">S/N:</span> {job.serialNumber}</div>}
                      </div>
                      <div className="mt-1 bg-white border border-blue-150 rounded-lg p-2 flex items-center justify-between text-[10px]">
                        <span className="text-slate-500 font-medium">Received: {job.dateReceived || job.createdAt ? new Date(job.dateReceived || job.createdAt).toLocaleDateString() : 'Today'}</span>
                        <span className="font-bold text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-md">QC Inspection Pending</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Quote Worksheet */}
        <div className="lg:col-span-2">
          {selectedGroupJobs.length > 0 ? (
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              {/* Worksheet Header */}
              <div className="p-6 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-purple-600 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-100 uppercase flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5" />
                      Consolidated Quote Worksheet
                    </span>
                    {selectedDeliveryNote && (
                      <span className="text-xs text-slate-500 font-mono font-bold">Delivery: {selectedDeliveryNote}</span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold text-slate-800 font-display mt-1">
                    Order Pricing for {selectedGroupJobs.length} Component(s)
                  </h2>
                </div>
                <div className="text-right text-xs">
                  <p className="font-bold text-slate-700">Combined Order</p>
                  <p className="text-slate-400 mt-0.5 font-semibold">
                    {selectedGroupJobs.map(j => j.id).join(', ')}
                  </p>
                </div>
              </div>

              {/* Jobs List in current Quote group */}
              <div className="px-6 pt-5 space-y-3 text-left">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Components in this Quote</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {selectedGroupJobs.map(job => (
                    <div key={job.id} className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 flex items-center justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-800">{job.id}</span>
                          <span className="text-[10px] font-bold text-purple-700 bg-purple-50 border border-purple-150 px-1.5 py-0.5 rounded-sm">
                            {job.componentType} ({job.modelName})
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 font-semibold font-mono">SN: {job.serialNumber}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnlinkJob(job.id)}
                        className="text-slate-400 hover:text-red-500 p-1.5 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        title="Remove component from this pre-quote"
                      >
                        <Unlink className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-6 space-y-6">
                {/* Active Matrix Selection & Step Adding */}
                <div className="space-y-4 bg-slate-50 p-4.5 rounded-xl border border-slate-200">
                  {/* Selector for which component's matrix to view */}
                  <div className="space-y-2 text-left">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider">
                      Active Component Scope <span className="font-normal normal-case text-slate-400">(steps added below apply only to the selected component)</span>
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {selectedGroupJobs.map(job => {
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
                            <span className={`w-2.5 h-2.5 rounded-full ${selectedJobForMatrix?.id === job.id ? 'bg-white' : 'bg-purple-500'}`}></span>
                            <span>{job.id} ({job.modelName})</span>
                            <span className={`text-[10px] font-semibold px-1.5 py-0.2 rounded ${
                              selectedJobForMatrix?.id === job.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                            }`}>
                              {compStepCount} {compStepCount === 1 ? 'step' : 'steps'}
                            </span>
                            {isJobManual && (
                              <span className={`text-[9px] px-1.5 py-0.2 rounded font-extrabold uppercase ${
                                selectedJobForMatrix?.id === job.id ? 'bg-amber-400 text-amber-950' : 'bg-amber-100 text-amber-800'
                              }`}>
                                Manual
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {selectedJobForMatrix && (
                      <div className="p-3 bg-amber-50/90 border border-amber-200/80 rounded-xl flex items-start gap-2.5 text-left text-xs mt-2 shadow-2xs">
                        <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <p className="font-bold text-amber-950">
                              Inspection Findings for <span className="underline">{selectedJobForMatrix.id}</span> ({selectedJobForMatrix.componentType} - {selectedJobForMatrix.modelName}):
                            </p>
                            {selectedJobForMatrix.inspectionDetails?.inspectorName && (
                              <span className="text-[10px] font-semibold text-amber-800 bg-amber-100/90 px-2 py-0.5 rounded-md border border-amber-200">
                                Inspector: {selectedJobForMatrix.inspectionDetails.inspectorName}
                              </span>
                            )}
                          </div>
                          <p className="text-amber-900 mt-1 italic font-medium">
                            "{selectedJobForMatrix.inspectionDetails?.findings || 'No specific findings recorded during inspection.'}"
                          </p>
                          {selectedJobForMatrix.inspectionDetails?.customerInstructions && (
                            <p className="text-amber-900 mt-1 text-[11px]">
                              <strong className="text-amber-950 font-bold">Customer Instructions:</strong> {selectedJobForMatrix.inspectionDetails.customerInstructions}
                            </p>
                          )}
                          {selectedJobForMatrix.inspectionDetails?.inspectorNotes && (
                            <p className="text-amber-900 mt-1 text-[11px]">
                              <strong className="text-amber-950 font-bold">Inspector Notes:</strong> {selectedJobForMatrix.inspectionDetails.inspectorNotes}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {isSelectedJobManual ? (
                    /* Manual Component: No pricing matrix linked, prequoter adds steps and prices manually */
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

                      {/* Quick workshop suggestions */}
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

                      {/* Inputs: Step Name, Price (R), Qty, Add button */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end pt-1">
                        <div className="sm:col-span-6 space-y-1">
                          <label className="block text-[11px] font-bold text-slate-600">Step Description *</label>
                          <input
                            type="text"
                            placeholder="e.g. Strip & Assess, Cylinder Honing..."
                            value={manualStepName}
                            onChange={(e) => setManualStepName(e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-hidden text-slate-800"
                          />
                        </div>

                        <div className="sm:col-span-3 space-y-1">
                          <label className="block text-[11px] font-bold text-slate-600">Price (R)</label>
                          <div className="flex items-center gap-1.5 bg-white border border-slate-300 focus-within:border-amber-500 rounded-xl px-3 py-2">
                            <span className="text-xs font-bold text-slate-400">R</span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder="0.00"
                              value={manualStepPrice}
                              onChange={(e) => setManualStepPrice(e.target.value === '' ? '' : Number(e.target.value))}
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
                      {/* Predefined Steps add */}
                      <div className="space-y-2 text-left">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                            Add Step from Matrix {activeMatrix ? `(${activeMatrix.name || activeMatrix.id})` : ''}
                          </label>
                          {componentsList.length > 1 && (
                            <select
                              value={selectedMatrixId || activeMatrix?.id || ''}
                              onChange={(e) => setSelectedMatrixId(e.target.value)}
                              className="text-[11px] font-bold text-purple-700 bg-purple-50 border border-purple-200 rounded-lg px-2 py-0.5 focus:outline-hidden shrink-0 max-w-[150px] truncate"
                              title="Switch Matrix Source"
                            >
                              {componentsList.map(m => (
                                <option key={m.id} value={m.id}>Matrix: {m.name || m.id}</option>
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
                              const price = selectedJobForMatrix && originalStep ? getStepPrice(originalStep, selectedJobForMatrix.modelName) : null;
                              return (
                                <option key={`${name}-${idx}`} value={name}>
                                  {name} {price !== null ? `(R${price})` : ''}
                                </option>
                              );
                            })}
                            {availablePredefinedSteps.length === 0 && (
                              <option value="" disabled>All workshop steps already added</option>
                            )}
                          </select>
                          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shrink-0" title="Quantity (Default 1)">
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Qty</span>
                            <input
                              type="number"
                              min="1"
                              value={predefinedStepQty}
                              onChange={(e) => setPredefinedStepQty(Math.max(1, Number(e.target.value)))}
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
                        {!activeMatrix && selectedJobForMatrix && (
                          <p className="text-[10px] text-red-500 font-semibold mt-1">
                            * Pricing matrix was not found for component {selectedJobForMatrix.componentType}. Please define it in Admin Center.
                          </p>
                        )}
                      </div>

                      {/* Custom steps add */}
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
                            onChange={(e) => setCustomStepPrice(e.target.value === '' ? '' : Number(e.target.value))}
                            className="w-20 shrink-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                          />
                          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shrink-0" title="Quantity (Default 1)">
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

                {/* Active quote steps list table */}
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider text-left">
                      Quote Line Items ({quoteSteps.length})
                    </h3>
                    {selectedGroupJobs.length > 1 && selectedJobForMatrix && (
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
                                    ? 'No repair steps added. Select a component above and add matrix or custom steps.'
                                    : `No repair steps added yet for ${selectedJobForMatrix?.id || 'selected component'}.`}
                                </td>
                              </tr>
                            );
                          }

                          return visibleItems.map(({ step, idx }) => {
                            const qty = step.quantity || 1;
                            const subtotal = step.price * qty;
                            const stepJobId = step.stepName.split(' - ')[0];
                            const matchedJob = selectedGroupJobs.find(j => j.id === stepJobId);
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
                                    <span className="bg-amber-50 text-amber-700 border border-amber-100 px-2 py-0.5 rounded text-[10px]">Custom</span>
                                  ) : (
                                    <span className="bg-blue-50 text-blue-700 border border-blue-100 px-2 py-0.5 rounded text-[10px]">Pricing Matrix</span>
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
                                    <span className="text-slate-400 font-semibold font-sans text-xs">R</span>
                                    <input
                                      type="number"
                                      min="0"
                                      value={step.price}
                                      onChange={(e) => handlePriceChange(idx, Number(e.target.value))}
                                      className="w-full bg-transparent border-0 p-0 text-xs text-slate-700 focus:ring-0 focus:outline-hidden font-bold text-right"
                                    />
                                  </div>
                                </td>
                                <td className="p-3 text-right font-bold font-mono text-slate-900">
                                  {formatCurrency(subtotal)}
                                </td>
                                <td className="p-3 text-right pr-4">
                                  <button
                                    type="button"
                                    onClick={() => removeStep(idx)}
                                    className="text-red-500 hover:text-red-700 p-1.5 rounded-lg hover:bg-red-50 cursor-pointer"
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

                {/* Dynamic Linking Button for Out-of-the-norm Circumstances */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLinkSearchTerm('');
                      setIsLinkModalOpen(true);
                    }}
                    className="w-full py-3 px-4 bg-purple-50/80 hover:bg-purple-100/80 text-purple-700 font-bold rounded-xl border border-purple-200 transition-all flex items-center justify-between group cursor-pointer shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-purple-600 text-white flex items-center justify-center font-extrabold group-hover:scale-105 transition-transform shadow-2xs">
                        <Link className="w-4 h-4" />
                      </div>
                      <div className="text-left">
                        <p className="text-xs font-bold text-slate-800">Link Components from Other Deliveries</p>
                        <p className="text-[10px] text-slate-500 font-normal">Add out-of-the-norm inspected jobs to this prequote order</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] bg-purple-200/70 text-purple-900 font-extrabold px-2.5 py-0.5 rounded-full">
                        {otherEligibleJobs.length} available
                      </span>
                      <Plus className="w-4 h-4 text-purple-600 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                </div>

                {/* totals card and quoter */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 text-left">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">Quoted By *</label>
                    <input
                      type="text"
                      required
                      value={quoterName}
                      onChange={(e) => setQuoterName(e.target.value)}
                      placeholder="Enter estimator name"
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2 text-xs focus:outline-hidden"
                    />
                  </div>

                  <div className="bg-slate-50 border border-slate-150 rounded-xl p-4 flex flex-col justify-between text-right">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Combined Order Quote</span>
                    <span className="text-2xl font-black text-slate-800 font-display mt-2 flex items-center justify-end gap-1">
                      <span className="text-sm font-semibold text-slate-400 font-sans">R</span>
                      {totalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-6 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={externalQuoteMadeOnSubmit}
                    onChange={(e) => setExternalQuoteMadeOnSubmit(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  <span>Quote already made in external software</span>
                </label>

                <div className="flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedGroupJobs([]);
                      setSelectedDeliveryNote(null);
                      setExternalQuoteMadeOnSubmit(false);
                    }}
                    className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                  >
                    Cancel Quote
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm hover:shadow-md disabled:opacity-55 cursor-pointer"
                  >
                    {isSubmitting ? 'Saving Estimates...' : 'Approve & Pass to Job Cards'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 shadow-sm text-center text-slate-400">
              <Calculator className="w-12 h-12 mx-auto mb-3 text-slate-200" />
              <h3 className="text-base font-semibold text-slate-700">Select a delivery for Estimating</h3>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                Once all components on a delivery have passed quality inspection, the delivery is unlocked and ready to quote as a single combined order.
              </p>
            </div>
          )}
        </div>
      </div>
      )}

      {/* ==================== TAB 2: ISSUED PREQUOTES ==================== */}
      {activeTopTab === 'issued' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden text-left">
          {/* Toolbar */}
          <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-800 font-display">
                Issued PreQuotes Register
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {issuedPreQuoteGroups.length} issued {issuedPreQuoteGroups.length === 1 ? 'pre-quote' : 'pre-quotes'} · {issuedPendingTickCount} awaiting quote tick · {issuedQuotedTickCount} ticked as quoted
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {/* Filter Slider */}
              <div className="bg-slate-200/70 p-1 rounded-xl inline-flex items-center gap-1 border border-slate-200">
                <button
                  type="button"
                  onClick={() => setIssuedTickFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    issuedTickFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({issuedPreQuoteGroups.length})
                </button>
                <button
                  type="button"
                  onClick={() => setIssuedTickFilter('pending')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    issuedTickFilter === 'pending'
                      ? 'bg-white text-amber-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Needs Quote ({issuedPendingTickCount})
                </button>
                <button
                  type="button"
                  onClick={() => setIssuedTickFilter('quoted')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    issuedTickFilter === 'quoted'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Quote Made ({issuedQuotedTickCount})
                </button>
              </div>

              {/* Search */}
              <div className="relative min-w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={issuedSearchTerm}
                  onChange={(e) => setIssuedSearchTerm(e.target.value)}
                  placeholder="Search PreQuote #, DN, customer..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-hidden focus:border-purple-500"
                />
                {issuedSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setIssuedSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Table */}
          {filteredIssuedPreQuotes.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <FileText className="w-10 h-10 mx-auto mb-3 text-slate-200" />
              <p className="text-sm font-semibold text-slate-700">
                {issuedPreQuoteGroups.length === 0
                  ? 'No PreQuotes have been issued yet'
                  : 'No issued PreQuotes match your filter'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {issuedPreQuoteGroups.length === 0
                  ? 'Switch to the Pre Quote tab to create and approve a repair pre-quote.'
                  : 'Try clearing your search or switching the filter above.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider font-bold border-b border-slate-200">
                    <th className="py-3.5 px-4 pl-6">PreQuote ID</th>
                    <th className="py-3.5 px-4">Customer &amp; DN #</th>
                    <th className="py-3.5 px-4">Components</th>
                    <th className="py-3.5 px-4">Total (Excl / Incl VAT)</th>
                    <th className="py-3.5 px-4">Quoted By &amp; Date</th>
                    <th className="py-3.5 px-4">Workshop Stage</th>
                    <th className="py-3.5 px-4">Quote Made (Software)</th>
                    <th className="py-3.5 px-4 pr-6 text-right">Document</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredIssuedPreQuotes.map((group) => {
                    const isToggling = togglingPreQuoteId === group.preQuoteId;
                    const isQuotedExternal = Boolean(group.externalQuoteCreated);

                    return (
                      <tr
                        key={group.preQuoteId}
                        className={`transition-colors ${
                          isQuotedExternal ? 'bg-emerald-50/20 hover:bg-emerald-50/40' : 'hover:bg-purple-50/20'
                        }`}
                      >
                        {/* PreQuote ID */}
                        <td className="py-3.5 px-4 pl-6 align-top">
                          <div className="font-mono font-black text-purple-900 text-xs">
                            {group.preQuoteId}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {group.jobs.length} {group.jobs.length === 1 ? 'component' : 'components'}
                          </div>
                        </td>

                        {/* Customer & Delivery Note */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-bold text-slate-800">{group.customerName}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            DN: {group.deliveryNotes.length > 0 ? group.deliveryNotes.join(', ') : 'N/A'}
                          </div>
                        </td>

                        {/* Components */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="max-h-20 overflow-y-auto pr-1 space-y-1">
                            {group.jobs.map((j, i) => (
                              <div key={j.id || i} className="text-xs text-slate-700 flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-semibold text-slate-900">{j.id}</span>
                                <span className="text-slate-300">·</span>
                                <span className="font-semibold">{j.componentType}</span>
                                {j.modelName && <span className="text-slate-500">({j.modelName})</span>}
                              </div>
                            ))}
                          </div>
                        </td>

                        {/* Total Cost */}
                        <td className="py-3.5 px-4 align-top font-mono">
                          <div className="font-bold text-slate-900">{formatCurrency(group.totalCost)}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Incl VAT: {formatCurrency(group.totalCost * 1.15)}
                          </div>
                        </td>

                        {/* Quoted By & Date */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="font-semibold text-slate-800">{group.quotedBy}</div>
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">{group.quotedAt || '—'}</div>
                        </td>

                        {/* Workshop Stage */}
                        <td className="py-3.5 px-4 align-top text-xs">
                          {group.hasJobCard ? (
                            <span className="font-semibold text-emerald-700">
                              Job Card Issued{group.jobCardNumbers.length > 0 ? ` (${group.jobCardNumbers.join(', ')})` : ''}
                            </span>
                          ) : (
                            <span className="font-semibold text-purple-700">
                              Pre-Quoted
                            </span>
                          )}
                        </td>

                        {/* Quote Made Checkbox Tick */}
                        <td className="py-3.5 px-4 align-top">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isQuotedExternal}
                            disabled={isToggling}
                            onClick={() => handleToggleExternalQuoteTick(group)}
                            title={isQuotedExternal ? 'Click to untick Quote Made' : 'Tick once formal quote has been made on your quoting software'}
                            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer disabled:opacity-60 ${
                              isQuotedExternal
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                            }`}
                          >
                            {isToggling ? (
                              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                            ) : isQuotedExternal ? (
                              <CheckSquare className="w-4 h-4 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span>{isQuotedExternal ? 'Quote Made' : 'Mark Quote Made'}</span>
                          </button>
                          {isQuotedExternal && (group.externalQuoteCreatedBy || group.externalQuoteCreatedAt) && (
                            <div className="text-[10px] text-emerald-700 mt-1 font-medium">
                              {[group.externalQuoteCreatedBy, group.externalQuoteCreatedAt].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>

                        {/* Document Edit / View / Print */}
                        <td className="py-3.5 px-4 pr-6 align-top text-right">
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <button
                              type="button"
                              onClick={() => setSelectedIssuedGroupForEdit(group)}
                              className="inline-flex items-center gap-1 font-bold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-xl border border-amber-200 transition-all cursor-pointer text-[11px]"
                              title="Edit Pre-Quote Pricing & Steps"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-amber-700" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedIssuedGroupForDoc(group)}
                              className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded-xl border border-slate-300 transition-all cursor-pointer text-[11px]"
                              title="View / Print PreQuote Sheet"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-600" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedIssuedGroupForDoc(group)}
                              className="inline-flex items-center gap-1 font-bold text-purple-800 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 px-2.5 py-1.5 rounded-xl border border-purple-200 transition-all cursor-pointer text-[11px]"
                              title="Print PreQuote Sheet"
                            >
                              <Printer className="w-3.5 h-3.5 text-purple-600" />
                              <span>Print</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PreQuote Sheet View / Print Modal */}
      {selectedIssuedGroupForDoc && (
        <PreQuoteDocumentModal
          group={selectedIssuedGroupForDoc}
          onClose={() => setSelectedIssuedGroupForDoc(null)}
        />
      )}

      {/* Edit PreQuote Modal */}
      {selectedIssuedGroupForEdit && (
        <EditPreQuoteModal
          group={selectedIssuedGroupForEdit}
          allJobs={jobs}
          componentsList={componentsList}
          currentUser={currentUser}
          onUpdateJob={onUpdateJob}
          onClose={() => setSelectedIssuedGroupForEdit(null)}
        />
      )}
      {/* POPUP MODAL: SEARCH & LINK JOBS FROM OTHER DELIVERIES */}
      {isLinkModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh] text-left">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-purple-100 border border-purple-200 text-purple-700 flex items-center justify-center">
                  <Link className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-800 font-display">
                    Link Jobs from Other Deliveries
                  </h3>
                  <p className="text-xs text-slate-500">
                    Search & add inspected components from other delivery notes into this quote
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLinkModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-2 rounded-xl hover:bg-slate-200/60 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Input Bar */}
            <div className="p-4 border-b border-slate-100 bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={linkSearchTerm}
                  onChange={(e) => setLinkSearchTerm(e.target.value)}
                  placeholder="Search by Job ID, DN #, customer, component, serial #..."
                  className="w-full pl-10 pr-12 py-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:border-purple-500 focus:bg-white transition-all"
                  autoFocus
                />
                {linkSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setLinkSearchTerm('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Modal Candidate List */}
            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {filteredLinkableJobs.length === 0 ? (
                <div className="text-center py-10 text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <p className="text-xs font-semibold text-slate-600">
                    {otherEligibleJobs.length === 0
                      ? "No other inspected components available from different deliveries."
                      : "No components match your search filter."}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Only components that have passed QC Inspection (status: Inspected) and are not yet linked will appear here.
                  </p>
                </div>
              ) : (
                filteredLinkableJobs.map(job => (
                  <div
                    key={job.id}
                    className="p-3.5 bg-white hover:bg-purple-50/20 border border-slate-200 hover:border-purple-300 rounded-xl flex items-center justify-between text-left transition-all gap-3 shadow-2xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-800 font-display">{job.id}</span>
                        <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md font-bold">
                          Inspected QC Pass
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-700">{job.customerName || 'No Customer Specified'}</p>
                      <div className="text-[11px] text-slate-500 font-mono space-x-2">
                        <span>DN: {job.deliveryNoteNumber || 'N/A'}</span>
                        <span>•</span>
                        <span>{job.componentType} {job.modelName ? `(${job.modelName})` : ''}</span>
                        {job.serialNumber && (
                          <>
                            <span>•</span>
                            <span>SN: {job.serialNumber}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleLinkJob(job)}
                      className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-3.5 py-1.5 rounded-lg text-xs flex items-center gap-1 transition-all cursor-pointer shadow-2xs shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Link Job</span>
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between">
              <p className="text-xs text-slate-500 font-medium">
                Currently in quote: <span className="font-bold text-purple-700">{selectedGroupJobs.length} components</span>
              </p>
              <button
                type="button"
                onClick={() => setIsLinkModalOpen(false)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
