import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../../lib/convexDb';
import { collection, onSnapshot, query, orderBy } from '../../lib/convexDb';
import { 
  Users, Eye, Globe, Search, Loader2, ArrowUpRight, TrendingUp, Compass, Monitor, Phone, Tablet, Laptop
} from 'lucide-react';
import { 
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip
} from 'recharts';

interface PageViewLog {
  id: string;
  path: string;
  referrer: string;
  userAgent: string;
  sessionId: string;
  keywords: string;
  timestamp: string;
}

export default function SimpleAnalyticsDashboard() {
  const [logs, setLogs] = useState<PageViewLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'hour' | 'day' | 'month' | 'year'>('day');

  useEffect(() => {
    const q = query(
      collection(db, 'analytics_pageviews'),
      orderBy('timestamp', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const parsed: PageViewLog[] = snapshot.docs.map(docSnap => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          path: data.path || '/',
          referrer: data.referrer || 'Direct / Bookmark',
          userAgent: data.userAgent || '',
          sessionId: data.sessionId || '',
          keywords: data.keywords || '',
          timestamp: data.timestamp || new Date().toISOString()
        };
      });
      setLogs(parsed);
      setLoading(false);
    }, (error) => {
      console.error('[Analytics Dashboard] Error streaming traffic:', error);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const stats = useMemo(() => {
    const now = new Date();
    const fifteenMinutesAgo = new Date(now.getTime() - 15 * 60 * 1000);
    
    const liveSessions = new Set<string>();
    const uniqueSessionIds = new Set<string>();
    const totalPageviews = logs.length;

    logs.forEach(log => {
      const logTime = new Date(log.timestamp);
      uniqueSessionIds.add(log.sessionId);
      if (logTime >= fifteenMinutesAgo) {
        liveSessions.add(log.sessionId);
      }
    });

    return {
      liveCount: Math.max(liveSessions.size, logs.length > 0 ? 1 : 0),
      uniqueCount: uniqueSessionIds.size,
      totalPageviews
    };
  }, [logs]);

  const chartData = useMemo(() => {
    if (logs.length === 0) return [];

    const groupedMap: Record<string, { pageviews: number; visitors: Set<string> }> = {};

    logs.forEach(log => {
      const d = new Date(log.timestamp);
      let key = '';

      if (activeTab === 'hour') {
        const hr = d.getHours().toString().padStart(2, '0');
        key = `${hr}:00`;
      } else if (activeTab === 'day') {
        const options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
        key = d.toLocaleDateString('en-US', options);
      } else if (activeTab === 'month') {
        key = d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      } else if (activeTab === 'year') {
        key = d.getFullYear().toString();
      }

      if (!groupedMap[key]) {
        groupedMap[key] = { pageviews: 0, visitors: new Set() };
      }
      groupedMap[key].pageviews += 1;
      groupedMap[key].visitors.add(log.sessionId);
    });

    const sortedKeys = Object.keys(groupedMap);
    if (activeTab === 'hour') {
      sortedKeys.sort((a, b) => parseInt(a) - parseInt(b));
    } else {
      sortedKeys.sort((a, b) => {
        const itemA = logs.find(log => {
          const d = new Date(log.timestamp);
          if (activeTab === 'day') {
            const options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
            return d.toLocaleDateString('en-US', options) === a;
          } else if (activeTab === 'month') {
            return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) === a;
          }
          return d.getFullYear().toString() === a;
        });
        const itemB = logs.find(log => {
          const d = new Date(log.timestamp);
          if (activeTab === 'day') {
            const options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
            return d.toLocaleDateString('en-US', options) === b;
          } else if (activeTab === 'month') {
            return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) === b;
          }
          return d.getFullYear().toString() === b;
        });
        
        if (!itemA || !itemB) return 0;
        return new Date(itemA.timestamp).getTime() - new Date(itemB.timestamp).getTime();
      });
    }

    return sortedKeys.map(k => ({
      name: k,
      pageviews: groupedMap[k].pageviews,
      visitors: groupedMap[k].visitors.size
    }));
  }, [logs, activeTab]);

  const referrers = useMemo(() => {
    const counts: Record<string, number> = {};
    logs.forEach(log => {
      let ref = log.referrer || 'Direct / Bookmark';
      if (ref.includes('google')) ref = 'Google Search';
      else if (ref.includes('instagram')) ref = 'Instagram';
      else if (ref.includes('facebook') || ref.includes('fb')) ref = 'Facebook';
      else if (ref.includes('tripadvisor')) ref = 'TripAdvisor';
      else if (ref.includes('bing') || ref.includes('yahoo')) ref = 'Search Engines';
      
      counts[ref] = (counts[ref] || 0) + 1;
    });

    return Object.entries(counts)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [logs]);

  const topPages = useMemo(() => {
    const counts: Record<string, number> = {};
    logs.forEach(log => {
      counts[log.path] = (counts[log.path] || 0) + 1;
    });

    return Object.entries(counts)
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 5);
  }, [logs]);

  const parsedKeywords = useMemo(() => {
    const counts: Record<string, number> = {};
    logs.forEach(log => {
      if (log.keywords && log.keywords.trim() !== '') {
        const kw = log.keywords.toLowerCase().trim();
        counts[kw] = (counts[kw] || 0) + 1;
      }
    });

    return Object.entries(counts)
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [logs]);

  const devices = useMemo(() => {
    let mobile = 0;
    let desktop = 0;
    let tablet = 0;

    logs.forEach(log => {
      const ua = log.userAgent.toLowerCase();
      if (ua.includes('ipad')) {
        tablet++;
      } else if (ua.includes('mobi') || ua.includes('android') || ua.includes('iphone')) {
        mobile++;
      } else {
        desktop++;
      }
    });

    const total = logs.length || 1;

    return [
      { name: 'Mobile', value: mobile, percentage: Math.round((mobile / total) * 100), color: '#163326', icon: Phone },
      { name: 'Desktop', value: desktop, percentage: Math.round((desktop / total) * 100), color: '#B86B1E', icon: Laptop },
      { name: 'Tablet', value: tablet, percentage: Math.round((tablet / total) * 100), color: '#7D8B83', icon: Tablet }
    ];
  }, [logs]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 bg-white rounded-[10px] border border-[#E6DDD0] min-h-[360px]">
        <Loader2 className="h-7 w-7 text-[#163326] animate-spin mb-3" />
        <p className="text-xs font-semibold text-[#5A6760]">Loading visitor analytics...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 text-left">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#15231C] tracking-tight">
            Website Traffic Insights
          </h1>
          <p className="text-sm text-[#5A6760] mt-1">
            Visitor sessions, top landing pages, and referral sources recorded across the application.
          </p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[8px] p-1 flex select-none self-start md:self-auto">
          {(['hour', 'day', 'month', 'year'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-1.5 rounded-[6px] text-xs font-semibold capitalize transition-colors cursor-pointer ${
                activeTab === tab 
                  ? 'bg-[#163326] text-white' 
                  : 'text-[#5A6760] hover:text-[#15231C]'
              }`}
            >
              {tab === 'hour' ? 'Hourly' : tab === 'day' ? 'Daily' : tab === 'month' ? 'Monthly' : 'Yearly'}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex justify-between items-start mb-3">
            <div className="p-2 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326]">
              <Users className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#1F5E3B] bg-[#E9F5EE] px-2 py-0.5 rounded-[6px] border border-[#C4E2D0]">
              Active Window
            </span>
          </div>
          <p className="text-xs font-medium text-[#5A6760] mb-1">Active Visitors (15m)</p>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-bold text-[#15231C] tracking-tight">{stats.liveCount}</span>
            <span className="text-xs font-medium text-[#1F5E3B]">online</span>
          </div>
          <p className="text-[11px] text-[#7D8B83] mt-2">Unique sessions active in the past 15 minutes.</p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex justify-between items-start mb-3">
            <div className="p-2 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326]">
              <Compass className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#5A6760] bg-[#FAF7F2] px-2 py-0.5 rounded-[6px] border border-[#E6DDD0]">
              Unique Sessions
            </span>
          </div>
          <p className="text-xs font-medium text-[#5A6760] mb-1">Unique Visitors</p>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-bold text-[#15231C] tracking-tight">{stats.uniqueCount}</span>
            <span className="text-xs font-medium text-[#163326] flex items-center gap-0.5">
              <ArrowUpRight className="h-3.5 w-3.5" /> Sessions
            </span>
          </div>
          <p className="text-[11px] text-[#7D8B83] mt-2">Distinct browser sessions recorded on site.</p>
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex justify-between items-start mb-3">
            <div className="p-2 rounded-[8px] bg-[#FAF7F2] border border-[#E6DDD0] text-[#B86B1E]">
              <Eye className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#B86B1E] bg-[#FBF3E8] px-2 py-0.5 rounded-[6px] border border-[#EAD3B5]">
              Pageviews
            </span>
          </div>
          <p className="text-xs font-medium text-[#5A6760] mb-1">Total Pageviews</p>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-bold text-[#15231C] tracking-tight">{stats.totalPageviews}</span>
            <span className="text-xs font-medium text-[#B86B1E] flex items-center gap-0.5">
              <TrendingUp className="h-3.5 w-3.5" /> Views
            </span>
          </div>
          <p className="text-[11px] text-[#7D8B83] mt-2">Cumulative page loads across all routes.</p>
        </div>
      </div>

      {/* Main Chart & Devices */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 lg:col-span-2 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-bold text-[#15231C] text-base">Traffic Trend</h3>
              <p className="text-xs text-[#5A6760]">Visitor volume grouped by {activeTab}</p>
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

          <div className="h-68 w-full">
            {chartData.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[#7D8B83] gap-1.5">
                <TrendingUp className="h-7 w-7 stroke-1.5" />
                <span className="text-xs font-medium">No visits tracked yet in this period</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorPV" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#163326" stopOpacity={0.18}/>
                      <stop offset="95%" stopColor="#163326" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorVT" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#B86B1E" stopOpacity={0.18}/>
                      <stop offset="95%" stopColor="#B86B1E" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis 
                    dataKey="name" 
                    tickLine={false} 
                    axisLine={false} 
                    tick={{ fontSize: 11, fontWeight: 500, fill: '#7D8B83' }} 
                  />
                  <YAxis 
                    tickLine={false} 
                    axisLine={false} 
                    allowDecimals={false}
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
                  <Area type="monotone" dataKey="pageviews" name="Pageviews" stroke="#163326" strokeWidth={2} fillOpacity={1} fill="url(#colorPV)" />
                  <Area type="monotone" dataKey="visitors" name="Unique Visitors" stroke="#B86B1E" strokeWidth={2} fillOpacity={1} fill="url(#colorVT)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Device Breakdown */}
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5 flex flex-col justify-between">
          <div>
            <h3 className="font-bold text-[#15231C] text-base mb-0.5">Visitor Devices</h3>
            <p className="text-xs text-[#5A6760] mb-5">Client form factors parsed from user agents</p>

            {logs.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 text-[#7D8B83] h-48">
                <Monitor className="h-6 w-6 stroke-1.5 mb-1.5" />
                <span className="text-xs font-medium">Awaiting device logs</span>
              </div>
            ) : (
              <div className="space-y-5 tabular-nums">
                {devices.map(device => {
                  const DeviceIcon = device.icon;
                  return (
                    <div key={device.name} className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-[#FAF7F2] border border-[#E6DDD0] text-[#163326] rounded-[8px]">
                          <DeviceIcon className="h-4 w-4" />
                        </div>
                        <div>
                          <span className="font-semibold text-sm text-[#15231C] block">{device.name}</span>
                          <span className="text-[11px] text-[#7D8B83]">{device.value} visits</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-[#15231C] text-sm">{device.percentage}%</span>
                        <div className="w-16 h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden mt-1">
                          <div className="h-full rounded-[4px]" style={{ width: `${device.percentage}%`, backgroundColor: device.color }} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#E6DDD0] flex items-center justify-between text-xs text-[#5A6760]">
            <span>Telemetry Status</span>
            <span className="font-semibold text-[#1F5E3B]">Operational</span>
          </div>
        </div>
      </div>

      {/* Referrers, Keywords & Popular Pages */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex items-center gap-2 mb-1">
            <Globe className="h-4 w-4 text-[#163326]" />
            <h3 className="font-bold text-[#15231C] text-base">Referral Sources</h3>
          </div>
          <p className="text-xs text-[#5A6760] mb-4">Origin channels for incoming visitors</p>
          
          {referrers.length === 0 ? (
            <p className="text-xs text-[#7D8B83] py-8 text-center">No referrers logged</p>
          ) : (
            <div className="space-y-3.5 tabular-nums">
              {referrers.map((referrer) => {
                const percent = Math.round((referrer.value / logs.length) * 100);
                return (
                  <div key={referrer.name} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#15231C] truncate">{referrer.name}</span>
                      <span className="text-[#5A6760] font-semibold shrink-0">{referrer.value} views</span>
                    </div>
                    <div className="w-full h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden">
                      <div className="h-full bg-[#163326] rounded-[4px]" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex items-center gap-2 mb-1">
            <Search className="h-4 w-4 text-[#B86B1E]" />
            <h3 className="font-bold text-[#15231C] text-base">Search Keywords</h3>
          </div>
          <p className="text-xs text-[#5A6760] mb-4">Query phrases captured from search parameters</p>

          {parsedKeywords.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-[#7D8B83]">
              <Search className="h-5 w-5 mb-1.5 stroke-1.5" />
              <p className="text-xs text-center">No search keywords recorded yet</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E6DDD0] tabular-nums">
              {parsedKeywords.map((kw) => (
                <div key={kw.word} className="flex justify-between items-center py-2.5 first:pt-0 last:pb-0">
                  <span className="text-xs font-mono font-semibold text-[#163326] bg-[#FAF7F2] px-2 py-0.5 rounded-[6px] border border-[#E6DDD0]">
                    "{kw.word}"
                  </span>
                  <span className="text-xs font-semibold text-[#15231C]">{kw.count} searches</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E6DDD0] rounded-[10px] p-5">
          <div className="flex items-center gap-2 mb-1">
            <Compass className="h-4 w-4 text-[#163326]" />
            <h3 className="font-bold text-[#15231C] text-base">Top Pages</h3>
          </div>
          <p className="text-xs text-[#5A6760] mb-4">Most visited routes across the application</p>

          {topPages.length === 0 ? (
            <p className="text-xs text-[#7D8B83] py-8 text-center">No pages logged</p>
          ) : (
            <div className="space-y-3.5 tabular-nums">
              {topPages.map((page) => {
                const maxViews = topPages[0]?.views || 1;
                const ratio = Math.round((page.views / maxViews) * 100);
                return (
                  <div key={page.path} className="space-y-1">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-mono text-[#15231C] font-medium max-w-[170px] truncate">{page.path}</span>
                      <span className="font-semibold text-[#5A6760]">{page.views} views</span>
                    </div>
                    <div className="w-full h-1.5 bg-[#FAF7F2] rounded-[4px] overflow-hidden">
                      <div className="h-full bg-[#B86B1E] rounded-[4px]" style={{ width: `${ratio}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
