import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  query, 
  where,
  serverTimestamp,
  onSnapshot,
  writeBatch
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { Customer, Machine, ComponentMatrix, Job, CustomColumn, UserProfile, UserPermissions, JobCardFormatConfig, DEFAULT_JOB_CARD_FORMAT, ToolStockItem, ConsumableItem, ConsumableAllocationLog, ToolLog, WorksheetEntry, AppNotification, ChatMessage } from './types';
import { sanitizeJobForFirestoreAsync, compressDataUrl } from './utils/imageCompressor';
import { generateNextComponentId, generateNextJobCardNumber } from './utils/idUtils';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error Details: ', JSON.stringify(errInfo));
  return errInfo;
}

/**
 * Recursively cleans an object for Firestore by removing all `undefined` values,
 * preventing Firestore "Unsupported field value: undefined" runtime errors.
 */
export function cleanForFirestore<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj
      .filter((item) => item !== undefined)
      .map((item) => (typeof item === 'object' && item !== null ? cleanForFirestore(item) : item)) as unknown as T;
  }
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = typeof value === 'object' && value !== null ? cleanForFirestore(value) : value;
    }
  }
  return result as T;
}

// ==========================================
// 1. CONFIG / CUSTOM COLUMNS SERVICE
// ==========================================
const CONFIG_DOC_ID = 'job_custom_fields';
const JOB_CARD_FORMAT_DOC_ID = 'job_card_format';

export async function getCustomColumns(): Promise<CustomColumn[]> {
  try {
    const configDoc = await getDoc(doc(db, 'config', CONFIG_DOC_ID));
    if (configDoc.exists()) {
      const cols = (configDoc.data().customColumns as CustomColumn[]) || [];
      return cols.filter(c => 
        c.id !== 'damage_severity' && 
        c.label !== 'Damage Severity Level' &&
        c.id !== 'transport_sheet_no' &&
        !c.label?.toLowerCase().includes('transport')
      );
    }
    // Seed default custom columns if empty (no transport sheet number)
    const defaultCols: CustomColumn[] = [];
    await setDoc(doc(db, 'config', CONFIG_DOC_ID), { customColumns: defaultCols });
    return defaultCols;
  } catch (error) {
    console.error("Error fetching custom columns:", error);
    return [];
  }
}

export async function saveCustomColumns(columns: CustomColumn[]): Promise<void> {
  await setDoc(doc(db, 'config', CONFIG_DOC_ID), cleanForFirestore({ customColumns: columns }));
}

const FORMAT_STORAGE_KEY = 'job_card_format_config_v1';

export async function getJobCardFormatConfig(): Promise<JobCardFormatConfig> {
  try {
    const formatDoc = await getDoc(doc(db, 'config', JOB_CARD_FORMAT_DOC_ID));
    if (formatDoc.exists()) {
      const data = formatDoc.data() as JobCardFormatConfig;
      // Merge with default format in case new fields/sections were added
      const merged: JobCardFormatConfig = {
        ...DEFAULT_JOB_CARD_FORMAT,
        ...data,
        labels: {
          ...DEFAULT_JOB_CARD_FORMAT.labels,
          ...(data.labels || {})
        },
        sections: data.sections && data.sections.length > 0 ? data.sections : DEFAULT_JOB_CARD_FORMAT.sections
      };
      try {
        localStorage.setItem(FORMAT_STORAGE_KEY, JSON.stringify(merged));
      } catch (e) {
        // ignore localStorage write errors
      }
      return merged;
    }

    // Check local cache if Firestore doc doesn't exist
    const cached = localStorage.getItem(FORMAT_STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as JobCardFormatConfig;
      const merged: JobCardFormatConfig = {
        ...DEFAULT_JOB_CARD_FORMAT,
        ...parsed,
        labels: {
          ...DEFAULT_JOB_CARD_FORMAT.labels,
          ...(parsed.labels || {})
        },
        sections: parsed.sections && parsed.sections.length > 0 ? parsed.sections : DEFAULT_JOB_CARD_FORMAT.sections
      };
      await setDoc(doc(db, 'config', JOB_CARD_FORMAT_DOC_ID), cleanForFirestore(merged));
      return merged;
    }

    // Seed default format if empty
    await setDoc(doc(db, 'config', JOB_CARD_FORMAT_DOC_ID), cleanForFirestore(DEFAULT_JOB_CARD_FORMAT));
    return DEFAULT_JOB_CARD_FORMAT;
  } catch (error) {
    console.error("Error fetching Job Card format config:", error);
    try {
      const cached = localStorage.getItem(FORMAT_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as JobCardFormatConfig;
        return {
          ...DEFAULT_JOB_CARD_FORMAT,
          ...parsed,
          labels: {
            ...DEFAULT_JOB_CARD_FORMAT.labels,
            ...(parsed.labels || {})
          },
          sections: parsed.sections && parsed.sections.length > 0 ? parsed.sections : DEFAULT_JOB_CARD_FORMAT.sections
        };
      }
    } catch (e) {
      // ignore
    }
    return DEFAULT_JOB_CARD_FORMAT;
  }
}

export async function saveJobCardFormatConfig(config: JobCardFormatConfig): Promise<void> {
  let configToSave = { ...config };
  if (configToSave.logoUrl && configToSave.logoUrl.startsWith('data:image')) {
    try {
      configToSave.logoUrl = await compressDataUrl(configToSave.logoUrl, 400, 0.8);
    } catch (e) {
      console.error("Error compressing format logoUrl:", e);
    }
  }

  try {
    localStorage.setItem(FORMAT_STORAGE_KEY, JSON.stringify(configToSave));
  } catch (e) {
    console.error("Error writing format config to localStorage:", e);
  }
  try {
    await setDoc(doc(db, 'config', JOB_CARD_FORMAT_DOC_ID), cleanForFirestore({
      ...configToSave,
      updatedAt: new Date().toISOString()
    }));
  } catch (error) {
    console.error("Error saving Job Card format config to Firestore:", error);
    handleFirestoreError(error, OperationType.WRITE, `config/${JOB_CARD_FORMAT_DOC_ID}`);
  }
}


// ==========================================
// 2. CUSTOMER SERVICE
// ==========================================
export async function getCustomers(): Promise<Customer[]> {
  try {
    const snapshot = await getDocs(collection(db, 'customers'));
    const list: Customer[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Customer);
    });
    return list;
  } catch (error) {
    console.error("Error fetching customers:", error);
    return [];
  }
}

export async function saveCustomer(customer: Customer): Promise<void> {
  await setDoc(doc(db, 'customers', customer.id), cleanForFirestore({
    ...customer,
    updatedAt: new Date().toISOString()
  }));
}

export async function deleteCustomer(id: string): Promise<void> {
  await deleteDoc(doc(db, 'customers', id));
}

async function deleteAllDocsInCollection(collectionName: string): Promise<number> {
  const snapshot = await getDocs(collection(db, collectionName));
  if (snapshot.empty) return 0;
  const docs = snapshot.docs;
  const batchSize = 400;
  for (let i = 0; i < docs.length; i += batchSize) {
    const chunk = docs.slice(i, i + batchSize);
    const batch = writeBatch(db);
    chunk.forEach(docSnap => batch.delete(docSnap.ref));
    await batch.commit();
  }
  return docs.length;
}

export async function deleteAllCustomers(): Promise<void> {
  try {
    await deleteAllDocsInCollection('customers');
  } catch (error) {
    console.error("Error deleting all customers:", error);
    handleFirestoreError(error, OperationType.DELETE, 'customers');
  }
}

// ==========================================
// 2B. MACHINES SERVICE
// ==========================================
export async function getMachines(): Promise<Machine[]> {
  try {
    const snapshot = await getDocs(collection(db, 'machines'));
    const list: Machine[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Machine);
    });
    return list;
  } catch (error) {
    console.error("Error fetching machines:", error);
    return [];
  }
}

export async function saveMachine(machine: Machine): Promise<void> {
  await setDoc(doc(db, 'machines', machine.id), cleanForFirestore({
    ...machine,
    updatedAt: new Date().toISOString()
  }));
}

export async function deleteMachine(id: string): Promise<void> {
  await deleteDoc(doc(db, 'machines', id));
}

export async function deleteAllMachines(): Promise<void> {
  try {
    const snapshot = await getDocs(collection(db, 'machines'));
    const promises: Promise<void>[] = [];
    snapshot.forEach(d => {
      promises.push(deleteDoc(doc(db, 'machines', d.id)));
    });
    await Promise.all(promises);
  } catch (error) {
    console.error("Error deleting all machines:", error);
  }
}

// ==========================================
// 3. COMPONENT PRICING MATRIX SERVICE
// ==========================================
export async function getComponentMatrices(): Promise<ComponentMatrix[]> {
  try {
    const snapshot = await getDocs(collection(db, 'components'));
    const list: ComponentMatrix[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ComponentMatrix);
    });
    return list;
  } catch (error) {
    console.error("Error fetching components:", error);
    return [];
  }
}

export async function saveComponentMatrix(matrix: ComponentMatrix): Promise<void> {
  await setDoc(doc(db, 'components', matrix.id), cleanForFirestore({
    ...matrix,
    updatedAt: new Date().toISOString()
  }));
}

export async function deleteComponentMatrix(id: string): Promise<void> {
  await deleteDoc(doc(db, 'components', id));
}

// ==========================================
// 4. USER PERMISSIONS AND PROFILE SERVICE
// ==========================================

export interface MetalogikUserConfig {
  name: string;
  email: string;
  roleTitle: string;
  roleBadge: string;
  color: string;
  perms: UserPermissions;
}

export const METALOGIK_DEFAULT_USERS: MetalogikUserConfig[] = [
  {
    name: 'Paulo',
    email: 'paulo@metalogik.co.za',
    roleTitle: 'Full Admin Access',
    roleBadge: 'Admin',
    color: 'bg-slate-800 hover:bg-slate-900 text-white',
    perms: {
      canReceive: true,
      canInspect: true,
      canQuote: true,
      canCreateJobCard: true,
      canStores: true,
      canWorksheet: true,
      canReporting: true,
      canClose: true,
      isAdmin: true
    }
  },
  {
    name: 'Renier',
    email: 'renier@metalogik.co.za',
    roleTitle: 'Full Admin Access',
    roleBadge: 'Admin',
    color: 'bg-slate-800 hover:bg-slate-900 text-white',
    perms: {
      canReceive: true,
      canInspect: true,
      canQuote: true,
      canCreateJobCard: true,
      canStores: true,
      canWorksheet: true,
      canReporting: true,
      canClose: true,
      isAdmin: true
    }
  },
  {
    name: 'Francisca',
    email: 'reception@metalogik.co.za',
    roleTitle: 'Job Admin',
    roleBadge: 'Job Admin',
    color: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    perms: {
      canReceive: true,
      canInspect: false,
      canQuote: false,
      canCreateJobCard: true,
      canStores: false,
      canWorksheet: false,
      canReporting: false,
      canClose: true,
      isAdmin: false
    }
  },
  {
    name: 'Natasha',
    email: 'office@metalogi.co.za',
    roleTitle: 'Worksheets',
    roleBadge: 'Worksheets',
    color: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    perms: {
      canReceive: false,
      canInspect: false,
      canQuote: false,
      canCreateJobCard: false,
      canStores: false,
      canWorksheet: true,
      canReporting: false,
      canClose: false,
      isAdmin: false
    }
  },
  {
    name: 'Diane',
    email: 'metalogik@metalogik.co.za',
    roleTitle: 'Admin Access',
    roleBadge: 'Admin',
    color: 'bg-blue-800 hover:bg-blue-900 text-white',
    perms: {
      canReceive: true,
      canInspect: true,
      canQuote: true,
      canCreateJobCard: true,
      canStores: true,
      canWorksheet: true,
      canReporting: true,
      canClose: true,
      isAdmin: true
    }
  },
  {
    name: 'Cyril',
    email: 'stores@metalogik.co.za',
    roleTitle: 'Stores',
    roleBadge: 'Stores',
    color: 'bg-cyan-600 hover:bg-cyan-700 text-white',
    perms: {
      canReceive: false,
      canInspect: false,
      canQuote: false,
      canCreateJobCard: false,
      canStores: true,
      canWorksheet: false,
      canReporting: false,
      canClose: false,
      isAdmin: false
    }
  },
  {
    name: 'Jaco',
    email: 'jaco@metalogik.co.za',
    roleTitle: 'Prequote',
    roleBadge: 'Prequote',
    color: 'bg-purple-600 hover:bg-purple-700 text-white',
    perms: {
      canReceive: false,
      canInspect: false,
      canQuote: true,
      canCreateJobCard: false,
      canStores: false,
      canWorksheet: false,
      canReporting: false,
      canClose: false,
      isAdmin: false
    }
  },
  {
    name: 'Christopher',
    email: 'inspection@metalogik.co.za',
    roleTitle: 'Inspection',
    roleBadge: 'Inspection',
    color: 'bg-amber-600 hover:bg-amber-700 text-white',
    perms: {
      canReceive: true,
      canInspect: true,
      canQuote: false,
      canCreateJobCard: false,
      canStores: false,
      canWorksheet: false,
      canReporting: false,
      canClose: false,
      isAdmin: false
    }
  },
  {
    name: 'Nick',
    email: 'nick@metalogik.co.za',
    roleTitle: 'Inspection',
    roleBadge: 'Inspection',
    color: 'bg-amber-600 hover:bg-amber-700 text-white',
    perms: {
      canReceive: true,
      canInspect: true,
      canQuote: false,
      canCreateJobCard: false,
      canStores: false,
      canWorksheet: false,
      canReporting: false,
      canClose: false,
      isAdmin: false
    }
  }
];

export function getMetalogikDefaultPermissions(email: string): UserPermissions | null {
  const normalized = (email || '').toLowerCase().trim();
  const matched = METALOGIK_DEFAULT_USERS.find(u => u.email.toLowerCase() === normalized);
  return matched ? matched.perms : null;
}

function isPlaceholderUserUid(uid: string): boolean {
  const trimmed = (uid || '').trim();
  return /^metalogik-[a-z0-9]+$/i.test(trimmed);
}

function scoreUserProfilePriority(u: UserProfile): number {
  let score = 0;
  if (u.uid && !isPlaceholderUserUid(u.uid)) score += 100;
  if (u.password) score += 20;
  if (u.permissions?.isAdmin) score += 5;
  if (u.updatedAt) score += 2;
  return score;
}

export function normalizeAndDedupeUsers(rawUsers: UserProfile[]): UserProfile[] {
  const byUid = new Map<string, UserProfile>();
  for (const u of rawUsers) {
    if (!u || !u.uid) continue;
    byUid.set(u.uid, u);
  }

  const byEmail = new Map<string, UserProfile>();
  const withoutEmail: UserProfile[] = [];

  for (const u of byUid.values()) {
    const emailKey = (u.email || '').toLowerCase().trim();
    if (!emailKey) {
      withoutEmail.push(u);
      continue;
    }
    const existing = byEmail.get(emailKey);
    if (!existing) {
      byEmail.set(emailKey, u);
    } else {
      const existingScore = scoreUserProfilePriority(existing);
      const candidateScore = scoreUserProfilePriority(u);
      if (candidateScore > existingScore) {
        byEmail.set(emailKey, u);
      } else if (candidateScore === existingScore) {
        const existingTime = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
        const candidateTime = Date.parse(u.updatedAt || u.createdAt || '') || 0;
        if (candidateTime > existingTime) {
          byEmail.set(emailKey, u);
        }
      }
    }
  }

  return [...byEmail.values(), ...withoutEmail];
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const userDoc = await getDoc(doc(db, 'users', uid));
    if (userDoc.exists()) {
      return { ...(userDoc.data() as UserProfile), uid: userDoc.id };
    }
    return null;
  } catch (error) {
    console.error("Error fetching user profile:", error);
    return null;
  }
}

export async function getUserProfileByEmail(email: string): Promise<UserProfile | null> {
  try {
    const emailLower = (email || '').toLowerCase().trim();
    if (!emailLower) return null;
    const snapshot = await getDocs(collection(db, 'users'));
    const matches: UserProfile[] = [];
    for (const d of snapshot.docs) {
      const u = d.data() as UserProfile;
      if ((u.email || '').toLowerCase().trim() === emailLower) {
        matches.push({ ...u, uid: d.id });
      }
    }
    if (matches.length === 0) return null;
    matches.sort((a, b) => scoreUserProfilePriority(b) - scoreUserProfilePriority(a));
    return matches[0];
  } catch (error) {
    console.error("Error fetching user profile by email:", error);
    return null;
  }
}

export async function getAllUsers(): Promise<UserProfile[]> {
  try {
    const snapshot = await getDocs(collection(db, 'users'));
    const list: UserProfile[] = [];
    snapshot.forEach(d => {
      list.push({ ...(d.data() as UserProfile), uid: d.id });
    });
    return normalizeAndDedupeUsers(list);
  } catch (error) {
    console.error("Error fetching all users:", error);
    return [];
  }
}

export async function saveUserProfile(profile: UserProfile): Promise<void> {
  await setDoc(doc(db, 'users', profile.uid), cleanForFirestore(profile), { merge: true });
}

export async function deleteUserProfile(uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    console.error(`Error deleting user profile ${uid}:`, error);
    throw error;
  }
}

export async function updateUserPermissions(uid: string, permissions: UserPermissions): Promise<void> {
  await updateDoc(doc(db, 'users', uid), cleanForFirestore({ permissions }));
}

let metalogikUsersSeedInFlight: Promise<void> | null = null;

/**
 * Seeds default Metalogik user accounts ONLY if they do NOT exist yet.
 * NEVER deletes users created by administrators.
 * NEVER overwrites custom names, passwords, or permissions configured by administrators.
 */
export async function seedMetalogikUsersIfMissing(): Promise<void> {
  if (metalogikUsersSeedInFlight) {
    return metalogikUsersSeedInFlight;
  }

  metalogikUsersSeedInFlight = (async () => {
    try {
      const snapshot = await getDocs(collection(db, 'users'));
      const existingByEmail = new Map<string, UserProfile>();
      const existingDocIds = new Set<string>();
      snapshot.forEach(d => {
        existingDocIds.add(d.id);
        const u = { ...(d.data() as UserProfile), uid: d.id };
        if (u.email) {
          existingByEmail.set(u.email.toLowerCase().trim(), u);
        }
      });

      for (const metalogikUser of METALOGIK_DEFAULT_USERS) {
        const key = metalogikUser.email.toLowerCase().trim();
        const existing = existingByEmail.get(key);
        const placeholderUid = `metalogik-${metalogikUser.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        
        // If user already exists in Firestore, do NOT overwrite their custom permissions or edits
        if (!existing && !existingDocIds.has(placeholderUid)) {
          const newProfile: UserProfile = {
            uid: placeholderUid,
            email: metalogikUser.email,
            displayName: metalogikUser.name,
            roleTitle: metalogikUser.roleTitle,
            permissions: metalogikUser.perms,
            createdAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'users', placeholderUid), cleanForFirestore(newProfile));
        }
      }
    } catch (error) {
      console.error("Error seeding missing Metalogik users:", error);
    } finally {
      metalogikUsersSeedInFlight = null;
    }
  })();

  return metalogikUsersSeedInFlight;
}

/**
 * Reset default Metalogik users only if explicitly requested.
 * Does NOT delete custom users created by administrators.
 */
export async function resetAndSeedMetalogikUsers(): Promise<void> {
  try {
    const snapshot = await getDocs(collection(db, 'users'));
    const existingByEmail = new Map<string, UserProfile>();
    snapshot.forEach(d => {
      const u = { ...(d.data() as UserProfile), uid: d.id };
      if (u.email) {
        const emailKey = u.email.toLowerCase().trim();
        const prev = existingByEmail.get(emailKey);
        if (!prev || scoreUserProfilePriority(u) > scoreUserProfilePriority(prev)) {
          existingByEmail.set(emailKey, u);
        }
      }
    });

    for (const metalogikUser of METALOGIK_DEFAULT_USERS) {
      const key = metalogikUser.email.toLowerCase().trim();
      const existing = existingByEmail.get(key);
      
      if (existing) {
        await setDoc(doc(db, 'users', existing.uid), cleanForFirestore({
          ...existing,
          uid: existing.uid,
          displayName: metalogikUser.name,
          permissions: metalogikUser.perms
        }), { merge: true });
      } else {
        const placeholderUid = `metalogik-${metalogikUser.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const newProfile: UserProfile = {
          uid: placeholderUid,
          email: metalogikUser.email,
          displayName: metalogikUser.name,
          roleTitle: metalogikUser.roleTitle,
          permissions: metalogikUser.perms,
          createdAt: new Date().toISOString()
        };
        await setDoc(doc(db, 'users', placeholderUid), cleanForFirestore(newProfile));
      }
    }
  } catch (error) {
    console.error("Error resetting Metalogik users:", error);
  }
}

// ==========================================
// 5. JOBS SERVICE
// ==========================================
export async function getJobs(): Promise<Job[]> {
  try {
    const snapshot = await getDocs(collection(db, 'jobs'));
    const list: Job[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Job);
    });
    return list;
  } catch (error) {
    console.error("Error fetching jobs:", error);
    return [];
  }
}

export async function saveJob(job: Job): Promise<void> {
  const sanitizedJob = await sanitizeJobForFirestoreAsync(job);
  try {
    await setDoc(doc(db, 'jobs', sanitizedJob.id), cleanForFirestore({
      ...sanitizedJob,
      updatedAt: new Date().toISOString()
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `jobs/${sanitizedJob.id}`);
    throw error;
  }
}

export async function deleteJob(id: string): Promise<void> {
  await deleteDoc(doc(db, 'jobs', id));
  await deleteNotificationsForJob(id);
}

export async function deleteAllJobs(): Promise<void> {
  try {
    const snapshot = await getDocs(collection(db, 'jobs'));
    if (!snapshot.empty) {
      const docs = snapshot.docs;
      const batchSize = 400;
      for (let i = 0; i < docs.length; i += batchSize) {
        const chunk = docs.slice(i, i + batchSize);
        const batch = writeBatch(db);
        chunk.forEach(docSnap => batch.delete(docSnap.ref));
        await batch.commit();
      }
      console.log(`Deleted ${docs.length} job entries from database.`);
    }
    // Also purge all job-related alerts to keep notification area completely in sync with captured jobs
    await syncNotificationsWithJobs([]);
  } catch (error) {
    console.error("Error deleting all jobs:", error);
    handleFirestoreError(error, OperationType.DELETE, 'jobs');
  }
}

const PURGE_CUSTOMERS_JOBS_DOC_ID = 'purge_customers_jobs_v1';
let seedDatabaseInFlight: Promise<void> | null = null;

/**
 * Clears all customer records and operational job/worksheet/log entries.
 */
export async function deleteAllCustomersAndJobEntries(): Promise<void> {
  const collectionsToClear = [
    'customers',
    'jobs',
    'worksheet_entries',
    'notifications',
    'consumable_allocations',
    'tool_logs',
    'chat_messages'
  ];
  for (const colName of collectionsToClear) {
    try {
      await deleteAllDocsInCollection(colName);
    } catch (err) {
      console.error(`Error clearing collection ${colName}:`, err);
    }
  }
}

async function purgeCustomersAndJobsOnce(): Promise<void> {
  const markerRef = doc(db, 'config', PURGE_CUSTOMERS_JOBS_DOC_ID);
  const markerSnap = await getDoc(markerRef);
  if (markerSnap.exists()) {
    return;
  }

  await deleteAllCustomersAndJobEntries();
  await setDoc(markerRef, {
    purgedAt: new Date().toISOString(),
    clearedCollections: [
      'customers',
      'jobs',
      'worksheet_entries',
      'notifications',
      'consumable_allocations',
      'tool_logs',
      'chat_messages'
    ]
  });
}

// ==========================================
// 6. DATABASE AUTO-SEEDING FOR FIRST RUN
// ==========================================
export async function seedDatabaseIfEmpty(): Promise<void> {
  if (seedDatabaseInFlight) {
    return seedDatabaseInFlight;
  }

  seedDatabaseInFlight = (async () => {
    try {
      // 0. One-time purge of existing customer entries and operational job/worksheet/log entries
      await purgeCustomersAndJobsOnce();

      // 1B. Check if machines collection is empty
      const machinesSnap = await getDocs(collection(db, 'machines'));
    if (machinesSnap.empty) {
      console.log("Seeding default machines...");
      const defaultMachines: Machine[] = [
        {
          id: 'mach-haas-01',
          machineName: '5-Axis CNC Milling Center',
          serialNumber: 'M1',
          machineType: 'CNC Milling Center',
          model: 'VF-4SS',
          make: 'Haas Automation',
          customerName: 'Caterpillar Mining Division',
          location: 'Bay 2 - Heavy Machining Shop',
          category: 'CNC Milling',
          status: 'Operational',
          specs: {
            'Spindle Speed': '12,000 RPM',
            'Travel X/Y/Z': '1270 x 508 x 635 mm',
            'Tool Capacity': '30+1 Inline',
            'Power Rating': '22.4 kW'
          },
          notes: 'Regular 500hr spindle calibration completed. High priority component shop machine.',
          timesheetBooks: [
            {
              id: 'book-m1-301',
              bookNumber: '301-360',
              startPage: 301,
              endPage: 360,
              dateAppointed: new Date().toISOString().split('T')[0],
              status: 'Active',
              notes: 'Primary Haas CNC machining logbook',
              loggedAt: new Date().toISOString()
            }
          ],
          createdAt: new Date().toISOString()
        },
        {
          id: 'mach-cat-02',
          machineName: 'CAT 777D Heavy Haul Spindle Rig',
          serialNumber: 'M2',
          machineType: 'Lathe / Boring Rig',
          model: '777D Series',
          make: 'Caterpillar',
          customerName: 'Anglo American Plat Reef',
          location: 'Bay 4 - Heavy Turning Shop',
          category: 'Spindle Assembly',
          status: 'Operational',
          specs: {
            'Payload Capacity': '100 Ton',
            'Wheel Hub Spec': 'Dual Tapered Roller',
            'Operating Voltage': '24V DC'
          },
          notes: 'Dedicated heavy lathe and hub machining station.',
          timesheetBooks: [
            {
              id: 'book-m2-361',
              bookNumber: '361-420',
              startPage: 361,
              endPage: 420,
              dateAppointed: new Date().toISOString().split('T')[0],
              status: 'Active',
              notes: 'Secondary heavy turning logbook',
              loggedAt: new Date().toISOString()
            }
          ],
          createdAt: new Date().toISOString()
        }
      ];
      for (const m of defaultMachines) {
        await setDoc(doc(db, 'machines', m.id), m);
      }
    }

    // 2. Check if components matrix collection is empty
    const componentsSnap = await getDocs(collection(db, 'components'));
    if (componentsSnap.empty) {
      console.log("Seeding default components matrices (Spindle & Wheel Hub)...");
      const spindleMatrix: ComponentMatrix = {
        id: 'Spindle',
        name: 'Spindle',
        models: ['777 Rear', '630 Front', '930 Standard'],
        steps: [
          {
            stepName: 'Sandblasting',
            prices: { '777 Rear': 150, '630 Front': 120, '930 Standard': 180 }
          },
          {
            stepName: 'Crack Detection',
            prices: { '777 Rear': 250, '630 Front': 200, '930 Standard': 300 }
          },
          {
            stepName: 'Hard Chrome Plating',
            prices: { '777 Rear': 1200, '630 Front': 950, '930 Standard': 1500 }
          },
          {
            stepName: 'Precision Grinding',
            prices: { '777 Rear': 450, '630 Front': 400, '930 Standard': 500 }
          },
          {
            stepName: 'Final Micro Inspection',
            prices: { '777 Rear': 100, '630 Front': 100, '930 Standard': 120 }
          }
        ],
        updatedAt: new Date().toISOString()
      };

      const wheelHubMatrix: ComponentMatrix = {
        id: 'Wheel Hub',
        name: 'Wheel Hub',
        models: ['H100 Heavy', 'H50 Medium', 'H20 Light'],
        steps: [
          {
            stepName: 'Degreasing & Prep',
            prices: { 'H100 Heavy': 80, 'H50 Medium': 60, 'H20 Light': 40 }
          },
          {
            stepName: 'CNC Machining',
            prices: { 'H100 Heavy': 600, 'H50 Medium': 450, 'H20 Light': 300 }
          },
          {
            stepName: 'Bearing Seat Inspection',
            prices: { 'H100 Heavy': 150, 'H50 Medium': 120, 'H20 Light': 80 }
          },
          {
            stepName: 'Final Spray Painting',
            prices: { 'H100 Heavy': 150, 'H50 Medium': 120, 'H20 Light': 90 }
          }
        ],
        updatedAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'components', spindleMatrix.id), spindleMatrix);
      await setDoc(doc(db, 'components', wheelHubMatrix.id), wheelHubMatrix);
    }

    // 3. Check if config collection is empty
    const configSnap = await getDoc(doc(db, 'config', CONFIG_DOC_ID));
    if (!configSnap.exists()) {
      await setDoc(doc(db, 'config', CONFIG_DOC_ID), { customColumns: [] });
    }

    // Sync notifications with current jobs
    const currentJobs = await getJobs();
    await syncNotificationsWithJobs(currentJobs);
    
    // Seed Stores Data if empty
    await seedStoresDataIfEmpty();

    // 5. Seed default Metalogik team users if not already present
    await seedMetalogikUsersIfMissing();
    } catch (error) {
      console.error("Error seeding database:", error);
    } finally {
      seedDatabaseInFlight = null;
    }
  })();

  return seedDatabaseInFlight;
}

const TEST_LINES_SEED_DOC_ID = 'test_lines_seed_v1';
let testLinesSeedInFlight: Promise<{ jobsAdded: number; worksheetsAdded: number }> | null = null;

/**
 * Seeds representative sample test lines across:
 * 1. Receiving & Inspection (Received)
 * 2. Pre-Quote (Inspected — standard multi-item, manual component, and blocked group)
 * 3. Job Card Creation (PreQuoted)
 * 4. Job Enquiries (JobCardCreated waiting go-ahead, go-ahead approved, and Closed)
 * 5. Worksheet & Reporting (WorksheetEntry logs linked to machines & go-ahead Job Cards)
 */
export async function seedTestLinesAllSections(force: boolean = false): Promise<{ jobsAdded: number; worksheetsAdded: number }> {
  if (testLinesSeedInFlight && !force) {
    return testLinesSeedInFlight;
  }

  const run = async (): Promise<{ jobsAdded: number; worksheetsAdded: number }> => {
    try {
      if (!force) {
        const markerSnap = await getDoc(doc(db, 'config', TEST_LINES_SEED_DOC_ID));
        if (markerSnap.exists()) {
          return { jobsAdded: 0, worksheetsAdded: 0 };
        }
      }

      const today = new Date().toISOString().split('T')[0];
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString().split('T')[0];
      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString().split('T')[0];
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString().split('T')[0];
      const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString().split('T')[0];

      // Ensure machines have timesheetBooks for Worksheet page-number resolution
      const machinesList = await getMachines();
      for (const m of machinesList) {
        if (!m.timesheetBooks || m.timesheetBooks.length === 0) {
          const isM1 = m.serialNumber === 'M1' || m.id === 'mach-haas-01';
          const defaultBook = {
            id: `book-${m.id}-default`,
            bookNumber: isM1 ? '301-360' : '361-420',
            startPage: isM1 ? 301 : 361,
            endPage: isM1 ? 360 : 420,
            dateAppointed: today,
            status: 'Active',
            notes: 'Default workshop timesheet logbook',
            loggedAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'machines', m.id), cleanForFirestore({
            ...m,
            timesheetBooks: [defaultBook],
            updatedAt: new Date().toISOString()
          }));
        }
      }

      const existingJobs = await getJobs();
      const runningJobs: Job[] = [...existingJobs];

      // Helper to compute next unique PQxxxxx ID without colliding
      const getNextPqId = () => {
        let maxNum = 0;
        for (const j of runningJobs) {
          const pq = j.preQuoteDetails?.preQuoteId;
          if (pq) {
            const match = pq.match(/^PQ(\d+)$/i);
            if (match) {
              const num = parseInt(match[1], 10);
              if (!isNaN(num) && num > maxNum) maxNum = num;
            }
          }
        }
        return `PQ${String(maxNum + 1).padStart(5, '0')}`;
      };

      const addNewJob = async (builder: (jobId: string, nextJcNum: string, nextPqId: string) => Job): Promise<Job> => {
        const nextId = generateNextComponentId(runningJobs);
        const nextJc = generateNextJobCardNumber(runningJobs);
        const nextPq = getNextPqId();
        const newJob = builder(nextId, nextJc, nextPq);
        await saveJob(newJob);
        runningJobs.push(newJob);
        return newJob;
      };

      let jobsAdded = 0;
      const hasReceived = !force && runningJobs.some(j => j.status === 'Received');
      const hasInspected = !force && runningJobs.some(j => j.status === 'Inspected');
      const hasPreQuoted = !force && runningJobs.some(j => j.status === 'PreQuoted');
      const hasWaitingGoAhead = !force && runningJobs.some(j => j.status === 'JobCardCreated' && !(j.jobCardDetails?.orderNumber || j.customerOrderNo));
      const hasGoAheadActive = !force && runningJobs.some(j => j.status === 'JobCardCreated' && Boolean(j.jobCardDetails?.orderNumber || j.customerOrderNo));
      const hasClosed = !force && runningJobs.some(j => j.status === 'Closed');

      const suffix = force && existingJobs.length > 0 ? `-T${String(existingJobs.length + 1).padStart(2, '0')}` : '';

      // 1. RECEIVING & INSPECTION (status: 'Received')
      if (!hasReceived) {
        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-101${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          componentType: 'Spindle',
          modelName: '777 Rear',
          serialNumber: 'CAT-777R-4410',
          status: 'Received',
          isManualComponent: false,
          files: [],
          dateReceived: today,
          capturedBy: 'Receiving Desk',
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: today,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 50 * 60 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-101${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          componentType: 'Wheel Hub',
          modelName: 'H100 Heavy',
          serialNumber: 'CAT-H100-4411',
          status: 'Received',
          isManualComponent: false,
          files: [],
          dateReceived: today,
          capturedBy: 'Receiving Desk',
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: today,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-102${suffix}`,
          customerId: 'cust-an',
          customerName: 'Anglo American Plat Reef',
          customerCode: 'AAP',
          componentType: 'Hydraulic Lift Cylinder',
          modelName: 'Heavy Bore 250',
          serialNumber: 'AA-HLC-8820',
          status: 'Received',
          isManualComponent: true,
          files: [],
          dateReceived: today,
          capturedBy: 'Receiving Desk',
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: today,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;
      }

      // 2. QUOTING (status: 'Inspected')
      if (!hasInspected) {
        // Multi-component ready delivery note (Barloworld Equipment)
        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-103${suffix}`,
          customerId: 'cust-bw',
          customerName: 'Barloworld Equipment',
          customerCode: 'BWE',
          componentType: 'Spindle',
          modelName: '630 Front',
          serialNumber: 'BW-630F-3101',
          status: 'Inspected',
          isManualComponent: false,
          files: [],
          dateReceived: yesterday,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: today,
            findings: 'Bearing journal shows 0.18mm scoring on outer race seat; minor thread burring on locknut collar.',
            customerInstructions: 'Reclaim bearing journal to OEM size and verify concentricity.',
            inspectorNotes: 'Recommend hard chrome plating and precision cylindrical grinding.'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: yesterday,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-103${suffix}`,
          customerId: 'cust-bw',
          customerName: 'Barloworld Equipment',
          customerCode: 'BWE',
          componentType: 'Wheel Hub',
          modelName: 'H50 Medium',
          serialNumber: 'BW-H50-3102',
          status: 'Inspected',
          isManualComponent: false,
          files: [],
          dateReceived: yesterday,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: today,
            findings: 'Inner bearing cup housing ovalized by 0.09mm; seal land lightly pitted.',
            customerInstructions: 'Bore & sleeve inner cup seat and pressure test.',
            inspectorNotes: 'Requires CNC machining and bearing seat inspection.'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: yesterday,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 23 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        // Manual / unlisted component ready to quote (no linked pricing matrix)
        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-104${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          componentType: 'Planetary Gearbox',
          modelName: 'Series G-450',
          serialNumber: 'CAT-PG-9012',
          status: 'Inspected',
          isManualComponent: true,
          files: [],
          dateReceived: yesterday,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: today,
            findings: 'Sun gear shaft spline wear detected; carrier pin bores out of tolerance.',
            customerInstructions: 'Strip, NDT inspect carrier housing, supply new pins & re-bush bores.',
            inspectorNotes: 'Manual component — steps and pricing to be entered manually by estimator.'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: yesterday,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 22 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        // Mixed consignment (1 Inspected + 1 Received) to exercise Blocked tab in Quoting + extra line in Inspection
        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-105${suffix}`,
          customerId: 'cust-an',
          customerName: 'Anglo American Plat Reef',
          customerCode: 'AAP',
          componentType: 'Spindle',
          modelName: '930 Standard',
          serialNumber: 'AA-930S-2041',
          status: 'Inspected',
          isManualComponent: false,
          files: [],
          dateReceived: yesterday,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: today,
            findings: 'Awaiting companion hub on same delivery note to finish inspection.',
            customerInstructions: 'Full crack test and chrome build-up.',
            inspectorNotes: 'Paired with Wheel Hub on DN-2026-105.'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: yesterday,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 21 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id) => ({
          id,
          deliveryNoteNumber: `DN-2026-105${suffix}`,
          customerId: 'cust-an',
          customerName: 'Anglo American Plat Reef',
          customerCode: 'AAP',
          componentType: 'Wheel Hub',
          modelName: 'H20 Light',
          serialNumber: 'AA-H20-2042',
          status: 'Received',
          isManualComponent: false,
          files: [],
          dateReceived: yesterday,
          capturedBy: 'Receiving Desk',
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: yesterday,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;
      }

      // 3. JOB CARDS QUEUE (status: 'PreQuoted' — waiting Job Card creation)
      if (!hasPreQuoted) {
        await addNewJob((id, _jc, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-106${suffix}`,
          customerId: 'cust-bw',
          customerName: 'Barloworld Equipment',
          customerCode: 'BWE',
          componentType: 'Spindle',
          modelName: '930 Standard',
          serialNumber: 'BW-930S-5501',
          status: 'PreQuoted',
          isManualComponent: false,
          files: [],
          dateReceived: twoDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: yesterday,
            findings: 'Main bearing land scored 0.25mm; flange face runout 0.06mm.',
            customerInstructions: 'Grind flange true, chrome plate & finish grind bearing land.',
            inspectorNotes: 'Urgent mine haul truck turnaround.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Sandblasting`, price: 180, quantity: 1 },
              { stepName: `${id} - Crack Detection`, price: 300, quantity: 1 },
              { stepName: `${id} - Hard Chrome Plating`, price: 1500, quantity: 1 },
              { stepName: `${id} - Precision Grinding`, price: 500, quantity: 1 },
              { stepName: `${id} - Final Micro Inspection`, price: 120, quantity: 1 }
            ],
            totalCost: 2600,
            quotedAt: today,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: twoDaysAgo,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 40 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id, _jc, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-107${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          componentType: 'Wheel Hub',
          modelName: 'H100 Heavy',
          serialNumber: 'CAT-H100-5502',
          status: 'PreQuoted',
          isManualComponent: false,
          files: [],
          dateReceived: twoDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: yesterday,
            findings: '2 damaged wheel stud threads; outer race housing worn.',
            customerInstructions: 'Re-tap studs, sleeve outer race, balance & paint.',
            inspectorNotes: 'Standard H100 hub rebuild scope.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Degreasing & Prep`, price: 80, quantity: 1 },
              { stepName: `${id} - CNC Machining`, price: 600, quantity: 1 },
              { stepName: `${id} - Bearing Seat Inspection`, price: 150, quantity: 1 },
              { stepName: `${id} - Final Spray Painting`, price: 150, quantity: 1 }
            ],
            totalCost: 980,
            quotedAt: today,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            orderNumber: '',
            yourRef: '',
            customerJobNumber: '',
            dueDate: twoDaysAgo,
            workshopArea: ''
          },
          createdAt: new Date(Date.now() - 38 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;
      }

      // 4A. JOB ENQUIRIES — WAITING GO-AHEAD (status: 'JobCardCreated', no orderNumber)
      if (!hasWaitingGoAhead) {
        await addNewJob((id, jcNum, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-108${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          componentType: 'Spindle',
          modelName: '777 Rear',
          serialNumber: 'CAT-777R-6101',
          status: 'JobCardCreated',
          isManualComponent: false,
          files: [],
          dateReceived: threeDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: twoDaysAgo,
            findings: 'Bearing journal wear 0.15mm; dust seal groove corroded.',
            customerInstructions: 'Reclaim bearing journal and polish seal diameter.',
            inspectorNotes: 'Awaiting customer purchase order before machining starts.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Sandblasting`, price: 150, quantity: 1 },
              { stepName: `${id} - Crack Detection`, price: 250, quantity: 1 },
              { stepName: `${id} - Hard Chrome Plating`, price: 1200, quantity: 1 },
              { stepName: `${id} - Precision Grinding`, price: 450, quantity: 1 },
              { stepName: `${id} - Final Micro Inspection`, price: 100, quantity: 1 }
            ],
            totalCost: 2150,
            quotedAt: twoDaysAgo,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            jobCardNumber: jcNum,
            assignedTechnician: '2604 EDWARD',
            scheduledDate: today,
            requiredParts: 'Oil seal kit, locknut tab washer',
            instructions: 'Hold on machining bench pending PO number from Caterpillar buyer.',
            jobCardCreatedAt: yesterday,
            jobCardCreatedBy: 'Production Planner',
            orderNumber: '',
            yourRef: 'RFQ-CAT-772',
            customerJobNumber: '',
            dueDate: today,
            workshopArea: 'Bay 2'
          },
          createdAt: new Date(Date.now() - 72 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;

        await addNewJob((id, jcNum, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-109${suffix}`,
          customerId: 'cust-an',
          customerName: 'Anglo American Plat Reef',
          customerCode: 'AAP',
          componentType: 'Wheel Hub',
          modelName: 'H50 Medium',
          serialNumber: 'AA-H50-6102',
          status: 'JobCardCreated',
          isManualComponent: false,
          files: [],
          dateReceived: threeDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: twoDaysAgo,
            findings: 'Outer bearing race spun in housing; flange mounting holes elongated.',
            customerInstructions: 'Machine oversized bore, shrink fit steel sleeve and finish bore.',
            inspectorNotes: 'Quote sent to Anglo procurement.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Degreasing & Prep`, price: 60, quantity: 1 },
              { stepName: `${id} - CNC Machining`, price: 450, quantity: 1 },
              { stepName: `${id} - Bearing Seat Inspection`, price: 120, quantity: 1 },
              { stepName: `${id} - Final Spray Painting`, price: 120, quantity: 1 }
            ],
            totalCost: 750,
            quotedAt: twoDaysAgo,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            jobCardNumber: jcNum,
            assignedTechnician: '1042 PIETER',
            scheduledDate: today,
            requiredParts: 'EN19 sleeve blank',
            instructions: 'Awaiting official Go-Ahead order number.',
            jobCardCreatedAt: yesterday,
            jobCardCreatedBy: 'Production Planner',
            orderNumber: '',
            yourRef: 'ENQ-AAP-119',
            customerJobNumber: '',
            dueDate: today,
            workshopArea: 'Bay 4'
          },
          createdAt: new Date(Date.now() - 70 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;
      }

      // 4B. JOB ENQUIRIES — GO-AHEAD APPROVED (Active in Workshop & feeds Worksheet dropdown!)
      const goAheadCreatedJobs: Job[] = [];
      if (!hasGoAheadActive) {
        const jcGo1 = await addNewJob((id, jcNum, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-110${suffix}`,
          customerId: 'cust-bw',
          customerName: 'Barloworld Equipment',
          customerCode: 'BWE',
          customerOrderNo: 'PO-88412',
          purchaseOrderNumber: 'PO-88412',
          customerJobNo: 'CJ-9012',
          componentType: 'Spindle',
          modelName: '777 Rear',
          serialNumber: 'BW-777R-7001',
          status: 'JobCardCreated',
          isManualComponent: false,
          files: [],
          dateReceived: threeDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: twoDaysAgo,
            findings: 'Both taper roller bearing seats undersized by 0.14mm; minor end-cap thread damage.',
            customerInstructions: 'Reclaim to OEM specification, chase threads, supply test certificate.',
            inspectorNotes: 'Approved by customer — urgent turnaround.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Sandblasting`, price: 150, quantity: 1 },
              { stepName: `${id} - Crack Detection`, price: 250, quantity: 1 },
              { stepName: `${id} - Hard Chrome Plating`, price: 1200, quantity: 1 },
              { stepName: `${id} - Precision Grinding`, price: 450, quantity: 1 },
              { stepName: `${id} - Final Micro Inspection`, price: 100, quantity: 1 }
            ],
            totalCost: 2150,
            quotedAt: twoDaysAgo,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            jobCardNumber: jcNum,
            assignedTechnician: '2604 EDWARD',
            scheduledDate: yesterday,
            requiredParts: 'Chromic acid bath, O-ring seal set',
            instructions: 'Priority machining — keep tolerance within +0.015 / -0.000 mm.',
            jobCardCreatedAt: yesterday,
            jobCardCreatedBy: 'Production Planner',
            orderNumber: 'PO-88412',
            yourRef: 'REF-BW-441',
            customerJobNumber: 'CJ-9012',
            dueDate: today,
            workshopArea: 'Bay 1'
          },
          createdAt: new Date(Date.now() - 80 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        goAheadCreatedJobs.push(jcGo1);
        jobsAdded++;

        const jcGo2 = await addNewJob((id, jcNum, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-111${suffix}`,
          customerId: 'cust-cat',
          customerName: 'Caterpillar Mining Division',
          customerCode: 'CAT',
          customerOrderNo: 'PO-88495',
          purchaseOrderNumber: 'PO-88495',
          customerJobNo: 'CJ-9044',
          componentType: 'Wheel Hub',
          modelName: 'H100 Heavy',
          serialNumber: 'CAT-H100-7002',
          status: 'JobCardCreated',
          isManualComponent: false,
          files: [],
          dateReceived: threeDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: twoDaysAgo,
            findings: 'Bearing bore worn +0.12mm; hub face requires skimming.',
            customerInstructions: 'Skim mounting face, CNC bore & fit sleeve, pressure check.',
            inspectorNotes: 'PO received — active on Bay 2 lathe.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Degreasing & Prep`, price: 80, quantity: 1 },
              { stepName: `${id} - CNC Machining`, price: 600, quantity: 1 },
              { stepName: `${id} - Bearing Seat Inspection`, price: 150, quantity: 1 },
              { stepName: `${id} - Final Spray Painting`, price: 150, quantity: 1 }
            ],
            totalCost: 980,
            quotedAt: twoDaysAgo,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            jobCardNumber: jcNum,
            assignedTechnician: '1042 PIETER',
            scheduledDate: yesterday,
            requiredParts: 'Bearing cup sleeve, CAT yellow enamel',
            instructions: 'Check dial gauge runout < 0.02mm after sleeve finish boring.',
            jobCardCreatedAt: yesterday,
            jobCardCreatedBy: 'Production Planner',
            orderNumber: 'PO-88495',
            yourRef: 'REF-CAT-918',
            customerJobNumber: 'CJ-9044',
            dueDate: today,
            workshopArea: 'Bay 2'
          },
          createdAt: new Date(Date.now() - 78 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        goAheadCreatedJobs.push(jcGo2);
        jobsAdded++;
      }

      // 4C. JOB ENQUIRIES — CLOSED & ARCHIVED (status: 'Closed')
      if (!hasClosed) {
        await addNewJob((id, jcNum, pqId) => ({
          id,
          deliveryNoteNumber: `DN-2026-112${suffix}`,
          customerId: 'cust-an',
          customerName: 'Anglo American Plat Reef',
          customerCode: 'AAP',
          customerOrderNo: 'PO-87901',
          purchaseOrderNumber: 'PO-87901',
          customerJobNo: 'CJ-8871',
          componentType: 'Spindle',
          modelName: '630 Front',
          serialNumber: 'AA-630F-5009',
          status: 'Closed',
          isManualComponent: false,
          files: [],
          dateReceived: fiveDaysAgo,
          capturedBy: 'Receiving Desk',
          inspectionDetails: {
            inspectorName: 'Technical Inspector',
            inspectedAt: threeDaysAgo,
            findings: 'Front seal journal scored; slight keyway burring.',
            customerInstructions: 'Reclaim journal, dress keyway, NDT clear.',
            inspectorNotes: 'Completed and released.'
          },
          preQuoteDetails: {
            preQuoteId: pqId,
            steps: [
              { stepName: `${id} - Sandblasting`, price: 120, quantity: 1 },
              { stepName: `${id} - Crack Detection`, price: 200, quantity: 1 },
              { stepName: `${id} - Hard Chrome Plating`, price: 950, quantity: 1 },
              { stepName: `${id} - Precision Grinding`, price: 400, quantity: 1 },
              { stepName: `${id} - Final Micro Inspection`, price: 100, quantity: 1 }
            ],
            totalCost: 1770,
            quotedAt: threeDaysAgo,
            quotedBy: 'Estimating Desk'
          },
          jobCardDetails: {
            jobCardNumber: jcNum,
            assignedTechnician: '2604 EDWARD',
            scheduledDate: twoDaysAgo,
            requiredParts: 'Front seal kit',
            instructions: 'Final micrometer sheet signed off.',
            jobCardCreatedAt: twoDaysAgo,
            jobCardCreatedBy: 'Production Planner',
            orderNumber: 'PO-87901',
            yourRef: 'REF-AAP-302',
            customerJobNumber: 'CJ-8871',
            dueDate: yesterday,
            workshopArea: 'Bay 1'
          },
          closingDetails: {
            closedAt: yesterday,
            closedBy: 'Quality Controller',
            closingNotes: 'All dimensions verified within OEM tolerance. Dispatched with QC pack.',
            qualityReleaseSign: 'QC-RELEASE-2026',
            closeReason: 'completed'
          },
          createdAt: new Date(Date.now() - 120 * 3600 * 1000).toISOString(),
          updatedAt: new Date().toISOString()
        }));
        jobsAdded++;
      }

      // 5. WORKSHEET ENTRIES (Daily Machine Timesheet Logs)
      const existingWorksheets = await getWorksheetEntries();
      let worksheetsAdded = 0;

      if (existingWorksheets.length === 0 || force) {
        const refreshedMachines = await getMachines();
        const m1 = refreshedMachines.find(m => m.serialNumber === 'M1' || m.id === 'mach-haas-01') || refreshedMachines[0];
        const m2 = refreshedMachines.find(m => m.serialNumber === 'M2' || m.id === 'mach-cat-02') || refreshedMachines[1] || m1;

        const targetGoAheadJobs = goAheadCreatedJobs.length >= 2
          ? goAheadCreatedJobs
          : runningJobs.filter(j => j.status === 'JobCardCreated' && Boolean(j.jobCardDetails?.orderNumber || j.customerOrderNo));

        const primaryJob = targetGoAheadJobs[0] || runningJobs.find(j => j.jobCardDetails?.jobCardNumber);
        const secondaryJob = targetGoAheadJobs[1] || primaryJob;

        const jobNo1 = primaryJob?.jobCardDetails?.jobCardNumber || primaryJob?.id || 'J00003';
        const jobNo2 = secondaryJob?.jobCardDetails?.jobCardNumber || secondaryJob?.id || 'J00004';
        const idOffset = force ? `-${Date.now()}` : '';

        const seedWorksheets: WorksheetEntry[] = [
          {
            id: `ws-seed-01${idOffset}`,
            pageNumber: 301,
            bookNumber: m1?.timesheetBooks?.[0]?.bookNumber || '301-360',
            machineId: m1?.id || 'mach-haas-01',
            machineSerialNumber: m1?.serialNumber || 'M1',
            machineName: m1?.machineName || '5-Axis CNC Milling Center',
            clockNumber: '2604',
            operatorName: 'EDWARD',
            jobDate: yesterday,
            jobNumber: jobNo1,
            startTime: '07:30',
            endTime: '09:30',
            durationMinutes: 120,
            durationHours: 2.0,
            operation: 'Sandblasting',
            notes: 'Removed old corrosion and prepped spindle shaft surfaces.',
            capturedBy: 'Workshop Admin',
            createdAt: new Date(Date.now() - 26 * 3600 * 1000).toISOString()
          },
          {
            id: `ws-seed-02${idOffset}`,
            pageNumber: 302,
            bookNumber: m1?.timesheetBooks?.[0]?.bookNumber || '301-360',
            machineId: m1?.id || 'mach-haas-01',
            machineSerialNumber: m1?.serialNumber || 'M1',
            machineName: m1?.machineName || '5-Axis CNC Milling Center',
            clockNumber: '2604',
            operatorName: 'EDWARD',
            jobDate: yesterday,
            jobNumber: jobNo1,
            startTime: '09:45',
            endTime: '11:45',
            durationMinutes: 120,
            durationHours: 2.0,
            operation: 'Crack Detection',
            notes: 'MPI dye penetrant check passed with zero hairline fractures.',
            capturedBy: 'Workshop Admin',
            createdAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString()
          },
          {
            id: `ws-seed-03${idOffset}`,
            pageNumber: 303,
            bookNumber: m1?.timesheetBooks?.[0]?.bookNumber || '301-360',
            machineId: m1?.id || 'mach-haas-01',
            machineSerialNumber: m1?.serialNumber || 'M1',
            machineName: m1?.machineName || '5-Axis CNC Milling Center',
            clockNumber: '1042',
            operatorName: 'PIETER',
            jobDate: today,
            jobNumber: jobNo1,
            startTime: '07:30',
            endTime: '11:00',
            durationMinutes: 210,
            durationHours: 3.5,
            operation: 'Precision Grinding',
            notes: 'Finish ground bearing journals to +0.010mm OEM clearance.',
            capturedBy: 'Workshop Admin',
            createdAt: new Date(Date.now() - 4 * 3600 * 1000).toISOString()
          },
          {
            id: `ws-seed-04${idOffset}`,
            pageNumber: 361,
            bookNumber: m2?.timesheetBooks?.[0]?.bookNumber || '361-420',
            machineId: m2?.id || 'mach-cat-02',
            machineSerialNumber: m2?.serialNumber || 'M2',
            machineName: m2?.machineName || 'CAT 777D Heavy Haul Spindle Rig',
            clockNumber: '1042',
            operatorName: 'PIETER',
            jobDate: yesterday,
            jobNumber: jobNo2,
            startTime: '12:30',
            endTime: '14:00',
            durationMinutes: 90,
            durationHours: 1.5,
            operation: 'Degreasing & Prep',
            notes: 'Hot solvent wash and stripped old hub bearing races.',
            capturedBy: 'Workshop Admin',
            createdAt: new Date(Date.now() - 20 * 3600 * 1000).toISOString()
          },
          {
            id: `ws-seed-05${idOffset}`,
            pageNumber: 362,
            bookNumber: m2?.timesheetBooks?.[0]?.bookNumber || '361-420',
            machineId: m2?.id || 'mach-cat-02',
            machineSerialNumber: m2?.serialNumber || 'M2',
            machineName: m2?.machineName || 'CAT 777D Heavy Haul Spindle Rig',
            clockNumber: '2604',
            operatorName: 'EDWARD',
            jobDate: today,
            jobNumber: jobNo2,
            startTime: '08:00',
            endTime: '13:30',
            durationMinutes: 330,
            durationHours: 5.5,
            operation: 'CNC Machining',
            notes: 'Bored oversized bearing seat and machined shrink-fit steel sleeve.',
            capturedBy: 'Workshop Admin',
            createdAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString()
          }
        ];

        for (const ws of seedWorksheets) {
          await saveWorksheetEntry(ws);
          worksheetsAdded++;
        }
      }

      await setDoc(doc(db, 'config', TEST_LINES_SEED_DOC_ID), {
        seededAt: new Date().toISOString(),
        jobsAdded,
        worksheetsAdded
      });

      return { jobsAdded, worksheetsAdded };
    } catch (err) {
      console.error("Error seeding test lines across sections:", err);
      return { jobsAdded: 0, worksheetsAdded: 0 };
    } finally {
      testLinesSeedInFlight = null;
    }
  };

  testLinesSeedInFlight = run();
  return testLinesSeedInFlight;
}

// ==========================================
// 8. STORES DASHBOARD SERVICE
// ==========================================

export async function getToolStockItems(): Promise<ToolStockItem[]> {
  try {
    const snapshot = await getDocs(collection(db, 'tool_stock'));
    const list: ToolStockItem[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ToolStockItem);
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'tool_stock');
    return [];
  }
}

export async function saveToolStockItem(tool: ToolStockItem): Promise<void> {
  try {
    await setDoc(doc(db, 'tool_stock', tool.id), cleanForFirestore({
      ...tool,
      updatedAt: new Date().toISOString()
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tool_stock/${tool.id}`);
  }
}

export async function deleteToolStockItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tool_stock', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tool_stock/${id}`);
  }
}

export async function getConsumableItems(): Promise<ConsumableItem[]> {
  try {
    const snapshot = await getDocs(collection(db, 'consumables'));
    const list: ConsumableItem[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ConsumableItem);
    });
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'consumables');
    return [];
  }
}

export async function saveConsumableItem(item: ConsumableItem): Promise<void> {
  try {
    await setDoc(doc(db, 'consumables', item.id), cleanForFirestore({
      ...item,
      updatedAt: new Date().toISOString()
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `consumables/${item.id}`);
  }
}

export async function deleteConsumableItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'consumables', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `consumables/${id}`);
  }
}

export async function getConsumableAllocationLogs(): Promise<ConsumableAllocationLog[]> {
  try {
    const snapshot = await getDocs(collection(db, 'consumable_allocations'));
    const list: ConsumableAllocationLog[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ConsumableAllocationLog);
    });
    // Sort newest first
    return list.sort((a, b) => new Date(b.allocatedAt).getTime() - new Date(a.allocatedAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'consumable_allocations');
    return [];
  }
}

export async function saveConsumableAllocationLog(log: ConsumableAllocationLog): Promise<void> {
  await setDoc(doc(db, 'consumable_allocations', log.id), cleanForFirestore({
    ...log
  }));
}

export async function deleteConsumableAllocationLog(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'consumable_allocations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `consumable_allocations/${id}`);
  }
}

export async function getToolLogs(): Promise<ToolLog[]> {
  try {
    const snapshot = await getDocs(collection(db, 'tool_logs'));
    const list: ToolLog[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ToolLog);
    });
    return list.sort((a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'tool_logs');
    return [];
  }
}

export async function saveToolLog(log: ToolLog): Promise<void> {
  await setDoc(doc(db, 'tool_logs', log.id), cleanForFirestore({
    ...log
  }));
}

export async function deleteToolLog(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tool_logs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tool_logs/${id}`);
  }
}

export async function seedStoresDataIfEmpty(): Promise<void> {
  try {
    const toolsSnap = await getDocs(collection(db, 'tool_stock'));
    if (toolsSnap.empty) {
      const defaultTools: ToolStockItem[] = [
        {
          id: 'tool-001',
          description: 'Pneumatic Impact Wrench 1/2"',
          typeSize: 'Heavy Duty 1/2 Sq Dr',
          quantity: 1,
          addedDate: '2026-01-10',
          employeeNumber: 'Stores',
          signOutDate: '',
          dateReturn: '2026-07-28',
          status: 'In Stock',
          createdAt: new Date().toISOString()
        },
        {
          id: 'tool-002',
          description: 'Digital Micrometer 0-25mm',
          typeSize: '0.001mm High Precision',
          quantity: 1,
          addedDate: '2026-01-15',
          employeeNumber: 'CLK-104',
          signOutDate: '2026-07-30',
          dateReturn: '',
          status: 'Signed Out',
          createdAt: new Date().toISOString()
        },
        {
          id: 'tool-003',
          description: 'Fluke True RMS Digital Multimeter',
          typeSize: 'CAT III 1000V',
          quantity: 1,
          addedDate: '2026-02-01',
          employeeNumber: 'Stores',
          signOutDate: '',
          dateReturn: '2026-07-25',
          status: 'In Stock',
          createdAt: new Date().toISOString()
        },
        {
          id: 'tool-004',
          description: 'Angle Grinder 125mm Heavy Duty',
          typeSize: '1000W 220V Corded',
          quantity: 2,
          addedDate: '2026-02-12',
          employeeNumber: 'CLK-208',
          signOutDate: '2026-07-29',
          dateReturn: '',
          status: 'Signed Out',
          createdAt: new Date().toISOString()
        },
        {
          id: 'tool-005',
          description: 'Hydraulic Tri-Jaw Gear Puller Set',
          typeSize: '10 Ton Capacity',
          quantity: 1,
          addedDate: '2026-03-05',
          employeeNumber: 'Stores',
          signOutDate: '',
          dateReturn: '2026-07-20',
          status: 'In Stock',
          createdAt: new Date().toISOString()
        }
      ];

      for (const tool of defaultTools) {
        await setDoc(doc(db, 'tool_stock', tool.id), tool);
      }
    }

    const consumablesSnap = await getDocs(collection(db, 'consumables'));
    if (consumablesSnap.empty) {
      const defaultConsumables: ConsumableItem[] = [
        {
          id: 'cons-001',
          description: 'Synthetic CNC Cutting Fluid Coolant',
          typeSize: '20 Litre Drum',
          quantity: 35,
          addedDate: '2026-01-20',
          createdAt: new Date().toISOString()
        },
        {
          id: 'cons-002',
          description: 'Ultra Thin Stainless Steel Grinding Discs',
          typeSize: '115mm x 1.0mm x 22.23mm',
          quantity: 120,
          addedDate: '2026-02-05',
          createdAt: new Date().toISOString()
        },
        {
          id: 'cons-003',
          description: 'Arc Welding Rods E6013 3.2mm',
          typeSize: '5kg Sealed Box (3.2mm x 350mm)',
          quantity: 22,
          addedDate: '2026-02-18',
          createdAt: new Date().toISOString()
        },
        {
          id: 'cons-004',
          description: 'Industrial Solvent Degreaser',
          typeSize: '5 Litre Can',
          quantity: 14,
          addedDate: '2026-03-01',
          createdAt: new Date().toISOString()
        },
        {
          id: 'cons-005',
          description: 'WD-40 Multi-Use Penetrating Lubricant',
          typeSize: '400ml Spray Can',
          quantity: 48,
          addedDate: '2026-03-10',
          createdAt: new Date().toISOString()
        },
        {
          id: 'cons-006',
          description: 'Heavy Duty Nitrile Workshop Gloves',
          typeSize: 'Box of 100 (Size XL)',
          quantity: 18,
          addedDate: '2026-03-15',
          createdAt: new Date().toISOString()
        }
      ];

      for (const item of defaultConsumables) {
        await setDoc(doc(db, 'consumables', item.id), item);
      }
    }

    const allocationsSnap = await getDocs(collection(db, 'consumable_allocations'));
    if (allocationsSnap.empty) {
      const defaultAllocations: ConsumableAllocationLog[] = [
        {
          id: 'alloc-001',
          consumableId: 'cons-002',
          consumableDescription: 'Ultra Thin Stainless Steel Grinding Discs',
          consumableTypeSize: '115mm x 1.0mm x 22.23mm',
          clockNumber: 'CLK-104',
          jobNumber: 'C00001',
          machineNumber: 'MCH-001',
          quantityAllocated: 5,
          allocatedAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
          loggedBy: 'Stores Operator'
        },
        {
          id: 'alloc-002',
          consumableId: 'cons-005',
          consumableDescription: 'WD-40 Multi-Use Penetrating Lubricant',
          consumableTypeSize: '400ml Spray Can',
          clockNumber: 'CLK-208',
          jobNumber: 'C00002',
          machineNumber: 'MCH-002',
          quantityAllocated: 2,
          allocatedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
          loggedBy: 'Stores Operator'
        }
      ];

      for (const alloc of defaultAllocations) {
        await setDoc(doc(db, 'consumable_allocations', alloc.id), alloc);
      }
    }

    const toolLogsSnap = await getDocs(collection(db, 'tool_logs'));
    if (toolLogsSnap.empty) {
      const defaultToolLogs: ToolLog[] = [
        {
          id: 'tlog-001',
          toolId: 'tool-002',
          toolDescription: 'Digital Micrometer 0-25mm',
          toolTypeSize: '0.001mm High Precision',
          action: 'Signed Out',
          clockNumber: 'CLK-104',
          actionDate: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
          loggedBy: 'Stores Operator'
        },
        {
          id: 'tlog-002',
          toolId: 'tool-004',
          toolDescription: 'Angle Grinder 125mm Heavy Duty',
          toolTypeSize: '1000W 220V Corded',
          action: 'Signed Out',
          clockNumber: 'CLK-208',
          actionDate: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
          loggedBy: 'Stores Operator'
        },
        {
          id: 'tlog-003',
          toolId: 'tool-001',
          toolDescription: 'Pneumatic Impact Wrench 1/2"',
          toolTypeSize: 'Heavy Duty 1/2 Sq Dr',
          action: 'Returned',
          clockNumber: 'Stores',
          actionDate: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
          loggedBy: 'Stores Operator'
        }
      ];

      for (const tlog of defaultToolLogs) {
        await setDoc(doc(db, 'tool_logs', tlog.id), tlog);
      }
    }

    // Seed default notifications if empty
    const notifsSnap = await getDocs(collection(db, 'notifications'));
    if (notifsSnap.empty) {
      const defaultNotifs: AppNotification[] = [
        {
          id: 'notif-seed-01',
          title: 'Component Arrived for Inspection',
          message: 'Job #C00001 (Hydraulic Cylinder) has been received and is waiting for technical inspection.',
          type: 'job_received',
          targetPermission: 'canInspect',
          targetTab: 'inspection',
          jobId: '1',
          jobNo: 'C00001',
          customerName: 'Anglo Platinum',
          componentName: 'Hydraulic Cylinder',
          createdAt: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
          createdByUid: 'system',
          createdByName: 'Receiving Team',
          readBy: [],
          dismissedBy: [],
          dismissedAt: {}
        },
        {
          id: 'notif-seed-02',
          title: 'Inspection Complete - Pre-Quote Needed',
          message: 'Job #C00002 (Centrifugal Pump Casing) inspection finalized. Ready for Pre-Quote pricing.',
          type: 'inspection_needed',
          targetPermission: 'canQuote',
          targetTab: 'quoting',
          jobId: '2',
          jobNo: 'C00002',
          customerName: 'Sasol Synfuels',
          componentName: 'Centrifugal Pump Casing',
          createdAt: new Date(Date.now() - 65 * 60 * 1000).toISOString(),
          createdByUid: 'system',
          createdByName: 'Lead Inspector',
          readBy: [],
          dismissedBy: [],
          dismissedAt: {}
        },
        {
          id: 'notif-seed-03',
          title: 'Pre-Quote Ready for Job Card Generation',
          message: 'Job #C00003 (Planetary Gearbox) pre-quote approved. Ready for Job Card creation.',
          type: 'quote_needed',
          targetPermission: 'canCreateJobCard',
          targetTab: 'jobcard',
          jobId: '3',
          jobNo: 'C00003',
          customerName: 'Glencore Operations',
          componentName: 'Planetary Gearbox',
          createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
          createdByUid: 'system',
          createdByName: 'Estimating Team',
          readBy: [],
          dismissedBy: [],
          dismissedAt: {}
        }
      ];

      for (const n of defaultNotifs) {
        await setDoc(doc(db, 'notifications', n.id), cleanForFirestore(n));
      }
    }

    // Seed default chat messages if empty
    const chatSnap = await getDocs(collection(db, 'chat_messages'));
    if (chatSnap.empty) {
      const defaultMessages: ChatMessage[] = [
        {
          id: 'msg-seed-01',
          senderUid: 'system-admin',
          senderName: 'Workshop Manager',
          senderEmail: 'manager@workshop.com',
          senderRole: 'Admin',
          text: 'Welcome to the MES Workshop company channel! Team members can post real-time updates on jobs, component arrivals, and technical queries here.',
          createdAt: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
          reactions: { '👍': ['system-admin'], '🔧': ['system-admin'] }
        },
        {
          id: 'msg-seed-02',
          senderUid: 'system-stores',
          senderName: 'Stores Department',
          senderEmail: 'stores@workshop.com',
          senderRole: 'Stores',
          text: 'Notice: New batch of cutting fluids and 115mm grinding discs have been restocked in Bay 2.',
          createdAt: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
          reactions: { '✅': ['system-stores'] }
        }
      ];

      for (const msg of defaultMessages) {
        await setDoc(doc(db, 'chat_messages', msg.id), cleanForFirestore(msg));
      }
    }
  } catch (err) {
    console.error("Error seeding stores data:", err);
  }
}

// ==========================================
// 9. REAL-TIME AUTO-SYNC SUBSCRIPTIONS
// ==========================================

export function subscribeJobs(onUpdate: (jobs: Job[]) => void): () => void {
  const path = 'jobs';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: Job[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Job);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeCustomers(onUpdate: (customers: Customer[]) => void): () => void {
  const path = 'customers';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: Customer[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Customer);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeMachines(onUpdate: (machines: Machine[]) => void): () => void {
  const path = 'machines';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: Machine[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as Machine);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeComponentMatrices(onUpdate: (matrices: ComponentMatrix[]) => void): () => void {
  const path = 'components';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ComponentMatrix[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ComponentMatrix);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeCustomColumns(onUpdate: (cols: CustomColumn[]) => void): () => void {
  const path = `config/${CONFIG_DOC_ID}`;
  return onSnapshot(doc(db, 'config', CONFIG_DOC_ID), (snapshot) => {
    if (snapshot.exists()) {
      const cols = (snapshot.data().customColumns as CustomColumn[]) || [];
      onUpdate(cols.filter(c => 
        c.id !== 'damage_severity' && 
        c.label !== 'Damage Severity Level' &&
        c.id !== 'transport_sheet_no' &&
        !c.label?.toLowerCase().includes('transport')
      ));
    }
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeJobCardFormatConfig(onUpdate: (config: JobCardFormatConfig) => void): () => void {
  const path = `config/${JOB_CARD_FORMAT_DOC_ID}`;
  return onSnapshot(doc(db, 'config', JOB_CARD_FORMAT_DOC_ID), (snapshot) => {
    if (snapshot.exists()) {
      const data = snapshot.data() as JobCardFormatConfig;
      const merged: JobCardFormatConfig = {
        ...DEFAULT_JOB_CARD_FORMAT,
        ...data,
        labels: {
          ...DEFAULT_JOB_CARD_FORMAT.labels,
          ...(data.labels || {})
        },
        sections: data.sections && data.sections.length > 0 ? data.sections : DEFAULT_JOB_CARD_FORMAT.sections
      };
      try {
        localStorage.setItem(FORMAT_STORAGE_KEY, JSON.stringify(merged));
      } catch (e) {
        // ignore localStorage write errors
      }
      onUpdate(merged);
    }
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeUsers(onUpdate: (users: UserProfile[]) => void): () => void {
  const path = 'users';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: UserProfile[] = [];
    snapshot.forEach(d => {
      list.push({ ...(d.data() as UserProfile), uid: d.id });
    });
    onUpdate(normalizeAndDedupeUsers(list));
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeToolStockItems(onUpdate: (tools: ToolStockItem[]) => void): () => void {
  const path = 'tool_stock';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ToolStockItem[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ToolStockItem);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeConsumableItems(onUpdate: (items: ConsumableItem[]) => void): () => void {
  const path = 'consumables';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ConsumableItem[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ConsumableItem);
    });
    onUpdate(list);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeConsumableAllocationLogs(onUpdate: (logs: ConsumableAllocationLog[]) => void): () => void {
  const path = 'consumable_allocations';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ConsumableAllocationLog[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ConsumableAllocationLog);
    });
    const sorted = list.sort((a, b) => new Date(b.allocatedAt).getTime() - new Date(a.allocatedAt).getTime());
    onUpdate(sorted);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export function subscribeToolLogs(onUpdate: (logs: ToolLog[]) => void): () => void {
  const path = 'tool_logs';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ToolLog[] = [];
    snapshot.forEach(doc => {
      list.push({ id: doc.id, ...doc.data() } as ToolLog);
    });
    const sorted = list.sort((a, b) => new Date(b.actionDate).getTime() - new Date(a.actionDate).getTime());
    onUpdate(sorted);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

// ==========================================
// 9. WORKSHEET DASHBOARD SERVICE
// ==========================================

export async function getWorksheetEntries(): Promise<WorksheetEntry[]> {
  try {
    const snapshot = await getDocs(collection(db, 'worksheet_entries'));
    const list: WorksheetEntry[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as WorksheetEntry);
    });
    return list.sort((a, b) => {
      const dateDiff = new Date(b.jobDate).getTime() - new Date(a.jobDate).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (b.pageNumber || 0) - (a.pageNumber || 0);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'worksheet_entries');
    return [];
  }
}

export async function saveWorksheetEntry(entry: WorksheetEntry): Promise<void> {
  const path = `worksheet_entries/${entry.id}`;
  try {
    await setDoc(doc(db, 'worksheet_entries', entry.id), cleanForFirestore({
      ...entry,
      updatedAt: new Date().toISOString()
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    throw error;
  }
}

export async function deleteWorksheetEntry(id: string): Promise<void> {
  const path = `worksheet_entries/${id}`;
  try {
    await deleteDoc(doc(db, 'worksheet_entries', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeWorksheetEntries(onUpdate: (entries: WorksheetEntry[]) => void): () => void {
  const path = 'worksheet_entries';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: WorksheetEntry[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as WorksheetEntry);
    });
    const sorted = list.sort((a, b) => {
      const dateDiff = new Date(b.jobDate).getTime() - new Date(a.jobDate).getTime();
      if (dateDiff !== 0) return dateDiff;
      return (b.pageNumber || 0) - (a.pageNumber || 0);
    });
    onUpdate(sorted);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

// ==========================================
// 10. NOTIFICATIONS SERVICE
// ==========================================

export async function getNotifications(): Promise<AppNotification[]> {
  try {
    const snapshot = await getDocs(collection(db, 'notifications'));
    const list: AppNotification[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as AppNotification);
    });
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'notifications');
    return [];
  }
}

export function subscribeNotifications(onUpdate: (notifications: AppNotification[]) => void): () => void {
  const path = 'notifications';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: AppNotification[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as AppNotification);
    });
    const sorted = list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(sorted);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export async function createNotification(notif: Partial<AppNotification> & { title: string; message: string }): Promise<string> {
  const id = notif.id || `notif-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
  const fullNotif: AppNotification = {
    id,
    title: notif.title,
    message: notif.message,
    type: notif.type || 'general',
    targetPermission: notif.targetPermission || 'all',
    jobId: notif.jobId,
    jobNo: notif.jobNo,
    customerName: notif.customerName,
    componentName: notif.componentName,
    targetTab: notif.targetTab,
    createdAt: notif.createdAt || new Date().toISOString(),
    createdByUid: notif.createdByUid || auth.currentUser?.uid || 'system',
    createdByName: notif.createdByName || auth.currentUser?.displayName || auth.currentUser?.email || 'System',
    readBy: notif.readBy || [],
    dismissedBy: notif.dismissedBy || [],
    dismissedAt: notif.dismissedAt || {}
  };

  try {
    await setDoc(doc(db, 'notifications', id), cleanForFirestore(fullNotif));
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `notifications/${id}`);
    throw error;
  }
}

export async function markNotificationDismissed(notificationId: string, uid: string): Promise<void> {
  try {
    const notifRef = doc(db, 'notifications', notificationId);
    const snap = await getDoc(notifRef);
    if (!snap.exists()) return;
    const data = snap.data() as AppNotification;
    const dismissedBy = Array.from(new Set([...(data.dismissedBy || []), uid]));
    const dismissedAt = {
      ...(data.dismissedAt || {}),
      [uid]: new Date().toISOString()
    };
    const readBy = Array.from(new Set([...(data.readBy || []), uid]));

    await updateDoc(notifRef, cleanForFirestore({
      dismissedBy,
      dismissedAt,
      readBy
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsDismissed(notificationIds: string[], uid: string): Promise<void> {
  const now = new Date().toISOString();
  for (const notifId of notificationIds) {
    try {
      const notifRef = doc(db, 'notifications', notifId);
      const snap = await getDoc(notifRef);
      if (snap.exists()) {
        const data = snap.data() as AppNotification;
        const dismissedBy = Array.from(new Set([...(data.dismissedBy || []), uid]));
        const dismissedAt = { ...(data.dismissedAt || {}), [uid]: now };
        const readBy = Array.from(new Set([...(data.readBy || []), uid]));
        await updateDoc(notifRef, cleanForFirestore({ dismissedBy, dismissedAt, readBy }));
      }
    } catch (e) {
      console.error(`Error dismissing notification ${notifId}:`, e);
    }
  }
}

export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', notificationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `notifications/${notificationId}`);
  }
}

/**
 * Deletes all notifications related to a specific job (by ID or job number).
 */
export async function deleteNotificationsForJob(jobId: string): Promise<number> {
  if (!jobId) return 0;
  try {
    const snap = await getDocs(collection(db, 'notifications'));
    const target = jobId.trim().toLowerCase();
    const batch = writeBatch(db);
    let count = 0;

    snap.docs.forEach(d => {
      const data = d.data() as AppNotification;
      const nJobId = data.jobId?.trim().toLowerCase();
      const nJobNo = data.jobNo?.trim().toLowerCase();
      if (nJobId === target || nJobNo === target) {
        batch.delete(d.ref);
        count++;
      }
    });

    if (count > 0) {
      await batch.commit();
      console.log(`Deleted ${count} notifications for job ${jobId}`);
    }
    return count;
  } catch (error) {
    console.error(`Error deleting notifications for job ${jobId}:`, error);
    return 0;
  }
}

/**
 * Synchronizes notifications with captured jobs.
 * Any notification referencing a job that does not exist in captured jobs is purged from Firestore.
 * If captured jobs is empty, all job-related notifications are purged.
 */
export async function syncNotificationsWithJobs(activeJobs: Job[] = []): Promise<{ deletedCount: number; remainingCount: number }> {
  try {
    const snap = await getDocs(collection(db, 'notifications'));
    if (snap.empty) {
      return { deletedCount: 0, remainingCount: 0 };
    }

    const validIdentifiers = new Set<string>();
    for (const j of activeJobs) {
      if (j.id) validIdentifiers.add(j.id.trim().toLowerCase());
      if (j.deliveryNoteNumber) validIdentifiers.add(j.deliveryNoteNumber.trim().toLowerCase());
      if (j.jobCardDetails?.jobCardNumber) validIdentifiers.add(j.jobCardDetails.jobCardNumber.trim().toLowerCase());
    }

    const docsToDelete: Array<typeof snap.docs[0]> = [];

    snap.docs.forEach(docSnap => {
      const notif = docSnap.data() as AppNotification;
      const nJobId = notif.jobId?.trim().toLowerCase();
      const nJobNo = notif.jobNo?.trim().toLowerCase();

      // If active jobs is completely empty, all job-related notifications must be cleared
      if (activeJobs.length === 0) {
        if (nJobId || nJobNo || ['job_received', 'inspection_needed', 'quote_needed', 'job_card_ready'].includes(notif.type)) {
          docsToDelete.push(docSnap);
        }
        return;
      }

      // If notification references a job, verify if that job still exists
      if (nJobId || nJobNo) {
        const matchesId = nJobId && validIdentifiers.has(nJobId);
        const matchesNo = nJobNo && validIdentifiers.has(nJobNo);
        if (!matchesId && !matchesNo) {
          // Orphaned notification for a deleted job
          docsToDelete.push(docSnap);
        }
      }
    });

    if (docsToDelete.length > 0) {
      const batchSize = 400;
      for (let i = 0; i < docsToDelete.length; i += batchSize) {
        const chunk = docsToDelete.slice(i, i + batchSize);
        const batch = writeBatch(db);
        chunk.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
      console.log(`Synchronized notifications: removed ${docsToDelete.length} stale notifications for non-existent jobs.`);
    }

    return { 
      deletedCount: docsToDelete.length, 
      remainingCount: snap.docs.length - docsToDelete.length 
    };
  } catch (error) {
    console.error("Error synchronizing notifications with jobs:", error);
    return { deletedCount: 0, remainingCount: 0 };
  }
}

// ==========================================
// 11. COMPANY GROUP CHAT SERVICE
// ==========================================

export async function getChatMessages(): Promise<ChatMessage[]> {
  try {
    const snapshot = await getDocs(collection(db, 'chat_messages'));
    const list: ChatMessage[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as ChatMessage);
    });
    return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'chat_messages');
    return [];
  }
}

export function subscribeChatMessages(onUpdate: (messages: ChatMessage[]) => void): () => void {
  const path = 'chat_messages';
  return onSnapshot(collection(db, path), (snapshot) => {
    const list: ChatMessage[] = [];
    snapshot.forEach(docSnap => {
      list.push({ id: docSnap.id, ...docSnap.data() } as ChatMessage);
    });
    const sorted = list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    onUpdate(sorted);
  }, (error) => {
    handleFirestoreError(error, OperationType.GET, path);
  });
}

export async function sendChatMessage(msg: Omit<ChatMessage, 'id' | 'createdAt'>): Promise<void> {
  const id = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
  const fullMsg: ChatMessage = {
    ...msg,
    id,
    createdAt: new Date().toISOString(),
    reactions: {}
  };

  try {
    await setDoc(doc(db, 'chat_messages', id), cleanForFirestore(fullMsg));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chat_messages/${id}`);
    throw error;
  }
}

export async function toggleChatReaction(messageId: string, emoji: string, uid: string): Promise<void> {
  try {
    const msgRef = doc(db, 'chat_messages', messageId);
    const snap = await getDoc(msgRef);
    if (!snap.exists()) return;
    const data = snap.data() as ChatMessage;
    const reactions = { ...(data.reactions || {}) };
    const currentUsers = reactions[emoji] || [];
    if (currentUsers.includes(uid)) {
      reactions[emoji] = currentUsers.filter(u => u !== uid);
      if (reactions[emoji].length === 0) {
        delete reactions[emoji];
      }
    } else {
      reactions[emoji] = [...currentUsers, uid];
    }
    await updateDoc(msgRef, cleanForFirestore({ reactions }));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `chat_messages/${messageId}`);
  }
}




