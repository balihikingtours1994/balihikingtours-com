import React, { useState, useEffect, useRef } from 'react';
import { 
  collection, query, onSnapshot, orderBy, doc, updateDoc, serverTimestamp, getDocs, where 
} from '../../lib/convexDb';
import { db, auth } from '../../lib/convexDb';
import { SupportTicket, TicketMessage } from '../../types';
import { 
  LifeBuoy, MessageSquare, Phone, Send, CheckSquare, Clock, AlertCircle, X, RefreshCw, 
  User, CheckCircle2, ChevronRight, CheckCheck, Loader2, ClipboardCheck
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

interface OpenWaMessage {
  id: string;
  chatId: string;
  from: string;
  to: string;
  body: string;
  direction: 'incoming' | 'outgoing';
  timestamp: string;
  status: string;
  createdAt: string;
}

interface WhatsAppChat {
  chatId: string;
  name?: string;
  lastMessage: OpenWaMessage;
  messages: OpenWaMessage[];
}

const getJidString = (val: any): string => {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object') {
    return val._serialized || val.id || val.jid || val.user || '';
  }
  return String(val);
};

export default function TicketManager() {
  const [activeTab, setActiveTab] = useState<'web' | 'whatsapp'>('web');
  
  // Web dynamic tickets
  const [webTickets, setWebTickets] = useState<SupportTicket[]>([]);
  const [webLoading, setWebLoading] = useState(true);
  const [activeWebTicketId, setActiveWebTicketId] = useState<string | null>(null);
  const [webReply, setWebReply] = useState('');
  const [webSubmitting, setWebSubmitting] = useState(false);

  // WhatsApp state
  const [waChats, setWaChats] = useState<WhatsAppChat[]>([]);
  const [waLoading, setWaLoading] = useState(false);
  const [activeWaChatId, setActiveWaChatId] = useState<string | null>(null);
  const [waReply, setWaReply] = useState('');
  const [waSubmitting, setWaSubmitting] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [syncReport, setSyncReport] = useState<{ chats: number; messages: number } | null>(null);

  const syncWhatsAppInbox = async () => {
    setSyncingInbox(true);
    setWaError(null);
    setSyncReport(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Not authenticated.');
      }
      const res = await fetch('/api/whatsapp-sync', {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      const data = await res.json();
      if (data.success) {
        setSyncReport({ chats: data.chatsSynced || 0, messages: data.messagesSynced || 0 });
        // Refresh contacts/chats immediately
        await fetchWhatsAppMessages(false);
      } else {
        throw new Error(data.error || 'Failed to sync inbox with WhatsApp Gateway.');
      }
    } catch (err: any) {
      console.error('[syncWhatsAppInbox Error]:', err);
      setWaError(err.message || 'Error occurred while running Deep Inbox Sync.');
    } finally {
      setSyncingInbox(false);
    }
  };

  const activeWebTicket = webTickets.find(t => t.id === activeWebTicketId);
  const activeWaChat = waChats.find(c => c.chatId === activeWaChatId);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto scroll to bottom of active messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeWebTicketId, activeWaChatId, activeWebTicket?.messages, activeWaChat?.messages]);

  // 1. Listen to Web helpdesk tickets in Firestore
  useEffect(() => {
    const q = query(
      collection(db, 'supportTickets'),
      orderBy('updatedAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const fetched: SupportTicket[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data();
        fetched.push({
          id: doc.id,
          ...data,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : data.createdAt,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : data.updatedAt,
          messages: (data.messages || []).map((m: any) => ({
            ...m,
            timestamp: m.timestamp?.toDate ? m.timestamp.toDate() : m.timestamp
          }))
        } as SupportTicket);
      });
      setWebTickets(fetched);
      setWebLoading(false);
    }, (error) => {
      console.error('[Admin Support Tickets Fetch Error]:', error);
      setWebLoading(false);
    });

    return unsubscribe;
  }, []);

  // 2. Fetch WhatsApp conversations from backend proxy
  const fetchWhatsAppMessages = async (silent = false) => {
    if (!silent) setWaLoading(true);
    setRefreshing(true);
    setWaError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        throw new Error('Not authenticated.');
      }

      let chatsList: WhatsAppChat[] = [];
      let successWithChats = false;

      try {
        // Tries to fetch live chats list from backend proxy
        const resChats = await fetch('/api/whatsapp-chats', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const jsonChats = await resChats.json();

        if (jsonChats.success && (Array.isArray(jsonChats.data) || (jsonChats.data && Array.isArray(jsonChats.data.chats)))) {
          const rawChats = Array.isArray(jsonChats.data) ? jsonChats.data : (jsonChats.data.chats || []);
          
          chatsList = rawChats.map((chat: any) => {
            const chatId = getJidString(chat.id || chat.chatId || chat.jid || 'unknown');
            
            // Exclude group chats and status/broadcast streams
            const jidLower = chatId.toLowerCase();
            const isGroup = jidLower.endsWith('@g.us') || jidLower.endsWith('@g.id') || jidLower.endsWith('@temp');
            const isBroadcast = jidLower.includes('broadcast') || jidLower.includes('status');
            if (isGroup || isBroadcast) {
              return null;
            }

            // Parse lastMessage if available
            let lastMsg = chat.lastMessage || chat.last_message;
            if (!lastMsg && chat.messages && chat.messages.length > 0) {
              lastMsg = chat.messages[chat.messages.length - 1];
            }

            // Fallback if no last message
            if (!lastMsg) {
              lastMsg = {
                id: String(Math.random()),
                body: chat.lastMessageBody || 'No text history',
                fromMe: chat.lastMessageFromMe === true,
                timestamp: Date.now() / 1000
              };
            }

            const fromStr = getJidString(lastMsg.from);
            const toStr = getJidString(lastMsg.to);

            let isSelf = lastMsg.fromMe === true || 
                         String(lastMsg.fromMe) === 'true' || 
                         lastMsg.from_me === true || 
                         String(lastMsg.from_me) === 'true' || 
                         lastMsg.direction === 'outgoing' ||
                         lastMsg.isSelf === true ||
                         String(lastMsg.isSelf) === 'true' ||
                         lastMsg.sender?.isMe === true ||
                         String(lastMsg.sender?.isMe) === 'true';

            if (!isSelf && chatId && chatId !== 'unknown') {
              const cleanChat = chatId.split('@')[0];
              const cleanFrom = fromStr.split('@')[0];
              const cleanTo = toStr.split('@')[0];
              
              if (cleanFrom && cleanFrom === cleanChat) {
                isSelf = false;
              } else if (cleanTo && cleanTo === cleanChat) {
                isSelf = true;
              }
            }

            const direction = isSelf ? 'outgoing' : 'incoming';
            const body = lastMsg.body || lastMsg.text || 'Media / Info message';
            let created = lastMsg.createdAt || lastMsg.timestamp || lastMsg.time;
            if (typeof created === 'number') {
              created = created < 10000000000 ? new Date(created * 1000).toISOString() : new Date(created).toISOString();
            } else {
              created = created ? new Date(created).toISOString() : new Date().toISOString();
            }

            const normalizedLastMsg: OpenWaMessage = {
              id: lastMsg.id || lastMsg.messageId || String(Math.random()),
              chatId,
              from: fromStr || (isSelf ? 'user' : chatId),
              to: toStr || (isSelf ? chatId : 'user'),
              body,
              direction,
              timestamp: String(created),
              status: lastMsg.status || 'read',
              createdAt: created
            };

            const chatName = chat.name || chat.formattedTitle || chat.contact?.name || chat.contact?.formattedName || chatId.split('@')[0];

            return {
              chatId,
              name: chatName,
              lastMessage: normalizedLastMsg,
              messages: chat.messages ? chat.messages.map((m: any) => {
                const innerFrom = getJidString(m.from);
                const innerTo = getJidString(m.to);

                let mSelf = m.fromMe === true || 
                            String(m.fromMe) === 'true' || 
                            m.from_me === true || 
                            String(m.from_me) === 'true' || 
                            m.direction === 'outgoing' || 
                            m.isSelf === true ||
                            String(m.isSelf) === 'true' ||
                            m.sender?.isMe === true ||
                            String(m.sender?.isMe) === 'true';

                if (!mSelf && chatId && chatId !== 'unknown') {
                  const cleanChat = chatId.split('@')[0];
                  const cleanFrom = innerFrom.split('@')[0];
                  const cleanTo = innerTo.split('@')[0];
                  
                  if (cleanFrom && cleanFrom === cleanChat) {
                    mSelf = false;
                  } else if (cleanTo && cleanTo === cleanChat) {
                    mSelf = true;
                  }
                }

                const mDir = mSelf ? 'outgoing' : 'incoming';
                let mCreated = m.createdAt || m.timestamp || m.time;
                if (typeof mCreated === 'number') {
                  mCreated = mCreated < 10000000000 ? new Date(mCreated * 1000).toISOString() : new Date(mCreated).toISOString();
                } else {
                  mCreated = mCreated ? new Date(mCreated).toISOString() : new Date().toISOString();
                }
                return {
                  id: m.id || String(Math.random()),
                  chatId,
                  from: innerFrom || (mSelf ? 'me' : chatId),
                  to: innerTo || (mSelf ? chatId : 'me'),
                  body: m.body || m.text || '',
                  direction: mDir,
                  timestamp: String(mCreated),
                  status: m.status || 'read',
                  createdAt: mCreated
                };
              }) : [normalizedLastMsg]
            };
          }).filter(Boolean) as WhatsAppChat[];

          successWithChats = chatsList.length > 0;
        }
      } catch (errChats) {
        console.warn('[WhatsApp Chats Fetch Error, continuing to fallback]:', errChats);
      }

      // If we couldn't load chats via /api/whatsapp-chats, we fall back to general messages history endpoint
      if (!successWithChats) {
        // Fetch latest 100 messages to build conversation history
        const res = await fetch('/api/whatsapp-messages?limit=100', {
          headers: { 'Authorization': `Bearer ${token}` }
        });

        const json = await res.json();
        if (!json.success) {
          throw new Error(json.error || 'Failed to retrieve WhatsApp history.');
        }

        let rawMessages: any[] = [];
        if (Array.isArray(json.data)) {
          rawMessages = json.data;
        } else if (Array.isArray(json.data?.messages)) {
          rawMessages = json.data.messages;
        } else if (Array.isArray(json.data?.data)) {
          rawMessages = json.data.data;
        }

        // Group them by chatId
        const grouped: { [key: string]: OpenWaMessage[] } = {};
        rawMessages.forEach((msg: any) => {
          let chatId = getJidString(msg.chatId || msg.chat?.id || msg.chat_id);
          const innerFrom = getJidString(msg.from);
          const innerTo = getJidString(msg.to);

          let isSelf = msg.fromMe === true || 
                       String(msg.fromMe) === 'true' || 
                       msg.from_me === true || 
                       String(msg.from_me) === 'true' || 
                       msg.direction === 'outgoing' || 
                       msg.isSelf === true ||
                       String(msg.isSelf) === 'true' ||
                       msg.sender?.isMe === true ||
                       String(msg.sender?.isMe) === 'true';

          if (!chatId) {
            chatId = isSelf ? innerTo : innerFrom;
          }
          if (!chatId) chatId = 'unknown';

          const jidLower = chatId.toLowerCase();
          const isGroup = jidLower.endsWith('@g.us') || jidLower.endsWith('@g.id') || jidLower.endsWith('@temp');
          const isBroadcast = jidLower.includes('broadcast') || jidLower.includes('status');
          if (isGroup || isBroadcast) {
            return; // skip group chats and status/broadcasts
          }

          if (!isSelf && chatId !== 'unknown') {
            const cleanChat = chatId.split('@')[0];
            const cleanFrom = innerFrom.split('@')[0];
            const cleanTo = innerTo.split('@')[0];

            if (cleanFrom && cleanFrom === cleanChat) {
              isSelf = false;
            } else if (cleanTo && cleanTo === cleanChat) {
              isSelf = true;
            }
          }

          const direction = isSelf ? 'outgoing' : 'incoming';
          const body = msg.body || msg.text || msg.message || '';
          let createdAt = msg.createdAt || msg.timestamp || msg.time;
          if (typeof createdAt === 'number') {
            createdAt = createdAt < 10000000000 ? new Date(createdAt * 1000).toISOString() : new Date(createdAt).toISOString();
          } else if (!createdAt) {
            createdAt = new Date().toISOString();
          } else {
            createdAt = new Date(createdAt).toISOString();
          }

          const normalizedMsg: OpenWaMessage = {
            id: msg.id || msg.messageId || String(Math.random()),
            chatId,
            from: innerFrom || (isSelf ? 'user' : chatId),
            to: innerTo || (isSelf ? chatId : 'user'),
            body,
            direction,
            timestamp: String(createdAt),
            status: msg.status || 'delivered',
            createdAt
          };

          if (!grouped[chatId]) {
            grouped[chatId] = [];
          }
          grouped[chatId].push(normalizedMsg);
        });

        // Construct unique chats sorted by their ultimate last message
        chatsList = Object.keys(grouped).map((chatId) => {
          // Sort individual chat messages ascending for history log
          const msgs = grouped[chatId].sort((a, b) => {
            return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          });
          
          return {
            chatId,
            name: chatId.split('@')[0],
            lastMessage: msgs[msgs.length - 1],
            messages: msgs
          };
        });
      }

      // Sort entire chats list descending by last message timestamp
      chatsList.sort((a, b) => {
        return new Date(b.lastMessage.createdAt).getTime() - new Date(a.lastMessage.createdAt).getTime();
      });

      setWaChats(chatsList);
    } catch (err: any) {
      console.error('[Admin WhatsApp CRM Fetch Error]:', err);
      setWaError(err.message || 'Error occurred while loading messaging stream.');
    } finally {
      setWaLoading(false);
      setRefreshing(false);
    }
  };

  // Fetch detailed messages for selected chat
  const fetchChatMessages = async (chatId: string) => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) return;

      const res = await fetch(`/api/whatsapp-messages?chatId=${chatId}&limit=100`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error || 'Failed to retrieve chat messages.');
      }

      let rawMessages: any[] = [];
      if (Array.isArray(json.data)) {
        rawMessages = json.data;
      } else if (Array.isArray(json.data?.messages)) {
        rawMessages = json.data.messages;
      } else if (Array.isArray(json.data?.data)) {
        rawMessages = json.data.data;
      } else if (json.data && typeof json.data === 'object') {
        const arrayProp = Object.values(json.data).find(Array.isArray);
        if (arrayProp) {
          rawMessages = arrayProp as any[];
        }
      }

      const normalized: OpenWaMessage[] = rawMessages.map((msg: any) => {
        const innerFrom = getJidString(msg.from);
        const innerTo = getJidString(msg.to);

        let isSelf = msg.fromMe === true || 
                     String(msg.fromMe) === 'true' || 
                     msg.from_me === true || 
                     String(msg.from_me) === 'true' || 
                     msg.direction === 'outgoing' || 
                     msg.isSelf === true ||
                     String(msg.isSelf) === 'true' ||
                     msg.sender?.isMe === true ||
                     String(msg.sender?.isMe) === 'true';

        if (!isSelf && chatId && chatId !== 'unknown') {
          const cleanChat = chatId.split('@')[0];
          const cleanFrom = innerFrom.split('@')[0];
          const cleanTo = innerTo.split('@')[0];
          
          if (cleanFrom && cleanFrom === cleanChat) {
            isSelf = false;
          } else if (cleanTo && cleanTo === cleanChat) {
            isSelf = true;
          }
        }

        const direction = isSelf ? 'outgoing' : 'incoming';
        const body = msg.body || msg.text || msg.message || '';
        
        let createdAt = msg.createdAt || msg.timestamp || msg.time;
        if (typeof createdAt === 'number') {
          createdAt = createdAt < 10000000000 ? new Date(createdAt * 1000).toISOString() : new Date(createdAt).toISOString();
        } else if (!createdAt) {
          createdAt = new Date().toISOString();
        } else {
          createdAt = new Date(createdAt).toISOString();
        }

        return {
          id: msg.id || msg.messageId || String(Math.random()),
          chatId,
          from: innerFrom || (isSelf ? 'user' : chatId),
          to: innerTo || (isSelf ? chatId : 'user'),
          body,
          direction,
          timestamp: String(createdAt),
          status: msg.status || 'delivered',
          createdAt
        };
      });

      // Sort messages ascending
      normalized.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

      // Update in our waChats list
      setWaChats(prevChats => prevChats.map(chat => {
        if (chat.chatId === chatId) {
          return {
            ...chat,
            messages: normalized,
            lastMessage: normalized.length > 0 ? normalized[normalized.length - 1] : chat.lastMessage
          };
        }
        return chat;
      }));

    } catch (err: any) {
      console.error('[Admin WhatsApp Detail Fetch Error]:', err);
    }
  };

  // 1. Real-time Firestore subscription for WhatsApp chats
  useEffect(() => {
    if (activeTab !== 'whatsapp') return;

    setWaLoading(prev => waChats.length === 0 ? true : prev);
    const q = query(
      collection(db, 'whatsapp_chats'),
      orderBy('updatedAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const chatsList: WhatsAppChat[] = [];
      snapshot.forEach((docSnap) => {
        const chatData = docSnap.data();
        const chatId = chatData.chatId || docSnap.id;

        // Exclude group/broadcast/status chats
        const jidLower = String(chatId).toLowerCase();
        if (jidLower.endsWith('@g.us') || jidLower.endsWith('@g.id') || jidLower.includes('broadcast')) {
          return;
        }

        const rawLastMsg = chatData.lastMessage || {};
        const direction = rawLastMsg.direction || (rawLastMsg.fromMe ? 'outgoing' : 'incoming');
        const isSelf = rawLastMsg.fromMe === true || direction === 'outgoing';

        let createdTime = rawLastMsg.createdAt || rawLastMsg.timestamp;
        if (typeof createdTime === 'number') {
          createdTime = createdTime < 10000000000 ? new Date(createdTime * 1000).toISOString() : new Date(createdTime).toISOString();
        } else if (!createdTime) {
          createdTime = chatData.updatedAt || new Date().toISOString();
        }

        const normalizedLastMsg: OpenWaMessage = {
          id: rawLastMsg.id || String(Math.random()),
          chatId,
          from: rawLastMsg.from || (isSelf ? 'user' : chatId),
          to: rawLastMsg.to || (isSelf ? chatId : 'user'),
          body: rawLastMsg.body || 'Media / Info message',
          direction,
          timestamp: String(createdTime),
          status: rawLastMsg.status || 'read',
          createdAt: String(createdTime)
        };

        chatsList.push({
          chatId,
          name: chatData.name || chatId.split('@')[0],
          lastMessage: normalizedLastMsg,
          messages: [] // Loaded dynamically in separate effect
        });
      });

      setWaChats(prev => {
        // Carry forward already loaded detailed messages to avoid glitchy list redraws
        return chatsList.map(newChat => {
          const matchingPrev = prev.find(p => p.chatId === newChat.chatId);
          return {
            ...newChat,
            messages: matchingPrev && matchingPrev.messages.length > 0 ? matchingPrev.messages : [newChat.lastMessage]
          };
        });
      });
      setWaLoading(false);
    }, (error) => {
      console.error('[TicketManager] WhatsApp chats subscription error:', error);
      setWaLoading(false);
    });

    return unsubscribe;
  }, [activeTab]);

  // 2. Real-time Firestore subscription for active WhatsApp chat's detailed message thread
  useEffect(() => {
    if (activeTab !== 'whatsapp' || !activeWaChatId) return;

    const q = query(
      collection(db, 'whatsapp_messages'),
      where('chatId', '==', activeWaChatId),
      orderBy('timestamp', 'asc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const messagesList: OpenWaMessage[] = [];
      snapshot.forEach((docSnap) => {
        const msgData = docSnap.data();
        let createdAt = msgData.createdAt;
        if (!createdAt && msgData.timestamp) {
          createdAt = new Date(msgData.timestamp * 1000).toISOString();
        } else if (!createdAt) {
          createdAt = new Date().toISOString();
        }

        messagesList.push({
          id: msgData.id || docSnap.id,
          chatId: msgData.chatId,
          from: msgData.from,
          to: msgData.to,
          body: msgData.body || '',
          direction: msgData.direction || 'incoming',
          timestamp: String(createdAt),
          status: 'read',
          createdAt: String(createdAt)
        });
      });

      // Update messages for the active conversation
      setWaChats(prevChats => prevChats.map(chat => {
        if (chat.chatId === activeWaChatId) {
          return {
            ...chat,
            messages: messagesList,
            lastMessage: messagesList.length > 0 ? messagesList[messagesList.length - 1] : chat.lastMessage
          };
        }
        return chat;
      }));
    }, (error) => {
      console.error('[TicketManager] WhatsApp message thread subscription error:', error);
    });

    return unsubscribe;
  }, [activeTab, activeWaChatId]);

  // 3. Keep background gateways checks active to poll updates from phone if webhooks are delayed
  useEffect(() => {
    if (activeTab === 'whatsapp') {
      // Fire an initial check to trigger backend auto-webhook alignment
      fetchWhatsAppMessages(true);
      
      const interval = setInterval(() => {
        fetchWhatsAppMessages(true);
      }, 35000); // Polling check every 35s in background
      return () => clearInterval(interval);
    }
  }, [activeTab]);

  // 4. Force pull active chat detail history from gateway when clicked
  useEffect(() => {
    if (activeTab === 'whatsapp' && activeWaChatId) {
      fetchChatMessages(activeWaChatId);
      
      const interval = setInterval(() => {
        fetchChatMessages(activeWaChatId);
      }, 20000); // Fetch thread details from phone every 20s
      return () => clearInterval(interval);
    }
  }, [activeTab, activeWaChatId]);

  // Reply handlers
  const handleWebReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webReply.trim() || !activeWebTicket || webSubmitting) return;
    setWebSubmitting(true);
    try {
      const staffReply: TicketMessage = {
        id: crypto.randomUUID(),
        senderId: auth.currentUser?.uid || 'admin',
        senderName: 'Staff Support',
        senderRole: 'admin',
        text: webReply.trim(),
        timestamp: new Date()
      };

      const revisedMessages = [...activeWebTicket.messages, staffReply];
      await updateDoc(doc(db, 'supportTickets', activeWebTicket.id), {
        messages: revisedMessages,
        status: 'replied',
        updatedAt: serverTimestamp()
      });

      setWebReply('');
    } catch (err: any) {
      console.error('[Web Ticket Reply Error]:', err);
      alert('Failed to send reply. Please try again.');
    } finally {
      setWebSubmitting(false);
    }
  };

  const handleUpdateWebStatus = async (status: 'open' | 'replied' | 'pending' | 'closed') => {
    if (!activeWebTicket) return;
    try {
      await updateDoc(doc(db, 'supportTickets', activeWebTicket.id), {
        status,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error('[Update Status Error]:', err);
    }
  };

  const handleWaReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waReply.trim() || !activeWaChat || waSubmitting) return;
    setWaSubmitting(true);
    setWaError(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      
      const response = await fetch('/api/whatsapp-send', {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          chatId: activeWaChat.chatId,
          text: waReply.trim()
        })
      });

      const result = await response.json();
      if (!result.success) {
        throw new Error(result.error || 'Failed to dispatch WhatsApp message.');
      }

      setWaReply('');
      // Refresh chat messages for this chat specifically
      await fetchChatMessages(activeWaChat.chatId);
      // Refresh timeline directly
      await fetchWhatsAppMessages(true);
    } catch (err: any) {
      console.error('[WhatsApp Send Error]:', err);
      setWaError(err.message || 'Error occurred while sending message');
    } finally {
      setWaSubmitting(false);
    }
  };

  const cleanPhoneDisplay = (chatId: string) => {
    const numeric = chatId.split('@')[0];
    if (numeric.startsWith('62')) {
      return `+62 ${numeric.slice(2, 5)}-${numeric.slice(5, 9)}-${numeric.slice(9)}`;
    }
    return `+${numeric}`;
  };

  return (
    <div className="space-y-6 text-[#15231C]">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[550px]">
        {/* List panel */}
        <div className="lg:col-span-4 bg-white border border-[#E6DDD0] rounded-[10px] flex flex-col overflow-hidden max-h-[600px]">
          <div className="px-4 py-3.5 border-b border-[#E6DDD0] bg-[#FAF7F2] flex justify-between items-center">
            <h3 className="text-xs font-bold text-[#15231C]">Support Tickets (<span className="tabular-nums">{webTickets.length}</span>)</h3>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#E6DDD0]/70">
            {webLoading ? (
              <div className="flex h-40 items-center justify-center">
                <Loader2 className="h-6 w-6 text-[#163326] animate-spin" />
              </div>
            ) : webTickets.length === 0 ? (
              <div className="p-10 text-center text-[#64756B]">
                <MessageSquare className="h-7 w-7 text-[#64756B]/50 mx-auto mb-2" />
                <p className="text-xs font-medium">No support tickets found</p>
              </div>
            ) : (
              webTickets.map((t) => {
                const isSelected = t.id === activeWebTicketId;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveWebTicketId(t.id)}
                    className={cn(
                      "w-full text-left p-4 transition-colors flex flex-col gap-2",
                      isSelected ? "bg-[#EEF4F0]" : "hover:bg-[#FAF7F2]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#163326] bg-[#FAF7F2] border border-[#E6DDD0] px-2 py-0.5 rounded-[6px]">
                        {t.category}
                      </span>
                      <span className={cn(
                        "text-[11px] font-semibold capitalize px-2 py-0.5 rounded-[6px] border",
                        t.status === 'open' && "bg-[#EEF4F0] text-[#163326] border-[#CFE0D5]",
                        t.status === 'replied' && "bg-[#E9F5EE] text-[#1F5E3B] border-[#C4E2D0]",
                        t.status === 'pending' && "bg-[#FBF3E8] text-[#B86B1E] border-[#EAD3B5]",
                        t.status === 'closed' && "bg-[#FAF7F2] text-[#64756B] border-[#E6DDD0]"
                      )}>
                        {t.status}
                      </span>
                    </div>
                    <div>
                      <h4 className="font-bold text-[#15231C] text-sm line-clamp-1">{t.subject}</h4>
                      <p className="text-xs text-[#64756B] line-clamp-1 mt-0.5">{t.userName} ({t.userEmail})</p>
                    </div>
                    <span className="text-[11px] text-[#64756B] tabular-nums ml-auto">
                      {t.updatedAt instanceof Date ? t.updatedAt.toLocaleDateString() : 'Active'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Chat thread panel */}
        <div className="lg:col-span-8 bg-white border border-[#E6DDD0] rounded-[10px] flex flex-col overflow-hidden min-h-[500px]">
          {activeWebTicket ? (
            <div className="flex-1 flex flex-col h-[580px]">
              {/* Header */}
              <div className="px-5 py-4 border-b border-[#E6DDD0] flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[#FAF7F2]">
                <div>
                  <h3 className="font-bold text-[#15231C] text-base">{activeWebTicket.subject}</h3>
                  <p className="text-xs text-[#64756B] mt-0.5">
                    Customer: <span className="font-semibold text-[#15231C]">{activeWebTicket.userName}</span> ({activeWebTicket.userEmail})
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-medium text-[#64756B]">Status:</span>
                  <select
                    value={activeWebTicket.status}
                    onChange={(e: any) => handleUpdateWebStatus(e.target.value)}
                    className="text-xs font-semibold bg-white border border-[#E6DDD0] rounded-[8px] px-3 py-1.5 text-[#15231C] focus:outline-none focus:border-[#163326]"
                  >
                    <option value="open">Open</option>
                    <option value="replied">Replied</option>
                    <option value="pending">Pending</option>
                    <option value="closed">Closed / Resolved</option>
                  </select>
                </div>
              </div>

              {/* Messages stream */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3.5 bg-[#FAF7F2]/50">
                {activeWebTicket.messages.map((m) => {
                  const isStaff = m.senderRole === 'admin';
                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "flex flex-col max-w-[80%] rounded-[10px] p-4",
                        isStaff 
                          ? "ml-auto bg-[#163326] text-white" 
                          : "mr-auto bg-white text-[#15231C] border border-[#E6DDD0]"
                      )}
                    >
                      <span className={cn(
                        "text-[11px] font-semibold mb-1",
                        isStaff ? "text-white/75" : "text-[#64756B]"
                      )}>
                        {m.senderName}
                      </span>
                      <p className="text-sm whitespace-pre-line leading-relaxed">{m.text}</p>
                      <span className={cn(
                        "text-[10px] text-right mt-1.5 block self-end tabular-nums",
                        isStaff ? "text-white/70" : "text-[#64756B]"
                      )}>
                        {m.timestamp instanceof Date ? m.timestamp.toLocaleString() : 'Just now'}
                      </span>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply section */}
              <div className="p-4 border-t border-[#E6DDD0] bg-white">
                <form onSubmit={handleWebReplySubmit} className="flex gap-2.5">
                  <input
                    type="text"
                    value={webReply}
                    onChange={(e) => setWebReply(e.target.value)}
                    placeholder="Type a support reply..."
                    className="flex-1 py-2.5 px-3.5 bg-[#FAF7F2] focus:bg-white border border-[#E6DDD0] rounded-[8px] focus:outline-none focus:border-[#163326] text-sm text-[#15231C]"
                  />
                  <button
                    type="submit"
                    disabled={!webReply.trim() || webSubmitting}
                    className="px-4 py-2.5 bg-[#163326] hover:bg-[#1E4433] disabled:opacity-40 text-white rounded-[8px] transition-colors cursor-pointer font-semibold text-xs shrink-0 flex items-center gap-1.5"
                  >
                    {webSubmitting ? 'Sending...' : <><Send className="h-4 w-4" /> Send</>}
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="flex-grow flex flex-col items-center justify-center p-8 text-center text-[#64756B] h-[500px]">
              <LifeBuoy className="h-10 w-10 text-[#64756B]/50 mb-3" />
              <h4 className="font-bold text-[#15231C] text-base">Support Ticket Center</h4>
              <p className="text-xs text-[#64756B] mt-1 max-w-xs">Select a customer support ticket from the left list to view the conversation and reply.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
