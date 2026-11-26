import React, { useState } from 'react';
import { auth, db } from '../firebase';
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs
} from 'firebase/firestore';
import {
  ShieldAlert,
  Lock,
  Mail,
  Wrench,
  CheckCircle,
  ArrowRight,
  Eye,
  EyeOff
} from 'lucide-react';
import { UserProfile, UserPermissions } from '../types';
import { METALOGIK_DEFAULT_USERS } from '../dbService';

interface LoginViewProps {
  onLoginSuccess: (userProfile: UserProfile) => void;
}

export default function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Regular Sign-In Handler (accounts & passwords are managed in the Admin Center)
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setErrorMsg('');
    setSuccessMsg('');
    setIsLoading(true);

    try {
      const emailTrimmed = email.trim().toLowerCase();
      const matchedMetalogik = METALOGIK_DEFAULT_USERS.find(
        u => u.email.toLowerCase() === emailTrimmed
      );

      const credential = await signInWithEmailAndPassword(auth, emailTrimmed, password);
      const uid = credential.user.uid;

      // Fetch or update user profile document in Firestore
      const profileDoc = await getDoc(doc(db, 'users', uid));
      if (profileDoc.exists()) {
        const loadedProfile: UserProfile = {
          ...(profileDoc.data() as UserProfile),
          uid: profileDoc.id
        };
        if (loadedProfile.password !== password) {
          loadedProfile.password = password;
          loadedProfile.updatedAt = new Date().toISOString();
          await setDoc(
            doc(db, 'users', uid),
            { password, updatedAt: loadedProfile.updatedAt },
            { merge: true }
          );
        }
        // Clean up any leftover placeholder doc with the same email
        try {
          const userSnapshot = await getDocs(collection(db, 'users'));
          const duplicates = userSnapshot.docs.filter(d => {
            const u = d.data() as UserProfile;
            return d.id !== uid && (u.email || '').toLowerCase().trim() === emailTrimmed;
          });
          await Promise.all(
            duplicates.map(d => deleteDoc(doc(db, 'users', d.id)).catch(() => {}))
          );
        } catch {}
        onLoginSuccess(loadedProfile);
      } else {
        // Check if an existing profile doc was created with a placeholder ID or by email
        let existingProfile: UserProfile | null = null;
        try {
          const userSnapshot = await getDocs(collection(db, 'users'));
          const matchingDocs = userSnapshot.docs.filter(d => {
            const u = d.data() as UserProfile;
            return (u.email || '').toLowerCase().trim() === emailTrimmed;
          });
          const foundDoc = matchingDocs[0];
          if (foundDoc) {
            existingProfile = {
              ...(foundDoc.data() as UserProfile),
              uid,
              password,
              updatedAt: new Date().toISOString()
            };
            await setDoc(doc(db, 'users', uid), existingProfile, { merge: true });
            await Promise.all(
              matchingDocs
                .filter(d => d.id !== uid)
                .map(d => deleteDoc(doc(db, 'users', d.id)).catch(() => {}))
            );
          }
        } catch (lookupErr) {
          console.warn('Could not check existing profile by email:', lookupErr);
        }

        if (existingProfile) {
          onLoginSuccess(existingProfile);
        } else {
          const isMaster =
            emailTrimmed === 'met91433@gmail.com' || matchedMetalogik?.perms?.isAdmin;
          const perms: UserPermissions = matchedMetalogik?.perms || {
            canReceive: Boolean(isMaster),
            canInspect: Boolean(isMaster),
            canQuote: Boolean(isMaster),
            canCreateJobCard: Boolean(isMaster),
            canStores: Boolean(isMaster),
            canWorksheet: Boolean(isMaster),
            canReporting: Boolean(isMaster),
            canClose: Boolean(isMaster),
            isAdmin: Boolean(isMaster)
          };
          const profile: UserProfile = {
            uid,
            email: emailTrimmed,
            displayName: matchedMetalogik?.name || emailTrimmed.split('@')[0],
            password,
            permissions: perms,
            createdAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'users', uid), profile, { merge: true });
          onLoginSuccess(profile);
        }
      }
    } catch (err: any) {
      console.error('Sign in error:', err);
      if (err.code === 'auth/user-not-found') {
        setErrorMsg(
          'No login account found for this email. Please ask an administrator to set up your user account and password in the Admin Center.'
        );
      } else if (err.code === 'auth/wrong-password') {
        setErrorMsg(
          'Incorrect password. Please double-check your password or click "Forgot Password?".'
        );
      } else if (err.code === 'auth/invalid-credential') {
        setErrorMsg(
          'Invalid email or password. Double-check your credentials, click "Forgot Password?" to reset, or contact an administrator.'
        );
      } else if (err.code === 'auth/too-many-requests') {
        setErrorMsg(
          'Too many failed sign-in attempts. Please wait a few minutes or click "Forgot Password?" to reset.'
        );
      } else {
        setErrorMsg(err.message || 'Authentication failed.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  // Password reset email handler
  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setErrorMsg('Please enter your email address above to receive a password reset link.');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const targetEmail = email.trim().toLowerCase();
      await sendPasswordResetEmail(auth, targetEmail);
      setSuccessMsg(
        `Password reset instructions have been sent to ${targetEmail}. Please check your inbox.`
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to send password reset email.');
    }
  };

  return (
    <div
      className="min-h-screen bg-slate-100 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8 font-sans"
      id="login-view-root"
    >
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        {/* Logo */}
        <div className="bg-blue-600 text-white p-3 rounded-2xl w-14 h-14 flex items-center justify-center shadow-md mx-auto mb-3">
          <Wrench className="w-8 h-8" />
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-800 font-display">
          Metalogik Workshop Portal
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-slate-500">
          Component Overhaul, Job Cards & Engineering Operations
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-6 px-5 sm:px-8 shadow-sm border border-slate-200 rounded-2xl">
          <div className="mb-5 text-left">
            <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
              <Lock className="w-4 h-4 text-blue-600" />
              <span>Sign In</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter the email and password assigned to your account in the Admin Center.
            </p>
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="bg-red-50 text-red-800 border border-red-200 p-3 rounded-xl text-xs font-semibold flex items-start gap-2 mb-4 text-left">
              <ShieldAlert className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <span className="flex-1">{errorMsg}</span>
            </div>
          )}

          {/* Success Banner */}
          {successMsg && (
            <div className="bg-emerald-50 text-emerald-800 border border-emerald-200 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 mb-4 text-left">
              <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4 text-left">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  placeholder="e.g. paulo@metalogik.co.za"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-9 pr-4 py-2 w-full bg-slate-50 text-slate-800 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-hidden focus:border-blue-500 focus:bg-white transition-colors"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className="text-[11px] text-blue-600 hover:text-blue-700 font-semibold cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9 pr-10 py-2 w-full bg-slate-50 text-slate-800 border border-slate-200 rounded-xl text-xs sm:text-sm focus:outline-hidden focus:border-blue-500 focus:bg-white transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-xl shadow-xs transition-colors text-xs sm:text-sm disabled:opacity-55 cursor-pointer flex justify-center items-center gap-1.5"
            >
              {isLoading ? 'Signing In...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
