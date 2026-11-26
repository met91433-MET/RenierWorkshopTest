import React, { useState, useEffect, useRef } from 'react';
import { 
  Job, 
  JobFile, 
  Customer, 
  ComponentMatrix, 
  CustomColumn, 
  UserProfile, 
  deduplicateJobFiles 
} from '../types';
import { compressFile } from '../utils/imageCompressor';
import CameraCaptureModal from './CameraCaptureModal';
import { 
  X, 
  Save, 
  FileText, 
  Image as ImageIcon, 
  ClipboardCheck, 
  Upload, 
  Camera, 
  Trash2, 
  Download, 
  ZoomIn, 
  Eye, 
  CheckCircle2, 
  Calendar, 
  User, 
  Tag, 
  Building2, 
  Hash, 
  ArrowRight, 
  RefreshCw, 
  Clock, 
  AlertCircle, 
  Plus, 
  ChevronRight,
  Maximize2
} from 'lucide-react';

interface ReceivedJobDetailModalProps {
  isOpen: boolean;
  job: Job | null;
  onClose: () => void;
  onSaveJob: (updatedJob: Job) => Promise<void>;
  onNavigateToStage?: (stageTab: string, job: Job) => void;
  customers?: Customer[];
  componentsList?: ComponentMatrix[];
  customColumns?: CustomColumn[];
  currentUser?: UserProfile | null;
}

export default function ReceivedJobDetailModal({
  isOpen,
  job,
  onClose,
  onSaveJob,
  onNavigateToStage,
  customers = [],
  componentsList = [],
  customColumns = [],
  currentUser
}: ReceivedJobDetailModalProps) {
  // Modal active sub-tab: 'details' | 'pictures' | 'inspection'
  const [activeTab, setActiveTab] = useState<'details' | 'pictures' | 'inspection'>('details');

  // Form state
  const [customerName, setCustomerName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerCode, setCustomerCode] = useState('');
  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [componentType, setComponentType] = useState('');
  const [modelName, setModelName] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [partDescription, setPartDescription] = useState('');
  const [dateReceived, setDateReceived] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [workshopArea, setWorkshopArea] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [purchaseOrderNumber, setPurchaseOrderNumber] = useState('');
  const [yourRef, setYourRef] = useState('');
  const [customerJobNumber, setCustomerJobNumber] = useState('');
  const [status, setStatus] = useState<Job['status']>('Received');
  const [assignedTechnician, setAssignedTechnician] = useState('');
  const [customerInstructions, setCustomerInstructions] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [inspectedAt, setInspectedAt] = useState('');
  const [inspectorNotes, setInspectorNotes] = useState('');
  const [findings, setFindings] = useState('');
  const [customFields, setCustomFields] = useState<{ [colId: string]: any }>({});
  
  // Pictures state
  const [files, setFiles] = useState<JobFile[]>([]);
  const [photoCategory, setPhotoCategory] = useState<string>('receiving');
  const [photoFilterCategory, setPhotoFilterCategory] = useState<string>('all');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<JobFile | null>(null);
  const [deletingFileIdx, setDeletingFileIdx] = useState<number | null>(null);

  // Saving state
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync form state when job changes or modal opens
  useEffect(() => {
    if (job && isOpen) {
      setCustomerName(job.customerName || '');
      setCustomerId(job.customerId || '');
      setCustomerCode(job.customerCode || job.customerBranch || '');
      setDeliveryNoteNumber(job.deliveryNoteNumber || '');
      setComponentType(job.componentType || '');
      setModelName(job.modelName || '');
      setSerialNumber(job.serialNumber || '');
      setPartNumber(job.partNumber || '');
      setPartDescription(job.partDescription || '');
      
      const createdDate = job.dateReceived || job.createdAt?.split('T')[0] || new Date().toISOString().split('T')[0];
      setDateReceived(createdDate);
      setDueDate(job.jobCardDetails?.dueDate || createdDate);

      // Uncaptured details are kept empty rather than placeholder codes
      const rawWorkshopArea = job.jobCardDetails?.workshopArea || '';
      setWorkshopArea(rawWorkshopArea === '9B' ? '' : rawWorkshopArea);

      const rawOrder = job.jobCardDetails?.orderNumber || job.customerOrderNo || '';
      setOrderNumber(['NONE', 'PENDING', 'NA', 'N/A'].includes(rawOrder.trim().toUpperCase()) ? '' : rawOrder);

      const rawPO = job.purchaseOrderNumber || job.customerOrderNo || '';
      setPurchaseOrderNumber(['NONE', 'PENDING', 'NA', 'N/A'].includes(rawPO.trim().toUpperCase()) ? '' : rawPO);

      const rawYourRef = job.jobCardDetails?.yourRef || '';
      setYourRef(['NONE', 'PENDING', 'NA', 'N/A'].includes(rawYourRef.trim().toUpperCase()) ? '' : rawYourRef);

      const rawCustomerJobNumber = job.jobCardDetails?.customerJobNumber || job.customerJobNo || '';
      setCustomerJobNumber(['NONE', 'PENDING', 'NA', 'N/A'].includes(rawCustomerJobNumber.trim().toUpperCase()) ? '' : rawCustomerJobNumber);

      setStatus(job.status || 'Received');
      setAssignedTechnician(job.jobCardDetails?.assignedTechnician || '');
      setCustomerInstructions(job.inspectionDetails?.customerInstructions || job.jobCardDetails?.instructions || '');
      setInspectorName(job.inspectionDetails?.inspectorName || currentUser?.displayName || '');
      setInspectedAt(job.inspectionDetails?.inspectedAt || '');
      setInspectorNotes(job.inspectionDetails?.inspectorNotes || '');
      setFindings(job.inspectionDetails?.findings || '');
      setCustomFields(job.customFields || {});
      setFiles(job.files || []);
      setActiveTab('details');
      setSaveSuccessMessage(null);
    }
  }, [job, isOpen, currentUser]);

  // Handle ESC key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        if (lightboxPhoto) {
          setLightboxPhoto(null);
        } else if (!isCameraOpen) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, lightboxPhoto, isCameraOpen, onClose]);

  if (!isOpen || !job) return null;

  // Selected component matrix models helper
  const selectedComponentMatrix = componentsList.find(
    c => c.id === componentType || c.name === componentType
  );
  const availableModels = selectedComponentMatrix?.models || [];

  // When customer is selected from dropdown
  const handleSelectCustomer = (cName: string) => {
    setCustomerName(cName);
    const matched = customers.find(c => c.name === cName);
    if (matched) {
      setCustomerId(matched.id);
      if (matched.code) {
        setCustomerCode(matched.code);
      }
    }
  };

  // Upload pictures from file input or drag-drop
  const handlePhotoFilesSelected = async (fileList: File[]) => {
    if (!fileList || fileList.length === 0) return;
    setIsUploadingPhoto(true);

    try {
      const newJobFiles: JobFile[] = [];
      for (const f of fileList) {
        const { dataUrl, size } = await compressFile(f, 1024, 0.65);
        newJobFiles.push({
          name: f.name || `photo_${Date.now()}.jpg`,
          type: f.type.startsWith('image/') ? 'image/jpeg' : f.type,
          size: size || f.size,
          dataUrl,
          uploadedAt: new Date().toISOString(),
          category: photoCategory
        });
      }

      setFiles(prev => deduplicateJobFiles([...prev, ...newJobFiles]));
    } catch (err) {
      console.error("Error compressing and adding photos:", err);
      alert("Failed to process uploaded photo.");
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  // Delete a picture
  const handleDeletePicture = (indexToDelete: number) => {
    setFiles(prev => prev.filter((_, idx) => idx !== indexToDelete));
    setDeletingFileIdx(null);
    if (lightboxPhoto) {
      setLightboxPhoto(null);
    }
  };

  // Handle Save
  const handleSave = async () => {
    if (!job) return;
    setIsSaving(true);
    setSaveSuccessMessage(null);

    try {
      const updatedJob: Job = {
        ...job,
        customerName: customerName.trim(),
        customerId: customerId || job.customerId,
        customerCode: customerCode.trim() || undefined,
        customerBranch: customerCode.trim() || undefined,
        deliveryNoteNumber: deliveryNoteNumber.trim(),
        componentType: componentType.trim(),
        modelName: modelName.trim(),
        serialNumber: serialNumber.trim(),
        partNumber: partNumber.trim() || undefined,
        partDescription: partDescription.trim() || undefined,
        dateReceived: dateReceived || job.dateReceived,
        status: status,
        customerOrderNo: orderNumber.trim() || undefined,
        purchaseOrderNumber: (purchaseOrderNumber || orderNumber).trim() || undefined,
        customerJobNo: customerJobNumber.trim() || undefined,
        jobCardDetails: {
          ...(job.jobCardDetails || {}),
          orderNumber: orderNumber.trim() || undefined,
          yourRef: yourRef.trim() || undefined,
          customerJobNumber: customerJobNumber.trim() || undefined,
          dueDate: dueDate || undefined,
          workshopArea: workshopArea.trim() || undefined,
          assignedTechnician: assignedTechnician.trim() || undefined,
          instructions: customerInstructions.trim() || job.jobCardDetails?.instructions,
        },
        inspectionDetails: {
          ...(job.inspectionDetails || {}),
          inspectorName: inspectorName.trim() || undefined,
          inspectedAt: inspectedAt || (status === 'Inspected' ? new Date().toISOString().split('T')[0] : job.inspectionDetails?.inspectedAt),
          customerInstructions: customerInstructions.trim() || undefined,
          inspectorNotes: inspectorNotes.trim() || undefined,
          findings: findings.trim() || undefined,
        },
        files: deduplicateJobFiles(files),
        customFields: {
          ...(job.customFields || {}),
          ...customFields
        },
        updatedAt: new Date().toISOString()
      };

      await onSaveJob(updatedJob);
      setSaveSuccessMessage('Job details and pictures saved successfully!');
      setTimeout(() => {
        setSaveSuccessMessage(null);
      }, 3000);
    } catch (error) {
      console.error("Error saving job details:", error);
      alert("Failed to save changes. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered pictures for gallery
  const filteredPictures = files.filter(f => {
    if (photoFilterCategory === 'all') return true;
    return (f.category || 'general').toLowerCase() === photoFilterCategory.toLowerCase();
  });

  // Helper formatting for file size
  const formatFileSize = (bytes: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Status color styles
  const getStatusBadge = (st: string) => {
    switch (st) {
      case 'Received':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'Inspected':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'PreQuoted':
        return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'JobCardCreated':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      case 'Closed':
        return 'bg-slate-100 text-slate-700 border-slate-300';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !lightboxPhoto && !isCameraOpen) {
          onClose();
        }
      }}
    >
      <div 
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[920px] h-[720px] max-w-[95vw] max-h-[92vh] flex flex-col overflow-hidden text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* MODAL HEADER */}
        <div className="bg-slate-900 text-white px-5 py-4 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold font-display tracking-tight text-white">
                  {componentType || 'Component'} Details
                </h2>
                <span className="font-mono text-xs bg-slate-800 text-amber-300 px-2 py-0.5 rounded-md border border-slate-700 font-bold">
                  {job.id}
                </span>
                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${getStatusBadge(status)}`}>
                  {status}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                <span>DN: <strong className="text-slate-200 font-mono">{deliveryNoteNumber || 'N/A'}</strong></span>
                <span>•</span>
                <span>Customer: <strong className="text-slate-200">{customerName || 'N/A'}</strong></span>
                {serialNumber && (
                  <>
                    <span>•</span>
                    <span>SN: <strong className="text-slate-200 font-mono">{serialNumber}</strong></span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-2 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close popup (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SUB-TABS NAVIGATION */}
        <div className="bg-slate-50 border-b border-slate-200 px-5 pt-2 flex items-center justify-between shrink-0 overflow-x-auto">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('details')}
              className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                activeTab === 'details'
                  ? 'border-amber-500 text-amber-700 bg-white rounded-t-lg shadow-2xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-t-lg'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Job Information & Specs</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('pictures')}
              className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                activeTab === 'pictures'
                  ? 'border-amber-500 text-amber-700 bg-white rounded-t-lg shadow-2xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-t-lg'
              }`}
            >
              <ImageIcon className="w-4 h-4" />
              <span>Pictures & Photos</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                files.length > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-600'
              }`}>
                {files.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inspection')}
              className={`flex items-center gap-2 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer ${
                activeTab === 'inspection'
                  ? 'border-amber-500 text-amber-700 bg-white rounded-t-lg shadow-2xs'
                  : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-t-lg'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>QC Inspection & Notes</span>
            </button>
          </div>

          {saveSuccessMessage && (
            <div className="flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 px-3 py-1 rounded-md border border-emerald-200 animate-in fade-in">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-semibold">{saveSuccessMessage}</span>
            </div>
          )}
        </div>

        {/* MODAL BODY (SCROLLABLE) */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 bg-white">
          {/* ================= TAB 1: JOB DETAILS & SPECS ================= */}
          {activeTab === 'details' && (
            <div className="space-y-6">
              {/* Customer & Delivery Section */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-4">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                  Customer & Delivery Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Customer Selection */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Customer Name</label>
                    <input
                      type="text"
                      list="customer-suggestions"
                      value={customerName}
                      onChange={(e) => handleSelectCustomer(e.target.value)}
                      placeholder="e.g. Barloworld, Anglo American..."
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                    <datalist id="customer-suggestions">
                      {[...customers]
                        .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }))
                        .map(c => (
                          <option key={c.id} value={c.name} />
                        ))}
                    </datalist>
                  </div>

                  {/* Customer Code */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Customer Code</label>
                    <input
                      type="text"
                      value={customerCode}
                      onChange={(e) => setCustomerCode(e.target.value)}
                      placeholder="e.g. CUST-001"
                      className="w-full px-3 py-2 text-xs font-mono font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Delivery Note Number */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Delivery Note / RFQ #</label>
                    <input
                      type="text"
                      value={deliveryNoteNumber}
                      onChange={(e) => setDeliveryNoteNumber(e.target.value)}
                      placeholder="e.g. DN-98421"
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500 text-slate-800"
                    />
                  </div>
                </div>
              </div>

              {/* Component Specifications */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-4">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-amber-600" />
                  Component Identification & Matrix
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Component Type */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Component Type</label>
                    {componentsList.length > 0 ? (
                      <select
                        value={componentType}
                        onChange={(e) => {
                          const nextType = e.target.value;
                          setComponentType(nextType);
                          const matched = componentsList.find(c => c.id === nextType || c.name === nextType);
                          if (matched && matched.models.length > 0) {
                            setModelName(matched.models[0]);
                          }
                        }}
                        className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                      >
                        {componentsList.map(c => (
                          <option key={c.id} value={c.id || c.name}>{c.name}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={componentType}
                        onChange={(e) => setComponentType(e.target.value)}
                        placeholder="e.g. Spindle, Cylinder..."
                        className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                      />
                    )}
                  </div>

                  {/* Model Name */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Model Name / Spec</label>
                    {availableModels.length > 0 ? (
                      <select
                        value={modelName}
                        onChange={(e) => setModelName(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                      >
                        {availableModels.map((m, idx) => (
                          <option key={`${m}-${idx}`} value={m}>{m}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={modelName}
                        onChange={(e) => setModelName(e.target.value)}
                        placeholder="e.g. 777 Rear, 630 Front..."
                        className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                      />
                    )}
                  </div>

                  {/* Serial Number */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Serial Number / Hard Stamp</label>
                    <input
                      type="text"
                      value={serialNumber}
                      onChange={(e) => setSerialNumber(e.target.value)}
                      placeholder="e.g. SN-884920"
                      className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500 text-slate-900"
                    />
                  </div>

                  {/* Part Number */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Part Number (Optional)</label>
                    <input
                      type="text"
                      value={partNumber}
                      onChange={(e) => setPartNumber(e.target.value)}
                      placeholder="e.g. PN-44210"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Part Description */}
                  <div className="space-y-1 sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-600">Part Description / Component Notes</label>
                    <input
                      type="text"
                      value={partDescription}
                      onChange={(e) => setPartDescription(e.target.value)}
                      placeholder="e.g. Heavy Duty Rear Spindle with bearing hub"
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              {/* Dates, Workflow Status & Floor Bay */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-4">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                  Floor Scheduling & Stage Status
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  {/* Date Received */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Date Received</label>
                    <input
                      type="date"
                      value={dateReceived}
                      onChange={(e) => setDateReceived(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Due Date */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Target Due Date</label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Workshop Area */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Workshop Bay / Area</label>
                    <input
                      type="text"
                      value={workshopArea}
                      onChange={(e) => setWorkshopArea(e.target.value)}
                      placeholder="e.g. 9B, Machining..."
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Stage Status */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Pipeline Stage</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as Job['status'])}
                      className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    >
                      <option value="Received">1. Received</option>
                      <option value="Inspected">2. Inspected</option>
                      <option value="PreQuoted">3. Pre-Quoted</option>
                      <option value="JobCardCreated">4. Job Card Created</option>
                      <option value="Closed">5. Closed</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Order References & Technician */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-4">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-purple-600" />
                  Order Numbers & References
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  {/* Order Number / Go-Ahead */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Customer Order # (Go-Ahead)</label>
                    <input
                      type="text"
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                      placeholder="e.g. PO-77291"
                      className="w-full px-3 py-2 text-xs font-mono font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Your Ref */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Your Ref</label>
                    <input
                      type="text"
                      value={yourRef}
                      onChange={(e) => setYourRef(e.target.value)}
                      placeholder="e.g. RFQ-001"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Customer Job Number */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Customer Job #</label>
                    <input
                      type="text"
                      value={customerJobNumber}
                      onChange={(e) => setCustomerJobNumber(e.target.value)}
                      placeholder="e.g. CJN-101"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>

                  {/* Assigned Technician */}
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Assigned Technician</label>
                    <input
                      type="text"
                      value={assignedTechnician}
                      onChange={(e) => setAssignedTechnician(e.target.value)}
                      placeholder="e.g. John Doe"
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              {/* Custom Fields (if configured, excluding transport sheet) */}
              {customColumns.filter(c => c.id !== 'transport_sheet_no' && !c.label?.toLowerCase().includes('transport')).length > 0 && (
                <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-4">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Additional Custom Attributes
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {customColumns.filter(c => c.id !== 'transport_sheet_no' && !c.label?.toLowerCase().includes('transport')).map(col => (
                      <div key={col.id} className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">{col.label}</label>
                        <input
                          type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                          value={customFields[col.id] || ''}
                          onChange={(e) => setCustomFields({ ...customFields, [col.id]: e.target.value })}
                          className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 2: PICTURES & PHOTOS ================= */}
          {activeTab === 'pictures' && (
            <div className="space-y-5">
              {/* Top Controls: Upload Actions & Category Filters */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Category Filter Pills */}
                  <button
                    type="button"
                    onClick={() => setPhotoFilterCategory('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      photoFilterCategory === 'all'
                        ? 'bg-slate-800 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All ({files.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoFilterCategory('receiving')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      photoFilterCategory === 'receiving'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Receiving ({files.filter(f => (f.category || 'receiving') === 'receiving').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoFilterCategory('inspection')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      photoFilterCategory === 'inspection'
                        ? 'bg-amber-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    QC / Damage ({files.filter(f => f.category === 'inspection' || f.category === 'damage').length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoFilterCategory('paperwork')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      photoFilterCategory === 'paperwork'
                        ? 'bg-purple-600 text-white'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Delivery Note ({files.filter(f => f.category === 'paperwork' || f.category === 'delivery').length})
                  </button>
                </div>

                {/* Upload & Camera Buttons */}
                <div className="flex items-center gap-2">
                  <select
                    value={photoCategory}
                    onChange={(e) => setPhotoCategory(e.target.value)}
                    className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-hidden focus:border-amber-500"
                    title="Tag category for new uploads"
                  >
                    <option value="receiving">Tag: Receiving Photo</option>
                    <option value="inspection">Tag: QC / Damage</option>
                    <option value="serial">Tag: Serial Stamp</option>
                    <option value="paperwork">Tag: Delivery Note</option>
                    <option value="general">Tag: General</option>
                  </select>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        handlePhotoFilesSelected(Array.from(e.target.files));
                        e.target.value = '';
                      }
                    }}
                  />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUploadingPhoto}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    {isUploadingPhoto ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload Pictures</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCameraOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-900 text-white transition-all cursor-pointer shadow-xs"
                  >
                    <Camera className="w-3.5 h-3.5 text-amber-400" />
                    <span>Take Photo</span>
                  </button>
                </div>
              </div>

              {/* Photo Gallery Grid */}
              {filteredPictures.length === 0 ? (
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center hover:border-amber-400 hover:bg-amber-50/10 transition-all cursor-pointer group"
                >
                  <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-500 mx-auto flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-700">No pictures in this category yet</h4>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                    Click here to upload delivery note photos, component condition pictures, or serial number stamps.
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <span className="text-xs font-bold text-amber-600 bg-amber-50 px-3 py-1 rounded-lg border border-amber-200">
                      Upload from Computer / Device
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  {filteredPictures.map((file, idx) => {
                    const originalIdx = files.findIndex(f => f === file);
                    const isDeleting = deletingFileIdx === originalIdx;

                    return (
                      <div 
                        key={file.uploadedAt + idx}
                        className="group relative bg-slate-50 rounded-xl border border-slate-200 overflow-hidden shadow-2xs hover:shadow-md transition-all flex flex-col"
                      >
                        {/* Thumbnail */}
                        <div 
                          className="aspect-4/3 w-full bg-slate-100 overflow-hidden relative cursor-pointer"
                          onClick={() => setLightboxPhoto(file)}
                        >
                          <img
                            src={file.dataUrl}
                            alt={file.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                            <span className="p-1.5 rounded-lg bg-white/90 text-slate-800 shadow-sm hover:scale-110 transition-transform">
                              <ZoomIn className="w-4 h-4" />
                            </span>
                          </div>
                        </div>

                        {/* Info & Actions */}
                        <div className="p-2.5 bg-white flex flex-col justify-between flex-1">
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] uppercase tracking-wider font-extrabold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                {file.category || 'General'}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {formatFileSize(file.size)}
                              </span>
                            </div>
                            <p className="text-[11px] font-medium text-slate-700 truncate mt-1.5" title={file.name}>
                              {file.name}
                            </p>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 mt-2">
                            <a
                              href={file.dataUrl}
                              download={file.name || 'job_photo.jpg'}
                              className="text-slate-400 hover:text-blue-600 p-1 rounded-md hover:bg-blue-50 transition-colors"
                              title="Download Photo"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>

                            {isDeleting ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeletePicture(originalIdx)}
                                  className="text-[10px] font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2 py-0.5 rounded-md border border-red-200 transition-colors cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingFileIdx(null)}
                                  className="text-[10px] text-slate-500 hover:text-slate-800 p-0.5"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingFileIdx(originalIdx)}
                                className="text-slate-400 hover:text-red-600 p-1 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                                title="Delete Photo"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ================= TAB 3: QC INSPECTION & NOTES ================= */}
          {activeTab === 'inspection' && (
            <div className="space-y-5">
              {/* Customer Instructions */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <ClipboardCheck className="w-3.5 h-3.5 text-blue-600" />
                  Customer Instructions & Scope Requirements
                </label>
                <textarea
                  rows={3}
                  value={customerInstructions}
                  onChange={(e) => setCustomerInstructions(e.target.value)}
                  placeholder="e.g. Strip, clean, inspect bearings, re-machine journal, hard chrome seal area..."
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                />
              </div>

              {/* Technical Inspection Findings & Damage Assessment */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-2">
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Initial QC Findings & Physical Damage Assessment
                </label>
                <textarea
                  rows={4}
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  placeholder="e.g. Drive spline worn by 0.45mm. Drive end seal journal heavily scored. Bearing surfaces pitted. Requires grinding and re-chroming."
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                />
              </div>

              {/* Inspector Metadata */}
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Inspector / Technician Name</label>
                    <input
                      type="text"
                      value={inspectorName}
                      onChange={(e) => setInspectorName(e.target.value)}
                      placeholder="e.g. John Smith"
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600">Date Inspected</label>
                    <input
                      type="date"
                      value={inspectedAt}
                      onChange={(e) => setInspectedAt(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* MODAL FOOTER */}
        <div className="bg-slate-50 border-t border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          {/* Fast Navigation Shortcut */}
          <div>
            {onNavigateToStage && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">Fast Forward:</span>
                {status === 'Received' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToStage('inspection', job);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 px-2.5 py-1.5 rounded-lg border border-amber-200 cursor-pointer transition-colors"
                  >
                    <span>Stage 2: Inspection</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {status === 'Inspected' && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToStage('quoting', job);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 px-2.5 py-1.5 rounded-lg border border-purple-200 cursor-pointer transition-colors"
                  >
                    <span>Stage 3: Pre-Quote</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                {(status === 'PreQuoted' || status === 'JobCardCreated') && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToStage('jobcard', job);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg border border-emerald-200 cursor-pointer transition-colors"
                  >
                    <span>Stage 4: Job Card</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons: Cancel, Save */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Saving Job Details...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Save & Update Details</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* CAMERA CAPTURE MODAL */}
      <CameraCaptureModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        title={`Take Photo for Job #${job.id}`}
        categoryName={photoCategory}
        onPhotosCaptured={(capturedFiles) => {
          handlePhotoFilesSelected(capturedFiles);
          setIsCameraOpen(false);
        }}
      />

      {/* LIGHTBOX FOR FULL PHOTO PREVIEW */}
      {lightboxPhoto && (
        <div 
          className="fixed inset-0 z-60 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-in fade-in"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="absolute top-4 right-4 flex items-center gap-3">
            <a
              href={lightboxPhoto.dataUrl}
              download={lightboxPhoto.name || 'job_photo.jpg'}
              onClick={(e) => e.stopPropagation()}
              className="text-white hover:text-amber-400 bg-white/10 hover:bg-white/20 p-2 rounded-xl transition-colors"
              title="Download Photo"
            >
              <Download className="w-5 h-5" />
            </a>
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              className="text-white hover:text-amber-400 bg-white/10 hover:bg-white/20 p-2 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div 
            className="max-w-4xl max-h-[80vh] flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxPhoto.dataUrl}
              alt={lightboxPhoto.name}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-2xl border border-white/10"
            />
            <div className="mt-3 text-center text-white/90">
              <p className="text-sm font-semibold">{lightboxPhoto.name}</p>
              <p className="text-xs text-white/60 font-mono mt-0.5">
                Category: <span className="uppercase text-amber-300 font-bold">{lightboxPhoto.category || 'General'}</span> • {formatFileSize(lightboxPhoto.size)}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
