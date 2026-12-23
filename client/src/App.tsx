import React, { useEffect, useState } from 'react';
import { Navbar } from './components/Navbar';
import { Dashboard } from './pages/admin/Dashboard';
import { ChannelsManager } from './pages/admin/ChannelsManager';
import { ScheduleGrid } from './pages/admin/ScheduleGrid';
import { MediaServers } from './pages/admin/MediaServers';
import { MediaLibrary } from './pages/admin/MediaLibrary';
import { SetupGuide } from './pages/admin/SetupGuide';
import { TVPlayer } from './pages/tv/TVPlayer';

function getChannelFromUrl(): number | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('channel');
  if (raw) {
    const parsed = parseInt(raw, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  const pathMatch = window.location.pathname.match(/^\/tv\/(\d+)\/?$/);
  if (pathMatch) {
    const parsed = parseInt(pathMatch[1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function updateUrlChannel(channelNumber: number | null, mode: 'push' | 'replace' = 'replace') {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (channelNumber !== null) {
    url.searchParams.set('channel', String(channelNumber));
  } else {
    url.searchParams.delete('channel');
  }
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  if (mode === 'push') {
    window.history.pushState({}, '', nextUrl);
  } else {
    window.history.replaceState({}, '', nextUrl);
  }
}

export const App: React.FC = () => {
  const initialChannelFromUrl = getChannelFromUrl();
  const [currentTab, setCurrentTab] = useState<string>(initialChannelFromUrl !== null ? 'tv' : 'dashboard');
  const [activeTVChannelNumber, setActiveTVChannelNumber] = useState<number>(initialChannelFromUrl ?? 1);

  useEffect(() => {
    const handlePopState = () => {
      const ch = getChannelFromUrl();
      if (ch !== null) {
        setActiveTVChannelNumber(ch);
        setCurrentTab('tv');
      } else {
        setCurrentTab('dashboard');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLaunchTV = (channelNumber?: number) => {
    const target = channelNumber ?? activeTVChannelNumber;
    setActiveTVChannelNumber(target);
    setCurrentTab('tv');
    updateUrlChannel(target, 'push');
  };

  if (currentTab === 'tv') {
    return (
      <TVPlayer
        initialChannelNumber={activeTVChannelNumber}
        onChannelChange={num => {
          setActiveTVChannelNumber(num);
          updateUrlChannel(num, 'replace');
        }}
        onExit={() => {
          setCurrentTab('dashboard');
          updateUrlChannel(null, 'push');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-cyan-500 selection:text-slate-950">
      <Navbar currentTab={currentTab} setCurrentTab={setCurrentTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 overflow-y-auto">
        {currentTab === 'dashboard' && (
          <Dashboard
            onSelectChannel={ch => handleLaunchTV(ch.number)}
            onLaunchTV={handleLaunchTV}
            onOpenGuide={() => setCurrentTab('guide')}
          />
        )}
        {currentTab === 'channels' && (
          <ChannelsManager onLaunchTV={handleLaunchTV} />
        )}
        {currentTab === 'schedule' && <ScheduleGrid />}
        {currentTab === 'servers' && <MediaServers />}
        {currentTab === 'media' && <MediaLibrary />}
        {currentTab === 'guide' && <SetupGuide onLaunchTV={handleLaunchTV} />}
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-600">
        MagicTV • Pseudo-Live Movie Channels Playout Server for Plex & Jellyfin
      </footer>
    </div>
  );
};
