import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updatePassword,
  signOut
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, enableIndexedDbPersistence } from 'firebase/firestore';

const firebaseConfig = {
  projectId: "gen-lang-client-0135595640",
  appId: "1:144700481652:web:72d8cc9fe2197a7c287121",
  apiKey: "AIzaSyCt8nAtuXR7T1eXedSsqVSQf780gN2J8rs",
  authDomain: "gen-lang-client-0135595640.firebaseapp.com",
  storageBucket: "gen-lang-client-0135595640.firebasestorage.app",
  messagingSenderId: "144700481652"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firestore with custom databaseId using standard getFirestore signature
export const db = getFirestore(app, "ai-studio-cede40d1-eb40-49d8-a71f-b9ff15b17469");

// Enable offline persistence so data is auto-synced and cached seamlessly
try {
  enableIndexedDbPersistence(db).catch((err) => {
    if (err.code === 'failed-precondition') {
      console.warn('Multiple tabs open, persistence can only be enabled in one tab at a time.');
    } else if (err.code === 'unimplemented') {
      console.warn('The current browser does not support offline persistence.');
    }
  });
} catch (e) {
  // Ignore fallback initialization warnings
}

// Initialize Auth
export const auth = getAuth(app);

export interface AuthCredentialSyncResult {
  authUid?: string;
  status: 'created' | 'updated' | 'already_synced' | 'password_mismatch' | 'skipped' | 'error';
  message?: string;
}

/**
 * Creates or updates a user's Firebase Authentication email/password account
 * using an isolated secondary FirebaseApp instance so the active Admin session stays signed in.
 */
export async function syncUserAuthCredentials(
  email: string,
  newPassword?: string,
  oldPassword?: string
): Promise<AuthCredentialSyncResult> {
  const emailTrimmed = (email || '').trim().toLowerCase();
  const nextPass = (newPassword || '').trim();
  const prevPass = (oldPassword || '').trim();

  if (!emailTrimmed || !nextPass || nextPass.length < 6) {
    return { status: 'skipped' };
  }

  const helperAppName = 'AdminAuthProvisionHelper';
  const helperApp = getApps().find(a => a.name === helperAppName) || initializeApp(firebaseConfig, helperAppName);
  const helperAuth = getAuth(helperApp);

  try {
    // 1. Verify if Firebase Auth already accepts this email & password
    try {
      const cred = await signInWithEmailAndPassword(helperAuth, emailTrimmed, nextPass);
      const authUid = cred.user.uid;
      await signOut(helperAuth).catch(() => {});
      return { authUid, status: 'already_synced' };
    } catch {
      // Continue to password update or user creation
    }

    // 2. If we know the previous password and it differs, sign in with previous password and updatePassword
    if (prevPass && prevPass.length >= 6 && prevPass !== nextPass) {
      try {
        const cred = await signInWithEmailAndPassword(helperAuth, emailTrimmed, prevPass);
        await updatePassword(cred.user, nextPass);
        const authUid = cred.user.uid;
        await signOut(helperAuth).catch(() => {});
        return { authUid, status: 'updated' };
      } catch {
        // Continue to try creating the Auth account if it doesn't exist yet
      }
    }

    // 3. Create the Firebase Auth account if it doesn't exist yet
    try {
      const cred = await createUserWithEmailAndPassword(helperAuth, emailTrimmed, nextPass);
      const authUid = cred.user.uid;
      await signOut(helperAuth).catch(() => {});
      return { authUid, status: 'created' };
    } catch (createErr: any) {
      if (createErr?.code === 'auth/email-already-in-use') {
        return {
          status: 'password_mismatch',
          message: 'This email already has a different Firebase Auth password. Click "Send Reset Link" so the user can reset their login password.'
        };
      }
      return {
        status: 'error',
        message: createErr?.message || 'Could not sync login credentials with Firebase Auth.'
      };
    }
  } finally {
    await signOut(helperAuth).catch(() => {});
  }
}

// Connection test as required by firebase-integration skill
export async function testConnection() {
  try {
    // Attempt a dry server-side fetch to test connectivity
    await getDocFromServer(doc(db, 'config', 'test-connection'));
    console.log("Firebase connection established successfully!");
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('offline')) {
      console.warn("Firebase client is currently offline. Retrying...");
    } else {
      console.log("Firebase initialized (database may be empty):", error);
    }
    return false;
  }
}

// Perform connection test on load
testConnection();
