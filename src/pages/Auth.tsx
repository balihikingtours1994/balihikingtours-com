import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  sendPasswordResetEmail,
  onAuthStateChanged,
  type User as AuthUser
} from '../lib/convexAuth';
import { auth, db } from '../lib/convexDb';
import { doc, getDoc, setDoc, serverTimestamp, updateDoc, query, collection, where, getDocs, deleteDoc } from '../lib/convexDb';
import { Mail, Lock, User, ArrowRight, Eye, EyeOff, Loader2, ShieldCheck, KeyRound } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useSettings } from '../lib/SettingsContext';
import { DEFAULT_BRAND_NAME } from '../lib/brandDefaults';
import { formatPageTitle } from '../lib/seoUtils';
import { Helmet } from 'react-helmet-async';
import SmartImage from '../components/SmartImage';

type AuthMode = 'signin' | 'signup' | 'forgot' | 'bootstrap';

export default function Auth() {
  const { settings } = useSettings();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [requiresSetupSecret, setRequiresSetupSecret] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const rawRedirectParam = new URLSearchParams(location.search).get('redirect') || '';
  const safeRedirectParam =
    rawRedirectParam.startsWith('/') && !rawRedirectParam.startsWith('//') ? rawRedirectParam : '';
  const from = (location.state as any)?.from?.pathname || safeRedirectParam || '/';
  const finalizingRef = useRef(false);

  // Check if first-time Convex superadmin bootstrap is needed (locks permanently once claimed)
  useEffect(() => {
    let active = true;
    fetch('/api/auth/bootstrap-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.needsBootstrap) {
          setBootstrapAvailable(true);
          setRequiresSetupSecret(Boolean(data.requiresSetupSecret));
          setMode('bootstrap');
        }
      })
      .catch(() => {
        // Ignore if status endpoint is unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  const handleModeChange = (newMode: AuthMode) => {
    setMode(newMode);
    setError(null);
    setInfoMessage(null);
    setResetSent(false);
  };

  const ensureProfileAndRedirect = useCallback(async (user: AuthUser, preferredName?: string) => {
    if (finalizingRef.current) return;
    finalizingRef.current = true;
    setLoading(true);
    try {
      const profileRef = doc(db, 'users', user.uid);
      const profileSnap = await getDoc(profileRef);

      if (!profileSnap.exists()) {
        try {
          const emailLower = (user.email || '').trim().toLowerCase();
          let existingProfiles = emailLower
            ? await getDocs(query(collection(db, 'users'), where('email', '==', emailLower)))
            : { empty: true, docs: [] as any[] };
          if (existingProfiles.empty && user.email && user.email !== emailLower) {
            existingProfiles = await getDocs(query(collection(db, 'users'), where('email', '==', user.email)));
          }

          let migratedData: Record<string, any> = {};
          if (!existingProfiles.empty) {
            const oldProfile = existingProfiles.docs[0];
            if (oldProfile.id !== user.uid) {
              console.log('[Auth] Merging manually created profile with new Auth profile:', oldProfile.id);
              migratedData = oldProfile.data();

              try {
                const toursQuery = query(collection(db, 'tours'), where('supplierId', '==', oldProfile.id));
                const tourSnaps = await getDocs(toursQuery);
                for (const tourDoc of tourSnaps.docs) {
                  await updateDoc(doc(db, 'tours', tourDoc.id), { supplierId: user.uid });
                }

                const bookingsQuery = query(collection(db, 'bookings'), where('supplierId', '==', oldProfile.id));
                const bookingSnaps = await getDocs(bookingsQuery);
                for (const bookingDoc of bookingSnaps.docs) {
                  await updateDoc(doc(db, 'bookings', bookingDoc.id), { supplierId: user.uid });
                }

                const userBookingsQuery = query(collection(db, 'bookings'), where('userId', '==', oldProfile.id));
                const userBookingSnaps = await getDocs(userBookingsQuery);
                for (const bookingDoc of userBookingSnaps.docs) {
                  await updateDoc(doc(db, 'bookings', bookingDoc.id), { userId: user.uid });
                }
              } catch (dataMigError) {
                console.warn('[Auth] Failed to migrate related data (tours/bookings):', dataMigError);
              }

              try {
                await deleteDoc(doc(db, 'users', oldProfile.id));
              } catch (delError) {
                console.warn('[Auth] Could not delete old temporary profile during migration:', delError);
              }
            }
          }

          const resolvedName =
            preferredName ||
            user.displayName ||
            migratedData?.displayName ||
            'Traveler';

          await setDoc(profileRef, {
            ...migratedData,
            uid: user.uid,
            email: emailLower || user.email,
            displayName: resolvedName,
            photoURL:
              user.photoURL ||
              migratedData?.photoURL ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=random`,
            role: migratedData?.role || 'customer',
            createdAt: migratedData?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (mergeError) {
          console.error('[Auth] Profile merge failed, falling back to clean profile:', mergeError);
          const resolvedName = preferredName || user.displayName || 'Traveler';
          await setDoc(profileRef, {
            uid: user.uid,
            email: (user.email || '').trim().toLowerCase(),
            displayName: resolvedName,
            photoURL:
              user.photoURL ||
              `https://ui-avatars.com/api/?name=${encodeURIComponent(resolvedName)}&background=random`,
            role: 'customer',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const finalSnap = await getDoc(profileRef);
      const userRole = (finalSnap.data() as any)?.role || 'customer';

      if (from === '/') {
        if (userRole === 'admin' || userRole === 'superadmin') navigate('/admin', { replace: true });
        else if (userRole === 'supplier') navigate('/supplier', { replace: true });
        else if (userRole === 'agent') navigate('/agent', { replace: true });
        else navigate('/customer/dashboard', { replace: true });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err: any) {
      finalizingRef.current = false;
      setError(err?.message || 'Unable to complete sign-in.');
    } finally {
      setLoading(false);
    }
  }, [from, navigate]);

  // Redirect automatically when Convex Auth session becomes active
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (currentUser && !finalizingRef.current) {
        void ensureProfileAndRedirect(currentUser);
      }
    });
    return () => unsubscribe();
  }, [ensureProfileAndRedirect]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfoMessage(null);

    try {
      if (mode === 'bootstrap') {
        const res = await fetch('/api/auth/bootstrap-superadmin', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            email: email.trim(),
            password,
            displayName: fullName.trim() || 'Super Admin',
            ...(requiresSetupSecret ? { setupSecret: setupSecret.trim() } : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || 'Failed to create initial superadmin user.');
        }

        setBootstrapAvailable(false);
        // Use returned Convex session token directly or fall back to email/password sign-in
        if (data?.token && data?.user?.uid) {
          auth.setSession(data.token, data.user);
          if (auth.currentUser) {
            await ensureProfileAndRedirect(auth.currentUser, fullName.trim() || 'Super Admin');
            return;
          }
        }
        const signedIn = await signInWithEmailAndPassword(auth, email.trim(), password);
        await ensureProfileAndRedirect(signedIn.user, fullName.trim() || 'Super Admin');
      } else if (mode === 'signin') {
        const result = await signInWithEmailAndPassword(auth, email, password);
        await ensureProfileAndRedirect(result.user);
      } else if (mode === 'signup') {
        const result = await createUserWithEmailAndPassword(auth, email, password, fullName);
        if (result.needsEmailConfirmation) {
          setInfoMessage(
            `Account created for ${email}. Please check your inbox and click the confirmation link before signing in.`
          );
          setMode('signin');
          setLoading(false);
          return;
        }
        await ensureProfileAndRedirect(result.user, fullName);
      } else if (mode === 'forgot') {
        await sendPasswordResetEmail(auth, email);
        setResetSent(true);
        setLoading(false);
      }
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  const siteName = settings?.siteName || DEFAULT_BRAND_NAME;
  const authModeTitle =
    mode === 'signup'
      ? 'Create Account'
      : mode === 'forgot'
        ? 'Reset Password'
        : mode === 'bootstrap'
          ? 'Initial Setup'
          : 'Sign In';
  const authPageTitle = formatPageTitle(authModeTitle, siteName, settings?.pageTitleFormat);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
      <Helmet>
        <title>{authPageTitle}</title>
        <meta property="og:site_name" content={siteName} />
      </Helmet>
      <Link to="/" className="flex items-center gap-2 group mb-8">
        {settings?.logoURL ? (
          <SmartImage
            src={settings.logoURL}
            alt={settings.siteName}
            aspectRatio="auto"
            objectFit="contain"
            containerClassName="bg-transparent mix-blend-multiply"
            className="h-16 md:h-24 w-auto object-contain transition-transform group-hover:scale-105"
            priority
          />
        ) : (
          <div className="flex flex-col -space-y-1 items-center">
            <span className="text-2xl font-bold font-serif text-[#163326] leading-tight">
              {settings?.siteName || DEFAULT_BRAND_NAME}
            </span>
          </div>
        )}
      </Link>

      <div className="w-full max-w-md bg-white rounded-[20px] shadow-sm border border-gray-100 p-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            <div className="text-center mb-8">
              {mode === 'bootstrap' && (
                <div className="w-12 h-12 rounded-[10px] bg-[#163326] text-white flex items-center justify-center mx-auto mb-3">
                  <ShieldCheck className="h-6 w-6" />
                </div>
              )}
              <h1 className="text-2xl font-bold text-gray-900 mb-2">
                {mode === 'bootstrap'
                  ? 'Initial Superadmin Setup'
                  : mode === 'signin'
                  ? 'Welcome back!'
                  : mode === 'signup'
                  ? 'Create an account'
                  : 'Reset password'}
              </h1>
              <p className="text-gray-500 text-sm">
                {mode === 'bootstrap'
                  ? 'Create the first root superadmin account on Convex. This setup locks automatically once completed.'
                  : mode === 'signin'
                  ? 'Please sign in to your account'
                  : mode === 'signup'
                  ? 'Start your adventure with us'
                  : 'Enter your email to receive a reset link'}
              </p>
            </div>

            {error && (
              <div className="mb-6 p-4 bg-red-50 text-red-600 text-sm rounded-[10px] border border-red-100">
                {error}
              </div>
            )}

            {infoMessage && (
              <div className="mb-6 p-4 bg-emerald-50 text-emerald-700 text-sm rounded-[10px] border border-emerald-200">
                {infoMessage}
              </div>
            )}

            {resetSent ? (
              <div className="text-center">
                <div className="w-16 h-16 bg-orange-50 text-[#00A651] rounded-full flex items-center justify-center mx-auto mb-4">
                  <Mail className="h-8 w-8" />
                </div>
                <h3 className="text-lg font-bold mb-2">Check your email</h3>
                <p className="text-gray-500 mb-6 text-sm">We've sent a password reset link to <span className="font-semibold text-gray-900">{email}</span></p>
                <button 
                  onClick={() => setMode('signin')}
                  className="text-[#00A651] font-bold text-sm hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {(mode === 'signup' || mode === 'bootstrap') && (
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-gray-400 ml-1">Full name</label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                      <input 
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-gray-50 border-none rounded-[10px] pl-11 pr-4 py-3 text-sm focus:ring-2 focus:ring-[#00A651] transition-all"
                        placeholder={mode === 'bootstrap' ? 'Super Admin' : 'John Doe'}
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-bold text-gray-400 ml-1">Email address</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                    <input 
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-gray-50 border-none rounded-[10px] pl-11 pr-4 py-3 text-sm focus:ring-2 focus:ring-[#00A651] transition-all"
                      placeholder={mode === 'bootstrap' ? 'admin@yourdomain.com' : 'john@example.com'}
                    />
                  </div>
                </div>

                {mode !== 'forgot' && (
                  <div className="space-y-1">
                    <div className="flex justify-between items-center px-1">
                      <label className="text-xs font-bold text-gray-400">Password</label>
                      {mode === 'signin' && (
                        <button 
                          type="button"
                          onClick={() => setMode('forgot')}
                          className="text-xs font-bold text-[#00A651] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                      <input 
                        type={showPassword ? "text" : "password"}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full bg-gray-50 border-none rounded-[10px] pl-11 pr-11 py-3 text-sm focus:ring-2 focus:ring-[#00A651] transition-all"
                        placeholder="••••••••"
                      />
                      <button 
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                {mode === 'bootstrap' && requiresSetupSecret && (
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-gray-400 ml-1">Setup secret</label>
                    <div className="relative">
                      <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                      <input
                        type="password"
                        required
                        value={setupSecret}
                        onChange={(e) => setSetupSecret(e.target.value)}
                        className="w-full bg-gray-50 border-none rounded-[10px] pl-11 pr-4 py-3 text-sm focus:ring-2 focus:ring-[#00A651] transition-all"
                        placeholder="Enter SUPERADMIN_SETUP_SECRET"
                      />
                    </div>
                  </div>
                )}

                <button 
                  type="submit"
                  disabled={loading}
                  className={cn(
                    "w-full text-white py-3 rounded-[10px] font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-4",
                    mode === 'bootstrap'
                      ? "bg-[#163326] hover:bg-[#1E4433]"
                      : "bg-[#00A651] hover:bg-orange-700"
                  )}
                >
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : (
                    <>
                      {mode === 'bootstrap'
                        ? 'Create Superadmin Account'
                        : mode === 'signin'
                        ? 'Sign in'
                        : mode === 'signup'
                        ? 'Create account'
                        : 'Send reset link'}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            )}



            <div className="mt-8 text-center space-y-2">
              {mode === 'bootstrap' ? (
                <p className="text-gray-500 text-sm">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => handleModeChange('signin')}
                    className="text-[#163326] font-bold hover:underline"
                  >
                    Sign in
                  </button>
                </p>
              ) : (
                <p className="text-gray-500 text-sm">
                  {mode === 'signin' ? "Don't have an account?" : "Already have an account?"}{' '}
                  <button 
                    type="button"
                    onClick={() => handleModeChange(mode === 'signin' ? 'signup' : 'signin')}
                    className="text-[#00A651] font-bold hover:underline"
                  >
                    {mode === 'signin' ? 'Sign up' : 'Sign in'}
                  </button>
                </p>
              )}
              {bootstrapAvailable && mode !== 'bootstrap' && (
                <div>
                  <button
                    type="button"
                    onClick={() => handleModeChange('bootstrap')}
                    className="text-xs font-semibold text-[#163326] hover:underline"
                  >
                    First-time setup? Create initial Superadmin
                  </button>
                </div>
              )}
              {mode === 'forgot' && (
                <button 
                  type="button"
                  onClick={() => setMode('signin')}
                  className="mt-2 text-gray-400 text-sm font-medium hover:text-[#00A651]"
                >
                  Back to Sign In
                </button>
              )}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <Link to="/" className="mt-8 text-gray-400 text-sm font-medium hover:text-gray-600 transition-colors">
        ← Back to home
      </Link>

      <div className="mt-12 text-center max-w-sm">
        <p className="text-xs text-gray-400 leading-relaxed">
          "Just browsing? You can still book tours as a guest without creating an account."
        </p>
      </div>
    </div>
  );
}
