import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '../../lib/convexDb';
import { neutralizeCsvCell } from '../../lib/htmlSanitizer';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BadgePercent,
  Briefcase,
  CheckCircle2,
  Crown,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db } from '../../lib/convexDb';
import { Booking, Tour, UserProfile, UserRole } from '../../types';
import {
  cn,
  getEffectiveUserRole,
  isSuperAdminUser,
} from '../../lib/utils';

export type RoleCategoryFilter = 'all' | UserRole;

interface UserManagerProps {
  users: UserProfile[];
  setUsers: (u: UserProfile[]) => void;
  onDeleteUser: (u: UserProfile) => Promise<void> | void;
  roleFilter?: UserRole;
  allTours?: Tour[];
  bookings?: Booking[];
  currentUserProfile?: UserProfile | null;
  resetForm: () => void;
  setFormData: (f: any) => void;
  formData: any;
  setActiveMenu: (m: any) => void;
  setTourSupplierFilter?: (supplierId: string | null) => void;
}

interface RoleMeta {
  id: UserRole;
  label: string;
  pluralLabel: string;
  menuId: string;
  shortDesc: string;
  badgeClass: string;
  icon: React.ComponentType<{ className?: string }>;
  rank: number;
}

export const ROLE_CATEGORIES: Record<UserRole, RoleMeta> = {
  superadmin: {
    id: 'superadmin',
    label: 'Superadmin',
    pluralLabel: 'Superadmins',
    menuId: 'users-superadmins',
    shortDesc: 'Root system ownership, security rules & role governance',
    badgeClass: 'bg-[#163326] text-white border-[#163326]',
    icon: ShieldAlert,
    rank: 1,
  },
  admin: {
    id: 'admin',
    label: 'Admin',
    pluralLabel: 'Administrators',
    menuId: 'users-admins',
    shortDesc: 'Operations, booking dispatch, inventory & content management',
    badgeClass: 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]',
    icon: ShieldCheck,
    rank: 2,
  },
  supplier: {
    id: 'supplier',
    label: 'Supplier',
    pluralLabel: 'Suppliers',
    menuId: 'users-suppliers',
    shortDesc: 'Tour operators, activity vendors & payout partners',
    badgeClass: 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]',
    icon: Store,
    rank: 3,
  },
  agent: {
    id: 'agent',
    label: 'Agent',
    pluralLabel: 'Agents',
    menuId: 'users-agents',
    shortDesc: 'Wholesale travel agencies & B2B booking partners',
    badgeClass: 'bg-[#EEF3F8] text-[#285582] border-[#C9D9E8]',
    icon: Briefcase,
    rank: 4,
  },
  customer: {
    id: 'customer',
    label: 'Customer',
    pluralLabel: 'Customers',
    menuId: 'users-customers',
    shortDesc: 'Registered travelers, direct guests & itinerary planners',
    badgeClass: 'bg-[#FAF7F2] text-[#4E5D54] border-[#E6DDD0]',
    icon: Users,
    rank: 5,
  },
};

const ROLE_ORDER: UserRole[] = ['superadmin', 'admin', 'supplier', 'agent', 'customer'];

const UserAvatar = ({
  user,
  size = 'md',
}: {
  user: Partial<UserProfile>;
  size?: 'sm' | 'md' | 'lg';
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const effectiveRole = getEffectiveUserRole(user);
  const initials = useMemo(() => {
    const source = (user.displayName || user.companyName || user.email || 'U').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [user.displayName, user.companyName, user.email]);

  const sizeClasses =
    size === 'lg'
      ? 'h-11 w-11 text-sm'
      : size === 'sm'
      ? 'h-8 w-8 text-xs'
      : 'h-9 w-9 text-xs';

  const hasValidPhoto =
    Boolean(user.photoURL) &&
    !imgFailed &&
    !String(user.photoURL).includes('ui-avatars.com');

  if (hasValidPhoto) {
    return (
      <img
        src={user.photoURL}
        alt={user.displayName || user.email || 'User avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={cn(
          sizeClasses,
          'rounded-[8px] object-cover border border-[#E6DDD0] shrink-0 bg-[#FAF7F2]'
        )}
      />
    );
  }

  return (
    <div
      className={cn(
        sizeClasses,
        'rounded-[8px] font-bold flex items-center justify-center shrink-0 border select-none',
        effectiveRole === 'superadmin'
          ? 'bg-[#163326] text-white border-[#163326]'
          : effectiveRole === 'admin'
          ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
          : effectiveRole === 'supplier'
          ? 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
          : effectiveRole === 'agent'
          ? 'bg-[#EEF3F8] text-[#285582] border-[#C9D9E8]'
          : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0]'
      )}
    >
      {initials}
    </div>
  );
};

function formatJoinDate(ts: any): string {
  if (!ts) return '—';
  try {
    const d =
      typeof ts?.toDate === 'function'
        ? ts.toDate()
        : ts?.seconds
        ? new Date(ts.seconds * 1000)
        : new Date(ts);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  } catch {
    return '—';
  }
}

const UserManager: React.FC<UserManagerProps> = ({
  users,
  setUsers,
  onDeleteUser,
  roleFilter,
  allTours = [],
  bookings = [],
  currentUserProfile,
  resetForm,
  setFormData,
  formData,
  setActiveMenu,
  setTourSupplierFilter,
}) => {
  const [loading, setLoading] = useState(false);
  const [activeCategory, setActiveCategory] = useState<RoleCategoryFilter>(roleFilter || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'suspended'>('all');
  const [sortBy, setSortBy] = useState<'hierarchy' | 'newest' | 'name' | 'activity'>('hierarchy');
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [newUser, setNewUser] = useState<Partial<UserProfile>>({
    role: roleFilter || 'customer',
    status: 'active',
    displayName: '',
    email: '',
    companyName: '',
    phoneNumber: '',
    country: '',
    commissionRate: 15,
    discountRate: 10,
  });
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);

  // Sync active category tab when sidebar menu changes roleFilter
  useEffect(() => {
    setActiveCategory(roleFilter || 'all');
    setNewUser((prev) => ({
      ...prev,
      role: roleFilter || (prev.role as UserRole) || 'customer',
    }));
  }, [roleFilter]);

  // Live subscription to Firestore users collection
  useEffect(() => {
    const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        setUsers(
          snapshot.docs.map((docSnap) => ({
            uid: docSnap.id,
            ...docSnap.data(),
          })) as UserProfile[]
        );
      },
      (err) => {
        console.warn('Users snapshot fallback:', err);
      }
    );
    return unsubscribe;
  }, [setUsers]);

  const currentViewerIsSuperAdmin = useMemo(
    () =>
      isSuperAdminUser(currentUserProfile) ||
      isSuperAdminUser({ email: auth.currentUser?.email }) ||
      currentUserProfile?.role === 'superadmin',
    [currentUserProfile]
  );

  // Sync superadminEmails and adminEmails to settings/access so Firestore Security Rules
  // immediately grant full root/admin permissions even before a new Superadmin's first sign-in.
  const syncAccessControlRegistry = async (
    list: UserProfile[],
    extraEmail?: string,
    extraRole?: UserRole
  ) => {
    try {
      const superSet = new Set<string>();
      const adminSet = new Set<string>();

      list.forEach((u) => {
        const em = (u.email || '').trim().toLowerCase();
        if (!em) return;
        const eff = getEffectiveUserRole(u);
        if (eff === 'superadmin') {
          superSet.add(em);
        } else if (eff === 'admin') {
          adminSet.add(em);
        }
      });

      if (extraEmail) {
        const cleanExtra = extraEmail.trim().toLowerCase();
        if (extraRole === 'superadmin') {
          superSet.add(cleanExtra);
          adminSet.delete(cleanExtra);
        } else if (extraRole === 'admin') {
          adminSet.add(cleanExtra);
          superSet.delete(cleanExtra);
        } else if (extraRole) {
          adminSet.delete(cleanExtra);
          superSet.delete(cleanExtra);
        }
      }

      await setDoc(
        doc(db, 'settings', 'access'),
        {
          superadminEmails: Array.from(superSet),
          adminEmails: Array.from(adminSet),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Could not sync settings/access registry:', err);
    }
  };

  useEffect(() => {
    if (users.length > 0 && currentViewerIsSuperAdmin) {
      void syncAccessControlRegistry(users);
    }
  }, [users.length, currentViewerIsSuperAdmin]);

  // Compute per-user stats (assigned tours for suppliers, bookings & spend for customers/agents)
  const userStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { tours: Tour[]; bookingsCount: number; totalSpend: number }
    >();

    users.forEach((u) => {
      map.set(u.uid, { tours: [], bookingsCount: 0, totalSpend: 0 });
    });

    allTours.forEach((t) => {
      if (t.supplierId && map.has(t.supplierId)) {
        map.get(t.supplierId)!.tours.push(t);
      }
    });

    bookings.forEach((b) => {
      const uid = b.userId || b.bookedBy?.uid;
      if (uid && map.has(uid)) {
        const entry = map.get(uid)!;
        entry.bookingsCount += 1;
        if (b.status !== 'cancelled') {
          entry.totalSpend += Number(b.totalAmount || 0);
        }
      } else if (b.customerData?.email) {
        const matchedUser = users.find(
          (u) => (u.email || '').toLowerCase() === (b.customerData?.email || '').toLowerCase()
        );
        if (matchedUser && map.has(matchedUser.uid)) {
          const entry = map.get(matchedUser.uid)!;
          entry.bookingsCount += 1;
          if (b.status !== 'cancelled') {
            entry.totalSpend += Number(b.totalAmount || 0);
          }
        }
      }
    });

    return map;
  }, [users, allTours, bookings]);

  // Role category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<RoleCategoryFilter, number> = {
      all: users.length,
      superadmin: 0,
      admin: 0,
      supplier: 0,
      agent: 0,
      customer: 0,
    };

    users.forEach((u) => {
      const eff = getEffectiveUserRole(u);
      counts[eff] = (counts[eff] || 0) + 1;
    });

    return counts;
  }, [users]);

  const pendingCount = useMemo(
    () => users.filter((u) => u.status === 'pending').length,
    [users]
  );

  // Filtered and sorted users
  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = users.filter((u) => {
      const effRole = getEffectiveUserRole(u);
      if (activeCategory !== 'all' && effRole !== activeCategory) {
        return false;
      }

      const st = u.status || 'active';
      if (statusFilter !== 'all' && st !== statusFilter) {
        return false;
      }

      if (q) {
        const haystack = [
          u.displayName,
          u.email,
          u.companyName,
          u.phoneNumber,
          u.country,
          u.uid,
          effRole,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'hierarchy') {
        const rankA = ROLE_CATEGORIES[getEffectiveUserRole(a)]?.rank ?? 99;
        const rankB = ROLE_CATEGORIES[getEffectiveUserRole(b)]?.rank ?? 99;
        if (rankA !== rankB) return rankA - rankB;
        return (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');
      }
      if (sortBy === 'name') {
        return (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');
      }
      if (sortBy === 'activity') {
        const statA = userStatsMap.get(a.uid);
        const statB = userStatsMap.get(b.uid);
        const scoreA = (statA?.tours.length || 0) * 10 + (statA?.bookingsCount || 0);
        const scoreB = (statB?.tours.length || 0) * 10 + (statB?.bookingsCount || 0);
        return scoreB - scoreA;
      }
      // newest
      const timeA = a.createdAt?.seconds ? a.createdAt.seconds : 0;
      const timeB = b.createdAt?.seconds ? b.createdAt.seconds : 0;
      return timeB - timeA;
    });
  }, [users, activeCategory, statusFilter, searchQuery, sortBy, userStatsMap]);

  const handleCategorySelect = (cat: RoleCategoryFilter) => {
    setActiveCategory(cat);
    if (cat === 'all') {
      setActiveMenu('users');
    } else {
      setActiveMenu(ROLE_CATEGORIES[cat].menuId);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.email?.trim() || !newUser.displayName?.trim()) {
      setNotice({ type: 'error', message: 'Full name and email address are required.' });
      return;
    }

    const chosenRole: UserRole = (newUser.role as UserRole) || 'customer';
    const cleanEmail = newUser.email.trim().toLowerCase();
    const trimmedPassword = newUserPassword.trim();

    if (trimmedPassword && trimmedPassword.length < 8) {
      setNotice({
        type: 'error',
        message: 'Convex login password must be at least 8 characters long.',
      });
      return;
    }

    setLoading(true);
    setNotice(null);

    try {
      // If a login password is provided, provision directly via Convex Auth Admin API
      if (trimmedPassword) {
        const idToken = await auth.currentUser?.getIdToken();
        const apiRes = await fetch('/api/admin/users/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            email: cleanEmail,
            password: trimmedPassword,
            displayName: newUser.displayName.trim(),
            role: chosenRole,
            status: newUser.status || 'active',
            companyName: (newUser.companyName || '').trim(),
            phoneNumber: (newUser.phoneNumber || '').trim(),
            country: (newUser.country || '').trim(),
            commissionRate:
              chosenRole === 'supplier' ? Number(newUser.commissionRate ?? 15) : 0,
            discountRate:
              chosenRole === 'agent' ? Number(newUser.discountRate ?? 10) : 0,
          }),
        });

        const apiData = await apiRes.json().catch(() => ({}));
        if (!apiRes.ok) {
          throw new Error(apiData?.error || 'Failed to provision Convex Auth account.');
        }

        setIsAddingUser(false);
        setNewUserPassword('');
        setShowNewUserPassword(false);
        setNotice({
          type: 'success',
          message: `${ROLE_CATEGORIES[chosenRole].label} account ${cleanEmail} is live in Convex Auth and can sign in immediately.`,
        });
      } else {
        // Profile-only creation / promotion (auto-links when the user signs up via Convex Auth)
        const matchingUsers = users.filter(
          (u) => (u.email || '').trim().toLowerCase() === cleanEmail
        );

        if (matchingUsers.length > 0) {
          const primaryDoc =
            matchingUsers.find(
              (u) => !u.uid.startsWith('u_') && !u.uid.startsWith('user_')
            ) || matchingUsers[0];

          await updateDoc(doc(db, 'users', primaryDoc.uid), {
            displayName: newUser.displayName.trim() || primaryDoc.displayName,
            email: cleanEmail,
            role: chosenRole,
            isSuperAdmin: chosenRole === 'superadmin',
            status: newUser.status || 'active',
            companyName:
              (newUser.companyName || '').trim() || primaryDoc.companyName || '',
            phoneNumber:
              (newUser.phoneNumber || '').trim() || primaryDoc.phoneNumber || '',
            country: (newUser.country || '').trim() || primaryDoc.country || '',
            commissionRate:
              chosenRole === 'supplier'
                ? Number(newUser.commissionRate ?? primaryDoc.commissionRate ?? 15)
                : Number(primaryDoc.commissionRate ?? 0),
            discountRate:
              chosenRole === 'agent'
                ? Number(newUser.discountRate ?? primaryDoc.discountRate ?? 10)
                : Number(primaryDoc.discountRate ?? 0),
            updatedAt: serverTimestamp(),
          });

          for (const dup of matchingUsers) {
            if (
              dup.uid !== primaryDoc.uid &&
              (dup.uid.startsWith('u_') || dup.uid.startsWith('user_'))
            ) {
              try {
                await deleteDoc(doc(db, 'users', dup.uid));
              } catch (cleanupErr) {
                console.warn('Could not remove duplicate user doc:', cleanupErr);
              }
            }
          }

          await syncAccessControlRegistry(users, cleanEmail, chosenRole);

          setIsAddingUser(false);
          setNotice({
            type: 'success',
            message: `Existing account ${cleanEmail} has been upgraded to ${ROLE_CATEGORIES[chosenRole].label}.`,
          });
        } else {
          const tempId = `u_${Math.random().toString(36).slice(2, 11)}`;
          const payload: Record<string, any> = {
            uid: tempId,
            displayName: newUser.displayName.trim(),
            email: cleanEmail,
            role: chosenRole,
            isSuperAdmin: chosenRole === 'superadmin',
            status: newUser.status || 'active',
            companyName: (newUser.companyName || '').trim(),
            phoneNumber: (newUser.phoneNumber || '').trim(),
            country: (newUser.country || '').trim(),
            commissionRate:
              chosenRole === 'supplier' ? Number(newUser.commissionRate ?? 15) : 0,
            discountRate:
              chosenRole === 'agent' ? Number(newUser.discountRate ?? 10) : 0,
            photoURL: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          await setDoc(doc(db, 'users', tempId), payload);
          await syncAccessControlRegistry(users, cleanEmail, chosenRole);

          setIsAddingUser(false);
          setNotice({
            type: 'success',
            message: `Created ${ROLE_CATEGORIES[chosenRole].label} profile for ${payload.displayName} (${payload.email}). Full permissions will automatically link when they sign in.`,
          });
        }
      }

      setNewUser({
        role: activeCategory === 'all' ? 'customer' : activeCategory,
        status: 'active',
        displayName: '',
        email: '',
        companyName: '',
        phoneNumber: '',
        country: '',
        commissionRate: 15,
        discountRate: 10,
      });
      setNewUserPassword('');
      setShowNewUserPassword(false);
    } catch (error: any) {
      console.error('Error creating user:', error);
      setNotice({
        type: 'error',
        message: error?.message || 'Failed to create user profile.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;

    const chosenRole = editingUser.role;
    setLoading(true);
    setNotice(null);
    try {
      await updateDoc(doc(db, 'users', editingUser.uid), {
        displayName: (editingUser.displayName || '').trim(),
        role: chosenRole,
        isSuperAdmin: chosenRole === 'superadmin',
        status: editingUser.status || 'active',
        commissionRate: Number(editingUser.commissionRate || 0),
        discountRate: Number(editingUser.discountRate || 0),
        companyName: editingUser.companyName || '',
        publicEmail: editingUser.publicEmail || '',
        taxId: editingUser.taxId || '',
        phoneNumber: editingUser.phoneNumber || '',
        country: editingUser.country || '',
        website: editingUser.website || '',
        instagramUrl: editingUser.instagramUrl || '',
        facebookUrl: editingUser.facebookUrl || '',
        twitterUrl: editingUser.twitterUrl || '',
        tiktokUrl: editingUser.tiktokUrl || '',
        bio: editingUser.bio || '',
        payoutMethod: editingUser.payoutMethod || null,
        updatedAt: serverTimestamp(),
      });

      // Also sync any duplicate documents with the same email so Firebase Auth UID doc stays in sync
      if (editingUser.email) {
        const cleanEmail = editingUser.email.trim().toLowerCase();
        const sameEmailDocs = users.filter(
          (u) =>
            u.uid !== editingUser.uid &&
            (u.email || '').trim().toLowerCase() === cleanEmail
        );
        for (const other of sameEmailDocs) {
          await updateDoc(doc(db, 'users', other.uid), {
            role: chosenRole,
            isSuperAdmin: chosenRole === 'superadmin',
            status: editingUser.status || 'active',
            updatedAt: serverTimestamp(),
          });
        }
        await syncAccessControlRegistry(users, cleanEmail, chosenRole);
      }

      setNotice({
        type: 'success',
        message: `Updated ${editingUser.displayName || editingUser.email} (${ROLE_CATEGORIES[chosenRole]?.label || chosenRole}).`,
      });
      setEditingUser(null);
    } catch (error: any) {
      console.error('Error updating user:', error);
      setNotice({
        type: 'error',
        message: error?.message || 'Failed to update user profile.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleQuickRoleChange = async (user: UserProfile, nextRole: UserRole) => {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        role: nextRole,
        isSuperAdmin: nextRole === 'superadmin',
        updatedAt: serverTimestamp(),
      });

      // Sync any duplicate docs with the same email & update settings/access
      if (user.email) {
        const cleanEmail = user.email.trim().toLowerCase();
        const sameEmailDocs = users.filter(
          (u) =>
            u.uid !== user.uid &&
            (u.email || '').trim().toLowerCase() === cleanEmail
        );
        for (const other of sameEmailDocs) {
          await updateDoc(doc(db, 'users', other.uid), {
            role: nextRole,
            isSuperAdmin: nextRole === 'superadmin',
            updatedAt: serverTimestamp(),
          });
        }
        await syncAccessControlRegistry(users, cleanEmail, nextRole);
      }

      setNotice({
        type: 'success',
        message: `Changed ${user.displayName || user.email} role to ${ROLE_CATEGORIES[nextRole].label}.`,
      });
    } catch (err: any) {
      console.error('Failed to change user role:', err);
      setNotice({
        type: 'error',
        message: err?.message || 'Failed to update user role.',
      });
    }
  };

  const handleQuickStatusChange = async (
    user: UserProfile,
    nextStatus: UserProfile['status']
  ) => {
    if (isSuperAdminUser(user) && nextStatus === 'suspended') {
      setNotice({
        type: 'error',
        message: 'Superadmin accounts cannot be suspended.',
      });
      return;
    }
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setNotice({
        type: 'success',
        message: `Updated ${user.displayName || user.email} status to ${nextStatus}.`,
      });
    } catch (err: any) {
      console.error('Failed to update status:', err);
      setNotice({
        type: 'error',
        message: err?.message || 'Failed to update account status.',
      });
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'UID',
      'Name',
      'Email',
      'Category / Role',
      'Status',
      'Company',
      'Phone',
      'Country',
      'Commission (%)',
      'Discount (%)',
      'Tours Count',
      'Bookings Count',
      'Joined Date',
    ];

    const rows = filteredUsers.map((u) => {
      const effRole = getEffectiveUserRole(u);
      const stats = userStatsMap.get(u.uid);
      return [
        u.uid,
        u.displayName || '',
        u.email || '',
        ROLE_CATEGORIES[effRole]?.label || effRole,
        u.status || 'active',
        u.companyName || '',
        u.phoneNumber || '',
        u.country || '',
        effRole === 'supplier' ? String(u.commissionRate ?? 0) : '',
        effRole === 'agent' ? String(u.discountRate ?? 0) : '',
        String(stats?.tours.length ?? 0),
        String(stats?.bookingsCount ?? 0),
        formatJoinDate(u.createdAt),
      ];
    });

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => neutralizeCsvCell(cell)).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `users-${activeCategory}-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const activeCategoryMeta =
    activeCategory !== 'all' ? ROLE_CATEGORIES[activeCategory] : null;

  return (
    <div className="space-y-6">
      {/* Header Zone */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#15231C] tracking-tight">
            {activeCategoryMeta
              ? `${activeCategoryMeta.pluralLabel} Directory`
              : 'User Management'}
          </h1>
          <p className="text-sm text-[#64756B]">
            {activeCategoryMeta
              ? activeCategoryMeta.shortDesc
              : 'Manage Superadmins, Administrators, Suppliers, Wholesale Agents, and Customer accounts.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setActiveMenu('access-roles')}
            className="bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] px-3.5 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Shield className="h-4 w-4 text-[#163326]" />
            Role Permissions
          </button>
          <button
            type="button"
            disabled={filteredUsers.length === 0}
            onClick={handleExportCsv}
            className="bg-white hover:bg-[#FAF7F2] text-[#15231C] border border-[#E6DDD0] px-3.5 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-[#163326]" />
            Export CSV
          </button>
          {activeCategory !== 'superadmin' && (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setNewUser({
                  role: 'superadmin',
                  status: 'active',
                  displayName: '',
                  email: '',
                  companyName: '',
                  phoneNumber: '',
                  country: '',
                  commissionRate: 15,
                  discountRate: 10,
                });
                setIsAddingUser(true);
              }}
              className="bg-[#FAF7F2] hover:bg-[#163326] text-[#163326] hover:text-white border border-[#163326]/30 px-3.5 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Crown className="h-4 w-4" />
              + Add Superadmin
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setNewUser({
                role: activeCategory === 'all' ? 'customer' : activeCategory,
                status: 'active',
                displayName: '',
                email: '',
                companyName: '',
                phoneNumber: '',
                country: '',
                commissionRate: 15,
                discountRate: 10,
              });
              setIsAddingUser(true);
            }}
            className="bg-[#163326] hover:bg-[#1E4433] text-white px-4 py-2.5 rounded-[8px] font-semibold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            Add {activeCategoryMeta ? activeCategoryMeta.label : 'User'}
          </button>
        </div>
      </div>

      {/* Inline Feedback Notice */}
      {notice && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 px-4 py-3 rounded-[8px] border text-xs font-medium',
            notice.type === 'success'
              ? 'bg-[#E9F5EE] border-[#C4E2D0] text-[#1F5E3B]'
              : 'bg-[#FDF2F2] border-[#F2D5D3] text-[#9E3B33]'
          )}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-[6px] hover:bg-black/5 transition-colors"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 5-Category KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {ROLE_ORDER.map((roleKey) => {
          const meta = ROLE_CATEGORIES[roleKey];
          const IconComp = meta.icon;
          const isSelected = activeCategory === roleKey;
          const count = categoryCounts[roleKey] || 0;

          return (
            <button
              key={roleKey}
              type="button"
              onClick={() =>
                handleCategorySelect(isSelected ? 'all' : roleKey)
              }
              className={cn(
                'text-left p-4 rounded-[10px] border transition-colors flex flex-col justify-between gap-3 cursor-pointer',
                isSelected
                  ? 'bg-[#163326] text-white border-[#163326]'
                  : 'bg-white text-[#15231C] border-[#E6DDD0] hover:border-[#163326]/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={cn(
                    'text-xs font-semibold',
                    isSelected ? 'text-white/85' : 'text-[#64756B]'
                  )}
                >
                  {meta.pluralLabel}
                </span>
                <div
                  className={cn(
                    'h-7 w-7 rounded-[6px] flex items-center justify-center shrink-0',
                    isSelected
                      ? 'bg-white/15 text-white'
                      : 'bg-[#FAF7F2] text-[#163326] border border-[#E6DDD0]'
                  )}
                >
                  <IconComp className="h-3.5 w-3.5" />
                </div>
              </div>
              <div>
                <div className="text-2xl font-bold tracking-tight tabular-nums">
                  {count}
                </div>
                <p
                  className={cn(
                    'text-[11px] mt-0.5 line-clamp-1',
                    isSelected ? 'text-white/75' : 'text-[#64756B]'
                  )}
                >
                  {roleKey === 'superadmin'
                    ? 'Root & security access'
                    : roleKey === 'admin'
                    ? 'Platform operations'
                    : roleKey === 'supplier'
                    ? 'Tour & activity operators'
                    : roleKey === 'agent'
                    ? 'Wholesale B2B resellers'
                    : 'Direct guest accounts'}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Category Filter Tabs + Search & Filter Controls */}
      <div className="bg-white p-4 rounded-[10px] border border-[#E6DDD0] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Segmented Role Tabs */}
          <div className="flex items-center gap-1 p-1 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => handleCategorySelect('all')}
              className={cn(
                'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                activeCategory === 'all'
                  ? 'bg-[#163326] text-white'
                  : 'text-[#64756B] hover:text-[#15231C]'
              )}
            >
              <span>All Users</span>
              <span
                className={cn(
                  'text-[11px] tabular-nums',
                  activeCategory === 'all' ? 'text-white/80' : 'text-[#64756B]'
                )}
              >
                ({categoryCounts.all})
              </span>
            </button>

            {ROLE_ORDER.map((roleKey) => {
              const meta = ROLE_CATEGORIES[roleKey];
              const isTabActive = activeCategory === roleKey;
              return (
                <button
                  key={roleKey}
                  type="button"
                  onClick={() => handleCategorySelect(roleKey)}
                  className={cn(
                    'px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer',
                    isTabActive
                      ? 'bg-[#163326] text-white'
                      : 'text-[#64756B] hover:text-[#15231C]'
                  )}
                >
                  <span>{meta.label}</span>
                  <span
                    className={cn(
                      'text-[11px] tabular-nums',
                      isTabActive ? 'text-white/80' : 'text-[#64756B]'
                    )}
                  >
                    ({categoryCounts[roleKey] || 0})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search, Status Filter & Sort */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
            <div className="relative flex-1 sm:w-64">
              <Search className="h-4 w-4 text-[#64756B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, company..."
                className="w-full pl-9 pr-8 py-2 bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] text-xs text-[#15231C] placeholder:text-[#64756B] focus:bg-white focus:border-[#163326] outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64756B] hover:text-[#15231C]"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-3 py-2 bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] text-xs font-semibold text-[#15231C] focus:bg-white focus:border-[#163326] outline-none transition-colors"
              aria-label="Filter by account status"
            >
              <option value="all">
                All Status ({users.length})
              </option>
              <option value="active">Active</option>
              <option value="pending">
                Pending ({pendingCount})
              </option>
              <option value="suspended">Suspended</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-3 py-2 bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] text-xs font-semibold text-[#15231C] focus:bg-white focus:border-[#163326] outline-none transition-colors"
              aria-label="Sort users"
            >
              <option value="hierarchy">Sort: Role Hierarchy</option>
              <option value="newest">Sort: Newest First</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="activity">Sort: Most Active</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main High-Density User Table */}
      <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-[#FAF7F2] border-b border-[#E6DDD0]">
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B]">
                  User Account
                </th>
                <th className="px-4 py-3.5 text-xs font-semibold text-[#64756B]">
                  Category / Role
                </th>
                <th className="px-4 py-3.5 text-xs font-semibold text-[#64756B]">
                  Status
                </th>
                <th className="px-4 py-3.5 text-xs font-semibold text-[#64756B]">
                  Terms &amp; Activity
                </th>
                <th className="px-4 py-3.5 text-xs font-semibold text-[#64756B] text-right">
                  Joined
                </th>
                <th className="px-5 py-3.5 text-xs font-semibold text-[#64756B] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6DDD0]/70">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-14 text-center">
                    <div className="max-w-sm mx-auto space-y-2">
                      <Users className="h-8 w-8 text-[#64756B]/50 mx-auto" />
                      <p className="text-sm font-bold text-[#15231C]">
                        No matching user accounts
                      </p>
                      <p className="text-xs text-[#64756B]">
                        Try clearing your search or status filter, or create a new{' '}
                        {activeCategoryMeta
                          ? activeCategoryMeta.label.toLowerCase()
                          : 'user'}{' '}
                        profile.
                      </p>
                      <div className="pt-2 flex items-center justify-center gap-2">
                        {(searchQuery || statusFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setStatusFilter('all');
                            }}
                            className="px-3 py-1.5 rounded-[8px] border border-[#E6DDD0] bg-[#FAF7F2] text-xs font-semibold text-[#15231C] hover:bg-[#E6DDD0]/50 transition-colors"
                          >
                            Reset Filters
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsAddingUser(true)}
                          className="px-3.5 py-1.5 rounded-[8px] bg-[#163326] text-white text-xs font-semibold hover:bg-[#1E4433] transition-colors"
                        >
                          + Add User
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const effRole = getEffectiveUserRole(u);
                  const roleMeta = ROLE_CATEGORIES[effRole];
                  const stats = userStatsMap.get(u.uid) || {
                    tours: [],
                    bookingsCount: 0,
                    totalSpend: 0,
                  };
                  const statusVal = u.status || 'active';
                  const targetIsSuperAdmin = effRole === 'superadmin';

                  return (
                    <tr
                      key={u.uid}
                      className="hover:bg-[#FAF7F2]/60 transition-colors group"
                    >
                      {/* User Account Identity */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <UserAvatar user={u} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-bold text-[#15231C] truncate">
                                {u.displayName || 'Unnamed User'}
                              </p>
                              {u.companyName && (
                                <span className="text-xs text-[#64756B] truncate">
                                  · {u.companyName}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64756B] mt-0.5">
                              <span className="truncate">{u.email || 'No email'}</span>
                              {u.phoneNumber && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{u.phoneNumber}</span>
                                </>
                              )}
                              {u.country && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{u.country}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Category / Role Selector */}
                      <td className="px-4 py-3.5">
                        <div className="inline-flex items-center">
                          <select
                            value={effRole}
                            disabled={targetIsSuperAdmin && !currentViewerIsSuperAdmin}
                            onChange={(e) =>
                              void handleQuickRoleChange(u, e.target.value as UserRole)
                            }
                            aria-label={`Change role for ${u.displayName || u.email}`}
                            className={cn(
                              'px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition-colors cursor-pointer focus:outline-none disabled:opacity-75 disabled:cursor-not-allowed',
                              roleMeta.badgeClass
                            )}
                          >
                            <option
                              value="superadmin"
                              className="bg-white text-[#15231C]"
                              disabled={!currentViewerIsSuperAdmin}
                            >
                              Superadmin
                            </option>
                            <option value="admin" className="bg-white text-[#15231C]">
                              Admin
                            </option>
                            <option value="supplier" className="bg-white text-[#15231C]">
                              Supplier
                            </option>
                            <option value="agent" className="bg-white text-[#15231C]">
                              Agent
                            </option>
                            <option value="customer" className="bg-white text-[#15231C]">
                              Customer
                            </option>
                          </select>
                        </div>
                      </td>

                      {/* Account Status */}
                      <td className="px-4 py-3.5">
                        <select
                          value={statusVal}
                          disabled={targetIsSuperAdmin && !currentViewerIsSuperAdmin}
                          onChange={(e) =>
                            void handleQuickStatusChange(
                              u,
                              e.target.value as UserProfile['status']
                            )
                          }
                          aria-label={`Change status for ${u.displayName || u.email}`}
                          className={cn(
                            'px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition-colors cursor-pointer focus:outline-none',
                            statusVal === 'active'
                              ? 'bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]'
                              : statusVal === 'pending'
                              ? 'bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]'
                              : 'bg-[#FDF2F2] text-[#9E3B33] border-[#F2D5D3]'
                          )}
                        >
                          <option value="active" className="bg-white text-[#15231C]">
                            Active
                          </option>
                          <option value="pending" className="bg-white text-[#15231C]">
                            Pending
                          </option>
                          <option value="suspended" className="bg-white text-[#15231C]">
                            Suspended
                          </option>
                        </select>
                      </td>

                      {/* Commercial Terms & Activity */}
                      <td className="px-4 py-3.5">
                        {effRole === 'superadmin' && (
                          <div className="text-xs text-[#15231C]">
                            <span className="font-semibold">Root Access</span>
                            <span className="text-[#64756B]"> · All system permissions</span>
                          </div>
                        )}

                        {effRole === 'admin' && (
                          <div className="text-xs text-[#15231C]">
                            <span className="font-semibold">Operations Admin</span>
                            <span className="text-[#64756B]"> · Dispatch &amp; catalog</span>
                          </div>
                        )}

                        {effRole === 'supplier' && (
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-bold text-[#15231C] tabular-nums">
                                {u.commissionRate ?? 10}% Fee
                              </span>
                              <span className="text-[#64756B]">·</span>
                              <span className="font-semibold text-[#163326] tabular-nums">
                                {stats.tours.length}{' '}
                                {stats.tours.length === 1 ? 'Tour' : 'Tours'}
                              </span>
                              {u.payoutMethod?.type && (
                                <>
                                  <span className="text-[#64756B]">·</span>
                                  <span className="text-[#64756B] capitalize">
                                    {u.payoutMethod.type.replace('_', ' ')}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {stats.tours.length > 0 ? (
                                <>
                                  {setTourSupplierFilter && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTourSupplierFilter(u.uid);
                                        setActiveMenu('all-tours');
                                      }}
                                      className="text-[11px] font-semibold text-[#163326] hover:underline flex items-center gap-1"
                                    >
                                      View Supplier Tours
                                      <ExternalLink className="h-3 w-3" />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    resetForm();
                                    setFormData({
                                      ...formData,
                                      supplierId: u.uid,
                                      supplierName: u.companyName || u.displayName,
                                    });
                                    setActiveMenu('tours');
                                  }}
                                  className="text-[11px] font-semibold text-[#B86B1E] hover:underline"
                                >
                                  + Assign First Tour
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {effRole === 'agent' && (
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-bold text-[#15231C] tabular-nums">
                              {u.discountRate ?? 15}% Discount
                            </span>
                            <span className="text-[#64756B]">·</span>
                            <span className="text-[#64756B] tabular-nums">
                              {stats.bookingsCount}{' '}
                              {stats.bookingsCount === 1 ? 'Booking' : 'Bookings'}
                            </span>
                            {stats.totalSpend > 0 && (
                              <>
                                <span className="text-[#64756B]">·</span>
                                <span className="font-semibold text-[#163326] tabular-nums">
                                  ${stats.totalSpend.toLocaleString()}
                                </span>
                              </>
                            )}
                          </div>
                        )}

                        {effRole === 'customer' && (
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-[#15231C] tabular-nums">
                              {stats.bookingsCount}{' '}
                              {stats.bookingsCount === 1 ? 'Booking' : 'Bookings'}
                            </span>
                            {stats.totalSpend > 0 && (
                              <>
                                <span className="text-[#64756B]">·</span>
                                <span className="font-semibold text-[#163326] tabular-nums">
                                  ${stats.totalSpend.toLocaleString()} spent
                                </span>
                              </>
                            )}
                            {u.wishlist && u.wishlist.length > 0 && (
                              <>
                                <span className="text-[#64756B]">·</span>
                                <span className="text-[#64756B] tabular-nums">
                                  {u.wishlist.length} saved
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Joined Date */}
                      <td className="px-4 py-3.5 text-right text-xs text-[#64756B] tabular-nums whitespace-nowrap">
                        {formatJoinDate(u.createdAt)}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {statusVal === 'pending' && (
                            <button
                              type="button"
                              onClick={() => void handleQuickStatusChange(u, 'active')}
                              className="px-2.5 py-1.5 bg-[#E9F5EE] hover:bg-[#1F5E3B] text-[#1F5E3B] hover:text-white border border-[#C4E2D0] rounded-[6px] text-xs font-semibold transition-colors flex items-center gap-1"
                              title="Approve Account"
                            >
                              <UserCheck className="h-3.5 w-3.5" />
                              Approve
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditingUser({
                                ...u,
                                role: effRole,
                                status: u.status || 'active',
                              })
                            }
                            className="p-2 text-[#15231C] hover:bg-[#FAF7F2] border border-[#E6DDD0] rounded-[6px] transition-colors"
                            title="Edit User & Role Settings"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={targetIsSuperAdmin}
                            onClick={() => void onDeleteUser(u)}
                            className="p-2 text-[#9E3B33] hover:bg-[#FDF2F2] border border-[#E6DDD0] rounded-[6px] transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                            title={
                              targetIsSuperAdmin
                                ? 'Superadmin accounts are protected from deletion'
                                : 'Delete User'
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer Summary */}
        <div className="px-5 py-3 bg-[#FAF7F2] border-t border-[#E6DDD0] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#64756B]">
          <span className="tabular-nums">
            Showing <strong className="text-[#15231C]">{filteredUsers.length}</strong> of{' '}
            <strong className="text-[#15231C]">{users.length}</strong> total accounts
          </span>
          <div className="flex flex-wrap items-center gap-3 tabular-nums">
            <span>Superadmins: {categoryCounts.superadmin}</span>
            <span>·</span>
            <span>Admins: {categoryCounts.admin}</span>
            <span>·</span>
            <span>Suppliers: {categoryCounts.supplier}</span>
            <span>·</span>
            <span>Agents: {categoryCounts.agent}</span>
            <span>·</span>
            <span>Customers: {categoryCounts.customer}</span>
          </div>
        </div>
      </div>

      {/* Add User Modal */}
      <AnimatePresence>
        {isAddingUser && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddingUser(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative w-full max-w-xl bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="px-6 py-5 bg-[#163326] text-white flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-lg font-bold tracking-tight">
                    Create User Account
                  </h3>
                  <p className="text-xs text-white/75 mt-0.5">
                    Assign role category, contact profile, and commercial terms.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddingUser(false)}
                  className="p-1.5 rounded-[8px] text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                <form
                  onSubmit={handleCreateUser}
                  id="create-user-form"
                  className="space-y-5"
                >
                  {/* 5-Category Role Selector */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#64756B]">
                      User Category / Role
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {ROLE_ORDER.map((r) => {
                        const meta = ROLE_CATEGORIES[r];
                        const isSelected = newUser.role === r;
                        const disabled = r === 'superadmin' && !currentViewerIsSuperAdmin;
                        return (
                          <button
                            key={r}
                            type="button"
                            disabled={disabled}
                            onClick={() => setNewUser({ ...newUser, role: r })}
                            className={cn(
                              'py-2.5 px-2.5 rounded-[8px] border text-xs font-semibold transition-colors text-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                              isSelected
                                ? 'bg-[#163326] text-white border-[#163326]'
                                : 'bg-[#FAF7F2] text-[#15231C] border-[#E6DDD0] hover:border-[#163326]/40'
                            )}
                          >
                            {meta.label}
                          </button>
                        );
                      })}
                    </div>
                    {newUser.role && (
                      <p className="text-xs text-[#64756B]">
                        {ROLE_CATEGORIES[newUser.role as UserRole]?.shortDesc}
                      </p>
                    )}
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Full Name / Contact Person *
                      </label>
                      <input
                        required
                        type="text"
                        value={newUser.displayName || ''}
                        onChange={(e) =>
                          setNewUser({ ...newUser, displayName: e.target.value })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                        placeholder="e.g. Made Wijaya"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Email Address *
                      </label>
                      <input
                        required
                        type="email"
                        value={newUser.email || ''}
                        onChange={(e) =>
                          setNewUser({ ...newUser, email: e.target.value })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                        placeholder="user@yourtoursite.com"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B] flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-[#163326]" />
                      Convex Auth Password {newUser.role === 'superadmin' ? '(Recommended for instant login)' : '(Optional)'}
                    </label>
                    <div className="relative">
                      <input
                        type={showNewUserPassword ? 'text' : 'password'}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        minLength={8}
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 pl-3.5 pr-10 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                        placeholder="Min. 8 characters — creates an active Convex Auth user"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewUserPassword((v) => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64756B] hover:text-[#15231C]"
                        aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                      >
                        {showNewUserPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#64756B]">
                      Leave blank to pre-assign role by email (links when they register). Enter a password to immediately create their Convex Auth login.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Company / Organization
                      </label>
                      <input
                        type="text"
                        value={newUser.companyName || ''}
                        onChange={(e) =>
                          setNewUser({ ...newUser, companyName: e.target.value })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                        placeholder="e.g. Bali Adventure Tours"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Phone / WhatsApp
                      </label>
                      <input
                        type="text"
                        value={newUser.phoneNumber || ''}
                        onChange={(e) =>
                          setNewUser({ ...newUser, phoneNumber: e.target.value })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                        placeholder="+62 812..."
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    {(newUser.role === 'supplier' || newUser.role === 'agent') && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-[#64756B]">
                          {newUser.role === 'supplier'
                            ? 'Platform Commission Fee (%)'
                            : 'Wholesale Discount (%)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={
                            newUser.role === 'supplier'
                              ? newUser.commissionRate ?? 15
                              : newUser.discountRate ?? 10
                          }
                          onChange={(e) =>
                            setNewUser({
                              ...newUser,
                              [newUser.role === 'supplier'
                                ? 'commissionRate'
                                : 'discountRate']: Number(e.target.value),
                            })
                          }
                          className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] tabular-nums focus:bg-white focus:border-[#163326] outline-none"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Initial Account Status
                      </label>
                      <select
                        value={newUser.status || 'active'}
                        onChange={(e) =>
                          setNewUser({
                            ...newUser,
                            status: e.target.value as UserProfile['status'],
                          })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      >
                        <option value="active">Active</option>
                        <option value="pending">Pending Approval</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>
                  </div>
                </form>
              </div>

              <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0] flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsAddingUser(false)}
                  className="px-4 py-2.5 bg-white text-[#15231C] border border-[#E6DDD0] rounded-[8px] text-xs font-semibold hover:bg-[#FAF7F2] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="create-user-form"
                  disabled={loading}
                  className="px-5 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {loading ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit User Modal */}
      <AnimatePresence>
        {editingUser && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingUser(null)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              className="relative w-full max-w-2xl bg-white rounded-[10px] border border-[#E6DDD0] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="px-6 py-5 bg-[#163326] text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3.5">
                  <UserAvatar user={editingUser} size="lg" />
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">
                      Edit User Profile &amp; Role
                    </h3>
                    <p className="text-xs text-white/75">
                      {editingUser.email} · UID: {editingUser.uid}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="p-1.5 rounded-[8px] text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-6 overflow-y-auto flex-1">
                <form
                  onSubmit={handleSaveUser}
                  id="edit-user-form"
                  className="space-y-6"
                >
                  {/* 5-Role Selector & Status */}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Category / Access Role
                      </label>
                      <select
                        value={editingUser.role}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            role: e.target.value as UserRole,
                          })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm font-semibold text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      >
                        <option
                          value="superadmin"
                          disabled={!currentViewerIsSuperAdmin}
                        >
                          Superadmin (Root System Owner)
                        </option>
                        <option value="admin">
                          Admin (Operations &amp; Dispatch)
                        </option>
                        <option value="supplier">
                          Supplier (Tour Operator / Partner)
                        </option>
                        <option value="agent">
                          Agent (Wholesale Travel Agency)
                        </option>
                        <option value="customer">
                          Customer (Traveler / Guest)
                        </option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Account Status
                      </label>
                      <select
                        value={editingUser.status || 'active'}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            status: e.target.value as UserProfile['status'],
                          })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm font-semibold text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      >
                        <option value="active">Active</option>
                        <option value="pending">Pending Approval</option>
                        <option value="suspended">Suspended</option>
                      </select>
                    </div>
                  </div>

                  {/* Core Identity Fields */}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Display Name
                      </label>
                      <input
                        type="text"
                        required
                        value={editingUser.displayName || ''}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            displayName: e.target.value,
                          })
                        }
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Company / Organization Name
                      </label>
                      <input
                        type="text"
                        value={editingUser.companyName || ''}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            companyName: e.target.value,
                          })
                        }
                        placeholder="Optional company or agency name"
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Phone / WhatsApp
                      </label>
                      <input
                        type="text"
                        value={editingUser.phoneNumber || ''}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            phoneNumber: e.target.value,
                          })
                        }
                        placeholder="+62..."
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#64756B]">
                        Country / Location
                      </label>
                      <input
                        type="text"
                        value={editingUser.country || ''}
                        onChange={(e) =>
                          setEditingUser({
                            ...editingUser,
                            country: e.target.value,
                          })
                        }
                        placeholder="e.g. Indonesia"
                        className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                      />
                    </div>
                  </div>

                  {/* Supplier Specific Configuration */}
                  {editingUser.role === 'supplier' && (
                    <div className="p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] space-y-4">
                      <div className="flex items-center gap-2.5">
                        <Store className="h-4 w-4 text-[#163326]" />
                        <h4 className="text-sm font-bold text-[#15231C]">
                          Supplier Commercial &amp; Payout Settings
                        </h4>
                      </div>

                      <div className="grid sm:grid-cols-3 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Platform Commission (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editingUser.commissionRate ?? 15}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                commissionRate: Number(e.target.value),
                              })
                            }
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] outline-none"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Public Support Email
                          </label>
                          <input
                            type="email"
                            value={editingUser.publicEmail || ''}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                publicEmail: e.target.value,
                              })
                            }
                            placeholder="support@partner.com"
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm text-[#15231C] focus:border-[#163326] outline-none"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Tax ID / NPWP
                          </label>
                          <input
                            type="text"
                            value={editingUser.taxId || ''}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                taxId: e.target.value,
                              })
                            }
                            placeholder="Tax registration number"
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm text-[#15231C] focus:border-[#163326] outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Website URL
                          </label>
                          <input
                            type="url"
                            value={editingUser.website || ''}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                website: e.target.value,
                              })
                            }
                            placeholder="https://..."
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm text-[#15231C] focus:border-[#163326] outline-none"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Instagram Handle / URL
                          </label>
                          <input
                            type="text"
                            value={editingUser.instagramUrl || ''}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                instagramUrl: e.target.value,
                              })
                            }
                            placeholder="@handle"
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm text-[#15231C] focus:border-[#163326] outline-none"
                          />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#E6DDD0] space-y-3">
                        <div className="flex items-center gap-2">
                          <Wallet className="h-4 w-4 text-[#163326]" />
                          <span className="text-xs font-bold text-[#15231C]">
                            Payout Settlement Method
                          </span>
                        </div>

                        <select
                          value={editingUser.payoutMethod?.type || 'bank_transfer'}
                          onChange={(e) =>
                            setEditingUser({
                              ...editingUser,
                              payoutMethod: {
                                ...(editingUser.payoutMethod || {
                                  type: 'bank_transfer',
                                }),
                                type: e.target.value as any,
                              },
                            })
                          }
                          className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm font-medium text-[#15231C] focus:border-[#163326] outline-none"
                        >
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="paypal">PayPal</option>
                          <option value="other">Other Settlement Method</option>
                        </select>

                        {(!editingUser.payoutMethod ||
                          editingUser.payoutMethod.type === 'bank_transfer') && (
                          <div className="grid sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#64756B]">
                                Bank Name
                              </label>
                              <input
                                type="text"
                                value={editingUser.payoutMethod?.bankName || ''}
                                onChange={(e) =>
                                  setEditingUser({
                                    ...editingUser,
                                    payoutMethod: {
                                      ...editingUser.payoutMethod!,
                                      type: 'bank_transfer',
                                      bankName: e.target.value,
                                    },
                                  })
                                }
                                placeholder="e.g. BCA / Mandiri"
                                className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-xs text-[#15231C] focus:border-[#163326] outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#64756B]">
                                Account Number
                              </label>
                              <input
                                type="text"
                                value={
                                  editingUser.payoutMethod?.accountNumber || ''
                                }
                                onChange={(e) =>
                                  setEditingUser({
                                    ...editingUser,
                                    payoutMethod: {
                                      ...editingUser.payoutMethod!,
                                      type: 'bank_transfer',
                                      accountNumber: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Account number"
                                className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-xs text-[#15231C] tabular-nums focus:border-[#163326] outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] font-semibold text-[#64756B]">
                                Account Holder
                              </label>
                              <input
                                type="text"
                                value={
                                  editingUser.payoutMethod?.accountHolder || ''
                                }
                                onChange={(e) =>
                                  setEditingUser({
                                    ...editingUser,
                                    payoutMethod: {
                                      ...editingUser.payoutMethod!,
                                      type: 'bank_transfer',
                                      accountHolder: e.target.value,
                                    },
                                  })
                                }
                                placeholder="Beneficiary name"
                                className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-xs text-[#15231C] focus:border-[#163326] outline-none"
                              />
                            </div>
                          </div>
                        )}

                        {editingUser.payoutMethod?.type === 'paypal' && (
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#64756B]">
                              PayPal Settlement Email
                            </label>
                            <input
                              type="email"
                              value={editingUser.payoutMethod?.paypalEmail || ''}
                              onChange={(e) =>
                                setEditingUser({
                                  ...editingUser,
                                  payoutMethod: {
                                    ...editingUser.payoutMethod!,
                                    type: 'paypal',
                                    paypalEmail: e.target.value,
                                  },
                                })
                              }
                              placeholder="payouts@partner.com"
                              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-xs text-[#15231C] focus:border-[#163326] outline-none"
                            />
                          </div>
                        )}

                        {editingUser.payoutMethod?.type === 'other' && (
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#64756B]">
                              Settlement Instructions
                            </label>
                            <textarea
                              rows={2}
                              value={editingUser.payoutMethod?.details || ''}
                              onChange={(e) =>
                                setEditingUser({
                                  ...editingUser,
                                  payoutMethod: {
                                    ...editingUser.payoutMethod!,
                                    type: 'other',
                                    details: e.target.value,
                                  },
                                })
                              }
                              className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-xs text-[#15231C] focus:border-[#163326] outline-none"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Agent Specific Configuration */}
                  {editingUser.role === 'agent' && (
                    <div className="p-5 bg-[#FAF7F2] rounded-[10px] border border-[#E6DDD0] space-y-4">
                      <div className="flex items-center gap-2.5">
                        <BadgePercent className="h-4 w-4 text-[#163326]" />
                        <h4 className="text-sm font-bold text-[#15231C]">
                          Wholesale Travel Agent Configuration
                        </h4>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Wholesale Discount Rate (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editingUser.discountRate ?? 10}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                discountRate: Number(e.target.value),
                              })
                            }
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm font-semibold text-[#15231C] tabular-nums focus:border-[#163326] outline-none"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-[#64756B]">
                            Agency Tax / License ID
                          </label>
                          <input
                            type="text"
                            value={editingUser.taxId || ''}
                            onChange={(e) =>
                              setEditingUser({
                                ...editingUser,
                                taxId: e.target.value,
                              })
                            }
                            placeholder="Agency license number"
                            className="w-full bg-white border border-[#E6DDD0] rounded-[8px] py-2 px-3 text-sm text-[#15231C] focus:border-[#163326] outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Internal Notes / Bio */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#64756B]">
                      Profile Bio / Internal Notes
                    </label>
                    <textarea
                      rows={2}
                      value={editingUser.bio || ''}
                      onChange={(e) =>
                        setEditingUser({ ...editingUser, bio: e.target.value })
                      }
                      placeholder="Optional account notes or partner description..."
                      className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] py-2.5 px-3.5 text-sm text-[#15231C] focus:bg-white focus:border-[#163326] outline-none"
                    />
                  </div>
                </form>
              </div>

              <div className="px-6 py-4 bg-[#FAF7F2] border-t border-[#E6DDD0] flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2.5 bg-white text-[#15231C] border border-[#E6DDD0] rounded-[8px] text-xs font-semibold hover:bg-[#FAF7F2] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="edit-user-form"
                  disabled={loading}
                  className="px-5 py-2.5 bg-[#163326] hover:bg-[#1E4433] text-white rounded-[8px] text-xs font-semibold transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {loading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default UserManager;
