import React, { useState, useEffect } from 'react';
import { useOutletContext, useLocation, useNavigate } from 'react-router-dom';
import { 
  User, 
  Mail, 
  Phone, 
  Globe, 
  Calendar, 
  Camera,
  Shield,
  Bell,
  Check,
  Loader2,
  Lock,
  LogOut,
  Wallet
} from 'lucide-react';
import { doc, updateDoc, serverTimestamp } from '../../lib/convexDb';
import { updateProfile, signOut } from '../../lib/convexAuth';
import { auth, db } from '../../lib/convexDb';
import { UserProfile } from '../../types';
import { cn } from '../../lib/utils';

type TabType = 'personal' | 'security' | 'notifications' | 'payout';

export default function Profile() {
  const { user, profile } = useOutletContext<{ user: any; profile: UserProfile }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabType>(
    (location.state as any)?.tab || 'personal'
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

  const [formData, setFormData] = useState({
    displayName: profile?.displayName || '',
    phoneNumber: profile?.phoneNumber || '',
    country: profile?.country || '',
    dateOfBirth: profile?.dateOfBirth || '',
    bio: profile?.bio || ''
  });

  const [payoutData, setPayoutData] = useState({
    type: profile?.payoutMethod?.type || 'bank_transfer' as 'bank_transfer' | 'paypal' | 'other',
    bankName: profile?.payoutMethod?.bankName || '',
    accountNumber: profile?.payoutMethod?.accountNumber || '',
    accountHolder: profile?.payoutMethod?.accountHolder || '',
    paypalEmail: profile?.payoutMethod?.paypalEmail || '',
    details: profile?.payoutMethod?.details || ''
  });

  useEffect(() => {
    if (profile) {
      setFormData({
        displayName: profile.displayName || '',
        phoneNumber: profile.phoneNumber || '',
        country: profile.country || '',
        dateOfBirth: profile.dateOfBirth || '',
        bio: profile.bio || ''
      });
      if (profile.role === 'supplier') {
        setPayoutData({
          type: profile.payoutMethod?.type || 'bank_transfer',
          bankName: profile.payoutMethod?.bankName || '',
          accountNumber: profile.payoutMethod?.accountNumber || '',
          accountHolder: profile.payoutMethod?.accountHolder || '',
          paypalEmail: profile.payoutMethod?.paypalEmail || '',
          details: profile.payoutMethod?.details || ''
        });
      }
    }
  }, [profile]);

  const handlePersonalUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    try {
      if (formData.displayName !== user.displayName) {
        await updateProfile(user, { displayName: formData.displayName });
      }

      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        ...formData,
        updatedAt: serverTimestamp()
      });

      setMessage({ type: 'success', text: 'Profile updated.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const handlePayoutUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        payoutMethod: payoutData,
        updatedAt: serverTimestamp()
      });

      setMessage({ type: 'success', text: 'Payout preferences saved.' });
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const tabs = [
    { id: 'personal', label: 'Personal Details', icon: User },
    ...(profile?.role === 'supplier' ? [{ id: 'payout', label: 'Payout Method', icon: Wallet }] : []),
    { id: 'security', label: 'Security', icon: Shield },
    { id: 'notifications', label: 'Notifications', icon: Bell },
  ];

  const displayName = formData.displayName || user?.displayName || user?.email?.split('@')[0] || 'Traveler';
  const avatarUrl = profile?.photoURL || user?.photoURL;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="pb-5 border-b border-[#E6DDD0]">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
          Account Preferences
        </span>
        <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
          Profile Settings
        </h1>
        <p className="text-xs md:text-sm text-[#5A6760] mt-1">
          Manage your contact details, security credentials, and notification preferences.
        </p>
      </div>

      <div className="bg-white rounded-[10px] border border-[#E6DDD0] overflow-hidden">
        {/* Tabs */}
        <div className="flex border-b border-[#E6DDD0] px-4 md:px-6 overflow-x-auto scrollbar-none bg-[#FAF7F2]/60">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as TabType)}
              className={cn(
                "flex items-center gap-2 py-3.5 px-4 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer",
                activeTab === tab.id 
                  ? "border-[#163326] text-[#163326]" 
                  : "border-transparent text-[#5A6760] hover:text-[#15231C]"
              )}
            >
              <tab.icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="p-5 md:p-7">
          {activeTab === 'personal' && (
            <form onSubmit={handlePersonalUpdate} className="space-y-6">
              <div className="flex items-center gap-5 pb-6 border-b border-[#E6DDD0]">
                <div className="relative">
                  {avatarUrl ? (
                    <div className="w-16 h-16 rounded-[10px] overflow-hidden border border-[#E6DDD0]">
                      <img src={avatarUrl} alt={displayName} className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-[10px] bg-[#163326] text-white flex items-center justify-center text-xl font-bold">
                      {displayName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <button
                    type="button"
                    className="absolute -bottom-1.5 -right-1.5 p-1.5 bg-white rounded-[6px] border border-[#E6DDD0] text-[#163326] hover:bg-[#FAF7F2] transition-colors"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#15231C]">{displayName}</h3>
                  <p className="text-xs text-[#5A6760] mt-0.5">{user?.email}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Full Name</label>
                  <div className="relative">
                    <User className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                    <input 
                      type="text" 
                      value={formData.displayName}
                      onChange={(e) => setFormData({...formData, displayName: e.target.value})}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326] transition-colors"
                      placeholder="Your full name"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Email Address</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                    <input 
                      type="email" 
                      disabled
                      value={user?.email || ''}
                      className="w-full bg-[#FAF7F2]/60 border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm text-[#7D8B83] cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Phone / WhatsApp</label>
                  <div className="relative">
                    <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                    <input 
                      type="text" 
                      value={formData.phoneNumber}
                      onChange={(e) => setFormData({...formData, phoneNumber: e.target.value})}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326] transition-colors tabular-nums"
                      placeholder="+62 812 3456 7890"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Country of Residence</label>
                  <div className="relative">
                    <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                    <input 
                      type="text" 
                      value={formData.country}
                      onChange={(e) => setFormData({...formData, country: e.target.value})}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326] transition-colors"
                      placeholder="United States"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Date of Birth</label>
                  <div className="relative">
                    <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                    <input 
                      type="date" 
                      value={formData.dateOfBirth}
                      onChange={(e) => setFormData({...formData, dateOfBirth: e.target.value})}
                      className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326] transition-colors tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#5A6760] block">Travel Notes & Preferences</label>
                <textarea 
                  rows={3}
                  value={formData.bio}
                  onChange={(e) => setFormData({...formData, bio: e.target.value})}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326] transition-colors"
                  placeholder="Share your preferred travel pace, dietary notes, or interests..."
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button 
                  type="submit" 
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>Save Changes</span>
                </button>
                {message && (
                  <p className={cn(
                    "text-xs font-semibold",
                    message.type === 'success' ? 'text-[#1F5E3B]' : 'text-[#9E3B33]'
                  )}>
                    {message.text}
                  </p>
                )}
              </div>

              <div className="mt-8 pt-6 border-t border-[#E6DDD0] md:hidden">
                <button 
                  type="button"
                  onClick={async () => {
                    await signOut(auth);
                    navigate('/');
                  }}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-[8px] bg-[#FDF2F2] text-[#9E3B33] font-semibold text-xs border border-[#F2D5D3]"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'payout' && profile?.role === 'supplier' && (
            <form onSubmit={handlePayoutUpdate} className="space-y-6">
              <div>
                <h3 className="text-base font-bold text-[#15231C]">Payout Preferences</h3>
                <p className="text-xs text-[#5A6760] mt-0.5">Configure how you receive supplier disbursements.</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'bank_transfer', label: 'Bank Transfer', icon: Shield },
                  { id: 'paypal', label: 'PayPal', icon: Mail },
                  { id: 'other', label: 'Other Method', icon: Globe }
                ].map((method) => (
                  <button
                    key={method.id}
                    type="button"
                    onClick={() => setPayoutData({...payoutData, type: method.id as any})}
                    className={cn(
                      "flex items-center gap-2.5 p-4 rounded-[8px] border transition-colors cursor-pointer",
                      payoutData.type === method.id 
                        ? "bg-[#FAF7F2] border-[#163326] text-[#163326] font-semibold" 
                        : "bg-white border-[#E6DDD0] text-[#5A6760] hover:border-[#D4C7B4]"
                    )}
                  >
                    <method.icon className="h-4 w-4 shrink-0" />
                    <span className="text-xs">{method.label}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#FAF7F2] p-5 rounded-[10px] border border-[#E6DDD0]">
                {payoutData.type === 'bank_transfer' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#5A6760]">Bank Name</label>
                      <input 
                        type="text" 
                        required
                        value={payoutData.bankName}
                        onChange={(e) => setPayoutData({...payoutData, bankName: e.target.value})}
                        className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#163326]"
                        placeholder="e.g. Bank Central Asia (BCA)"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#5A6760]">Account Number</label>
                      <input 
                        type="text" 
                        required
                        value={payoutData.accountNumber}
                        onChange={(e) => setPayoutData({...payoutData, accountNumber: e.target.value})}
                        className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#163326] tabular-nums"
                        placeholder="e.g. 1234567890"
                      />
                    </div>
                    <div className="space-y-1.5 md:col-span-2">
                      <label className="text-xs font-semibold text-[#5A6760]">Account Holder Name</label>
                      <input 
                        type="text" 
                        required
                        value={payoutData.accountHolder}
                        onChange={(e) => setPayoutData({...payoutData, accountHolder: e.target.value})}
                        className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#163326]"
                        placeholder="Exact name on bank account"
                      />
                    </div>
                  </>
                )}

                {payoutData.type === 'paypal' && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-xs font-semibold text-[#5A6760]">PayPal Email Address</label>
                    <input 
                      type="email" 
                      required
                      value={payoutData.paypalEmail}
                      onChange={(e) => setPayoutData({...payoutData, paypalEmail: e.target.value})}
                      className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#163326]"
                      placeholder="billing@your-company.com"
                    />
                  </div>
                )}

                {payoutData.type === 'other' && (
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-xs font-semibold text-[#5A6760]">Settlement Details</label>
                    <textarea 
                      rows={3}
                      required
                      value={payoutData.details}
                      onChange={(e) => setPayoutData({...payoutData, details: e.target.value})}
                      className="w-full bg-white border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#163326]"
                      placeholder="Wise, SWIFT/IBAN, or local settlement instructions..."
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-4">
                <button 
                  type="submit" 
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  <span>Save Payout Method</span>
                </button>
              </div>
            </form>
          )}

          {activeTab === 'security' && (
            <div className="space-y-6">
              <div className="p-4 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[10px] flex items-start gap-3">
                <Shield className="h-5 w-5 text-[#163326] shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-[#15231C]">Account Protection</h4>
                  <p className="text-xs text-[#5A6760] mt-0.5">
                    Use a strong, unique password to protect your bookings and travel vouchers.
                  </p>
                </div>
              </div>

              <div className="max-w-md space-y-4">
                <h3 className="text-sm font-bold text-[#15231C]">Update Password</h3>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">Current Password</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                      <input
                        type="password"
                        placeholder="••••••••"
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:border-[#163326]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">New Password</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                      <input
                        type="password"
                        placeholder="••••••••"
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:border-[#163326]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#5A6760] block">Confirm New Password</label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8B83]" />
                      <input
                        type="password"
                        placeholder="••••••••"
                        className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] pl-10 pr-3.5 py-2.5 text-sm focus:bg-white focus:outline-none focus:border-[#163326]"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="px-6 py-2.5 bg-[#163326] text-white rounded-[8px] font-semibold text-xs hover:bg-[#1E4433] transition-colors cursor-pointer"
                  >
                    Update Password
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-6 max-w-xl">
              <div>
                <h3 className="text-base font-bold text-[#15231C]">Email Dispatches</h3>
                <p className="text-xs text-[#5A6760] mt-0.5">Choose which travel updates and confirmations you receive.</p>
              </div>
              <div className="divide-y divide-[#E6DDD0]">
                {[
                  { label: 'Booking & Pickup Updates', desc: 'Driver assignments, voucher confirmations, and pickup time reminders.' },
                  { label: 'Seasonal Bali Curations', desc: 'Private highland retreats and limited-availability cultural ceremonies.' },
                  { label: 'Travel Advisory Notices', desc: 'Local weather, harbour conditions for Nusa Penida, and ceremony road alerts.' },
                ].map((item) => (
                  <label key={item.label} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3.5 cursor-pointer">
                    <input
                      type="checkbox"
                      defaultChecked
                      className="mt-0.5 w-4 h-4 rounded-[4px] border-[#E6DDD0] text-[#163326] focus:ring-[#163326] cursor-pointer"
                    />
                    <div>
                      <p className="text-sm font-semibold text-[#15231C]">{item.label}</p>
                      <p className="text-xs text-[#5A6760] mt-0.5 leading-relaxed">{item.desc}</p>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
