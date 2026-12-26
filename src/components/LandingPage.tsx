import React, { useState } from 'react';
import { Eye, ArrowRight, User, Loader2, CheckCircle2 } from 'lucide-react';
import { User as FirebaseUser } from 'firebase/auth';
// IMPORT FIREBASE FUNCTIONS
import { auth, googleProvider, db } from '../firebase';
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signInWithPopup, 
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail 
} from "firebase/auth";
import { doc, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import LoiAccept from './LoiAccept';
import { emailLoiCopy, loiAcceptanceRecord } from '../legal/acceptance';

interface LandingPageProps {
  onLoginSuccess: (user: FirebaseUser) => void;
}

export default function LandingPage({ onLoginSuccess }: LandingPageProps) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [accepted, setAccepted] = useState(false);

  // Helper: Sync User Data to Firestore
  const syncUserToFirestore = async (user: FirebaseUser, nameOverride?: string, recordLoi = false) => {
    const userDocRef = doc(db, "users", user.uid);
    const userDoc = await getDoc(userDocRef);

    if (!userDoc.exists()) {
      await setDoc(userDocRef, {
        displayName: nameOverride || user.displayName || 'User',
        email: user.email,
        theme: "light",
        createdAt: serverTimestamp(),
        plan: "free",
        ...(recordLoi ? await loiAcceptanceRecord() : {}),
      });
      if (recordLoi) {
        sessionStorage.setItem('rukmer.loiAccepted', '1');
        await emailLoiCopy(user);
      }
    }
  };

  // 1. Handle Email/Password Login & Signup
  const handleAuth = async () => {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      if (isSignUp) {
        if (!accepted) {
          setError('Check the Letter of Intent before creating an account.');
          setLoading(false);
          return;
        }
        // A. Create Account
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;

        // B. Update Profile Name & Reload local state
        await updateProfile(user, { displayName: fullName });
        await user.reload();
        const refreshedUser = auth.currentUser;

        // C. Sync to Firestore Database
        if (refreshedUser) {
          await syncUserToFirestore(refreshedUser, fullName, true);
          
          // D. Send Branded Verification Email
          await sendEmailVerification(refreshedUser);
          
          onLoginSuccess(refreshedUser);
        }
      } else {
        // Standard Login
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        onLoginSuccess(userCredential.user);
      }
    } catch (err: any) {
      setError((err?.message || 'An error occurred').replace('Firebase: ', ''));
    } finally {
      setLoading(false);
    }
  };

  // 2. Handle Google Login
  const handleGoogleSignIn = async () => {
    setError('');
    setSuccessMsg('');
    if (isSignUp && !accepted) {
      setError('Check the Letter of Intent before creating an account.');
      return;
    }
    try {
        const result = await signInWithPopup(auth, googleProvider);
        const user = result.user;

        // Sync Firestore (Ensure profile exists for dashboard)
        await syncUserToFirestore(user, undefined, isSignUp);

        onLoginSuccess(user);
    } catch (error: any) {
        console.error(error);
        setError((error?.message || "Google Sign-In Failed"));
    }
  };

  // 3. Handle Password Reset
  const handleForgotPassword = async () => {
    if (!email) {
      setError("Please enter your email address first.");
      return;
    }
    setError('');
    setSuccessMsg('');
    try {
      await sendPasswordResetEmail(auth, email);
      setSuccessMsg("Reset link sent! Check your inbox.");
    } catch (err: any) {
      setError("Reset Error: " + (err?.message || 'An error occurred').replace('Firebase: ', ''));
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <div className="flex flex-1 w-full">
        
        {/* LEFT SIDE (Branding) */}
        <div className="hidden lg:flex w-1/2 bg-[#0f172a] p-12 flex-col justify-center relative overflow-hidden">
          <div className="relative z-10 max-w-lg">
            <h1 className="text-6xl font-bold text-white leading-tight mb-6">
              Your <br /> Dark Data <br /> is Costing You Decisions
            </h1>
            <p className="text-slate-400 text-lg leading-relaxed">
              Turn your untapped images, videos and documents into actionable insights.
            </p>
          </div>
        </div>

        {/* RIGHT SIDE (Form) */}
        <div className="w-full lg:w-1/2 flex flex-col justify-center items-center p-8">
          <div className="w-full max-w-md space-y-8">
            <div className="text-center">
              <h2 className="text-3xl font-bold text-slate-900">
                {isSignUp ? "Get started" : "Welcome back"}
              </h2>
              <p className="mt-2 text-slate-500">
                {isSignUp ? "Create your free account" : "Continue your journey"}
              </p>
            </div>

            <div className="space-y-6 mt-8">
              {/* Notifications */}
              {error && <div className="p-3 bg-red-50 text-red-600 text-sm rounded border border-red-200">{error}</div>}
              {successMsg && (
                <div className="p-3 bg-green-50 text-green-700 text-sm rounded border border-green-200 flex items-center gap-2">
                  <CheckCircle2 size={16} /> {successMsg}
                </div>
              )}

              {isSignUp && (
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">Full Name</label>
                  <div className="relative">
                    <input 
                      type="text" 
                      placeholder="Your Name"
                      className="w-full px-4 py-3 rounded-lg border border-slate-200 outline-none focus:ring-2 focus:ring-[#6366f1]/20 text-black"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                    <User className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-900">Email address</label>
                <input 
                  type="email" 
                  placeholder="you@example.com"
                  className="w-full px-4 py-3 rounded-lg border border-slate-200 outline-none focus:ring-2 focus:ring-[#6366f1]/20 text-black"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-semibold text-slate-900">Password</label>
                <input 
                  type="password" 
                  placeholder="********"
                  className="w-full px-4 py-3 rounded-lg border border-slate-200 outline-none focus:ring-2 focus:ring-[#6366f1]/20 text-black"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                
                {!isSignUp && (
                  <div className="flex justify-end">
                    <button 
                      onClick={handleForgotPassword}
                      className="text-xs text-[#6366f1] font-medium hover:underline transition-all"
                    >
                      Forgot Password?
                    </button>
                  </div>
                )}
              </div>

              {isSignUp && <LoiAccept checked={accepted} onChange={setAccepted} />}

              <button 
                  onClick={handleAuth}
                  disabled={loading}
                  className="w-full bg-[#6366f1] hover:bg-[#4f46e5] text-white font-semibold py-3 px-4 rounded-lg flex items-center justify-center gap-2 transition-all shadow-sm disabled:opacity-70"
              >
                {loading ? <Loader2 className="animate-spin" /> : (isSignUp ? "Create Account" : "Sign In")}
              </button>

              <div style={{ colorScheme: "dark" }}>
                <button 
                  onClick={handleGoogleSignIn}
                  className="w-full flex items-center justify-center gap-3 py-3 border border-slate-700 rounded-lg hover:bg-slate-800 bg-slate-900 text-white transition-all"
                >
                   <img src="https://www.svgrepo.com/show/475656/google-color.svg" className="w-5 h-5" alt="Google" />
                   <span>Continue with Google</span>
                </button>
              </div>

              <div className="text-center mt-6">
                 <button onClick={() => setIsSignUp(!isSignUp)} className="text-blue-600 font-semibold hover:underline">
                   {isSignUp ? "Already have an account? Sign in" : "New here? Create account"}
                 </button>
              </div>

              {!isSignUp && (
              <div className="mt-6 text-center border-t border-slate-100 pt-6">
                <p className="text-[11px] text-gray-500 leading-relaxed max-w-xs mx-auto">
                  By logging in, you agree to our{" "}
                  <a href="/terms.html" target="_blank" className="text-black hover:underline font-medium">Terms of Service</a>
                  {" "}and{" "}
                  <a href="/privacy.html" target="_blank" className="text-black hover:underline font-medium">Privacy Policy</a>.
                </p>
              </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <footer className="w-full py-8 border-t border-gray-100 bg-white text-center">
        <div className="flex flex-col items-center gap-2">
          <div className="flex justify-center space-x-6 text-sm text-gray-500">
            <a href="/terms.html" className="hover:text-slate-900 transition-colors">Terms</a>
            <a href="/privacy.html" className="hover:text-slate-900 transition-colors">Privacy</a>
            <a href="/support.html" className="hover:text-slate-900 transition-colors">Support</a>
            <a href="/cookies.html" className="hover:text-slate-900 transition-colors">Cookies</a>
          </div>
          <p className="text-xs text-gray-400">
            &copy; 2026 Rukmer Inc. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}