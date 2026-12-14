import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Customer, ComponentMatrix, CustomColumn, Job, JobFile, UserProfile, deduplicateJobFiles } from '../types';
import { generateNextComponentId } from '../utils/idUtils';
import { compressFile } from '../utils/imageCompressor';
import CameraCaptureModal from './CameraCaptureModal';
import ReceivedJobDetailModal from './ReceivedJobDetailModal';
import { 
  FileText, 
  Plus, 
  Trash2, 
  Upload, 
  CheckCircle, 
  Image as ImageIcon, 
  FileSpreadsheet,
  Camera,
  Edit3,
  Wrench,
  X,
  RotateCcw,
  ChevronDown,
  Search,
  Check,
  AlertCircle
} from 'lucide-react';

interface ReceivingViewProps {
  customers: Customer[];
  componentsList: ComponentMatrix[];
  customColumns: CustomColumn[];
  onSaveJobs: (jobs: Job[]) => Promise<void>;
  onUpdateJob?: (job: Job) => Promise<void>;
  currentUser: UserProfile | any;
  existingJobs?: Job[];
}

interface TempJobItem {
  componentType: string;
  modelName: string;
  serialNumber: string; // Part Number
  files: JobFile[];
  isManualEntry?: boolean;
}

export default function ReceivingView({
  customers,
  componentsList,
  customColumns,
  onSaveJobs,
  onUpdateJob,
  currentUser,
  existingJobs = [],
}: ReceivingViewProps) {
  // Main form fields
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [isFilteringCustomers, setIsFilteringCustomers] = useState(false);
  const [highlightedCustomerIdx, setHighlightedCustomerIdx] = useState(0);
  const customerDropdownRef = useRef<HTMLDivElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);

  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [dateReceived, setDateReceived] = useState(new Date().toISOString().split('T')[0]);
  const [deliveryFiles, setDeliveryFiles] = useState<JobFile[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<{ [colId: string]: string }>({});
  const [selectedJobIdForEdit, setSelectedJobIdForEdit] = useState<string | null>(null);
  const [formErrorMsg, setFormErrorMsg] = useState('');

  const sortedCustomers = useMemo(() => {
    return [...customers].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
    );
  }, [customers]);

  const selectedCustomerObj = useMemo(() => {
    return customers.find(c => c.id === selectedCustomerId) || null;
  }, [customers, selectedCustomerId]);

  const filteredCustomers = useMemo(() => {
    if (!isFilteringCustomers || !customerSearchQuery.trim()) {
      return sortedCustomers;
    }
    const q = customerSearchQuery.trim().toLowerCase();
    return sortedCustomers.filter(c => {
      const nameMatch = (c.name || '').toLowerCase().includes(q);
      const codeMatch = (c.code || '').toLowerCase().includes(q);
      const combined = `${c.name || ''}${c.code ? ` (${c.code})` : ''}`.toLowerCase();
      return nameMatch || codeMatch || combined.includes(q);
    });
  }, [sortedCustomers, isFilteringCustomers, customerSearchQuery]);

  const formatCustomerLabel = (c: Customer) => `${c.name}${c.code ? ` (${c.code})` : ''}`;

  const handleSelectCustomerOption = (customer: Customer) => {
    setSelectedCustomerId(customer.id);
    setCustomerSearchQuery(formatCustomerLabel(customer));
    setIsCustomerDropdownOpen(false);
    setIsFilteringCustomers(false);
    setHighlightedCustomerIdx(0);
    setFormErrorMsg('');
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setIsCustomerDropdownOpen(false);
        setIsFilteringCustomers(false);
        if (selectedCustomerObj) {
          setCustomerSearchQuery(formatCustomerLabel(selectedCustomerObj));
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [selectedCustomerObj]);

  const getDefaultDueDate = (fromDateStr?: string) => {
    return fromDateStr || new Date().toISOString().split('T')[0];
  };

  // Modular jobs inside this delivery
  const [jobItems, setJobItems] = useState<TempJobItem[]>([
    { 
      componentType: '', 
      modelName: '', 
      serialNumber: '', 
      files: [],
      isManualEntry: false
    }
  ]);

  // Sync componentType with componentsList when component matrices load or update (excluding manual entries or unselected empty state)
  React.useEffect(() => {
    if (componentsList && componentsList.length > 0) {
      setJobItems(prev => prev.map(item => {
        if (item.isManualEntry || !item.componentType) {
          return item;
        }
        const matched = componentsList.find(c => c.id === item.componentType || c.name === item.componentType);
        if (!matched) {
          return {
            ...item,
            componentType: '',
            modelName: ''
          };
        }
        return item;
      }));
    }
  }, [componentsList]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // File uploading states
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  const [cameraTarget, setCameraTarget] = useState<{ isDeliveryLevel: boolean; jobIdx?: number; categoryName?: string } | null>(null);

  // Manual component entry popup modal state
  const [manualModalJobIdx, setManualModalJobIdx] = useState<number | null>(null);
  const [manualComponentInput, setManualComponentInput] = useState('');
  const [manualModelInput, setManualModelInput] = useState('');

  // Helper to process array of Files
  const processFilesList = async (
    fileList: File[], 
    isDeliveryLevel: boolean, 
    jobIdx?: number
  ) => {
    for (const file of fileList) {
      const { dataUrl, size } = await compressFile(file, 1280, 0.72);
      const jobFile: JobFile = {
        name: file.name,
        type: file.type.startsWith('image/') ? 'image/jpeg' : file.type,
        size: size || file.size,
        dataUrl: dataUrl,
        uploadedAt: new Date().toISOString(),
        category: isDeliveryLevel ? 'delivery' : 'job'
      };

      if (isDeliveryLevel) {
        setDeliveryFiles(prev => deduplicateJobFiles([...prev, jobFile]));
      } else if (jobIdx !== undefined) {
        setJobItems(prev => {
          const updated = [...prev];
          updated[jobIdx].files = deduplicateJobFiles([...updated[jobIdx].files, jobFile]);
          return updated;
        });
      }
    }
  };

  // Handle generic file to Base64 helper with compression
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, isDeliveryLevel: boolean, jobIdx?: number) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    await processFilesList(Array.from(files), isDeliveryLevel, jobIdx);
    e.target.value = '';
  };

  const removeFile = (idx: number, isDeliveryLevel: boolean, jobIdx?: number) => {
    if (isDeliveryLevel) {
      setDeliveryFiles(prev => prev.filter((_, i) => i !== idx));
    } else if (jobIdx !== undefined) {
      setJobItems(prev => {
        const updated = [...prev];
        updated[jobIdx].files = updated[jobIdx].files.filter((_, i) => i !== idx);
        return updated;
      });
    }
  };

  const addJobItem = () => {
    setJobItems(prev => [
      ...prev,
      { 
        componentType: '', 
        modelName: '', 
        serialNumber: '', 
        files: [],
        isManualEntry: false
      }
    ]);
  };

  const removeJobItem = (idx: number) => {
    if (jobItems.length === 1) return; // Must have at least one job
    setJobItems(prev => prev.filter((_, i) => i !== idx));
  };

  const updateJobItem = (idx: number, field: keyof TempJobItem, value: any) => {
    setJobItems(prev => {
      const updated = [...prev];
      if (field === 'componentType') {
        updated[idx].componentType = value;
        // When picking component in dropdown mode, reset model to unselected ("Model")
        if (!updated[idx].isManualEntry) {
          updated[idx].modelName = '';
        }
      } else {
        (updated[idx] as any)[field] = value;
      }
      return updated;
    });
  };

  // When Add Manually is clicked: immediately grey out component type and model on the card, and open popup
  const openManualModal = (idx: number) => {
    setJobItems(prev => {
      const updated = [...prev];
      updated[idx].isManualEntry = true;
      return updated;
    });

    setManualModalJobIdx(idx);
    setManualComponentInput(jobItems[idx].componentType || '');
    setManualModelInput(jobItems[idx].modelName || '');
  };

  const closeManualModal = () => {
    if (manualModalJobIdx !== null) {
      const idx = manualModalJobIdx;
      // If receiver cancels without setting values and item has no valid component/model, un-grey dropdowns
      if (!jobItems[idx].componentType?.trim() && !jobItems[idx].modelName?.trim()) {
        setJobItems(prev => {
          const updated = [...prev];
          updated[idx].isManualEntry = false;
          return updated;
        });
      }
    }
    setManualModalJobIdx(null);
    setManualComponentInput('');
    setManualModelInput('');
  };

  const handleApplyManualModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualModalJobIdx === null) return;
    const idx = manualModalJobIdx;

    if (!manualComponentInput.trim()) {
      alert("Please enter a Component Type.");
      return;
    }
    if (!manualModelInput.trim()) {
      alert("Please enter a Model.");
      return;
    }

    setJobItems(prev => {
      const updated = [...prev];
      updated[idx].isManualEntry = true;
      updated[idx].componentType = manualComponentInput.trim();
      updated[idx].modelName = manualModelInput.trim();
      return updated;
    });

    setManualModalJobIdx(null);
    setManualComponentInput('');
    setManualModelInput('');
  };

  const resetToDropdowns = (idx: number) => {
    setJobItems(prev => {
      const updated = [...prev];
      updated[idx].isManualEntry = false;
      const matchedComp = componentsList.find(c => c.id === updated[idx].componentType || c.name === updated[idx].componentType);
      if (!matchedComp) {
        updated[idx].componentType = '';
        updated[idx].modelName = '';
      } else if (!matchedComp.models.includes(updated[idx].modelName)) {
        updated[idx].modelName = '';
      }
      return updated;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrorMsg('');

    let effectiveCustomerId = selectedCustomerId;
    if (!effectiveCustomerId && customerSearchQuery.trim()) {
      const q = customerSearchQuery.trim().toLowerCase();
      const exactMatch = sortedCustomers.find(
        c => (c.name || '').toLowerCase() === q || formatCustomerLabel(c).toLowerCase() === q
      );
      if (exactMatch) {
        effectiveCustomerId = exactMatch.id;
        setSelectedCustomerId(exactMatch.id);
        setCustomerSearchQuery(formatCustomerLabel(exactMatch));
      }
    }

    if (!effectiveCustomerId) {
      setFormErrorMsg("Please select a valid customer from the dropdown list.");
      setIsCustomerDropdownOpen(true);
      customerInputRef.current?.focus();
      return;
    }
    if (!deliveryNoteNumber.trim()) {
      setFormErrorMsg("Please enter a Delivery Note number.");
      return;
    }

    for (let i = 0; i < jobItems.length; i++) {
      const item = jobItems[i];
      if (!item.componentType?.trim()) {
        setFormErrorMsg(`Please select or enter a Component Type for Component Job #${i + 1}.`);
        return;
      }
      if (!item.modelName?.trim()) {
        setFormErrorMsg(`Please select or enter a Model for Component Job #${i + 1}.`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const customer = customers.find(c => c.id === effectiveCustomerId);
      const customerName = customer ? customer.name : 'Unknown Customer';
      const customerCode = customer?.code || '';

      // Map job items to actual Jobs
      const jobsToSave: Job[] = jobItems.map((item, idx) => {
        const jobId = generateNextComponentId(existingJobs, idx);

        // Tag delivery level files (document upload) explicitly as 'paperwork' category
        const taggedDeliveryFiles = deliveryFiles.map(f => ({
          ...f,
          category: 'paperwork' as const
        }));

        // Tag job component files as 'component' category if not already set
        const taggedJobFiles = item.files.map(f => ({
          ...f,
          category: f.category || ('component' as const)
        }));

        const combinedFiles = deduplicateJobFiles([...taggedDeliveryFiles, ...taggedJobFiles]);

        return {
          id: jobId,
          deliveryNoteNumber,
          customerId: effectiveCustomerId,
          customerName,
          customerCode: customerCode || undefined,
          customerBranch: customerCode || undefined,
          componentType: item.componentType,
          modelName: item.modelName,
          serialNumber: item.serialNumber,
          status: 'Received',
          isManualComponent: Boolean(item.isManualEntry || !componentsList.some(c => (c.id === item.componentType || c.name === item.componentType) && c.models.includes(item.modelName))),
          customFields: customFieldValues,
          files: combinedFiles,
          dateReceived,
          capturedBy: currentUser?.displayName || currentUser?.email || 'Workshop Receiver',
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: dateReceived,
            workshopArea: ''
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      });

      await onSaveJobs(jobsToSave);

      // Reset Form on Success
      setSelectedCustomerId('');
      setCustomerSearchQuery('');
      setIsCustomerDropdownOpen(false);
      setIsFilteringCustomers(false);
      setDeliveryNoteNumber('');
      setDeliveryFiles([]);
      setCustomFieldValues({});
      setJobItems([{ 
        componentType: '', 
        modelName: '', 
        serialNumber: '', 
        files: [],
        isManualEntry: false
      }]);

      setSuccessMsg(`Successfully registered ${jobsToSave.length} jobs under Delivery Note ${deliveryNoteNumber}!`);
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      console.error(err);
      setFormErrorMsg("An error occurred while saving the jobs. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6" id="receiving-view-root">
      {/* Page Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm text-center">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-800 font-display flex items-center justify-center gap-2">
          <FileSpreadsheet className="w-6 h-6 text-blue-500" />
          Job Receiving Intake
        </h1>
        <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto">
          Fast intake: select customer and delivery note number, then add components and photos. Job card configurations can be set later.
        </p>
      </div>

      {successMsg && (
        <div className="bg-emerald-50 text-emerald-800 border border-emerald-200 p-4 rounded-xl flex items-center gap-3">
          <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
          <span className="font-medium text-sm">{successMsg}</span>
        </div>
      )}

      {formErrorMsg && (
        <div className="bg-red-50 text-red-800 border border-red-200 p-4 rounded-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
            <span className="font-medium text-sm">{formErrorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setFormErrorMsg('')}
            className="text-red-500 hover:text-red-700 p-1 rounded-lg hover:bg-red-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Section 1: Delivery Sheet Information */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">1. Delivery Sheet Details</h2>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Customer Searchable Alphabetical Dropdown */}
                <div ref={customerDropdownRef} className="relative">
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Customer *</label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={customerInputRef}
                      type="text"
                      value={customerSearchQuery}
                      onFocus={() => {
                        setIsCustomerDropdownOpen(true);
                        setIsFilteringCustomers(false);
                        setHighlightedCustomerIdx(0);
                      }}
                      onClick={() => {
                        setIsCustomerDropdownOpen(true);
                        setIsFilteringCustomers(false);
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCustomerSearchQuery(val);
                        setIsFilteringCustomers(true);
                        setIsCustomerDropdownOpen(true);
                        setHighlightedCustomerIdx(0);
                        setFormErrorMsg('');
                        if (selectedCustomerObj && val !== formatCustomerLabel(selectedCustomerObj)) {
                          setSelectedCustomerId('');
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setIsCustomerDropdownOpen(true);
                          setHighlightedCustomerIdx(prev =>
                            filteredCustomers.length > 0 ? (prev + 1) % filteredCustomers.length : 0
                          );
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setIsCustomerDropdownOpen(true);
                          setHighlightedCustomerIdx(prev =>
                            filteredCustomers.length > 0
                              ? (prev - 1 + filteredCustomers.length) % filteredCustomers.length
                              : 0
                          );
                        } else if (e.key === 'Enter') {
                          if (isCustomerDropdownOpen) {
                            e.preventDefault();
                            const target = filteredCustomers[highlightedCustomerIdx] || (filteredCustomers.length === 1 ? filteredCustomers[0] : null);
                            if (target) {
                              handleSelectCustomerOption(target);
                            }
                          }
                        } else if (e.key === 'Escape') {
                          setIsCustomerDropdownOpen(false);
                          setIsFilteringCustomers(false);
                          if (selectedCustomerObj) {
                            setCustomerSearchQuery(formatCustomerLabel(selectedCustomerObj));
                          }
                        }
                      }}
                      placeholder="Type to filter customers..."
                      autoComplete="off"
                      aria-expanded={isCustomerDropdownOpen}
                      aria-autocomplete="list"
                      role="combobox"
                      className={`w-full bg-white border rounded-xl pl-9 pr-14 py-2.5 text-sm focus:outline-hidden font-medium transition-colors ${
                        isCustomerDropdownOpen
                          ? 'border-blue-500 ring-2 ring-blue-500/15'
                          : 'border-slate-200 focus:border-blue-500'
                      }`}
                    />
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                      {(customerSearchQuery || selectedCustomerId) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId('');
                            setCustomerSearchQuery('');
                            setIsFilteringCustomers(false);
                            setIsCustomerDropdownOpen(true);
                            setHighlightedCustomerIdx(0);
                            customerInputRef.current?.focus();
                          }}
                          title="Clear customer"
                          className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const nextOpen = !isCustomerDropdownOpen;
                          setIsCustomerDropdownOpen(nextOpen);
                          setIsFilteringCustomers(false);
                          if (nextOpen) {
                            customerInputRef.current?.focus();
                          }
                        }}
                        title="Toggle customer list"
                        className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${isCustomerDropdownOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {isCustomerDropdownOpen && (
                    <div className="absolute z-30 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                        <span>
                          {isFilteringCustomers && customerSearchQuery.trim()
                            ? `Matching (${filteredCustomers.length} of ${sortedCustomers.length})`
                            : `All Customers A–Z (${sortedCustomers.length})`}
                        </span>
                      </div>
                      <ul className="max-h-60 overflow-y-auto divide-y divide-slate-50 py-1" role="listbox">
                        {filteredCustomers.length === 0 ? (
                          <li className="px-3.5 py-3 text-xs text-slate-400 text-center">
                            No customers match "{customerSearchQuery}"
                          </li>
                        ) : (
                          filteredCustomers.map((c, cIdx) => {
                            const isSelected = c.id === selectedCustomerId;
                            const isHighlighted = cIdx === highlightedCustomerIdx;
                            return (
                              <li
                                key={c.id}
                                role="option"
                                aria-selected={isSelected}
                                onMouseEnter={() => setHighlightedCustomerIdx(cIdx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectCustomerOption(c);
                                }}
                                className={`px-3.5 py-2 text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                                  isSelected
                                    ? 'bg-blue-50 text-blue-800 font-bold'
                                    : isHighlighted
                                      ? 'bg-slate-100 text-slate-900 font-semibold'
                                      : 'text-slate-700 hover:bg-slate-50 font-medium'
                                }`}
                              >
                                <span className="truncate">{c.name}</span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {c.code && (
                                    <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">
                                      {c.code}
                                    </span>
                                  )}
                                  {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                                </div>
                              </li>
                            );
                          })
                        )}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Delivery Note Number */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Delivery Note Number *</label>
                  <input
                    type="text"
                    required
                    value={deliveryNoteNumber}
                    onChange={(e) => setDeliveryNoteNumber(e.target.value)}
                    placeholder="e.g. DN-1004"
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden focus:border-blue-500 font-medium"
                  />
                </div>

                {/* Date Received */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">Date Received</label>
                  <input
                    type="date"
                    required
                    value={dateReceived}
                    onChange={(e) => setDateReceived(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden focus:border-blue-500"
                  />
                </div>

                {/* Dynamic Columns Custom Fields (excluding damage severity and transport sheet) */}
                {customColumns.filter(col => 
                  col.id !== 'damage_severity' && 
                  col.label !== 'Damage Severity Level' &&
                  col.id !== 'transport_sheet_no' &&
                  !col.label?.toLowerCase().includes('transport')
                ).map(col => (
                  <div key={col.id}>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">{col.label}</label>
                    <input
                      type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                      value={customFieldValues[col.id] || ''}
                      onChange={(e) => setCustomFieldValues(prev => ({ ...prev, [col.id]: e.target.value }))}
                      placeholder={`Enter ${col.label.toLowerCase()}`}
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden focus:border-blue-500"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Section 2: Component Jobs attached */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">2. Components on this delivery</h2>
                  <p className="text-xs text-slate-400 mt-0.5">Select component, model, part number, and attach photos</p>
                </div>
                <button
                  type="button"
                  onClick={addJobItem}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-200 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Another Component
                </button>
              </div>

              <div className="space-y-4">
                {jobItems.map((item, idx) => {
                  const selectedComp = componentsList.find(c => c.id === item.componentType || c.name === item.componentType);
                  const availableModels = selectedComp?.models || [];

                  return (
                    <div key={idx} className={`p-5 rounded-2xl border transition-all space-y-4 relative ${
                      item.isManualEntry ? 'bg-amber-50/40 border-amber-300' : 'bg-slate-50/50 border-slate-200'
                    }`}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-sm">
                            Component Job #{idx + 1}
                          </span>
                          {item.isManualEntry ? (
                            <span className="text-[11px] font-bold text-amber-800 bg-amber-100/90 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                              <Wrench className="w-3 h-3 text-amber-600" />
                              Manual Entry Mode (Unlisted Component & Model)
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-400">
                              Dropdown Selection
                            </span>
                          )}
                        </div>
                        {jobItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeJobItem(idx)}
                            className="text-red-500 hover:text-red-700 p-1 rounded-md hover:bg-red-50 transition-colors"
                            title="Remove Component Job"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Component Inputs: Dropdowns (greyed out when manual entry is active) */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* Component Type Dropdown */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-xs font-semibold text-slate-600">Component Type *</label>
                            {item.isManualEntry && (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-100/90 border border-amber-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                                <Wrench className="w-2.5 h-2.5 text-amber-600" />
                                Overwritten Manually
                              </span>
                            )}
                          </div>
                          <select
                            value={item.componentType}
                            onChange={(e) => updateJobItem(idx, 'componentType', e.target.value)}
                            disabled={item.isManualEntry}
                            className={`w-full rounded-xl px-4 py-2.5 text-sm font-medium transition-all ${
                              item.isManualEntry
                                ? 'bg-slate-100/95 text-slate-800 border-2 border-slate-300 cursor-not-allowed shadow-inner font-semibold'
                                : 'bg-white border border-slate-200 focus:outline-hidden focus:border-blue-500'
                            }`}
                          >
                            {item.isManualEntry ? (
                              <option value={item.componentType}>
                                {item.componentType || '(Manual Component - Click Edit to Set)'}
                              </option>
                            ) : (
                              <>
                                <option value="">Component</option>
                                {componentsList.map(comp => (
                                  <option key={comp.id} value={comp.id}>{comp.name}</option>
                                ))}
                              </>
                            )}
                          </select>
                        </div>

                        {/* Model Dropdown */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-xs font-semibold text-slate-600 mb-1.5">Model *</label>
                            {item.isManualEntry && (
                              <span className="text-[10px] font-bold text-amber-800 bg-amber-100/90 border border-amber-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                                <Wrench className="w-2.5 h-2.5 text-amber-600" />
                                Overwritten Manually
                              </span>
                            )}
                          </div>
                          <select
                            value={item.modelName}
                            onChange={(e) => updateJobItem(idx, 'modelName', e.target.value)}
                            disabled={item.isManualEntry || !item.componentType}
                            className={`w-full rounded-xl px-4 py-2.5 text-sm font-medium transition-all ${
                              item.isManualEntry
                                ? 'bg-slate-100/95 text-slate-800 border-2 border-slate-300 cursor-not-allowed shadow-inner font-semibold'
                                : 'bg-white border border-slate-200 focus:outline-hidden focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-400'
                            }`}
                          >
                            {item.isManualEntry ? (
                              <option value={item.modelName}>
                                {item.modelName || '(Manual Model - Click Edit to Set)'}
                              </option>
                            ) : (
                              <>
                                <option value="">Model</option>
                                {availableModels.map((m, mIdx) => (
                                  <option key={`${m}-${mIdx}`} value={m}>{m}</option>
                                ))}
                              </>
                            )}
                          </select>
                        </div>

                        {/* Part Number */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="block text-xs font-semibold text-slate-600">Part Number</label>
                            <span className="text-[10px] text-slate-400">Optional</span>
                          </div>
                          <input
                            type="text"
                            placeholder="e.g. PN-552A (Optional)"
                            value={item.serialNumber}
                            onChange={(e) => updateJobItem(idx, 'serialNumber', e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden focus:border-blue-500"
                          />
                        </div>
                      </div>

                      {/* Component Job Pictures & Photos */}
                      <div className="pt-2 border-t border-slate-100">
                        <label className="block text-xs font-semibold text-slate-600 mb-2">Component Photos & Pictures</label>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => {
                              setCameraTarget({ isDeliveryLevel: false, jobIdx: idx, categoryName: `Job #${idx + 1}` });
                              setIsCameraModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg px-3 py-1.5 cursor-pointer shadow-2xs transition-all"
                          >
                            <Camera className="w-3.5 h-3.5 text-emerald-600" />
                            Take Photo
                          </button>

                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg px-3 py-1.5 cursor-pointer select-none">
                            <Upload className="w-3.5 h-3.5 text-slate-500" />
                            Upload Photos
                            <input
                              type="file"
                              multiple
                              accept="image/*"
                              onChange={(e) => handleFileChange(e, false, idx)}
                              className="hidden"
                            />
                          </label>

                          {/* Button in component section next to Upload Photos to add manually if component type and model isn't listed */}
                          {!item.isManualEntry ? (
                            <button
                              type="button"
                              onClick={() => openManualModal(idx)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:text-blue-800 hover:bg-blue-100 transition-all cursor-pointer shadow-2xs"
                              title="Component or model not listed? Click to type manually and overwrite dropdowns"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Add Manually (Unlisted Component)</span>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openManualModal(idx)}
                                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-all cursor-pointer shadow-2xs"
                                title="Click to edit custom typed component and model"
                              >
                                <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                                <span>Edit Manual Entry</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => resetToDropdowns(idx)}
                                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition-all cursor-pointer"
                                title="Reset to standard dropdown selection"
                              >
                                <RotateCcw className="w-3 h-3 text-slate-500" />
                                <span>Reset to Dropdowns</span>
                              </button>
                            </div>
                          )}

                          {/* Render Job Files */}
                          {item.files.map((file, fileIdx) => (
                            <div key={fileIdx} className="flex items-center gap-1.5 bg-blue-50 border border-blue-100 rounded-lg pl-2 pr-1 py-1 text-xs text-blue-800">
                              <ImageIcon className="w-3 h-3 text-blue-500" />
                              <span className="max-w-[120px] truncate">{file.name}</span>
                              <button
                                type="button"
                                onClick={() => removeFile(fileIdx, false, idx)}
                                className="text-blue-500 hover:text-blue-700 hover:bg-blue-100 p-0.5 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Section 3: Paperwork & Submit */}
          <div className="space-y-6">
            {/* Paperwork Upload Card */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="text-sm font-bold text-slate-500 uppercase tracking-wider">3. Document Upload</h2>
              </div>
              
              <div className="border-2 border-dashed border-slate-200 rounded-2xl p-5 text-center hover:bg-slate-50/80 transition-colors">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto mb-2">
                  <FileText className="w-5 h-5" />
                </div>
                <p className="text-xs font-bold text-slate-800">Upload or Photograph Delivery Note</p>
                <p className="text-[11px] text-slate-400 mt-1 max-w-xs mx-auto">
                  Attach delivery notes, packing slips, or customer paperwork for this consignment.
                </p>
                
                <div className="flex items-center justify-center gap-2.5 mt-4 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setCameraTarget({ isDeliveryLevel: true, categoryName: 'Delivery Paperwork' });
                      setIsCameraModalOpen(true);
                    }}
                    className="inline-flex text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl px-4 py-2 cursor-pointer transition-all items-center gap-2 shadow-sm hover:shadow"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Take Photo</span>
                  </button>

                  <input
                    type="file"
                    multiple
                    id="delivery-file-upload"
                    accept="image/*,application/pdf"
                    onChange={(e) => handleFileChange(e, true)}
                    className="hidden"
                  />
                  <label
                    htmlFor="delivery-file-upload"
                    className="inline-flex text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl px-4 py-2 cursor-pointer transition-all items-center gap-2 shadow-2xs"
                  >
                    <Upload className="w-4 h-4 text-slate-500" />
                    Browse Files
                  </label>
                </div>
              </div>

              {/* List Paperwork Files with thumbnail preview */}
              {deliveryFiles.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Attached Paperwork ({deliveryFiles.length})</p>
                  <div className="space-y-1.5">
                    {deliveryFiles.map((file, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl p-2 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          {file.type.startsWith('image/') && file.dataUrl ? (
                            <img 
                              src={file.dataUrl} 
                              alt={file.name} 
                              className="w-9 h-9 object-cover rounded-lg border border-slate-200 flex-shrink-0 bg-white" 
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-200/80 flex items-center justify-center flex-shrink-0 text-slate-500">
                              <FileText className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="truncate block font-semibold text-slate-800">{file.name}</span>
                            <span className="text-[10px] text-slate-400">
                              {(file.size / 1024).toFixed(0)} KB {file.type.startsWith('image/') && '• Paperwork photo'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => removeFile(idx, true)}
                            className="text-red-500 hover:text-red-700 hover:bg-red-50 p-1.5 rounded-lg cursor-pointer"
                            title="Remove file"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Submit Action Card */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider">4. Complete Capture</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Clicking register will save each item above as an active job linked to delivery sheet <strong>{deliveryNoteNumber || '--'}</strong>.
              </p>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 rounded-xl shadow-sm hover:shadow-md transition-all text-sm disabled:opacity-55 cursor-pointer select-none"
              >
                {isSubmitting ? 'Registering Delivery...' : `Register ${jobItems.length} Job${jobItems.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Recently Received Lines Queue */}
      {(() => {
        const receivedJobs = existingJobs
          .filter(j => j.status === 'Received')
          .sort((a, b) => (b.createdAt || b.dateReceived || '').localeCompare(a.createdAt || a.dateReceived || ''));

        return (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-800">Received Component Lines</h2>
                  <p className="text-[11px] text-slate-400">
                    Active deliveries captured at receiving awaiting Stage 2 technical inspection.
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                {receivedJobs.length} {receivedJobs.length === 1 ? 'Line' : 'Lines'} in Receiving
              </span>
            </div>

            {receivedJobs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No received component lines currently awaiting inspection. Register a delivery above to create new lines.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider font-bold border-b border-slate-200">
                      <th className="py-3 px-4 pl-6">Job ID</th>
                      <th className="py-3 px-4">Delivery Note #</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Component &amp; Model</th>
                      <th className="py-3 px-4">Part / Serial #</th>
                      <th className="py-3 px-4">Date Received</th>
                      <th className="py-3 px-4 pr-6 text-right">Files / Entry</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {receivedJobs.map(job => (
                      <tr
                        key={job.id}
                        onClick={() => onUpdateJob && setSelectedJobIdForEdit(job.id)}
                        className={`transition-colors ${onUpdateJob ? 'hover:bg-blue-50/50 cursor-pointer group' : 'hover:bg-slate-50/80'}`}
                        title={onUpdateJob ? 'Click to edit received component details or photos' : undefined}
                      >
                        <td className="py-3 px-4 pl-6 font-mono font-bold text-slate-900 group-hover:text-blue-700">{job.id}</td>
                        <td className="py-3 px-4 font-mono text-slate-700">{job.deliveryNoteNumber}</td>
                        <td className="py-3 px-4 font-semibold text-slate-800">{job.customerName}</td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-800">{job.componentType}</span>
                            <span className="text-slate-400">•</span>
                            <span className="bg-slate-100 border border-slate-200 text-slate-600 px-1.5 py-0.5 rounded text-[11px]">
                              {job.modelName}
                            </span>
                            {job.isManualComponent && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                <Wrench className="w-2.5 h-2.5 text-amber-600" />
                                Manual
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500">{job.serialNumber || 'N/A'}</td>
                        <td className="py-3 px-4 font-mono text-slate-500">{job.dateReceived}</td>
                        <td className="py-3 px-4 pr-6 text-right">
                          <div className="inline-flex items-center gap-2 justify-end">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                              <ImageIcon className="w-3 h-3 text-slate-400" />
                              {(job.files || []).length}
                            </span>
                            {onUpdateJob && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedJobIdForEdit(job.id);
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* Edit Received Component Details Modal */}
      {selectedJobIdForEdit && onUpdateJob && (() => {
        const jobToEdit = existingJobs.find(j => j.id === selectedJobIdForEdit) || null;
        if (!jobToEdit) return null;
        return (
          <ReceivedJobDetailModal
            isOpen={Boolean(jobToEdit)}
            job={jobToEdit}
            onClose={() => setSelectedJobIdForEdit(null)}
            onSaveJob={onUpdateJob}
            customers={customers}
            componentsList={componentsList}
            customColumns={customColumns}
            currentUser={currentUser}
          />
        );
      })()}

      {/* Camera Capture Modal */}
      <CameraCaptureModal
        isOpen={isCameraModalOpen}
        onClose={() => setIsCameraModalOpen(false)}
        title={cameraTarget?.isDeliveryLevel ? "Photograph Paperwork" : "Take Photo"}
        categoryName={cameraTarget?.categoryName}
        onPhotosCaptured={(files) => {
          if (cameraTarget) {
            processFilesList(files, cameraTarget.isDeliveryLevel, cameraTarget.jobIdx);
          }
        }}
      />

      {/* Manual Component & Model Entry Popup Modal */}
      {manualModalJobIdx !== null && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in duration-150">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center flex-shrink-0 shadow-2xs">
                  <Edit3 className="w-4 h-4 text-amber-700" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">Manual Component & Model Intake</h3>
                  <p className="text-[11px] text-slate-500">
                    Overwriting dropdowns for Component #{manualModalJobIdx + 1}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeManualModal}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer transition-colors"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleApplyManualModal} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Component Type *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={manualComponentInput}
                  onChange={(e) => setManualComponentInput(e.target.value)}
                  placeholder="e.g. Hydraulic Cylinder, Planetary Gearbox..."
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden font-medium text-slate-800 placeholder:text-slate-400"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Custom unlisted component name to overwrite the dropdown.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Model *
                </label>
                <input
                  type="text"
                  required
                  value={manualModelInput}
                  onChange={(e) => setManualModelInput(e.target.value)}
                  placeholder="e.g. Model 450, Series B, Custom Spec..."
                  className="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-xl px-4 py-2.5 text-sm focus:outline-hidden font-medium text-slate-800 placeholder:text-slate-400"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Model specification or code to overwrite the dropdown.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeManualModal}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                >
                  Apply & Overwrite Dropdowns
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
