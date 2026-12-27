import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, User } from './convexAuth';
import { doc, onSnapshot, auth, db, isQuotaExceededError } from './convexDb';
import { UserProfile } from '../types';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  wishlist: string[];
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  wishlist: [],
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [wishlist, setWishlist] = useState<string[]>([]);

  useEffect(() => {
    const clearCachedProfiles = () => {
      try {
        for (const storage of [window.localStorage, window.sessionStorage]) {
          const keysToRemove: string[] = [];
          for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (k && k.startsWith('balitrava_profile_')) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => storage.removeItem(k));
        }
      } catch {
        // Ignore storage errors
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (authUser) => {
      setUser(authUser);
      if (!authUser) {
        clearCachedProfiles();
        setProfile(null);
        setWishlist([]);
        setLoading(false);
      } else {
        // Hydrate minimal non-sensitive UI cache from sessionStorage only (never persistent localStorage PII)
        try {
          window.localStorage.removeItem(`balitrava_profile_${authUser.uid}`);
          const cached = window.sessionStorage.getItem(`balitrava_profile_${authUser.uid}`);
          if (cached) {
            const parsed = JSON.parse(cached) as Partial<UserProfile>;
            setProfile((prev) => prev || (parsed as UserProfile));
            setWishlist(Array.isArray(parsed.wishlist) ? parsed.wishlist : []);
          }
        } catch {
          // Ignore cache errors
        }
      }
    });

    return unsubscribeAuth;
  }, []);

  useEffect(() => {
    if (!user) return;

    const unsubscribeProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as UserProfile;
          setProfile(data);
          setWishlist(data.wishlist || []);
          try {
            // Cache only minimal non-sensitive UI fields in tab-scoped sessionStorage
            const minimalUiCache = {
              uid: data.uid || user.uid,
              displayName: data.displayName || '',
              role: data.role || 'customer',
              wishlist: Array.isArray(data.wishlist) ? data.wishlist : [],
            };
            window.sessionStorage.setItem(
              `balitrava_profile_${user.uid}`,
              JSON.stringify(minimalUiCache)
            );
          } catch {
            // Ignore cache errors
          }
        }
        setLoading(false);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          console.warn('[AuthContext] Firestore daily read quota exceeded; using cached user profile.');
        } else {
          console.error('AuthContext profile error:', error);
        }
        setLoading(false);
      }
    );

    return unsubscribeProfile;
  }, [user]);

  return (
    <AuthContext.Provider value={{ user, profile, loading, wishlist }}>
      {children}
    </AuthContext.Provider>
  );
};
