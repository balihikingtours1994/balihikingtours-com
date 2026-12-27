import React, { useState, useEffect } from 'react';
import { useOutletContext } from 'react-router-dom';
import { 
  collection, addDoc, updateDoc, doc, onSnapshot, query, where, serverTimestamp 
} from '../../lib/convexDb';
import { db } from '../../lib/convexDb';
import { SupportTicket, TicketMessage } from '../../types';
import { 
  LifeBuoy, PlusCircle, MessageSquare, Send, CheckCircle2, Clock, AlertCircle, X, ArrowLeft 
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

export default function Tickets() {
  const { user, profile } = useOutletContext<{ user: any; profile: any }>();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<'Booking' | 'Tour Details' | 'Payment' | 'Feedback' | 'General Inquiry'>('Booking');
  const [message, setMessage] = useState('');
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const activeTicket = tickets.find(t => t.id === activeTicketId);

  useEffect(() => {
    if (!user?.uid) return;

    const q = query(
      collection(db, 'supportTickets'),
      where('userId', '==', user.uid)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetchedTickets: SupportTicket[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        fetchedTickets.push({
          id: docSnap.id,
          ...data,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : data.updatedAt,
          messages: (data.messages || []).map((m: any) => ({
            ...m,
            timestamp: m.timestamp?.toDate ? m.timestamp.toDate() : m.timestamp
          }))
        } as SupportTicket);
      });

      fetchedTickets.sort((a, b) => {
        const getTimestampMillis = (val: any): number => {
          if (!val) return 0;
          if (val instanceof Date) return val.getTime();
          if (typeof val.toMillis === 'function') return val.toMillis();
          if (typeof val.seconds === 'number') return val.seconds * 1000;
          if (typeof val === 'string' || typeof val === 'number') return new Date(val).getTime() || 0;
          return 0;
        };
        return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
      });

      setTickets(fetchedTickets);
      setLoading(false);
    }, (error) => {
      console.error('[Clientside Ticket OnSnapshot Error]:', error);
      setLoading(false);
    });

    return unsubscribe;
  }, [user]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim() || submitting) return;
    setSubmitting(true);
    try {
      const initialMessage: TicketMessage = {
        id: crypto.randomUUID(),
        senderId: user.uid,
        senderName: profile?.displayName || profile?.fullName || user.displayName || user.email || 'Customer',
        senderRole: 'customer',
        text: message.trim(),
        timestamp: new Date()
      };

      const newTicket = {
        userId: user.uid,
        userName: profile?.displayName || profile?.fullName || user.displayName || user.email || 'Customer',
        userEmail: user.email || '',
        subject: subject.trim(),
        category,
        status: 'open',
        messages: [initialMessage],
        type: 'web',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      const docRef = await addDoc(collection(db, 'supportTickets'), newTicket);
      setIsCreateOpen(false);
      setSubject('');
      setMessage('');
      setActiveTicketId(docRef.id);
    } catch (err: any) {
      console.error('[Create Ticket Error]:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !activeTicket) return;

    try {
      const newMessage: TicketMessage = {
        id: crypto.randomUUID(),
        senderId: user.uid,
        senderName: profile?.displayName || profile?.fullName || user.displayName || user.email || 'Customer',
        senderRole: 'customer',
        text: replyText.trim(),
        timestamp: new Date()
      };

      const updatedMessages = [...activeTicket.messages, newMessage];

      await updateDoc(doc(db, 'supportTickets', activeTicket.id), {
        messages: updatedMessages,
        status: 'open',
        updatedAt: serverTimestamp()
      });

      setReplyText('');
    } catch (err) {
      console.error('[Reply Ticket Error]:', err);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'open':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#EEF4F0] text-[#163326] border border-[#CFE0D5] rounded-[6px] text-[11px] font-semibold">
            <Clock className="h-3 w-3" />
            <span>Open</span>
          </span>
        );
      case 'replied':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#E9F5EE] text-[#1F5E3B] border border-[#C4E2D0] rounded-[6px] text-[11px] font-semibold">
            <CheckCircle2 className="h-3 w-3" />
            <span>Replied</span>
          </span>
        );
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FBF3E8] text-[#B86B1E] border border-[#EAD3B5] rounded-[6px] text-[11px] font-semibold">
            <AlertCircle className="h-3 w-3" />
            <span>Pending</span>
          </span>
        );
      case 'closed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FAF7F2] text-[#7D8B83] border border-[#E6DDD0] rounded-[6px] text-[11px] font-semibold">
            <X className="h-3 w-3" />
            <span>Closed</span>
          </span>
        );
      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="flex h-[320px] items-center justify-center">
        <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#E6DDD0] border-t-[#163326]" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
            Guest Concierge
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
            Support Desk
          </h1>
          <p className="text-xs md:text-sm text-[#5A6760] mt-1">
            Reach our local Bali operations team for itinerary adjustments, hotel pickup details, or billing questions.
          </p>
        </div>
        <button
          onClick={() => setIsCreateOpen(true)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#163326] hover:bg-[#1E4433] rounded-[8px] transition-colors cursor-pointer self-start sm:self-auto"
        >
          <PlusCircle className="h-4 w-4" />
          <span>New Support Request</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[520px]">
        {/* Ticket List Column */}
        <div className={cn(
          "lg:col-span-4 bg-white border border-[#E6DDD0] rounded-[10px] flex flex-col overflow-hidden",
          activeTicketId && "hidden lg:flex"
        )}>
          <div className="px-4 py-3.5 border-b border-[#E6DDD0] bg-[#FAF7F2]/60 flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#15231C]">Requests</h3>
            <span className="text-xs font-medium text-[#7D8B83] tabular-nums">{tickets.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#E6DDD0] max-h-[540px]">
            {tickets.length === 0 ? (
              <div className="p-8 text-center text-[#7D8B83]">
                <MessageSquare className="h-8 w-8 mx-auto mb-2.5 opacity-50" />
                <p className="text-xs font-semibold text-[#15231C]">No active support requests</p>
                <p className="text-xs text-[#5A6760] mt-1">Create a new request whenever you need assistance.</p>
              </div>
            ) : (
              tickets.map((t) => {
                const isSelected = t.id === activeTicketId;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTicketId(t.id)}
                    className={cn(
                      "w-full text-left p-4 transition-colors flex flex-col gap-2 cursor-pointer",
                      isSelected ? "bg-[#FAF7F2]" : "hover:bg-[#FAF7F2]/50"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#B86B1E] bg-[#FAF7F2] border border-[#E6DDD0] px-2 py-0.5 rounded-[6px]">
                        {t.category}
                      </span>
                      {getStatusBadge(t.status)}
                    </div>
                    <h4 className={cn(
                      "text-sm line-clamp-1",
                      isSelected ? "font-bold text-[#163326]" : "font-semibold text-[#15231C]"
                    )}>
                      {t.subject}
                    </h4>
                    <div className="flex items-center justify-between text-[11px] text-[#7D8B83] tabular-nums">
                      <span>
                        {t.messages.length} {t.messages.length === 1 ? 'message' : 'messages'}
                      </span>
                      <span>
                        {t.createdAt instanceof Date ? t.createdAt.toLocaleDateString() : 'Just now'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Messaging Pane Column */}
        <div className={cn(
          "lg:col-span-8 bg-white border border-[#E6DDD0] rounded-[10px] flex flex-col overflow-hidden",
          !activeTicketId && "hidden lg:flex"
        )}>
          {activeTicket ? (
            <div className="flex-1 flex flex-col h-[580px]">
              {/* Active Ticket Header */}
              <div className="px-5 py-4 border-b border-[#E6DDD0] flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setActiveTicketId(null)}
                    className="lg:hidden p-2 hover:bg-[#FAF7F2] rounded-[8px] text-[#5A6760]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-bold text-[#15231C] text-sm">{activeTicket.subject}</h3>
                      {getStatusBadge(activeTicket.status)}
                    </div>
                    <span className="text-xs text-[#5A6760] block mt-0.5">Category: {activeTicket.category}</span>
                  </div>
                </div>
              </div>

              {/* Message List */}
              <div className="flex-1 overflow-y-auto p-5 bg-[#FAF7F2]/50 space-y-3.5">
                {activeTicket.messages.map((m) => {
                  const isMe = m.senderId === user?.uid;
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex flex-col max-w-[82%] rounded-[10px] p-3.5",
                        isMe 
                          ? "ml-auto bg-[#163326] text-white" 
                          : "mr-auto bg-white text-[#15231C] border border-[#E6DDD0]"
                      )}
                    >
                      <span className={cn(
                        "text-[11px] font-semibold mb-1",
                        isMe ? "text-[#CFE0D5]" : "text-[#7D8B83]"
                      )}>
                        {isMe ? 'You' : m.senderName}
                      </span>
                      <p className="text-sm whitespace-pre-line leading-relaxed">{m.text}</p>
                      <span className={cn(
                        "text-[10px] text-right mt-1.5 self-end block tabular-nums",
                        isMe ? "text-[#CFE0D5]" : "text-[#7D8B83]"
                      )}>
                        {m.timestamp instanceof Date 
                          ? m.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) 
                          : 'Just now'
                        }
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Reply Input */}
              <div className="p-4 border-t border-[#E6DDD0] bg-white">
                {activeTicket.status === 'closed' ? (
                  <div className="p-3 bg-[#FAF7F2] rounded-[8px] text-center text-xs text-[#5A6760] font-medium border border-[#E6DDD0]">
                    This support ticket is closed. Open a new request if you need additional assistance.
                  </div>
                ) : (
                  <form onSubmit={handleSendReply} className="flex gap-2.5">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a reply..."
                      className="flex-1 py-2.5 px-3.5 bg-[#FAF7F2] focus:bg-white border border-[#E6DDD0] rounded-[8px] focus:outline-none focus:border-[#163326] text-sm text-[#15231C] transition-colors"
                    />
                    <button
                      type="submit"
                      disabled={!replyText.trim()}
                      className="px-4 py-2.5 bg-[#163326] hover:bg-[#1E4433] disabled:bg-[#FAF7F2] disabled:text-[#7D8B83] text-white rounded-[8px] transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 text-xs font-semibold"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center h-[580px]">
              <div className="w-12 h-12 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] flex items-center justify-center text-[#163326] mb-3">
                <LifeBuoy className="h-5 w-5" />
              </div>
              <h3 className="font-bold text-[#15231C] text-base">Select a Conversation</h3>
              <p className="text-xs text-[#5A6760] mt-1 max-w-xs">
                Choose a request from the list on the left to view replies, or open a new support request.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Create Ticket Modal */}
      <AnimatePresence>
        {isCreateOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white rounded-[10px] shadow-xl border border-[#E6DDD0] w-full max-w-lg overflow-hidden flex flex-col"
            >
              <div className="px-6 py-4 border-b border-[#E6DDD0] flex items-center justify-between">
                <h2 className="text-base font-bold text-[#15231C] flex items-center gap-2">
                  <LifeBuoy className="h-4 w-4 text-[#163326]" />
                  <span>New Support Request</span>
                </h2>
                <button
                  onClick={() => setIsCreateOpen(false)}
                  className="p-1.5 hover:bg-[#FAF7F2] rounded-[8px] text-[#5A6760] transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateTicket} className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Subject</label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Pickup time adjustment for Ubud tour"
                    className="w-full text-sm border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Topic</label>
                  <select
                    value={category}
                    onChange={(e: any) => setCategory(e.target.value)}
                    className="w-full text-sm border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none transition-colors"
                  >
                    <option value="Booking">Booking & Schedule</option>
                    <option value="Tour Details">Tour Package Information</option>
                    <option value="Payment">Billing & Receipts</option>
                    <option value="Feedback">Guest Feedback</option>
                    <option value="General Inquiry">General Questions</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#5A6760] block">Message</label>
                  <textarea
                    required
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share your booking ID or details so our team can help quickly..."
                    className="w-full text-sm border border-[#E6DDD0] rounded-[8px] px-3.5 py-2.5 bg-[#FAF7F2] focus:bg-white focus:border-[#163326] focus:outline-none transition-colors resize-none"
                  />
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsCreateOpen(false)}
                    className="flex-1 py-2.5 border border-[#E6DDD0] hover:bg-[#FAF7F2] rounded-[8px] text-xs font-semibold text-[#5A6760] transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 bg-[#163326] hover:bg-[#1E4433] disabled:opacity-50 text-white rounded-[8px] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {submitting ? 'Submitting...' : 'Submit Request'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
