import React, { useEffect, useState } from 'react';
import { Navbar } from './components/Navbar';
import { Dashboard } from './pages/admin/Dashboard';
import { ChannelsManager } from './pages/admin/ChannelsManager';
import { ScheduleGrid } from './pages/admin/ScheduleGrid';
import { MediaServers } from './pages/admin/MediaServers';
import { MediaLibrary } from './pages/admin/MediaLibrary';
import { SetupGuide } from './pages/admin/SetupGuide';
import { TVPlayer } from './pages/tv/TVPlayer';

const VALID_TABS = new Set(['dashboard', 'channels', 'schedule', 'servers', 'media', 'guide', 'tv']);

function getRouteFromUrl(): { tab: string; channelNumber: number | null } {
  if (typeof window === 'undefined') return { tab: 'dashboard', channelNumber: null };

  const params = new URLSearchParams(window.location.search);
  const rawPage = params.get('page');
  const rawChannel = params.get('channel');

  let channelNumber: number | null = null;
  if (rawChannel) {
    const parsed = parseInt(rawChannel, 10);
    if (!isNaN(parsed) && parsed > 0) channelNumber = parsed;
  }

  const pathMatch = window.location.pathname.match(/^\/tv\/(\d+)\/?$/);
  if (pathMatch) {
    const parsed = parseInt(pathMatch[1], 10);
    if (!isNaN(parsed) && parsed > 0) channelNumber = parsed;
  }

  let tab = 'dashboard';
  if (rawPage && VALID_TABS.has(rawPage)) {
    tab = rawPage;
  } else if (channelNumber !== null) {
    tab = 'tv';
  }

  return { tab, channelNumber };
}

function updateUrlRoute(
  tab: string,
  channelNumber?: number | null,
  mode: 'push' | 'replace' = 'push'
) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);

  if (tab === 'dashboard') {
    url.searchParams.delete('page');
    url.searchParams.delete('channel');
  } else {
    url.searchParams.set('page', tab);
    if ((tab === 'tv' || tab === 'schedule') && channelNumber != null) {
      url.searchParams.set('channel', String(channelNumber));
    } else {
      url.searchParams.delete('channel');
    }
  }

  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;

  if (mode === 'push') {
    window.history.pushState({}, '', nextUrl);
  } else {
    window.history.replaceState({}, '', nextUrl);
  }
}

export const App: React.FC = () => {
  const initialRoute = getRouteFromUrl();
  const [currentTab, setCurrentTab] = useState<string>(initialRoute.tab);
  const [activeTVChannelNumber, setActiveTVChannelNumber] = useState<number>(initialRoute.channelNumber ?? 1);
  const [scheduleChannelNumber, setScheduleChannelNumber] = useState<number | undefined>(
    initialRoute.tab === 'schedule' ? (initialRoute.channelNumber ?? undefined) : undefined
  );

  useEffect(() => {
    const handlePopState = () => {
      const route = getRouteFromUrl();
      setCurrentTab(route.tab);
      if (route.tab === 'tv' && route.channelNumber !== null) {
        setActiveTVChannelNumber(route.channelNumber);
      } else if (route.tab === 'schedule') {
        setScheduleChannelNumber(route.channelNumber ?? undefined);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLaunchTV = (channelNumber?: number) => {
    const target = channelNumber ?? activeTVChannelNumber;
    setActiveTVChannelNumber(target);
    setCurrentTab('tv');
    updateUrlRoute('tv', target, 'push');
  };

  const handleNavigateTab = (tab: string) => {
    if (tab === 'tv') {
      handleLaunchTV();
      return;
    }
    setCurrentTab(tab);
    updateUrlRoute(tab, tab === 'schedule' ? scheduleChannelNumber : null, 'push');
  };

  if (currentTab === 'tv') {
    return (
      <TVPlayer
        initialChannelNumber={activeTVChannelNumber}
        onChannelChange={num => {
          setActiveTVChannelNumber(num);
          updateUrlRoute('tv', num, 'replace');
        }}
        onExit={() => {
          setCurrentTab('dashboard');
          updateUrlRoute('dashboard', null, 'push');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-cyan-500 selection:text-slate-950">
      <Navbar currentTab={currentTab} setCurrentTab={handleNavigateTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 overflow-y-auto">
        {currentTab === 'dashboard' && (
          <Dashboard
            onSelectChannel={ch => handleLaunchTV(ch.number)}
            onLaunchTV={handleLaunchTV}
            onOpenGuide={() => handleNavigateTab('guide')}
          />
        )}
        {currentTab === 'channels' && (
          <ChannelsManager onLaunchTV={handleLaunchTV} />
        )}
        {currentTab === 'schedule' && (
          <ScheduleGrid
            initialChannelNumber={scheduleChannelNumber}
            onChannelChange={num => {
              setScheduleChannelNumber(num);
              updateUrlRoute('schedule', num, 'replace');
            }}
          />
        )}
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
