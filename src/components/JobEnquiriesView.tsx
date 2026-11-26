import React, { useState, useEffect } from 'react';
import { Job, JobFile, CustomColumn, ComponentMatrix, JobCardFormatConfig, DEFAULT_JOB_CARD_FORMAT, deduplicateJobFiles, ConsumableAllocationLog, WorksheetEntry, getPreQuoteId, hasJobGoAhead } from '../types';
import { getConsumableAllocationLogs, getWorksheetEntries } from '../dbService';
import { compressFile } from '../utils/imageCompressor';
import JobCardDocument from './JobCardDocument';
import CameraCaptureModal from './CameraCaptureModal';
import PreQuoteDocumentModal, { PreQuoteGroup } from './PreQuoteDocumentModal';
import { openInNewWindow } from '../utils/printDoc';
import { 
  Archive, 
  Search, 
  CheckCircle2, 
  AlertCircle, 
  FileText, 
  UserCheck, 
  Lock, 
  ClipboardCheck, 
  Wrench, 
  Calculator, 
  Layers, 
  UserX, 
  FileDown, 
  Paperclip, 
  Activity, 
  X,
  Printer,
  Edit2,
  Save,
  Check,
  Eye,
  Clock,
  Camera,
  Image as ImageIcon,
  Upload,
  Trash2,
  Download,
  ZoomIn,
  Plus,
  Truck,
  FileImage,
  RotateCcw,
  AlertTriangle,
  ClipboardList,
  PackageCheck,
  ShieldCheck,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

interface JobEnquiriesViewProps {
  jobs: Job[];
  customColumns: CustomColumn[];
  componentsList?: ComponentMatrix[];
  onUpdateJob: (job: Job) => Promise<void>;
  onDeleteJob?: (id: string) => Promise<void>;
  onDeleteAllJobs?: () => Promise<void>;
  currentUser: any;
  jobCardFormat?: JobCardFormatConfig;
}

export default function JobEnquiriesView({
  jobs,
  customColumns,
  componentsList = [],
  onUpdateJob,
  onDeleteJob,
  onDeleteAllJobs,
  currentUser,
  jobCardFormat
}: JobEnquiriesViewProps) {
  const format = jobCardFormat || DEFAULT_JOB_CARD_FORMAT;

  const [searchTerm, setSearchTerm] = useState('');
  const [jobToDelete, setJobToDelete] = useState<Job | null>(null);
  const [showDeleteAllModal, setShowDeleteAllModal] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  // Default filter: 'WaitingGoAhead' (Jobs with job cards waiting for customer's go-ahead / order)
  const [statusFilter, setStatusFilter] = useState<string>('WaitingGoAhead');
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [selectedPreQuoteGroup, setSelectedPreQuoteGroup] = useState<PreQuoteGroup | null>(null);

  const handleViewPreQuote = (job: Job) => {
    const pqId = getPreQuoteId(job, jobs);
    const relatedJobs = jobs.filter(j => 
      (j.preQuoteDetails?.preQuoteId && j.preQuoteDetails.preQuoteId === job.preQuoteDetails?.preQuoteId) ||
      (j.deliveryNoteNumber && j.deliveryNoteNumber === job.deliveryNoteNumber && j.preQuoteDetails)
    );
    const groupJobs = relatedJobs.length > 0 ? relatedJobs : [job];
    const group: PreQuoteGroup = {
      preQuoteId: pqId,
      jobs: groupJobs,
      customerName: job.customerName,
      deliveryNotes: Array.from(new Set(groupJobs.map(j => j.deliveryNoteNumber).filter(Boolean))),
      totalCost: groupJobs.reduce((sum, j) => {
        if (j.preQuoteDetails?.steps && j.preQuoteDetails.steps.length > 0) {
          return sum + j.preQuoteDetails.steps.reduce((stSum, st) => stSum + (st.price * (st.quantity || 1)), 0);
        }
        return sum + (j.preQuoteDetails?.totalCost || 0);
      }, 0),
      quotedBy: job.preQuoteDetails?.quotedBy || 'Estimator',
      quotedAt: job.preQuoteDetails?.quotedAt || job.dateReceived,
      hasJobCard: Boolean(job.jobCardDetails?.jobCardNumber),
      jobCardNumbers: groupJobs.map(j => j.jobCardDetails?.jobCardNumber).filter(Boolean) as string[],
    };
    setSelectedPreQuoteGroup(group);
  };

  // Modal active sub-tab: 'overview' | 'worksheet' | 'pictures' | 'reprint' | 'close' | 'goAhead'
  const [modalTab, setModalTab] = useState<'overview' | 'worksheet' | 'pictures' | 'reprint' | 'close' | 'goAhead'>('overview');

  // Consumable Allocation Logs State for Job Cards
  const [consumableLogs, setConsumableLogs] = useState<ConsumableAllocationLog[]>([]);
  const [loadingConsumables, setLoadingConsumables] = useState<boolean>(false);

  // Worksheet Timesheet Logs State for Job Cards
  const [worksheetLogs, setWorksheetLogs] = useState<WorksheetEntry[]>([]);
  const [loadingWorksheets, setLoadingWorksheets] = useState<boolean>(false);

  // Turned back page configuration for standard A4 portrait fit
  const [turnBackPage, setTurnBackPage] = useState<boolean>(() => {
    return format.turnBackPageForA4Print ?? true;
  });
  const [turnDirection, setTurnDirection] = useState<'clockwise' | 'counter-clockwise'>(() => {
    return format.backPageTurnDirection || 'clockwise';
  });

  useEffect(() => {
    if (format.turnBackPageForA4Print !== undefined) {
      setTurnBackPage(format.turnBackPageForA4Print);
    }
    if (format.backPageTurnDirection) {
      setTurnDirection(format.backPageTurnDirection);
    }
  }, [format]);

  useEffect(() => {
    if (selectedJob) {
      setLoadingConsumables(true);
      getConsumableAllocationLogs()
        .then(logs => setConsumableLogs(logs))
        .catch(err => console.error("Error fetching consumable logs:", err))
        .finally(() => setLoadingConsumables(false));

      setLoadingWorksheets(true);
      getWorksheetEntries()
        .then(entries => setWorksheetLogs(entries))
        .catch(err => console.error("Error fetching worksheet logs:", err))
        .finally(() => setLoadingWorksheets(false));
    }
  }, [selectedJob]);

  // Helper to match consumable allocation logs linked to the selected job card
  const getLinkedConsumables = (job: Job | null): ConsumableAllocationLog[] => {
    if (!job) return [];
    const cardNo = job.jobCardDetails?.jobCardNumber?.trim().toUpperCase();
    const jobId = job.id?.trim().toUpperCase();
    const dnNo = job.deliveryNoteNumber?.trim().toUpperCase();

    return consumableLogs.filter(log => {
      if (!log.jobNumber) return false;
      const jNo = log.jobNumber.trim().toUpperCase();
      return Boolean(
        (cardNo && jNo === cardNo) ||
        (jobId && jNo === jobId) ||
        (dnNo && jNo === dnNo)
      );
    });
  };

  // Helper to match worksheet timesheet lines linked to the selected job card
  const getLinkedWorksheets = (job: Job | null): WorksheetEntry[] => {
    if (!job) return [];
    const cardNo = job.jobCardDetails?.jobCardNumber?.trim().toUpperCase();
    const jobId = job.id?.trim().toUpperCase();
    const dnNo = job.deliveryNoteNumber?.trim().toUpperCase();
    const orderNo = job.jobCardDetails?.orderNumber?.trim().toUpperCase() || job.customerOrderNo?.trim().toUpperCase();

    return worksheetLogs.filter(entry => {
      if (!entry.jobNumber) return false;
      const entryJobNo = entry.jobNumber.trim().toUpperCase();
      return Boolean(
        (cardNo && entryJobNo === cardNo) ||
        (jobId && entryJobNo === jobId) ||
        (dnNo && entryJobNo === dnNo) ||
        (orderNo && entryJobNo === orderNo) ||
        (cardNo && (entryJobNo.includes(cardNo) || cardNo.includes(entryJobNo))) ||
        (jobId && (entryJobNo.includes(jobId) || jobId.includes(entryJobNo)))
      );
    });
  };

  const linkedConsumables = getLinkedConsumables(selectedJob);
  const linkedWorksheets = getLinkedWorksheets(selectedJob);

  // Helper to compute Job Card Steps and Daily Worksheet completion progress
  const getJobCardProgress = (job: Job | null, worksheets: WorksheetEntry[]) => {
    if (!job) {
      return {
        steps: [],
        completedCount: 0,
        totalCount: 0,
        percentage: 0,
        isComplete: false,
        totalWorksheetHours: 0,
        totalLines: 0
      };
    }

    const totalWorksheetHours = worksheets.reduce((sum, w) => sum + (w.durationHours || 0), 0);
    const totalLines = worksheets.length;

    const prefix = `${job.id} - `;
    const rawSteps = job.preQuoteDetails?.steps || [];

    const steps = rawSteps.map((s, idx) => {
      let clean = (s.stepName || '').trim();
      if (clean.startsWith(prefix)) {
        clean = clean.substring(prefix.length).trim();
      }
      return {
        stepIndex: idx + 1,
        rawName: s.stepName || '',
        cleanName: clean,
        quantity: s.quantity || 1,
        price: s.price || 0
      };
    }).filter(s => s.cleanName.length > 0);

    const totalCount = steps.length;

    // Evaluate completion for each step against captured worksheet operations
    const stepsWithStatus = steps.map(step => {
      const cleanLower = step.cleanName.toLowerCase();
      const rawLower = step.rawName.toLowerCase();

      const matchingWorksheets = worksheets.filter(w => {
        if (!w.operation) return false;
        const opLower = w.operation.trim().toLowerCase();
        return (
          opLower === cleanLower ||
          opLower === rawLower ||
          opLower.includes(cleanLower) ||
          cleanLower.includes(opLower)
        );
      });

      const isCompleted = job.status === 'Closed' || matchingWorksheets.length > 0;

      return {
        ...step,
        isCompleted,
        matchingWorksheets,
        matchingCount: matchingWorksheets.length,
        loggedHours: matchingWorksheets.reduce((sum, w) => sum + (w.durationHours || 0), 0),
        lastCapturedDate: matchingWorksheets.length > 0 ? matchingWorksheets[matchingWorksheets.length - 1].jobDate : undefined,
        lastPageNumber: matchingWorksheets.length > 0 ? matchingWorksheets[matchingWorksheets.length - 1].pageNumber : undefined
      };
    });

    const completedCount = stepsWithStatus.filter(s => s.isCompleted).length;

    let percentage = 0;
    if (job.status === 'Closed') {
      percentage = 100;
    } else if (totalCount > 0) {
      percentage = Math.min(100, Math.round((completedCount / totalCount) * 100));
    } else if (worksheets.length > 0) {
      percentage = Math.min(100, worksheets.length >= 1 ? 50 : 0);
    }

    return {
      steps: stepsWithStatus,
      completedCount: job.status === 'Closed' && totalCount > 0 ? totalCount : completedCount,
      totalCount,
      percentage,
      isComplete: job.status === 'Closed' || (totalCount > 0 && completedCount >= totalCount),
      totalWorksheetHours,
      totalLines
    };
  };

  const progressData = getJobCardProgress(selectedJob, linkedWorksheets);

  // Photo Category Type for 5 slider categories
  type PhotoCategory = 'paperwork' | 'component' | 'inspection' | 'final_inspection' | 'delivery';

  // Job Pictures Slider State
  const [activePhotoSlideIndex, setActivePhotoSlideIndex] = useState<number>(0);
  const [uploadCategory, setUploadCategory] = useState<PhotoCategory>('paperwork');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [cameraOverrideCategory, setCameraOverrideCategory] = useState<PhotoCategory | undefined>(undefined);
  const [deletingFileIndex, setDeletingFileIndex] = useState<number | null>(null);
  const [isDeletingPhoto, setIsDeletingPhoto] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; name: string; category?: string; uploadedAt?: string; size?: number; originalIdx?: number } | null>(null);

  // Helper to test if a file is a photo
  const isPictureFile = (file: JobFile): boolean => {
    return (
      file.type?.startsWith('image/') ||
      file.dataUrl?.startsWith('data:image/') ||
      /\.(jpg|jpeg|png|webp|gif|bmp|svg)$/i.test(file.name)
    );
  };

  // Helper to categorize photos into 5 requested slider categories
  const getPhotoCategory = (file: JobFile): PhotoCategory => {
    const cat = (file.category || '').toLowerCase();
    if (cat === 'paperwork' || cat === 'document' || cat === 'documents') return 'paperwork';
    if (cat === 'component' || cat === 'job' || cat === 'components') return 'component';
    if (cat === 'inspection' || cat === 'qc') return 'inspection';
    if (cat === 'final_inspection' || cat === 'final-inspection' || cat === 'final') return 'final_inspection';
    if (cat === 'delivery' || cat === 'dispatch' || cat === 'delivery_final') return 'delivery';

    // Fallback heuristic by name
    const nameLower = (file.name || '').toLowerCase();
    if (nameLower.includes('paperwork') || nameLower.includes('pod') || nameLower.includes('dn_') || nameLower.includes('doc')) {
      return 'paperwork';
    }
    if (nameLower.includes('final') || nameLower.includes('signoff') || nameLower.includes('release')) {
      return 'final_inspection';
    }
    if (nameLower.includes('delivery') || nameLower.includes('dispatch') || nameLower.includes('leaving')) {
      return 'delivery';
    }
    if (nameLower.includes('inspect') || nameLower.includes('qc') || nameLower.includes('finding')) {
      return 'inspection';
    }

    // Default receiving photos tagged as delivery map to paperwork
    if (file.category === 'delivery') return 'paperwork';

    return 'component';
  };

  const processPhotoFiles = async (fileList: File[], categoryOverride?: PhotoCategory) => {
    if (!fileList || fileList.length === 0 || !selectedJob) return;

    const targetCat = categoryOverride || uploadCategory;
    setIsUploadingPhoto(true);
    const newFiles: JobFile[] = [];

    for (const file of fileList) {
      const { dataUrl, size } = await compressFile(file, 1024, 0.65);
      newFiles.push({
        name: file.name,
        type: file.type.startsWith('image/') ? 'image/jpeg' : file.type,
        size: size || file.size,
        dataUrl: dataUrl,
        uploadedAt: new Date().toISOString(),
        category: targetCat
      });
    }

    if (newFiles.length > 0) {
      try {
        if (targetCat === 'paperwork' || targetCat === 'delivery') {
          // Sync paperwork / delivery photos across all jobs on this delivery note
          const deliveryJobs = jobs.filter(j => j.deliveryNoteNumber === selectedJob.deliveryNoteNumber);
          for (const dJob of deliveryJobs) {
            const updatedJob: Job = {
              ...dJob,
              files: deduplicateJobFiles([...(dJob.files || []), ...newFiles]),
              updatedAt: new Date().toISOString()
            };
            await onUpdateJob(updatedJob);
            if (dJob.id === selectedJob.id) {
              setSelectedJob(updatedJob);
            }
          }
        } else {
          const updatedJob: Job = {
            ...selectedJob,
            files: deduplicateJobFiles([...(selectedJob.files || []), ...newFiles]),
            updatedAt: new Date().toISOString()
          };
          await onUpdateJob(updatedJob);
          setSelectedJob(updatedJob);
        }
      } catch (err) {
        console.error("Failed to update job with new pictures:", err);
        alert("Failed to save uploaded picture(s).");
      }
    }
    setIsUploadingPhoto(false);
  };

  const handleUploadPictures = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !selectedJob) return;

    await processPhotoFiles(Array.from(files));
    e.target.value = '';
  };

  // Keep selectedJob synchronized when jobs array updates in background
  React.useEffect(() => {
    if (selectedJob) {
      const updated = jobs.find(j => j.id === selectedJob.id);
      if (updated) {
        setSelectedJob(updated);
      }
    }
  }, [jobs]);

  const handleDeletePicture = async (fileIndexInAllFiles: number) => {
    if (!selectedJob || !selectedJob.files) return;

    try {
      setIsDeletingPhoto(true);
      const updatedFiles = selectedJob.files.filter((_, idx) => idx !== fileIndexInAllFiles);
      const updatedJob: Job = {
        ...selectedJob,
        files: updatedFiles,
        updatedAt: new Date().toISOString()
      };
      await onUpdateJob(updatedJob);
      setSelectedJob(updatedJob);
      setDeletingFileIndex(null);
      if (lightboxPhoto) {
        setLightboxPhoto(null);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to delete picture.");
    } finally {
      setIsDeletingPhoto(false);
    }
  };

  // Closing Form State
  const [closedBy, setClosedBy] = useState(currentUser?.displayName || currentUser?.email || '');
  const [closedAt, setClosedAt] = useState(new Date().toISOString().split('T')[0]);
  const [closingNotes, setClosingNotes] = useState('');
  const [qualityReleaseSign, setQualityReleaseSign] = useState('');
  const [closeReasonOption, setCloseReasonOption] = useState<'completed' | 'returned'>('completed');
  const [isClosingSubmitting, setIsClosingSubmitting] = useState(false);

  // Edit Job Form State
  const [editTechnician, setEditTechnician] = useState('');
  const [editScheduledDate, setEditScheduledDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editWorkshopArea, setEditWorkshopArea] = useState('');
  const [editOrderNumber, setEditOrderNumber] = useState('');
  const [editYourRef, setEditYourRef] = useState('');
  const [editRequiredParts, setEditRequiredParts] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editSerialNumber, setEditSerialNumber] = useState('');
  const [editModelName, setEditModelName] = useState('');
  const [editComponentType, setEditComponentType] = useState('');
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);

  // Go-Ahead Capture Form State
  const [goAheadOrderNumber, setGoAheadOrderNumber] = useState('');
  const [goAheadYourRef, setGoAheadYourRef] = useState('');
  const [goAheadTechnician, setGoAheadTechnician] = useState('');
  const [goAheadScheduledDate, setGoAheadScheduledDate] = useState('');
  const [goAheadDueDate, setGoAheadDueDate] = useState('');
  const [isGoAheadSubmitting, setIsGoAheadSubmitting] = useState(false);

  // Helper to determine Job sequence (e.g. Job 1 of 3)
  const getJobSequenceString = (job: Job, allJobs: Job[]): string => {
    const deliveryJobs = allJobs.filter(j => j.deliveryNoteNumber === job.deliveryNoteNumber);
    const total = deliveryJobs.length;
    const sorted = [...deliveryJobs].sort((a, b) => {
      const timeA = a.createdAt || '';
      const timeB = b.createdAt || '';
      if (timeA !== timeB) return timeA.localeCompare(timeB);
      return a.id.localeCompare(b.id);
    });
    const index = sorted.findIndex(j => j.id === job.id) + 1;
    return total === 1 ? "1 of 1" : `Job ${index} of ${total}`;
  };

  const handleSelectJob = (job: Job, defaultModalTab: 'overview' | 'reprint' | 'close' | 'goAhead' = 'overview') => {
    setSelectedJob(job);
    setModalTab(defaultModalTab);

    // Initialize Closing Form
    setClosedBy(currentUser?.displayName || currentUser?.email || 'Quality Inspector');
    setClosedAt(new Date().toISOString().split('T')[0]);
    setClosingNotes(job.closingDetails?.closingNotes || '');
    setQualityReleaseSign(job.closingDetails?.qualityReleaseSign || currentUser?.displayName || currentUser?.email || 'Quality Inspector');
    setCloseReasonOption(job.closingDetails?.closeReason || 'completed');

    // Helper for default due date (date the job was created)
    const getDefaultDueDateForJob = (job: Job) => {
      if (job.jobCardDetails?.dueDate) return job.jobCardDetails.dueDate;
      return job.dateReceived || job.createdAt?.split('T')[0] || new Date().toISOString().split('T')[0];
    };

    // Initialize Edit Form
    setEditTechnician(job.jobCardDetails?.assignedTechnician || '');
    setEditScheduledDate(job.jobCardDetails?.scheduledDate || new Date().toISOString().split('T')[0]);
    setEditDueDate(getDefaultDueDateForJob(job));
    const rawEnqArea = job.jobCardDetails?.workshopArea || '';
    setEditWorkshopArea(rawEnqArea === '9B' ? '' : rawEnqArea);
    setEditOrderNumber(job.jobCardDetails?.orderNumber || '');
    const rawEnqYourRef = job.jobCardDetails?.yourRef || '';
    setEditYourRef(['NONE', 'PENDING', 'NA', 'N/A'].includes(rawEnqYourRef.trim().toUpperCase()) ? '' : rawEnqYourRef);
    setEditRequiredParts(job.jobCardDetails?.requiredParts || '');
    setEditInstructions(job.jobCardDetails?.instructions || '');
    setEditSerialNumber(job.serialNumber || '');
    setEditModelName(job.modelName || '');
    setEditComponentType(job.componentType || '');

    // Initialize Go-Ahead Form
    const existingOrder = job.jobCardDetails?.orderNumber || '';
    const isPlaceholder = !existingOrder || ['NONE', 'PENDING', 'NA', 'N/A'].includes(existingOrder.trim().toUpperCase());
    setGoAheadOrderNumber(isPlaceholder ? '' : existingOrder);
    setGoAheadYourRef(job.jobCardDetails?.yourRef || '');
    setGoAheadTechnician(job.jobCardDetails?.assignedTechnician || '');
    setGoAheadScheduledDate(job.jobCardDetails?.scheduledDate || new Date().toISOString().split('T')[0]);
    setGoAheadDueDate(getDefaultDueDateForJob(job));
  };

  const handleSaveGoAhead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;

    if (!goAheadOrderNumber.trim()) {
      alert("Please enter the Customer Order Number / PO Number to confirm Go-Ahead.");
      return;
    }

    setIsGoAheadSubmitting(true);
    try {
      const updatedJob: Job = {
        ...selectedJob,
        jobCardDetails: {
          ...selectedJob.jobCardDetails,
          orderNumber: goAheadOrderNumber.trim(),
          yourRef: goAheadYourRef.trim() || selectedJob.jobCardDetails?.yourRef,
          assignedTechnician: goAheadTechnician.trim() || selectedJob.jobCardDetails?.assignedTechnician || '',
          scheduledDate: goAheadScheduledDate || selectedJob.jobCardDetails?.scheduledDate || new Date().toISOString().split('T')[0],
          dueDate: goAheadDueDate || selectedJob.jobCardDetails?.dueDate || '31 Dec 2025',
          createdBy: selectedJob.jobCardDetails?.createdBy || currentUser?.displayName || currentUser?.email || 'Operator',
          createdAt: selectedJob.jobCardDetails?.createdAt || new Date().toISOString()
        },
        updatedAt: new Date().toISOString()
      };

      await onUpdateJob(updatedJob);
      setSelectedJob(updatedJob);
      alert(`Job ${selectedJob.id} has received Customer Go-Ahead (Order #${goAheadOrderNumber.trim()}).`);
      setModalTab('overview');
    } catch (err) {
      console.error(err);
      alert("Failed to save Customer Go-Ahead order number.");
    } finally {
      setIsGoAheadSubmitting(false);
    }
  };

  const handleSaveEditedJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;

    setIsEditSubmitting(true);
    try {
      const updatedJob: Job = {
        ...selectedJob,
        serialNumber: editSerialNumber,
        modelName: editModelName,
        componentType: editComponentType,
        jobCardDetails: {
          ...selectedJob.jobCardDetails,
          assignedTechnician: editTechnician,
          scheduledDate: editScheduledDate,
          dueDate: editDueDate,
          workshopArea: editWorkshopArea,
          orderNumber: editOrderNumber,
          yourRef: editYourRef,
          requiredParts: editRequiredParts,
          instructions: editInstructions,
          createdBy: selectedJob.jobCardDetails?.createdBy || currentUser?.displayName || currentUser?.email || 'Operator',
          createdAt: selectedJob.jobCardDetails?.createdAt || new Date().toISOString()
        },
        updatedAt: new Date().toISOString()
      };

      await onUpdateJob(updatedJob);
      setSelectedJob(updatedJob);
      alert(`Job ${selectedJob.id} details successfully updated.`);
      setModalTab('overview');
    } catch (err) {
      console.error(err);
      alert("Failed to save edited job details.");
    } finally {
      setIsEditSubmitting(false);
    }
  };

  const handleDirectInspectionPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !selectedJob) return;

    await processPhotoFiles(Array.from(files), 'inspection');
    e.target.value = '';
  };

  const handleCloseJobSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob) return;

    if (!qualityReleaseSign.trim()) {
      alert("Please sign off the quality release before closing the job.");
      return;
    }

    const currentInspectionPhotosCount = (selectedJob.files || [])
      .filter(isPictureFile)
      .filter(f => getPhotoCategory(f) === 'inspection')
      .length;

    if (closeReasonOption === 'completed' && currentInspectionPhotosCount < 2) {
      alert(`Cannot close job under "Option 1 - Job Completed". At least 2 inspection photos (Pre-Inspection and Final Inspection) are required. Found: ${currentInspectionPhotosCount} of 2 inspection photos. Please attach the required photos before closing.`);
      return;
    }

    setIsClosingSubmitting(true);
    try {
      const updatedJob: Job = {
        ...selectedJob,
        status: 'Closed',
        closingDetails: {
          closedAt,
          closedBy,
          closingNotes,
          qualityReleaseSign,
          closeReason: closeReasonOption
        },
        updatedAt: new Date().toISOString()
      };

      await onUpdateJob(updatedJob);
      setSelectedJob(updatedJob);
      const reasonLabel = closeReasonOption === 'completed' ? 'Option 1 - Job Completed' : 'Option 2 - Job Returned Unrepaired';
      alert(`Job ${selectedJob.id} has been successfully closed as [${reasonLabel}].`);
      setModalTab('overview');
    } catch (error) {
      console.error(error);
      alert("Error closing job.");
    } finally {
      setIsClosingSubmitting(false);
    }
  };

  const handleOpenPrint = () => {
    openInNewWindow({
      elementId: 'printable-jobcard-doc',
      documentTitle: `Job Card - ${selectedJob?.jobCardDetails?.jobCardNumber || selectedJob?.id || 'Doc'}`
    });
  };

  // Helper to check if a job card has received customer order/go-ahead
  const hasGoAhead = (job: Job): boolean => hasJobGoAhead(job);

  // Filter & Search Logic: Only include jobs with job cards assigned to them
  const jobsWithJobCards = jobs.filter(job => 
    Boolean(job.jobCardDetails?.jobCardNumber) || job.status === 'JobCardCreated' || job.status === 'Closed'
  );

  const filteredJobs = jobsWithJobCards.filter(job => {
    const matchesSearch = 
      job.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (job.jobCardDetails?.jobCardNumber && job.jobCardDetails.jobCardNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (job.jobCardDetails?.orderNumber && job.jobCardDetails.orderNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      job.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      job.componentType.toLowerCase().includes(searchTerm.toLowerCase()) ||
      job.modelName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (job.serialNumber && job.serialNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      job.deliveryNoteNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (job.jobCardDetails?.assignedTechnician && job.jobCardDetails.assignedTechnician.toLowerCase().includes(searchTerm.toLowerCase()));

    let matchesStatus = true;
    if (statusFilter === 'WaitingGoAhead') {
      matchesStatus = job.status !== 'Closed' && !hasGoAhead(job);
    } else if (statusFilter === 'GoAhead') {
      matchesStatus = job.status !== 'Closed' && hasGoAhead(job);
    } else if (statusFilter === 'Closed') {
      matchesStatus = job.status === 'Closed';
    } else if (statusFilter === 'ALL') {
      matchesStatus = true;
    } else {
      matchesStatus = job.status === statusFilter;
    }

    return matchesSearch && matchesStatus;
  });

  const getStatusBadge = (job: Job) => {
    if (job.status === 'Closed') {
      return (
        <span className="text-[10px] text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-full font-bold">
          Closed &amp; Archived
        </span>
      );
    }

    if (hasGoAhead(job)) {
      return (
        <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          <span>Go-Ahead ({job.jobCardDetails?.orderNumber})</span>
        </span>
      );
    }

    return (
      <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
        <span>Waiting Go-Ahead</span>
      </span>
    );
  };

  const getStepProgressIndex = (status: Job['status']): number => {
    switch (status) {
      case 'Received': return 1;
      case 'Inspected': return 2;
      case 'PreQuoted': return 3;
      case 'JobCardCreated': return 4;
      case 'Closed': return 5;
      default: return 0;
    }
  };

  // Metrics
  const waitingGoAheadCount = jobsWithJobCards.filter(j => j.status !== 'Closed' && !hasGoAhead(j)).length;
  const goAheadCount = jobsWithJobCards.filter(j => j.status !== 'Closed' && hasGoAhead(j)).length;
  const closedJobsCount = jobsWithJobCards.filter(j => j.status === 'Closed').length;
  const totalJobCardsCount = jobsWithJobCards.length;

  return (
    <div className="space-y-6 text-left" id="job-enquiries-view-root">
      {/* Header & Status Slider Switcher */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col items-center justify-center gap-4 text-center">
        <div className="flex flex-col items-center gap-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-800 font-display flex items-center justify-center gap-2">
            <Search className="w-6 h-6 text-indigo-600" />
            Job Enquiries
          </h1>
          <p className="text-xs text-slate-500 max-w-lg">
            Track active job cards, monitor customer go-ahead approvals, and review workshop timesheets.
          </p>
        </div>

        {/* Status Filter Slider */}
        <div className="bg-slate-100 p-1.5 rounded-2xl border border-slate-200/80 flex flex-wrap items-center justify-center gap-1.5 shadow-2xs">
          {[
            {
              id: 'WaitingGoAhead',
              label: 'Waiting Go-Ahead',
              count: waitingGoAheadCount,
              icon: Clock,
              activeColor: 'bg-amber-600 text-white shadow-xs',
              badgeActive: 'bg-amber-800 text-white',
              badgeInactive: 'bg-amber-100 text-amber-800'
            },
            {
              id: 'GoAhead',
              label: 'Go-Ahead',
              count: goAheadCount,
              icon: CheckCircle2,
              activeColor: 'bg-emerald-600 text-white shadow-xs',
              badgeActive: 'bg-emerald-800 text-white',
              badgeInactive: 'bg-emerald-100 text-emerald-800'
            },
            {
              id: 'Closed',
              label: 'Closed Jobs',
              count: closedJobsCount,
              icon: Archive,
              activeColor: 'bg-slate-700 text-white shadow-xs',
              badgeActive: 'bg-slate-900 text-white',
              badgeInactive: 'bg-slate-200 text-slate-700'
            },
            {
              id: 'ALL',
              label: 'All Assigned',
              count: totalJobCardsCount,
              icon: Search,
              activeColor: 'bg-indigo-600 text-white shadow-xs',
              badgeActive: 'bg-indigo-800 text-white',
              badgeInactive: 'bg-indigo-100 text-indigo-800'
            }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? tab.activeColor
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-black ${
                  isActive ? tab.badgeActive : tab.badgeInactive
                }`}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Toolbar Search Filter & Bulk Actions */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by Job Card # (J00001), Order #, Component ID (C00001), Customer, Serial #, Delivery Note, Technician..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 pr-4 py-2.5 w-full text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:border-indigo-500 focus:bg-white transition-all font-medium"
          />
        </div>
        {onDeleteAllJobs && jobs.length > 0 && (
          <button
            type="button"
            onClick={() => setShowDeleteAllModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold rounded-xl border border-red-200 transition-colors cursor-pointer whitespace-nowrap shadow-2xs shrink-0"
            title="Delete all current job records from database"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-600" />
            <span>Clear All Jobs ({jobs.length})</span>
          </button>
        )}
      </div>

      {/* Main Jobs Table List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                <th className="p-4 pl-6">Job Card &amp; Comp ID</th>
                <th className="p-4">Customer Name</th>
                <th className="p-4">Component &amp; Model</th>
                <th className="p-4">Serial Number</th>
                <th className="p-4">Technician / DN</th>
                <th className="p-4">Date Received</th>
                <th className="p-4 text-center">Status</th>
                <th className="p-4 text-right pr-6">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredJobs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-16 text-slate-400">
                    <AlertCircle className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                    <p className="text-sm font-semibold text-slate-600">No matching jobs found</p>
                    <p className="text-xs text-slate-400 mt-1">
                      {statusFilter === 'WaitingGoAhead' && 'No job cards are currently waiting for customer go-ahead / order.'}
                      {statusFilter === 'GoAhead' && 'No job cards currently have a customer order / go-ahead recorded.'}
                      {statusFilter === 'Closed' && 'No closed or archived jobs found.'}
                      {statusFilter === 'ALL' && 'No jobs with assigned job cards match your search.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredJobs.map(job => (
                  <tr 
                    key={job.id} 
                    className="hover:bg-slate-50/70 transition-colors group cursor-pointer font-medium"
                    onClick={() => handleSelectJob(job, 'overview')}
                  >
                    <td className="p-4 pl-6 font-bold text-slate-900 font-mono tracking-wider">
                      {job.jobCardDetails?.jobCardNumber ? (
                        <div className="text-indigo-600 font-extrabold text-sm flex items-center gap-1.5">
                          <span>Card #{job.jobCardDetails.jobCardNumber}</span>
                        </div>
                      ) : (
                        <div className="text-slate-400 text-xs font-normal">No Job Card</div>
                      )}
                      <div className="text-[11px] text-slate-500 font-mono">
                        Comp ID: {job.id}
                      </div>
                    </td>
                    <td className="p-4 font-semibold text-slate-800">
                      {job.customerName}
                    </td>
                    <td className="p-4">
                      <div className="font-semibold text-slate-800">{job.modelName}</div>
                      <div className="text-[10px] text-slate-400 uppercase font-bold">{job.componentType}</div>
                    </td>
                    <td className="p-4 font-mono font-medium text-slate-700">
                      {job.serialNumber || 'N/A'}
                    </td>
                    <td className="p-4">
                      <div className="font-semibold text-slate-800">{job.jobCardDetails?.assignedTechnician || 'Unassigned'}</div>
                      <div className="text-[10px] text-slate-400 font-mono">DN: {job.deliveryNoteNumber}</div>
                    </td>
                    <td className="p-4 font-medium text-slate-600">
                      {new Date(job.dateReceived).toLocaleDateString()}
                    </td>
                    <td className="p-4 text-center">
                      {getStatusBadge(job)}
                    </td>
                    <td className="p-4 text-right pr-6" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {/* Add to Go-Ahead Button */}
                        {job.status !== 'Closed' && !hasGoAhead(job) && (
                          <button
                            onClick={() => handleSelectJob(job, 'goAhead')}
                            className="p-1.5 text-emerald-800 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-lg transition-colors font-bold text-[10px] px-2.5 py-1 flex items-center gap-1 cursor-pointer shadow-2xs"
                            title="Capture Customer Order # & Move to Go-Ahead"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Add to Go-Ahead</span>
                          </button>
                        )}

                        {/* Enquire / View */}
                        <button
                          onClick={() => handleSelectJob(job, 'overview')}
                          className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                          title="Enquire / View Job Details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        {/* Reprint Job Card */}
                        {(job.jobCardDetails || job.status === 'JobCardCreated' || job.status === 'Closed') && (
                          <button
                            onClick={() => handleSelectJob(job, 'reprint')}
                            className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                            title="Reprint Job Card Document"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {/* Delete Single Job */}
                        {onDeleteJob && (
                          <button
                            type="button"
                            onClick={() => setJobToDelete(job)}
                            className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors cursor-pointer"
                            title="Delete Captured Component Entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* COMPREHENSIVE JOB ENQUIRY MODAL */}
      {selectedJob && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-[95vw] max-w-6xl h-[88vh] max-h-[880px] min-h-[500px] flex flex-col overflow-hidden animate-fade-in text-left">
            
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-800 bg-slate-900 text-white flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-indigo-600 p-2.5 rounded-2xl text-white shadow-md">
                  <Search className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold font-display flex items-center gap-2 text-white">
                    {selectedJob.jobCardDetails?.jobCardNumber ? (
                      <span className="text-emerald-400 font-mono font-black">
                        Job Card #{selectedJob.jobCardDetails.jobCardNumber}
                      </span>
                    ) : (
                      <span>Job Enquiry</span>
                    )}
                    <span className="text-xs text-slate-400 font-mono font-normal">
                      (Component ID: {selectedJob.id})
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {selectedJob.customerName} • {selectedJob.modelName} ({selectedJob.componentType}) • Serial: {selectedJob.serialNumber || 'N/A'}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedJob(null)}
                className="p-2 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* PROGRESS BAR TRACKER (Tracked via daily worksheet captures against Job Card steps) */}
            <div className="bg-slate-900 border-b border-slate-800 px-6 py-3.5 text-white flex-shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Worksheet Job Progress
                    </span>
                    <span className={`text-xs font-black px-2.5 py-0.5 rounded-full border font-mono ${
                      progressData.percentage === 100
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : progressData.percentage > 0
                        ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}>
                      {progressData.percentage}% Complete
                    </span>
                  </div>
                  <span className="text-xs text-slate-300 font-medium hidden md:inline">
                    {progressData.totalCount > 0
                      ? `${progressData.completedCount} of ${progressData.totalCount} Job Card steps completed`
                      : `${linkedWorksheets.length} worksheet entries logged`}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <span className="text-slate-200 font-bold">{progressData.totalWorksheetHours.toFixed(2)} hrs</span>
                    <span className="text-slate-400">logged</span>
                  </div>
                  <span>•</span>
                  <div className="flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-slate-200 font-bold">{linkedWorksheets.length}</span>
                    <span className="text-slate-400">{linkedWorksheets.length === 1 ? 'page line' : 'page lines'}</span>
                  </div>
                </div>
              </div>

              {/* Progress Bar Track */}
              <div className="w-full bg-slate-800 rounded-full h-3 overflow-hidden border border-slate-700/80 p-0.5 shadow-inner">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    progressData.percentage === 100
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-sm shadow-emerald-500/50'
                      : 'bg-gradient-to-r from-indigo-500 via-blue-500 to-emerald-400 shadow-sm shadow-indigo-500/50'
                  }`}
                  style={{ width: `${Math.max(progressData.percentage > 0 ? 3 : 0, progressData.percentage)}%` }}
                />
              </div>

              {/* Scannable step chips */}
              {progressData.steps.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 mt-2.5 pt-2 border-t border-slate-800/80">
                  <span className="text-[10px] uppercase font-bold text-slate-400 mr-1">Steps:</span>
                  {progressData.steps.map((step) => (
                    <div
                      key={step.stepIndex}
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
                        step.isCompleted
                          ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-300'
                          : 'bg-slate-800/60 border-slate-700 text-slate-400'
                      }`}
                      title={
                        step.isCompleted
                          ? `Completed! Logged in worksheet (${step.matchingCount} line${step.matchingCount > 1 ? 's' : ''}, ${step.loggedHours.toFixed(2)} hrs)`
                          : 'Awaiting completion in daily worksheet captures'
                      }
                    >
                      {step.isCompleted ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
                      ) : (
                        <span className="w-3 h-3 rounded-full border border-slate-500 flex-shrink-0 flex items-center justify-center text-[9px] text-slate-400 font-mono">
                          {step.stepIndex}
                        </span>
                      )}
                      <span className="truncate max-w-[180px]">
                        {step.cleanName}
                      </span>
                      {step.isCompleted && step.lastPageNumber && (
                        <span className="text-[10px] font-mono text-emerald-400/80 bg-emerald-900/50 px-1 rounded">
                          p.{step.lastPageNumber}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Sub-tab Navigation Bar */}
            <div className="bg-slate-100 border-b border-slate-200 px-6 py-2 flex items-center justify-between gap-2 flex-shrink-0 overflow-x-auto">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setModalTab('overview')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                    modalTab === 'overview'
                      ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Job Details
                </button>

                <button
                  onClick={() => setModalTab('worksheet')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                    modalTab === 'worksheet'
                      ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                  <span>Worksheet</span>
                  {linkedWorksheets.length > 0 && (
                    <span className="bg-blue-100 text-blue-800 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full font-mono">
                      {linkedWorksheets.length}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setModalTab('pictures')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                    modalTab === 'pictures'
                      ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5 text-blue-600" />
                  <span>Job Pictures</span>
                  {selectedJob?.files && selectedJob.files.filter(isPictureFile).length > 0 && (
                    <span className="bg-blue-100 text-blue-800 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">
                      {selectedJob.files.filter(isPictureFile).length}
                    </span>
                  )}
                </button>

                {(selectedJob.jobCardDetails || selectedJob.status === 'JobCardCreated' || selectedJob.status === 'Closed') && (
                  <button
                    onClick={() => setModalTab('reprint')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      modalTab === 'reprint'
                        ? 'bg-white text-emerald-700 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                    }`}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Reprint Job Card
                  </button>
                )}

                <button
                  onClick={() => setModalTab('close')}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                    modalTab === 'close'
                      ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  QC Sign-Off &amp; Closure
                </button>
              </div>

              {/* Status Badge */}
              <div className="shrink-0">
                {getStatusBadge(selectedJob)}
              </div>
            </div>

            {/* Modal Body depending on selected sub-tab */}
            <div className="flex-1 overflow-y-auto p-6 md:p-8 bg-slate-50 space-y-6">
              
              {/* SUB-TAB 1: JOB DETAILS OVERVIEW */}
              {modalTab === 'overview' && (
                <div className="space-y-6">
                  {/* Customer Order & Go-Ahead Details Block */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-3">
                      <div className="flex items-center gap-2">
                        <div className={`p-1.5 rounded-lg ${hasGoAhead(selectedJob) ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div>
                          <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Customer Authorization</h4>
                          <h3 className="text-xs font-bold text-slate-800">Order &amp; Go-Ahead Details</h3>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {hasGoAhead(selectedJob) ? (
                          <span className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            <span>Go-Ahead Active</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                            <span>Waiting Customer Go-Ahead</span>
                          </span>
                        )}
                        {selectedJob.status !== 'Closed' && (
                          <button
                            type="button"
                            onClick={() => setModalTab('goAhead')}
                            className="text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1 ml-1"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span>{!hasGoAhead(selectedJob) ? 'Add Order #' : 'Edit Order #'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs text-slate-600">
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Customer Order Number</p>
                        <p className="font-mono font-extrabold text-slate-900 mt-0.5">
                          {selectedJob.jobCardDetails?.orderNumber && hasGoAhead(selectedJob) ? (
                            <span className="text-emerald-700">{selectedJob.jobCardDetails.orderNumber}</span>
                          ) : (
                            <span className="text-amber-600 italic font-normal">Awaiting Order #</span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Order / Scheduled Date</p>
                        <p className="font-semibold text-slate-800 mt-0.5">
                          {selectedJob.jobCardDetails?.scheduledDate || 
                           (selectedJob.jobCardDetails?.jobCardCreatedAt ? new Date(selectedJob.jobCardDetails.jobCardCreatedAt).toLocaleDateString() : new Date(selectedJob.dateReceived).toLocaleDateString())}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Customer Reference</p>
                        <p className="font-semibold text-slate-800 mt-0.5">
                          {selectedJob.jobCardDetails?.yourRef || 'N/A'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase">Target Due Date</p>
                        <p className="font-semibold text-slate-800 mt-0.5">
                          {selectedJob.jobCardDetails?.dueDate || 'N/A'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                    <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block mb-2">Production Lifecycle Stage Progress</span>
                    <div className="flex items-center gap-1.5 w-full">
                      {[1, 2, 3, 4, 5].map((stageNum) => {
                        const activeIndex = getStepProgressIndex(selectedJob.status);
                        const isPassed = stageNum <= activeIndex;
                        const isCurrent = stageNum === activeIndex;
                        return (
                          <div key={stageNum} className="flex-1 flex flex-col gap-1">
                            <div className={`h-2.5 rounded-full transition-all ${
                              isCurrent 
                                ? 'bg-indigo-600 shadow-sm' 
                                : isPassed 
                                ? 'bg-emerald-500' 
                                : 'bg-slate-200'
                            }`} />
                            <span className={`text-[9px] font-bold text-center ${
                              isCurrent ? 'text-indigo-600 font-extrabold' : isPassed ? 'text-emerald-600' : 'text-slate-400'
                            }`}>
                              Stage {stageNum}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Stage Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* STAGE 1: RECEIVING */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3">
                          <div className="bg-blue-50 p-1.5 rounded-lg text-blue-600">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Stage 1</h4>
                            <h3 className="text-xs font-bold text-slate-800">Job Receiving Demographics</h3>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs text-slate-600">
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Customer</p>
                            <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.customerName}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Delivery Note #</p>
                            <p className="font-mono font-bold text-slate-800 mt-0.5">{selectedJob.deliveryNoteNumber}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Component Type</p>
                            <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.componentType}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Model Name</p>
                            <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.modelName}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Part Number</p>
                            <p className="font-mono font-bold text-slate-800 mt-0.5">{selectedJob.serialNumber || 'N/A'}</p>
                          </div>
                          <div>
                            <p className="text-[10px] font-bold text-slate-400 uppercase">Date Received</p>
                            <p className="font-medium mt-0.5">{new Date(selectedJob.dateReceived).toLocaleDateString()}</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* STAGE 2: QC / INSPECTION */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3">
                          <div className="bg-amber-50 p-1.5 rounded-lg text-amber-600">
                            <ClipboardCheck className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Stage 2</h4>
                            <h3 className="text-xs font-bold text-slate-800">QC Technical Assessment</h3>
                          </div>
                        </div>

                        {selectedJob.inspectionDetails ? (
                          <div className="space-y-3 text-xs text-slate-600">
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Inspector</p>
                                <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.inspectionDetails.inspectorName || 'N/A'}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Inspection Date</p>
                                <p className="font-semibold text-slate-800 mt-0.5">
                                  {selectedJob.inspectionDetails.inspectedAt ? new Date(selectedJob.inspectionDetails.inspectedAt).toLocaleDateString() : 'N/A'}
                                </p>
                              </div>
                            </div>

                            <div>
                              <p className="text-[10px] font-bold text-slate-400 uppercase">Findings &amp; Failure Mode</p>
                              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 mt-1 text-[11px] font-medium leading-relaxed max-h-20 overflow-y-auto">
                                {selectedJob.inspectionDetails.findings || 'No findings recorded.'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-6 text-slate-400">
                            <p className="text-xs font-semibold">Stage Pending</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* STAGE 3: ESTIMATING / PRE-QUOTE */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                          <div className="flex items-center gap-2">
                            <div className="bg-purple-50 p-1.5 rounded-lg text-purple-600">
                              <Calculator className="w-4 h-4" />
                            </div>
                            <div>
                              <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Stage 3</h4>
                              <h3 className="text-xs font-bold text-slate-800">Pre-Quote Estimation</h3>
                            </div>
                          </div>

                          {(selectedJob.preQuoteDetails || selectedJob.status === 'PreQuoted' || selectedJob.status === 'JobCardCreated' || selectedJob.status === 'Closed') && (
                            <button
                              type="button"
                              onClick={() => handleViewPreQuote(selectedJob)}
                              className="text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                              title="View Pre-Quote Document"
                            >
                              <Eye className="w-3.5 h-3.5 text-purple-600" />
                              <span>View Pre-Quote</span>
                            </button>
                          )}
                        </div>

                        {selectedJob.preQuoteDetails && selectedJob.preQuoteDetails.steps ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-4 text-xs">
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Prepared By</p>
                                <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.preQuoteDetails.quotedBy || 'N/A'}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Total Estimated Cost</p>
                                <p className="font-mono font-bold text-purple-700 mt-0.5">
                                  R {(selectedJob.preQuoteDetails.totalCost ?? selectedJob.preQuoteDetails.steps.reduce((sum, s) => sum + (s.price * (s.quantity || 1)), 0)).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </p>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-6 text-slate-400">
                            <p className="text-xs font-semibold">Stage Pending</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* STAGE 4: WORKSHOP ROUTING & JOB CARD */}
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3">
                          <div className="bg-emerald-50 p-1.5 rounded-lg text-emerald-600">
                            <Wrench className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Stage 4</h4>
                            <h3 className="text-xs font-bold text-slate-800">Workshop Routing &amp; Job Card</h3>
                          </div>
                        </div>

                        {selectedJob.jobCardDetails ? (
                          <div className="space-y-3 text-xs text-slate-600">
                            <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Job Card Number</p>
                                <p className="font-mono font-extrabold text-emerald-700 mt-0.5">{selectedJob.jobCardDetails.jobCardNumber || 'N/A'}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Workshop Area</p>
                                <p className="font-mono font-bold text-slate-800 mt-0.5">{selectedJob.jobCardDetails.workshopArea && selectedJob.jobCardDetails.workshopArea !== '9B' ? selectedJob.jobCardDetails.workshopArea : '—'}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Customer Ref</p>
                                <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.jobCardDetails.yourRef && selectedJob.jobCardDetails.yourRef !== 'NONE' ? selectedJob.jobCardDetails.yourRef : '—'}</p>
                              </div>
                              <div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase">Target Due Date</p>
                                <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.jobCardDetails.dueDate || 'N/A'}</p>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="text-center py-6 text-slate-400">
                            <p className="text-xs font-semibold">Stage Pending</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* STAGE 5 ARCHIVE & CLOSING DETAILS */}
                  {selectedJob.status === 'Closed' && selectedJob.closingDetails && (
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                      <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                        <Archive className="w-4 h-4 text-slate-600" />
                        Stage 5 Quality Release &amp; Archive Certificate
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-700">
                        <div>
                          <p className="text-[10px] font-bold text-slate-400 uppercase">Date Closed</p>
                          <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.closingDetails.closedAt}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-400 uppercase">Released By</p>
                          <p className="font-semibold text-slate-800 mt-0.5">{selectedJob.closingDetails.closedBy}</p>
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-400 uppercase">Authorized Quality Signature</p>
                          <p className="font-serif font-bold text-emerald-800 mt-0.5">✓ {selectedJob.closingDetails.qualityReleaseSign}</p>
                        </div>
                      </div>
                      {selectedJob.closingDetails.closingNotes && (
                        <div className="mt-3 pt-3 border-t border-slate-100">
                          <p className="text-[10px] font-bold text-slate-400 uppercase">Release Notes</p>
                          <p className="text-xs text-slate-700 mt-1 bg-slate-50 p-3 rounded-xl border border-slate-200">
                            {selectedJob.closingDetails.closingNotes}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* LINKED CONSUMABLE LOGS SECTION IN OVERVIEW */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="bg-amber-50 p-2 rounded-xl text-amber-600 border border-amber-200/60">
                          <ClipboardList className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Stores Sign-Out Audit</h4>
                          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                            <span>Linked Consumables Log</span>
                            {(selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id) && (
                              <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 font-mono px-2 py-0.5 rounded-md font-bold">
                                Job #{selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id}
                              </span>
                            )}
                          </h3>
                        </div>
                      </div>

                      {linkedConsumables.length > 0 && (
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className="bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-xl">
                            {linkedConsumables.length} {linkedConsumables.length === 1 ? 'Entry' : 'Entries'}
                          </span>
                          <span className="bg-slate-100 text-slate-800 border border-slate-200 px-3 py-1 rounded-xl">
                            {linkedConsumables.reduce((sum, item) => sum + (item.quantityAllocated || 0), 0)} Units Issued
                          </span>
                        </div>
                      )}
                    </div>

                    {loadingConsumables ? (
                      <div className="text-center py-6 text-slate-400 text-xs font-medium">
                        Loading linked consumable allocation logs...
                      </div>
                    ) : linkedConsumables.length === 0 ? (
                      <div className="text-center py-8 bg-slate-50/70 rounded-xl border border-dashed border-slate-200 p-4">
                        <ClipboardList className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                        <p className="text-xs font-bold text-slate-600">No consumables signed out for this job card yet</p>
                        <p className="text-[11px] text-slate-400 mt-1 max-w-md mx-auto">
                          When consumables are signed out in Stores referencing Job #{selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id}, they will automatically appear here.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left text-xs text-slate-600 border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                              <th className="p-3">Consumable Item</th>
                              <th className="p-3 text-center">Qty Issued</th>
                              <th className="p-3">Employee Clock #</th>
                              <th className="p-3">Machine #</th>
                              <th className="p-3">Issued By</th>
                              <th className="p-3 text-right">Date &amp; Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {linkedConsumables.map((log) => (
                              <tr key={log.id} className="hover:bg-amber-50/20 transition-colors">
                                <td className="p-3">
                                  <div className="font-bold text-slate-800">{log.consumableDescription}</div>
                                  {log.consumableTypeSize && (
                                    <div className="text-[10px] text-slate-400 font-mono">{log.consumableTypeSize}</div>
                                  )}
                                </td>
                                <td className="p-3 text-center">
                                  <span className="font-mono font-extrabold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200/60">
                                    {log.quantityAllocated}
                                  </span>
                                </td>
                                <td className="p-3">
                                  <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                                    {log.clockNumber}
                                  </span>
                                </td>
                                <td className="p-3 font-mono font-semibold text-slate-700">
                                  {log.machineNumber || 'N/A'}
                                </td>
                                <td className="p-3 text-slate-600 font-medium">
                                  {log.loggedBy || 'Stores Operator'}
                                </td>
                                <td className="p-3 text-right text-slate-500 font-mono text-[11px]">
                                  {log.allocatedAt ? new Date(log.allocatedAt).toLocaleString() : 'N/A'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: DEDICATED WORKSHEET SECTION (BETWEEN JOB DETAILS AND JOB PICTURES) */}
              {modalTab === 'worksheet' && (
                <div className="space-y-6">
                  {/* Step Completion Overview Card */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">
                      <div className="flex items-center gap-2.5">
                        <div className="bg-blue-50 p-2 rounded-xl text-blue-600 border border-blue-200/60">
                          <CheckCircle2 className="w-5 h-5 text-blue-600" />
                        </div>
                        <div>
                          <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Job Card Procedures</h4>
                          <h3 className="text-sm font-bold text-slate-800">
                            Daily Worksheet Step-by-Step Completion
                          </h3>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold bg-slate-100 text-slate-700 px-3 py-1 rounded-xl border border-slate-200">
                          {progressData.completedCount} of {progressData.totalCount} Completed
                        </span>
                        <span className={`text-xs font-black px-3 py-1 rounded-xl border font-mono ${
                          progressData.percentage === 100
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-blue-50 text-blue-700 border-blue-200'
                        }`}>
                          {progressData.percentage}% Done
                        </span>
                      </div>
                    </div>

                    {progressData.steps.length === 0 ? (
                      <div className="text-center py-6 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-xs">
                        No specific procedure steps defined on this job card's pre-quote. All daily worksheet lines referencing this job are logged below.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {progressData.steps.map((step) => (
                          <div
                            key={step.stepIndex}
                            className={`p-4 rounded-xl border transition-all flex flex-col justify-between ${
                              step.isCompleted
                                ? 'bg-emerald-50/40 border-emerald-200 text-slate-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5">
                                <div className={`p-1 rounded-lg mt-0.5 ${
                                  step.isCompleted ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'
                                }`}>
                                  {step.isCompleted ? (
                                    <CheckCircle2 className="w-4 h-4" />
                                  ) : (
                                    <Clock className="w-4 h-4" />
                                  )}
                                </div>
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 font-mono">Step {step.stepIndex}</span>
                                    {step.quantity > 1 && (
                                      <span className="text-[10px] font-bold bg-slate-200 px-1.5 py-0.2 rounded text-slate-700">
                                        Qty {step.quantity}
                                      </span>
                                    )}
                                  </div>
                                  <h4 className="text-sm font-bold text-slate-900 mt-0.5">{step.cleanName}</h4>
                                </div>
                              </div>

                              <span className={`text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full border ${
                                step.isCompleted
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : 'bg-slate-200 text-slate-600 border-slate-300'
                              }`}>
                                {step.isCompleted ? 'Completed' : 'Pending'}
                              </span>
                            </div>

                            {step.matchingWorksheets.length > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-emerald-200/60 flex items-center justify-between text-[11px] text-emerald-800">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold bg-emerald-100 px-2 py-0.5 rounded">
                                    {step.matchingCount} {step.matchingCount === 1 ? 'log' : 'logs'}
                                  </span>
                                  <span>Last: p. {step.lastPageNumber} ({step.lastCapturedDate})</span>
                                </div>
                                <span className="font-mono font-bold">{step.loggedHours.toFixed(2)} hrs</span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Comprehensive Worksheet Log Table */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="bg-blue-50 p-2 rounded-xl text-blue-600 border border-blue-200/60">
                          <Clock className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Timesheet Logs</h4>
                          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                            <span>Captured Worksheet Lines</span>
                            {(selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id) && (
                              <span className="text-[10px] bg-blue-50 text-blue-800 border border-blue-200 font-mono px-2 py-0.5 rounded-md font-bold">
                                Job #{selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id}
                              </span>
                            )}
                          </h3>
                        </div>
                      </div>

                      {linkedWorksheets.length > 0 && (
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className="bg-blue-50 text-blue-800 border border-blue-200 px-3 py-1 rounded-xl">
                            {linkedWorksheets.length} {linkedWorksheets.length === 1 ? 'Line' : 'Lines'} Captured
                          </span>
                          <span className="bg-purple-50 text-purple-800 border border-purple-200 px-3 py-1 rounded-xl font-mono">
                            {linkedWorksheets.reduce((sum, item) => sum + (item.durationHours || 0), 0).toFixed(2)} Workshop Hours
                          </span>
                        </div>
                      )}
                    </div>

                    {loadingWorksheets ? (
                      <div className="text-center py-6 text-slate-400 text-xs font-medium">
                        Loading worksheet log lines...
                      </div>
                    ) : linkedWorksheets.length === 0 ? (
                      <div className="text-center py-10 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 p-6">
                        <Clock className="w-10 h-10 mx-auto mb-3 text-slate-300" />
                        <p className="text-sm font-bold text-slate-700">No worksheet lines logged for this job card yet</p>
                        <p className="text-xs text-slate-400 mt-1.5 max-w-md mx-auto">
                          When operators capture daily worksheet page lines in the Worksheet Dashboard referencing Job #{selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id}, each line and its progress update will stream directly into this section.
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left text-xs text-slate-600 border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase tracking-wider text-[10px]">
                              <th className="p-3">Job Date</th>
                              <th className="p-3">Page #</th>
                              <th className="p-3">Machine / Book</th>
                              <th className="p-3">Clock #</th>
                              <th className="p-3">Operation / Procedure</th>
                              <th className="p-3">Time Range</th>
                              <th className="p-3 text-center">Duration</th>
                              <th className="p-3">Captured By / Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 font-medium">
                            {linkedWorksheets.map((entry) => {
                              // Check if this operation matched any job card step
                              const matchedStep = progressData.steps.find(s => {
                                const cleanLower = s.cleanName.toLowerCase();
                                const rawLower = s.rawName.toLowerCase();
                                const opLower = (entry.operation || '').trim().toLowerCase();
                                return (
                                  opLower === cleanLower ||
                                  opLower === rawLower ||
                                  opLower.includes(cleanLower) ||
                                  cleanLower.includes(opLower)
                                );
                              });

                              return (
                                <tr key={entry.id} className="hover:bg-blue-50/20 transition-colors">
                                  <td className="p-3 whitespace-nowrap font-mono font-bold text-slate-800 text-[11px]">
                                    {entry.jobDate}
                                  </td>
                                  <td className="p-3 whitespace-nowrap">
                                    <span className="font-mono font-bold text-xs bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-900">
                                      p. {entry.pageNumber}
                                    </span>
                                  </td>
                                  <td className="p-3">
                                    <div className="font-bold text-slate-800">
                                      {entry.machineName || 'Machine Equipment'}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5 mt-0.5">
                                      {entry.bookNumber && (
                                        <span className="text-amber-700 bg-amber-50 px-1 rounded border border-amber-200">
                                          {entry.bookNumber.startsWith('Book') ? entry.bookNumber : `Book #${entry.bookNumber}`}
                                        </span>
                                      )}
                                      {entry.machineSerialNumber && (
                                        <span>SN: {entry.machineSerialNumber}</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-3 whitespace-nowrap font-mono font-bold text-slate-800">
                                    <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                                      {entry.clockNumber}
                                    </span>
                                  </td>
                                  <td className="p-3">
                                    <div className="flex flex-col gap-1 items-start">
                                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                        {entry.operation}
                                      </span>
                                      {matchedStep && (
                                        <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 inline-flex items-center gap-1">
                                          <CheckCircle2 className="w-2.5 h-2.5" />
                                          <span>Step {matchedStep.stepIndex}</span>
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-3 whitespace-nowrap font-mono text-slate-700 text-[11px]">
                                    {entry.startTime} – {entry.endTime}
                                  </td>
                                  <td className="p-3 text-center whitespace-nowrap">
                                    <span className="font-mono font-bold text-[11px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                                      {entry.durationHours ? `${entry.durationHours.toFixed(2)} hrs` : `${Math.floor((entry.durationMinutes || 0)/60)}h ${(entry.durationMinutes || 0)%60}m`}
                                    </span>
                                  </td>
                                  <td className="p-3 max-w-xs">
                                    {entry.notes ? (
                                      <div className="text-slate-700 truncate text-[11px]" title={entry.notes}>
                                        {entry.notes}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400 text-[10px] italic">No notes</span>
                                    )}
                                    <div className="text-[10px] text-slate-400 mt-0.5">
                                      Captured by {entry.capturedBy || 'Operator'}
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
                </div>
              )}

              {/* SUB-TAB: JOB PICTURES GALLERY (5-SLIDER CATEGORY VIEW) */}
              {modalTab === 'pictures' && (() => {
                const PHOTO_SLIDES = [
                  {
                    key: 'paperwork' as const,
                    num: 1,
                    title: 'Paperwork',
                    subtitle: 'Document upload photos from Job Receiving',
                    icon: FileText,
                    badgeBg: 'bg-blue-50 text-blue-700 border-blue-200',
                    activeBg: 'bg-blue-600 text-white shadow-sm ring-1 ring-blue-700',
                    description: 'Pictures taken in job receiving under document upload (delivery notes, customer paperwork, purchase orders) are stored here.'
                  },
                  {
                    key: 'component' as const,
                    num: 2,
                    title: 'Components',
                    subtitle: 'Job receiving component photos',
                    icon: Wrench,
                    badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
                    activeBg: 'bg-indigo-600 text-white shadow-sm ring-1 ring-indigo-700',
                    description: 'Pictures taken in job receiving under each component item (as-received condition, serial plates, housings) are stored here.'
                  },
                  {
                    key: 'inspection' as const,
                    num: 3,
                    title: 'Inspection',
                    subtitle: 'Technical QC & damage assessment photos',
                    icon: ClipboardCheck,
                    badgeBg: 'bg-amber-50 text-amber-800 border-amber-200',
                    activeBg: 'bg-amber-600 text-white shadow-sm ring-1 ring-amber-700',
                    description: 'Pictures taken during technical inspection, teardown findings, and damage assessments.'
                  },
                  {
                    key: 'final_inspection' as const,
                    num: 4,
                    title: 'Final Inspection',
                    subtitle: 'Pre-release QC sign-off photos',
                    icon: ShieldCheck,
                    badgeBg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                    activeBg: 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-700',
                    description: 'Photos taken during final quality checks before job release. At least one photo required here before a job can be closed.'
                  },
                  {
                    key: 'delivery' as const,
                    num: 5,
                    title: 'Delivery',
                    subtitle: 'Final photos when job leaves premises',
                    icon: Truck,
                    badgeBg: 'bg-purple-50 text-purple-800 border-purple-200',
                    activeBg: 'bg-purple-600 text-white shadow-sm ring-1 ring-purple-700',
                    description: 'Final photos of completed job packaged, loaded onto truck, or leaving the premises at dispatch.'
                  }
                ];

                const pictures = (selectedJob.files || [])
                  .map((file, originalIdx) => ({ file, originalIdx }))
                  .filter(item => isPictureFile(item.file));

                const paperworkPhotos = pictures.filter(item => getPhotoCategory(item.file) === 'paperwork');
                const componentPhotos = pictures.filter(item => getPhotoCategory(item.file) === 'component');
                const inspectionPhotos = pictures.filter(item => getPhotoCategory(item.file) === 'inspection');
                const finalInspectionPhotos = pictures.filter(item => getPhotoCategory(item.file) === 'final_inspection');
                const deliveryPhotos = pictures.filter(item => getPhotoCategory(item.file) === 'delivery');

                const slideCounts = [
                  paperworkPhotos.length,
                  componentPhotos.length,
                  inspectionPhotos.length,
                  finalInspectionPhotos.length,
                  deliveryPhotos.length
                ];

                const currentSlide = PHOTO_SLIDES[activePhotoSlideIndex] || PHOTO_SLIDES[0];
                const currentSlidePhotos = pictures.filter(
                  item => getPhotoCategory(item.file) === currentSlide.key
                );

                return (
                  <div className="space-y-5">
                    {/* 5-SLIDER TAB NAVIGATION SWITCHER */}
                    <div className="bg-slate-100 p-2 rounded-2xl border border-slate-200 space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-1.5">
                        {PHOTO_SLIDES.map((slide, idx) => {
                          const SlideIcon = slide.icon;
                          const count = slideCounts[idx];
                          const isActive = activePhotoSlideIndex === idx;

                          return (
                            <button
                              key={slide.key}
                              type="button"
                              onClick={() => {
                                setActivePhotoSlideIndex(idx);
                                setUploadCategory(slide.key);
                              }}
                              className={`p-2.5 rounded-xl text-xs font-bold transition-all flex flex-col justify-between gap-1 text-left cursor-pointer ${
                                isActive
                                  ? slide.activeBg
                                  : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between w-full">
                                <span className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded-md ${
                                  isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                                }`}>
                                  Section {slide.num}
                                </span>
                                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                  isActive ? 'bg-white text-slate-900' : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {count}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 pt-1">
                                <SlideIcon className="w-4 h-4 shrink-0" />
                                <span className="truncate">{slide.title}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* SLIDE HEADER & NAVIGATION */}
                      <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                        <div className="flex items-start gap-3">
                          <div className={`p-2.5 rounded-xl shrink-0 ${
                            currentSlide.key === 'paperwork' ? 'bg-blue-50 text-blue-600' :
                            currentSlide.key === 'component' ? 'bg-indigo-50 text-indigo-600' :
                            currentSlide.key === 'inspection' ? 'bg-amber-50 text-amber-600' :
                            currentSlide.key === 'final_inspection' ? 'bg-emerald-50 text-emerald-600' :
                            'bg-purple-50 text-purple-600'
                          }`}>
                            <currentSlide.icon className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                                Slide {activePhotoSlideIndex + 1} of 5
                              </span>
                              <span className="text-xs font-bold text-slate-800">
                                {currentSlide.title}
                              </span>
                              {currentSlide.key === 'final_inspection' && (
                                <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 rounded-full">
                                  Required to Close Job
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5 max-w-xl">
                              {currentSlide.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          {/* Slide Previous / Next Switcher */}
                          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                            <button
                              type="button"
                              disabled={activePhotoSlideIndex === 0}
                              onClick={() => {
                                const newIdx = Math.max(0, activePhotoSlideIndex - 1);
                                setActivePhotoSlideIndex(newIdx);
                                setUploadCategory(PHOTO_SLIDES[newIdx].key);
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer transition-colors"
                              title="Previous Category"
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-[11px] font-bold text-slate-600 px-2 font-mono">
                              {activePhotoSlideIndex + 1} / 5
                            </span>
                            <button
                              type="button"
                              disabled={activePhotoSlideIndex === PHOTO_SLIDES.length - 1}
                              onClick={() => {
                                const newIdx = Math.min(PHOTO_SLIDES.length - 1, activePhotoSlideIndex + 1);
                                setActivePhotoSlideIndex(newIdx);
                                setUploadCategory(PHOTO_SLIDES[newIdx].key);
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer transition-colors"
                              title="Next Category"
                            >
                              <ChevronRight className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* SLIDE PHOTO GALLERY GRID */}
                    {currentSlidePhotos.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                        {currentSlidePhotos.map(({ file, originalIdx }) => (
                          <div
                            key={originalIdx}
                            className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs hover:shadow-md transition-all group flex flex-col justify-between"
                          >
                            <div
                              className="relative aspect-4/3 bg-slate-900 overflow-hidden group cursor-pointer"
                              onClick={() => setLightboxPhoto({ url: file.dataUrl, name: file.name, category: currentSlide.key, uploadedAt: file.uploadedAt, size: file.size, originalIdx })}
                            >
                              <img
                                src={file.dataUrl}
                                alt={file.name}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />

                              <div className="absolute top-2 left-2 z-10">
                                <span className={`text-[9px] font-extrabold px-2 py-0.5 rounded-full shadow-xs backdrop-blur-xs flex items-center gap-1 text-white ${
                                  currentSlide.key === 'paperwork' ? 'bg-blue-600/90' :
                                  currentSlide.key === 'component' ? 'bg-indigo-600/90' :
                                  currentSlide.key === 'inspection' ? 'bg-amber-600/90' :
                                  currentSlide.key === 'final_inspection' ? 'bg-emerald-600/90' :
                                  'bg-purple-600/90'
                                }`}>
                                  {currentSlide.title}
                                </span>
                              </div>

                              <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <span className="bg-white text-slate-900 px-3 py-1.5 rounded-xl text-xs font-bold shadow-lg flex items-center gap-1.5">
                                  <ZoomIn className="w-4 h-4 text-indigo-600" /> View Full
                                </span>
                              </div>
                            </div>

                            <div className="p-3 bg-white space-y-2">
                              <p className="text-xs font-bold text-slate-800 truncate" title={file.name}>
                                {file.name}
                              </p>

                              <div className="flex items-center justify-between text-[10px] text-slate-400 font-medium">
                                <span>{file.uploadedAt ? new Date(file.uploadedAt).toLocaleDateString() : 'N/A'}</span>
                                <span>{Math.round(file.size / 1024)} KB</span>
                              </div>

                              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                                <a
                                  href={file.dataUrl}
                                  download={file.name}
                                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                                  title="Download Image"
                                >
                                  <Download className="w-3.5 h-3.5" /> Download
                                </a>

                                {deletingFileIndex === originalIdx ? (
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] text-rose-600 font-bold">Delete?</span>
                                    <button
                                      type="button"
                                      disabled={isDeletingPhoto}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeletePicture(originalIdx);
                                      }}
                                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] px-2 py-0.5 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                      {isDeletingPhoto ? '...' : 'Yes'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeletingPhoto}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDeletingFileIndex(null);
                                      }}
                                      className="bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-[10px] px-2 py-0.5 rounded-lg transition-colors cursor-pointer"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setDeletingFileIndex(originalIdx);
                                    }}
                                    className="text-[11px] font-bold text-rose-500 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
                                    title="Delete Picture"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" /> Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
                        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                          <currentSlide.icon className="w-6 h-6" />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-800">No {currentSlide.title} Photos Attached</h4>
                          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                            {currentSlide.description}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* SUB-TAB 2: REPRINT JOB CARD DOCUMENT */}
              {modalTab === 'reprint' && (
                <div className="space-y-6 flex flex-col items-center">
                  <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                        <Printer className="w-4 h-4 text-emerald-600" />
                        Official Job Card Document Preview &amp; Reprint
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Reprint official Page 1 Workshop Routing Card and Page 2 Machining Log.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleOpenPrint}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-5 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer"
                        title="Open print / save PDF window"
                      >
                        <Printer className="w-4 h-4" />
                        Print Document
                      </button>
                    </div>
                  </div>

                  {/* Document Preview Container */}
                  <div className="w-full max-w-2xl flex flex-col items-center gap-8 my-2">
                    {/* Page 1 */}
                    <div className="w-full bg-slate-200/80 p-4 rounded-2xl shadow-inner border border-slate-300 flex flex-col items-center">
                      <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">A4 Portrait Sheet — Page 1 (Workshop Job Card)</div>
                      <div className="w-full max-w-[560px] bg-white shadow-xl border border-slate-300">
                        <JobCardDocument
                          format={format}
                          page="page1"
                          job={selectedJob}
                          overrideFields={{
                            jobCardNumber: selectedJob.jobCardDetails?.jobCardNumber,
                            assignedTechnician: selectedJob.jobCardDetails?.assignedTechnician,
                            orderNumber: selectedJob.jobCardDetails?.orderNumber,
                            yourRef: selectedJob.jobCardDetails?.yourRef,
                            scheduledDate: selectedJob.jobCardDetails?.scheduledDate,
                            dueDate: selectedJob.jobCardDetails?.dueDate,
                            workshopArea: selectedJob.jobCardDetails?.workshopArea,
                            requiredParts: selectedJob.jobCardDetails?.requiredParts,
                            instructions: selectedJob.jobCardDetails?.instructions,
                          }}
                        />
                      </div>
                    </div>

                    {/* Page 2 */}
                    <div className="w-full bg-slate-200/80 p-4 rounded-2xl shadow-inner border border-slate-300 flex flex-col items-center">
                      <div className="w-full flex items-center justify-between mb-2 max-w-[760px] px-1">
                        <div className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                          Page 2 — Machining Log {turnBackPage ? '(Turned 90° for A4 Portrait Paper)' : '(Horizontal Landscape)'}
                        </div>
                        <div className="flex items-center gap-2">
                          {turnBackPage && (
                            <button
                              type="button"
                              onClick={() => setTurnDirection(turnDirection === 'clockwise' ? 'counter-clockwise' : 'clockwise')}
                              className="text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded cursor-pointer transition-colors"
                              title="Switch rotation direction"
                            >
                              Direction: {turnDirection === 'clockwise' ? '↻ 90° CW' : '↺ 90° CCW'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setTurnBackPage(!turnBackPage)}
                            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                          >
                            {turnBackPage ? 'Switch to Standard Landscape' : 'Turn for A4 Print'}
                          </button>
                        </div>
                      </div>
                      <div className={`w-full ${turnBackPage ? 'max-w-[580px]' : 'max-w-[760px]'} bg-white shadow-xl border border-slate-300 transition-all`}>
                        <JobCardDocument
                          format={format}
                          page="page2"
                          job={selectedJob}
                          turnPage2={turnBackPage}
                          turnDirection={turnDirection}
                          overrideFields={{
                            jobCardNumber: selectedJob.jobCardDetails?.jobCardNumber,
                            assignedTechnician: selectedJob.jobCardDetails?.assignedTechnician,
                            orderNumber: selectedJob.jobCardDetails?.orderNumber,
                            yourRef: selectedJob.jobCardDetails?.yourRef,
                            scheduledDate: selectedJob.jobCardDetails?.scheduledDate,
                            dueDate: selectedJob.jobCardDetails?.dueDate,
                            workshopArea: selectedJob.jobCardDetails?.workshopArea,
                            requiredParts: selectedJob.jobCardDetails?.requiredParts,
                            instructions: selectedJob.jobCardDetails?.instructions,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SUB-TAB 4: QC SIGN-OFF & CLOSURE */}
              {modalTab === 'close' && (
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <div className="bg-indigo-50 p-2 rounded-xl text-indigo-600">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-800">Stage 5 Quality Release &amp; Job Closure</h4>
                      <p className="text-xs text-slate-500">Sign off quality inspection pass or return job unrepaired to archive.</p>
                    </div>
                  </div>

                  {selectedJob.status === 'Closed' ? (
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl text-xs text-slate-700 space-y-2">
                      <div className="flex items-center gap-2">
                        {selectedJob.closingDetails?.closeReason === 'returned' ? (
                          <span className="bg-amber-100 text-amber-900 text-xs font-extrabold px-3 py-1 rounded-xl flex items-center gap-1.5 border border-amber-300">
                            <RotateCcw className="w-4 h-4 text-amber-600" />
                            Option 2 — Job Returned (Unrepaired)
                          </span>
                        ) : (
                          <span className="bg-emerald-100 text-emerald-900 text-xs font-extrabold px-3 py-1 rounded-xl flex items-center gap-1.5 border border-emerald-300">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            Option 1 — Job Completed (Passed QC)
                          </span>
                        )}
                      </div>
                      <p className="pt-2 text-slate-600">
                        Closed on <strong className="text-slate-900">{selectedJob.closingDetails?.closedAt || 'N/A'}</strong> by <strong className="text-slate-900">{selectedJob.closingDetails?.closedBy || 'Authorized Operator'}</strong>.
                      </p>
                      {selectedJob.closingDetails?.closingNotes && (
                        <p className="bg-white p-3 rounded-lg border border-slate-200 text-slate-700 font-medium">
                          {selectedJob.closingDetails.closingNotes}
                        </p>
                      )}
                      <p className="font-serif italic font-bold text-slate-800">Authorized Signature: ✓ {selectedJob.closingDetails?.qualityReleaseSign}</p>
                    </div>
                  ) : (
                    <form onSubmit={handleCloseJobSubmit} className="space-y-5">
                      {/* 2 Closure Options Selector */}
                      <div className="space-y-2">
                        <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          Select Job Closure Option *
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Option 1: Job Completed */}
                          <div
                            onClick={() => setCloseReasonOption('completed')}
                            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                              closeReasonOption === 'completed'
                                ? 'border-emerald-600 bg-emerald-50/50 shadow-xs ring-1 ring-emerald-600'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className={`p-2 rounded-xl ${closeReasonOption === 'completed' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                                <CheckCircle2 className="w-5 h-5" />
                              </span>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${closeReasonOption === 'completed' ? 'bg-emerald-200 text-emerald-900' : 'bg-slate-100 text-slate-500'}`}>
                                Option 1
                              </span>
                            </div>
                            <div>
                              <h5 className="text-xs font-bold text-slate-900">Job Completed</h5>
                              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                                Work finished &amp; QC passed. Requires <strong>2 inspection photos</strong> (Pre &amp; Final Inspection).
                              </p>
                            </div>
                          </div>

                          {/* Option 2: Job Returned */}
                          <div
                            onClick={() => setCloseReasonOption('returned')}
                            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                              closeReasonOption === 'returned'
                                ? 'border-amber-600 bg-amber-50/50 shadow-xs ring-1 ring-amber-600'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <span className={`p-2 rounded-xl ${closeReasonOption === 'returned' ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                                <RotateCcw className="w-5 h-5" />
                              </span>
                              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${closeReasonOption === 'returned' ? 'bg-amber-200 text-amber-900' : 'bg-slate-100 text-slate-500'}`}>
                                Option 2
                              </span>
                            </div>
                            <div>
                              <h5 className="text-xs font-bold text-slate-900">Job Returned</h5>
                              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                                Returned unrepaired or unserviceable. No additional photo validation required.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Option 1 Final Inspection Photo Validation Callout */}
                      {closeReasonOption === 'completed' && (() => {
                        const finalInspectionCount = (selectedJob.files || [])
                          .filter(isPictureFile)
                          .filter(f => getPhotoCategory(f) === 'final_inspection')
                          .length;

                        const isMet = finalInspectionCount >= 1;

                        return isMet ? (
                          <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-900">
                            <div className="flex items-center gap-2.5">
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              <div>
                                <p className="font-bold">Final Inspection Requirement Met ({finalInspectionCount} photo attached)</p>
                                <p className="text-[11px] text-emerald-700">Final QC photo verified before job closure.</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setActivePhotoSlideIndex(3);
                                setModalTab('pictures');
                              }}
                              className="bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 px-3 py-1.5 rounded-lg font-bold text-[11px] transition-colors cursor-pointer shrink-0"
                            >
                              View Final Inspection Gallery
                            </button>
                          </div>
                        ) : (
                          <div className="bg-amber-50 border border-amber-200 p-4 rounded-2xl space-y-3">
                            <div className="flex items-start gap-2.5">
                              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                              <div>
                                <h5 className="text-xs font-bold text-amber-950">Final Inspection Photo Required</h5>
                                <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                                  Option 1 (Job Completed) can only be closed when there is at least <strong>1 photo</strong> in Section 4 (Final Inspection).
                                  Currently attached: <strong className="text-amber-950">{finalInspectionCount} of 1 required</strong>.
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200/60">
                              <button
                                type="button"
                                onClick={() => {
                                  setCameraOverrideCategory('final_inspection');
                                  setIsCameraModalOpen(true);
                                }}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                <span>Take Final Inspection Photo</span>
                              </button>

                              <label className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs">
                                <Upload className="w-3.5 h-3.5" />
                                <span>Upload File</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  onChange={(e) => {
                                    if (e.target.files && e.target.files.length > 0) {
                                      processPhotoFiles(Array.from(e.target.files), 'final_inspection');
                                      e.target.value = '';
                                    }
                                  }}
                                  className="hidden"
                                  disabled={isUploadingPhoto}
                                />
                              </label>

                              <button
                                type="button"
                                onClick={() => {
                                  setActivePhotoSlideIndex(3);
                                  setModalTab('pictures');
                                }}
                                className="bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 px-3 py-1.5 rounded-lg font-bold text-xs transition-colors cursor-pointer"
                              >
                                Go to Final Inspection Gallery
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Closed By *</label>
                          <input
                            type="text"
                            required
                            value={closedBy}
                            onChange={(e) => setClosedBy(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-hidden focus:border-indigo-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Date Completed *</label>
                          <input
                            type="date"
                            required
                            value={closedAt}
                            onChange={(e) => setClosedAt(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-hidden focus:border-indigo-500"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1 flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-indigo-500" />
                          Authorized Quality Release Sign-off *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Enter full name for signature validation (e.g. Quality Mgr S. Sarah)"
                          value={qualityReleaseSign}
                          onChange={(e) => setQualityReleaseSign(e.target.value)}
                          className="w-full bg-white border-2 border-slate-200 focus:border-indigo-500 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Closing Release Notes / Work Summary</label>
                        <textarea
                          rows={3}
                          required
                          placeholder={
                            closeReasonOption === 'completed'
                              ? "Provide final summary of steps completed, micron checks, and packaging release notes..."
                              : "Provide reason for returning job unrepaired..."
                          }
                          value={closingNotes}
                          onChange={(e) => setClosingNotes(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-medium focus:outline-hidden focus:border-indigo-500 text-slate-700"
                        />
                      </div>

                      <div className="flex justify-end pt-2">
                        {currentUser?.permissions.canClose || currentUser?.permissions.canCreateJobCard || currentUser?.permissions.isAdmin ? (() => {
                          const finalInspectionCount = (selectedJob.files || [])
                            .filter(isPictureFile)
                            .filter(f => getPhotoCategory(f) === 'final_inspection')
                            .length;

                          const isBlocked = closeReasonOption === 'completed' && finalInspectionCount < 1;

                          return (
                            <button
                              type="submit"
                              disabled={isClosingSubmitting || isBlocked}
                              className={`inline-flex items-center gap-2 font-bold px-5 py-2.5 rounded-xl text-xs transition-all shadow-sm cursor-pointer disabled:opacity-55 ${
                                closeReasonOption === 'completed'
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-amber-600 hover:bg-amber-700 text-white'
                              }`}
                            >
                              {isClosingSubmitting
                                ? 'Archiving Job...'
                                : isBlocked
                                ? 'Requires 1 Final Inspection Photo to Complete'
                                : closeReasonOption === 'completed'
                                ? 'Complete Job & Authorize QC Pass'
                                : 'Close Job as Returned Unrepaired'}
                              <Lock className="w-3.5 h-3.5 opacity-80" />
                            </button>
                          );
                        })() : (
                          <div className="flex items-center gap-1.5 text-red-500 bg-red-50 border border-red-100 px-3.5 py-2 rounded-xl text-xs font-bold">
                            <Lock className="w-4 h-4" />
                            <span>Your account lacks Stage 5 closing clearance permissions</span>
                          </div>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* SUB-TAB 5: ADD TO GO-AHEAD / CUSTOMER ORDER CAPTURE */}
              {modalTab === 'goAhead' && (
                <form onSubmit={handleSaveGoAhead} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
                  <div className="flex items-start gap-3 bg-emerald-50 border border-emerald-200 p-4 rounded-2xl">
                    <div className="bg-emerald-600 text-white p-2.5 rounded-xl shrink-0 mt-0.5 shadow-sm">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                        Record Customer Order &amp; Confirm Go-Ahead
                      </h4>
                      <p className="text-xs text-emerald-800 mt-1 leading-relaxed">
                        Entering the customer&apos;s purchase order number or official order reference will record authorization and transition this job into active <strong>Go-Ahead</strong> status.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 uppercase tracking-wide mb-1">
                        Customer Order Number / PO Number *
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        placeholder="e.g. PO-99820, LPO-4512, ORDER-2026-A"
                        value={goAheadOrderNumber}
                        onChange={(e) => setGoAheadOrderNumber(e.target.value)}
                        className="w-full bg-slate-50 border-2 border-emerald-300 focus:border-emerald-600 rounded-xl px-4 py-3 text-sm font-bold font-mono text-slate-900 focus:outline-hidden"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        This order number will be attached to Job Card #{selectedJob.jobCardDetails?.jobCardNumber || selectedJob.id} and printed on official documentation.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                          Customer Reference / Your Ref
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Attn: John Smith / Dept 4"
                          value={goAheadYourRef}
                          onChange={(e) => setGoAheadYourRef(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-hidden focus:border-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                          Target Completion Due Date
                        </label>
                        <input
                          type="date"
                          value={goAheadDueDate}
                          onChange={(e) => setGoAheadDueDate(e.target.value)}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold focus:outline-hidden focus:border-indigo-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setModalTab('overview')}
                      className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-4 py-2 rounded-xl text-xs transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isGoAheadSubmitting}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-6 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {isGoAheadSubmitting ? 'Saving Order #' : 'Confirm Go-Ahead & Save Order #'}
                    </button>
                  </div>
                </form>
              )}

            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-200 bg-slate-100 flex justify-between items-center flex-shrink-0">
              <div className="flex items-center gap-2">
                {selectedJob.status !== 'Closed' && (
                  <button
                    type="button"
                    onClick={() => setModalTab('goAhead')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      modalTab === 'goAhead'
                        ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-400/50'
                        : !hasGoAhead(selectedJob)
                        ? 'bg-amber-500 hover:bg-amber-600 text-white font-extrabold shadow-sm'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {!hasGoAhead(selectedJob) ? 'Add to Go-Ahead' : 'Go-Ahead Order Info'}
                  </button>
                )}

                {selectedJob.status !== 'Closed' && (
                  <button
                    type="button"
                    onClick={() => setModalTab('close')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      modalTab === 'close'
                        ? 'bg-indigo-700 text-white shadow-xs ring-2 ring-indigo-400/50'
                        : 'bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm'
                    }`}
                  >
                    <Lock className="w-4 h-4 text-indigo-300" />
                    <span>Close Job</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedJob(null)}
                className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold px-5 py-2 rounded-xl text-xs transition-colors cursor-pointer"
              >
                Close Enquiry View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden print container containing BOTH pages for physical browser print */}
      {selectedJob && (
        <div id="printable-jobcard-doc" className="hidden print:block">
          <div className="print-page flex flex-col font-sans text-black bg-white">
            <JobCardDocument
              format={format}
              page="page1"
              job={selectedJob}
              isPrint={true}
              overrideFields={{
                jobCardNumber: selectedJob.jobCardDetails?.jobCardNumber,
                assignedTechnician: selectedJob.jobCardDetails?.assignedTechnician,
                orderNumber: selectedJob.jobCardDetails?.orderNumber,
                yourRef: selectedJob.jobCardDetails?.yourRef,
                scheduledDate: selectedJob.jobCardDetails?.scheduledDate,
                dueDate: selectedJob.jobCardDetails?.dueDate,
                workshopArea: selectedJob.jobCardDetails?.workshopArea,
                requiredParts: selectedJob.jobCardDetails?.requiredParts,
                instructions: selectedJob.jobCardDetails?.instructions,
              }}
            />
          </div>
          <div className={`${turnBackPage ? 'print-page-turned' : 'print-page-landscape'} flex flex-col font-sans text-black bg-white`}>
            <JobCardDocument
              format={format}
              page="page2"
              job={selectedJob}
              isPrint={true}
              turnPage2={turnBackPage}
              turnDirection={turnDirection}
              overrideFields={{
                jobCardNumber: selectedJob.jobCardDetails?.jobCardNumber,
                assignedTechnician: selectedJob.jobCardDetails?.assignedTechnician,
                orderNumber: selectedJob.jobCardDetails?.orderNumber,
                yourRef: selectedJob.jobCardDetails?.yourRef,
                scheduledDate: selectedJob.jobCardDetails?.scheduledDate,
                dueDate: selectedJob.jobCardDetails?.dueDate,
                workshopArea: selectedJob.jobCardDetails?.workshopArea,
                requiredParts: selectedJob.jobCardDetails?.requiredParts,
                instructions: selectedJob.jobCardDetails?.instructions,
              }}
            />
          </div>
        </div>
      )}
      {/* Photo Lightbox Preview Modal */}
      {lightboxPhoto && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 cursor-pointer" onClick={() => setLightboxPhoto(null)}>
          <div className="relative max-w-4xl w-full bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-blue-400" />
                  {lightboxPhoto.name}
                </h4>
                {lightboxPhoto.uploadedAt && (
                  <p className="text-[10px] text-slate-400">
                    Uploaded: {new Date(lightboxPhoto.uploadedAt).toLocaleString()} • Category: {lightboxPhoto.category || 'General'}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxPhoto.url}
                  download={lightboxPhoto.name}
                  className="bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>
                {typeof lightboxPhoto.originalIdx === 'number' && (
                  <button
                    type="button"
                    disabled={isDeletingPhoto}
                    onClick={() => {
                      if (typeof lightboxPhoto.originalIdx === 'number') {
                        handleDeletePicture(lightboxPhoto.originalIdx);
                      }
                    }}
                    className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {isDeletingPhoto ? 'Deleting...' : 'Delete'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-black/50">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.name}
                className="max-h-[75vh] w-auto object-contain rounded-lg shadow-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Camera Capture Modal */}
      <CameraCaptureModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        title="Take Job Photo"
        categoryName={cameraOverrideCategory || uploadCategory}
        onPhotosCaptured={(files) => {
          processPhotoFiles(files, cameraOverrideCategory);
        }}
      />

      {/* Delete Single Job Modal */}
      {jobToDelete && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-red-200 p-6 max-w-md w-full space-y-4 animate-in fade-in zoom-in-95 text-left">
            <div className="flex items-center gap-3 text-red-600">
              <Trash2 className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-extrabold text-slate-900">Delete Captured Component</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to permanently delete captured component <strong className="text-slate-900">{jobToDelete.id}</strong> ({jobToDelete.componentType} - {jobToDelete.modelName})? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setJobToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = jobToDelete.id;
                  setJobToDelete(null);
                  if (onDeleteJob) {
                    await onDeleteJob(targetId);
                  }
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer"
              >
                Delete Entry
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Delete All Jobs Confirmation Modal */}
      {showDeleteAllModal && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-red-200 p-6 max-w-md w-full space-y-4 animate-in fade-in zoom-in-95 text-left">
            <div className="flex items-center gap-3 text-red-600">
              <div className="w-10 h-10 rounded-xl bg-red-100 flex items-center justify-center text-red-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Clear All Job Records</h3>
                <p className="text-[11px] text-slate-500 font-medium">Permanent Database Purge</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to permanently delete <strong>all {jobs.length} current job records</strong> from the database? All job cards, inspection records, and component entries will be removed. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={isDeletingAll}
                onClick={() => setShowDeleteAllModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingAll}
                onClick={async () => {
                  if (onDeleteAllJobs) {
                    setIsDeletingAll(true);
                    try {
                      await onDeleteAllJobs();
                    } finally {
                      setIsDeletingAll(false);
                      setShowDeleteAllModal(false);
                    }
                  }
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingAll ? 'Clearing Database...' : 'Yes, Clear All Jobs'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedPreQuoteGroup && (
        <PreQuoteDocumentModal
          group={selectedPreQuoteGroup}
          onClose={() => setSelectedPreQuoteGroup(null)}
        />
      )}
    </div>
  );
}
