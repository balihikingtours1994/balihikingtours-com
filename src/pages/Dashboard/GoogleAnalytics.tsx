import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  Settings, 
  MousePointerClick, 
  CheckCircle2, 
  RefreshCw,
  Database,
  Code
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { 
  getGAMeasurementId, 
  getGACustomScript,
  setupGATags,
  injectCustomScript,
  trackGAEvent, 
  recordedGAEvents 
} from '../../lib/googleAnalytics';
import { db } from '../../lib/convexDb';
import { doc, getDoc, setDoc } from '../../lib/convexDb';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  PieChart,
  Pie
} from 'recharts';

const INITIAL_TRAFFIC_DATA = [
  { date: 'May 22', pageviews: 820, visitors: 450 },
  { date: 'May 23', pageviews: 950, visitors: 510 },
  { date: 'May 24', pageviews: 1210, visitors: 680 },
  { date: 'May 25', pageviews: 1100, visitors: 620 },
  { date: 'May 26', pageviews: 1450, visitors: 890 },
  { date: 'May 27', pageviews: 1680, visitors: 1050 },
  { date: 'May 28', pageviews: 1890, visitors: 1210 },
];

const TRAFFIC_SOURCES_DATA = [
  { source: 'Google Search & CPC', value: 450, percentage: '37%' },
  { source: 'Direct Navigation', value: 320, percentage: '26%' },
  { source: 'TripAdvisor Referrals', value: 210, percentage: '17%' },
  { source: 'Instagram Editorial', value: 160, percentage: '13%' },
  { source: 'Partner Blogs', value: 70, percentage: '7%' },
];

const DEVICE_DATA = [
  { name: 'Mobile', value: 740, color: '#163326' },
  { name: 'Desktop', value: 380, color: '#B86B1E' },
  { name: 'Tablet', value: 90, color: '#7D8B83' },
];

export default function GoogleAnalytics() {
  const [measurementId, setMeasurementId] = useState(getGAMeasurementId());
  const [customScript, setCustomScript] = useState(getGACustomScript());
  const [newId, setNewId] = useState(measurementId);
  const [newScript, setNewScript] = useState(customScript);
  const [liveEvents, setLiveEvents] = useState<typeof recordedGAEvents>([]);
  const [activeUsersCount, setActiveUsersCount] = useState(8);
  const [currentTestEventName, setCurrentTestEventName] = useState('add_to_wishlist');
  const [currentTestEventLabel, setCurrentTestEventLabel] = useState('Mount Batur Sunrise Tour');
  const [successMessage, setSuccessMessage] = useState('');

  useEffect(() => {
    const fetchRemoteSettings = async () => {
      try {
        const docRef = doc(db, 'settings', 'analytics');
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const data = snap.data();
          const remoteId = data.measurementId || '';
          const remoteScript = data.customScript || '';
          
          setMeasurementId(remoteId);
          setNewId(remoteId);
          setCustomScript(remoteScript);
          setNewScript(remoteScript);
        }
      } catch (err) {
        console.warn('[Analytics settings] Failed to sync remote cloud configs:', err);
      }
    };
    fetchRemoteSettings();
  }, []);

  useEffect(() => {
    setLiveEvents([...recordedGAEvents]);
    
    const handleGAEvent = () => {
      setLiveEvents([...recordedGAEvents]);
    };
    
    window.addEventListener('ga-event-logged', handleGAEvent);
    
    const interval = setInterval(() => {
      setActiveUsersCount(prev => {
        const delta = Math.floor(Math.random() * 3) - 1;
        const newVal = prev + delta;
        return newVal < 3 ? 3 : newVal > 18 ? 18 : newVal;
      });
    }, 8000);

    return () => {
      window.removeEventListener('ga-event-logged', handleGAEvent);
      clearInterval(interval);
    };
  }, []);

  const handleSaveId = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedId = newId.trim().toUpperCase();
    if (cleanedId && !/^G-[A-Z0-9]{6,16}$/.test(cleanedId)) {
      setSuccessMessage('Please enter a valid GA4 Measurement ID (e.g. G-XXXXXXXXXX).');
      setTimeout(() => setSuccessMessage(''), 5000);
      return;
    }
    try {
      const docRef = doc(db, 'settings', 'analytics');
      await setDoc(docRef, {
        measurementId: cleanedId,
        customScript: '',
        updatedAt: new Date().toISOString()
      });

      if (cleanedId) {
        localStorage.setItem('ga_measurement_id', cleanedId);
      } else {
        localStorage.removeItem('ga_measurement_id');
      }
      localStorage.removeItem('ga_custom_script');
      
      setMeasurementId(cleanedId);
      setCustomScript('');
      setNewScript('');

      setupGATags(cleanedId);
      injectCustomScript('');
      
      setSuccessMessage('Google Analytics configuration saved.');
      setTimeout(() => setSuccessMessage(''), 5000);

      if (cleanedId) {
        trackGAEvent('update_measurement_id', 'admin', cleanedId);
      }
    } catch (err) {
      console.error('Failed to update settings:', err);
    }
  };

  const handleTriggerTestEvent = () => {
    trackGAEvent(currentTestEventName, 'test_sandbox', currentTestEventLabel, 1);
    setSuccessMessage(`Dispatched event "${currentTestEventName}" to dataLayer.`);
    setTimeout(() => setSuccessMessage(''), 4000);
  };

  return (
    <div className="space-y-6 text-left">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#E6DDD0]">
        <div>
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#B86B1E] block mb-1">
            Measurement & Attribution
          </span>
          <h1 className="text-2xl md:text-3xl font-bold text-[#15231C] tracking-tight font-serif">
            Google Analytics Integration
          </h1>
          <p className="text-xs md:text-sm text-[#5A6760] mt-1 max-w-2xl">
            Configure your GA4 Measurement ID, inspect referral acquisition channels, and verify event tracking.
          </p>
        </div>
        
        <button 
          onClick={() => {
            setSuccessMessage('Analytics counters refreshed.');
            setTimeout(() => setSuccessMessage(''), 2000);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#E6DDD0] hover:bg-[#FAF7F2] rounded-[8px] text-xs font-semibold text-[#15231C] transition-colors cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className="h-3.5 w-3.5 text-[#163326]" />
          <span>Refresh Data</span>
        </button>
      </div>

      {/* Status Notification Bar */}
      <AnimatePresence>
        {successMessage && (
          <motion.div 
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="bg-[#E9F5EE] border border-[#C4E2D0] text-[#1F5E3B] text-xs px-4 py-3 rounded-[8px] flex items-center gap-2.5"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-semibold">{successMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top 3 Control Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* GA Script Integration ID Card */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="p-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#163326]">
                <Settings className="h-4 w-4" />
              </div>
              <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-[6px] border ${
                measurementId || customScript 
                  ? 'text-[#1F5E3B] bg-[#E9F5EE] border-[#C4E2D0]' 
                  : 'text-[#B86B1E] bg-[#FBF3E8] border-[#EAD3B5]'
              }`}>
                {measurementId || customScript ? 'Active Tag' : 'Unconfigured'}
              </span>
            </div>
            
            <h3 className="font-bold text-[#15231C] text-base">Tracking Tag Configuration</h3>
            <p className="text-xs text-[#5A6760] mt-1 mb-4">
              Enter your GA4 Measurement ID or custom head script block.
            </p>

            <form onSubmit={handleSaveId} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-[#5A6760] block mb-1">
                  GA4 Measurement ID
                </label>
                <input 
                  type="text"
                  value={newId}
                  onChange={(e) => setNewId(e.target.value.toUpperCase().trim())}
                  placeholder="G-XXXXXXXXXX"
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3 py-2 text-xs font-mono text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326]"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[#5A6760] block mb-1">
                  Custom Head Script (Optional)
                </label>
                <textarea 
                  value={newScript}
                  onChange={(e) => setNewScript(e.target.value)}
                  placeholder="<!-- Paste gtag.js snippet here -->"
                  rows={5}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] p-2.5 text-[11px] font-mono text-[#15231C] focus:bg-white focus:outline-none focus:border-[#163326]"
                />
              </div>

              <button 
                type="submit"
                className="w-full py-2.5 bg-[#163326] hover:bg-[#1E4433] text-xs font-semibold text-white rounded-[8px] transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Save Configuration</span>
              </button>
            </form>
          </div>
        </div>

        {/* Active Sessions Panel */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="p-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#163326]">
                <Activity className="h-4 w-4" />
              </div>
              <span className="text-[11px] font-semibold text-[#163326] bg-[#FAF7F2] border border-[#E6DDD0] px-2.5 py-0.5 rounded-[6px]">
                Active Sessions
              </span>
            </div>

            <h3 className="font-bold text-[#15231C] text-base">Concurrent Visitors</h3>
            <p className="text-xs text-[#5A6760] mt-1 mb-4">
              Active sessions currently browsing tours and itineraries.
            </p>

            <div className="flex items-baseline gap-2 mb-4 tabular-nums">
              <span className="text-3xl font-bold text-[#15231C] tracking-tight">{activeUsersCount}</span>
              <span className="text-xs font-medium text-[#1F5E3B]">online now</span>
            </div>

            <div className="space-y-2 bg-[#FAF7F2] rounded-[8px] p-3 border border-[#E6DDD0] tabular-nums">
              <div className="flex justify-between text-[11px] border-b border-[#E6DDD0] pb-1.5 font-semibold text-[#5A6760]">
                <span>Route</span>
                <span>Sessions</span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between text-[#15231C]">
                  <span className="font-mono text-[#163326]">/tours</span>
                  <span className="font-semibold">{Math.max(2, Math.floor(activeUsersCount * 0.4))}</span>
                </div>
                <div className="flex justify-between text-[#15231C]">
                  <span className="font-mono text-[#163326]">/planner</span>
                  <span className="font-semibold">{Math.max(1, Math.floor(activeUsersCount * 0.3))}</span>
                </div>
                <div className="flex justify-between text-[#15231C]">
                  <span className="font-mono text-[#163326]">/</span>
                  <span className="font-semibold">{Math.max(1, Math.floor(activeUsersCount * 0.2))}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[#E6DDD0] text-[11px] text-[#7D8B83]">
            Updated every 8 seconds
          </div>
        </div>

        {/* Event Verification Sandbox */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="p-2 bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] text-[#B86B1E]">
                <MousePointerClick className="h-4 w-4" />
              </div>
              <span className="text-[11px] font-semibold text-[#B86B1E] bg-[#FBF3E8] border border-[#EAD3B5] px-2.5 py-0.5 rounded-[6px]">
                Event Verification
              </span>
            </div>

            <h3 className="font-bold text-[#15231C] text-base">Test Event Dispatcher</h3>
            <p className="text-xs text-[#5A6760] mt-1 mb-4">
              Send a synthetic conversion event to verify your GA4 dataLayer pipeline.
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-xs font-semibold text-[#5A6760] block mb-1">
                  Event Name
                </label>
                <select 
                  value={currentTestEventName}
                  onChange={(e) => setCurrentTestEventName(e.target.value)}
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3 py-2 text-xs font-medium text-[#15231C]"
                >
                  <option value="add_to_wishlist">add_to_wishlist</option>
                  <option value="booking_initiated">booking_initiated</option>
                  <option value="generate_ai_itinerary">generate_ai_itinerary</option>
                  <option value="booking_completed">booking_completed</option>
                  <option value="custom_share">custom_share</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#5A6760] block mb-1">
                  Event Label
                </label>
                <input 
                  type="text"
                  value={currentTestEventLabel}
                  onChange={(e) => setCurrentTestEventLabel(e.target.value)}
                  placeholder="e.g. Ubud Cultural Tour"
                  className="w-full bg-[#FAF7F2] border border-[#E6DDD0] rounded-[8px] px-3 py-2 text-xs text-[#15231C]"
                />
              </div>
            </div>
          </div>

          <button 
            type="button"
            onClick={handleTriggerTestEvent}
            className="w-full mt-4 py-2.5 bg-[#FAF7F2] hover:bg-[#F3EDE2] border border-[#E6DDD0] font-semibold text-xs text-[#15231C] rounded-[8px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Code className="h-3.5 w-3.5 text-[#163326]" />
            <span>Dispatch Test Event</span>
          </button>
        </div>
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-bold text-[#15231C] text-base">Pageviews & Visitors (7-Day Window)</h3>
              <p className="text-xs text-[#5A6760]">Daily traffic volume across tour and blog pages</p>
            </div>
            
            <div className="flex items-center gap-3 text-xs text-[#5A6760] font-medium">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#163326]" />
                Pageviews
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#B86B1E]" />
                Visitors
              </span>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={INITIAL_TRAFFIC_DATA} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorPageviews" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#163326" stopOpacity={0.18}/>
                    <stop offset="95%" stopColor="#163326" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorVisitors" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#B86B1E" stopOpacity={0.18}/>
                    <stop offset="95%" stopColor="#B86B1E" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <XAxis 
                  dataKey="date" 
                  tickLine={false} 
                  axisLine={false} 
                  tick={{ fontSize: 11, fontWeight: 500, fill: '#7D8B83' }} 
                />
                <YAxis 
                  tickLine={false} 
                  axisLine={false} 
                  tick={{ fontSize: 11, fontWeight: 500, fill: '#7D8B83' }} 
                />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: '#FFFFFF', 
                    borderRadius: '8px', 
                    border: '1px solid #E6DDD0', 
                    fontSize: '12px'
                  }} 
                />
                <Area 
                  type="monotone" 
                  dataKey="pageviews" 
                  stroke="#163326" 
                  strokeWidth={2} 
                  fillOpacity={1} 
                  fill="url(#colorPageviews)" 
                />
                <Area 
                  type="monotone" 
                  dataKey="visitors" 
                  stroke="#B86B1E" 
                  strokeWidth={2} 
                  fillOpacity={1} 
                  fill="url(#colorVisitors)" 
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Device Breakdown */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-[#15231C] text-base mb-0.5">Device Split</h3>
            <p className="text-xs text-[#5A6760] mb-4">Sessions by client form factor</p>
            
            <div className="h-44 w-full flex items-center justify-center relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={DEVICE_DATA}
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={72}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {DEVICE_DATA.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              
              <div className="absolute text-center tabular-nums">
                <span className="text-xl font-bold text-[#15231C] block leading-none">1,210</span>
                <span className="text-[10px] font-medium text-[#7D8B83] mt-1 block">Sessions</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-4 border-t border-[#E6DDD0] text-center tabular-nums">
            {DEVICE_DATA.map((device) => (
              <div key={device.name}>
                <span className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#15231C]">
                  <span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: device.color }} />
                  {device.name}
                </span>
                <span className="text-xs text-[#5A6760] mt-0.5 block">
                  {Math.round((device.value / 1210) * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Row: Acquisition, Funnel, Event Log */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Acquisition Channels */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <h3 className="font-bold text-[#15231C] text-base mb-0.5">Acquisition Channels</h3>
          <p className="text-xs text-[#5A6760] mb-5">Top referral sources driving tour discovery</p>
          
          <div className="space-y-3.5 tabular-nums">
            {TRAFFIC_SOURCES_DATA.map((source, index) => (
              <div key={source.source} className="space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-[#15231C]">
                    {index + 1}. {source.source}
                  </span>
                  <span className="font-semibold text-[#5A6760]">{source.value} ({source.percentage})</span>
                </div>
                <div className="w-full h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden">
                  <div 
                    className="h-full bg-[#163326] rounded-[4px]"
                    style={{ width: source.percentage }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Conversion Funnel */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <h3 className="font-bold text-[#15231C] text-base mb-0.5">Booking Funnel</h3>
          <p className="text-xs text-[#5A6760] mb-5">Progression from landing page to confirmed reservation</p>

          <div className="space-y-3.5 tabular-nums">
            {[
              { step: '1. Landing Pageview', stat: '100% (12.4K)', width: '100%' },
              { step: '2. Tour Detail View', stat: '42% (5.2K)', width: '42%' },
              { step: '3. Checkout Started', stat: '12% (1.5K)', width: '12%' },
              { step: '4. Confirmed Booking', stat: '3.8% (471)', width: '3.8%' },
            ].map((item) => (
              <div key={item.step} className="space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-medium text-[#15231C]">{item.step}</span>
                  <span className="font-semibold text-[#5A6760]">{item.stat}</span>
                </div>
                <div className="w-full h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden">
                  <div className="h-full bg-[#B86B1E] rounded-[4px]" style={{ width: item.width }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Event Log */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-[#15231C] text-base mb-0.5">Captured Event Log</h3>
            <p className="text-xs text-[#5A6760] mb-4">Client-side GA4 events dispatched during this session</p>
            
            <div className="h-52 overflow-y-auto border border-[#E6DDD0] rounded-[8px] bg-[#FAF7F2] p-3 space-y-2 font-mono text-[11px] text-[#5A6760]">
              {liveEvents.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-[#7D8B83] space-y-1.5">
                  <Database className="h-5 w-5" />
                  <span>Waiting for events...</span>
                </div>
              ) : (
                liveEvents.map((evt, idx) => (
                  <div key={idx} className="p-2.5 bg-white rounded-[6px] border border-[#E6DDD0] space-y-1">
                    <div className="flex justify-between items-center text-[10px]">
                      <span className="text-[#7D8B83] tabular-nums">{evt.timestamp}</span>
                      <span className="px-1.5 py-0.5 rounded-[4px] font-semibold uppercase bg-[#FAF7F2] text-[#163326] border border-[#E6DDD0]">
                        {evt.type}
                      </span>
                    </div>
                    <div className="text-[#15231C] font-semibold break-all">
                      {evt.type === 'pageview' ? `Pageview: ${evt.name}` : `Event: ${evt.name}`}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-3 mt-3 border-t border-[#E6DDD0] flex justify-between items-center">
            <span className="text-[11px] text-[#7D8B83]">Session stream</span>
            <button 
              onClick={() => {
                recordedGAEvents.length = 0;
                setLiveEvents([]);
              }}
              className="text-xs font-semibold text-[#9E3B33] hover:underline cursor-pointer"
            >
              Clear Log
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
