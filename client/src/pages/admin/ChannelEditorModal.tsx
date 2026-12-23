import React, { useState, useEffect, useRef } from 'react';
import { X, Sparkles, Check, Clock, Plus, Trash2, Coffee, Upload, Image as ImageIcon } from 'lucide-react';
import { Channel } from '../../types';

const ACCENT_PRESETS = [
  '#06b6d4', // Cyan
  '#3b82f6', // Blue
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#ef4444', // Red
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#64748b', // Slate
];

function deriveBadgePreview(name: string, callSign: string): string {
  const cleaned = callSign.trim();
  if (cleaned) return cleaned.toUpperCase().slice(0, 6);
  const words = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TV';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map(w => w[0]).join('').slice(0, 5).toUpperCase();
}

interface ChannelEditorModalProps {
  channel: Channel | null;
  onClose: () => void;
  onSaved: () => void;
}

export const ChannelEditorModal: React.FC<ChannelEditorModalProps> = ({
  channel,
  onClose,
  onSaved,
}) => {
  const [number, setNumber] = useState(channel ? channel.number : 1);
  const [name, setName] = useState(channel ? channel.name : '');
  const [description, setDescription] = useState(channel?.description || '');
  const [logoUrl, setLogoUrl] = useState(channel?.logoUrl || '');
  const [callSign, setCallSign] = useState(channel?.callSign || '');
  const [tagline, setTagline] = useState(channel?.tagline || '');
  const [accentColor, setAccentColor] = useState(channel?.accentColor || '#06b6d4');
  const [language, setLanguage] = useState(channel?.language || '');
  const [country, setCountry] = useState(channel?.country || '');
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [groupTitle, setGroupTitle] = useState(channel?.groupTitle || 'Movies');
  const [channelType, setChannelType] = useState<'movie' | 'series' | 'mixed'>(channel?.type || 'movie');
  const [playMode, setPlayMode] = useState<'shuffle' | 'sequential'>(channel?.playMode || 'shuffle');
  const [mode, setMode] = useState<'continuous' | 'slotted'>(channel?.mode || 'continuous');
  const [slotDuration, setSlotDuration] = useState(channel?.slotDuration || 120);
  const [shuffle, setShuffle] = useState(channel ? channel.shuffle : true);

  // Smart Rules
  const initialRules = channel?.rules ? JSON.parse(channel.rules) : {};
  const [selectedGenres, setSelectedGenres] = useState<string[]>(initialRules.genres || []);
  const [seriesName, setSeriesName] = useState<string>(initialRules.seriesNames?.[0] || '');
  const [minYear, setMinYear] = useState<string>(initialRules.minYear ? String(initialRules.minYear) : '');
  const [maxYear, setMaxYear] = useState<string>(initialRules.maxYear ? String(initialRules.maxYear) : '');
  const [minRating, setMinRating] = useState<string>(initialRules.minRating ? String(initialRules.minRating) : '');
  const [sortBy, setSortBy] = useState<string>(initialRules.sortBy || (channelType === 'series' ? 'episode_asc' : 'random'));
  const [enableIntermissions, setEnableIntermissions] = useState<boolean>(initialRules.enableIntermissions ?? true);
  const [intermissionBreakMinutes, setIntermissionBreakMinutes] = useState<number>(initialRules.intermissionBreakMinutes ?? 5);

  // Time Blocks configuration
  const [timeBlocks, setTimeBlocks] = useState<any[]>(initialRules.timeBlocks || []);

  const addTimeBlock = () => {
    setTimeBlocks(prev => [
      ...prev,
      {
        name: `Block ${prev.length + 1}`,
        startHour: 12,
        endHour: 14,
        type: 'movie',
      },
    ]);
  };

  const removeTimeBlock = (index: number) => {
    setTimeBlocks(prev => prev.filter((_, i) => i !== index));
  };

  const updateTimeBlock = (index: number, field: string, value: any) => {
    setTimeBlocks(prev => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const applyDefaultMixedBlocks = () => {
    setTimeBlocks([
      { name: 'Overnight Off-Air', startHour: 1, endHour: 4, type: 'off_air' },
      { name: 'Morning TV Rotation', startHour: 4, endHour: 12, type: 'daily_rotation' },
      { name: 'Lunch Movie Matinee', startHour: 12, endHour: 14, type: 'movie' },
      { name: 'Afternoon TV Rotation', startHour: 14, endHour: 20, type: 'daily_rotation' },
      { name: 'Primetime Feature Movies', startHour: 20, endHour: 1, type: 'movie' },
    ]);
    setChannelType('mixed');
    setPlayMode('sequential');
  };

  const [availableGenres, setAvailableGenres] = useState<string[]>([]);
  const [availableSeries, setAvailableSeries] = useState<Array<{ name: string; episodeCount: number }>>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/media/genres')
      .then(res => res.json())
      .then(genres => setAvailableGenres(genres))
      .catch(console.error);

    fetch('/api/media/series')
      .then(res => res.json())
      .then(series => setAvailableSeries(series))
      .catch(console.error);
  }, []);

  const toggleGenre = (genre: string) => {
    setSelectedGenres(prev =>
      prev.includes(genre) ? prev.filter(g => g !== genre) : [...prev, genre]
    );
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 1024 * 1024) {
      setLogoUploadError('Logo file must be 1 MB or smaller.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.onerror = () => {
      setLogoUploadError('Failed to read image file.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const rulesObj: any = {
      type: channelType === 'series' ? 'episode' : channelType === 'movie' ? 'movie' : 'all',
      sortBy: playMode === 'sequential' ? 'episode_asc' : sortBy,
      enableIntermissions,
      intermissionBreakMinutes: Math.max(1, Math.min(30, Number(intermissionBreakMinutes) || 5)),
    };
    if (seriesName) rulesObj.seriesNames = [seriesName];
    if (selectedGenres.length > 0) rulesObj.genres = selectedGenres;
    if (minYear) rulesObj.minYear = parseInt(minYear, 10);
    if (maxYear) rulesObj.maxYear = parseInt(maxYear, 10);
    if (minRating) rulesObj.minRating = parseFloat(minRating);
    if (timeBlocks.length > 0) rulesObj.timeBlocks = timeBlocks;

    const payload = {
      number: Number(number),
      name,
      description: description.trim() || null,
      logoUrl: logoUrl.trim() || null,
      callSign: callSign.trim() || null,
      tagline: tagline.trim() || null,
      accentColor: accentColor.trim() || null,
      language: language.trim() || null,
      country: country.trim() || null,
      groupTitle,
      type: channelType,
      playMode,
      mode,
      slotDuration: Number(slotDuration),
      shuffle: playMode === 'shuffle',
      rules: JSON.stringify(rulesObj),
      enabled: true,
    };

    try {
      const url = channel ? `/api/channels/${channel.id}` : '/api/channels';
      const method = channel ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to save channel');
      }

      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-cyan-400" />
            <span>{channel ? `Edit Channel #${channel.number}` : 'Create New Movie Channel'}</span>
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-6">
          {error && (
            <div className="p-3 bg-rose-950/60 border border-rose-800/80 rounded-lg text-rose-300 text-sm">
              {error}
            </div>
          )}

          {/* Basic Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Channel Number</label>
              <input
                type="number"
                min="1"
                required
                value={number}
                onChange={e => setNumber(parseInt(e.target.value, 10))}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500 font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Channel Name</label>
              <input
                type="text"
                required
                placeholder="e.g. 80s Action Cinema"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Content Type</label>
              <select
                value={channelType}
                onChange={e => {
                  const val = e.target.value as any;
                  setChannelType(val);
                  if (val === 'series') {
                    setPlayMode('sequential');
                    setGroupTitle('TV Series');
                  } else {
                    setPlayMode('shuffle');
                    setGroupTitle('Movies');
                  }
                }}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="movie">Movies</option>
                <option value="series">TV Shows (Episodes)</option>
                <option value="mixed">Mixed Content</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Playout Order</label>
              <select
                value={playMode}
                onChange={e => setPlayMode(e.target.value as any)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="shuffle">Shuffle (Random Broadcast)</option>
                <option value="sequential">Sequential (S01E01 → S01E02...)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Category / Group</label>
              <input
                type="text"
                value={groupTitle}
                onChange={e => setGroupTitle(e.target.value)}
                placeholder="e.g. TV Series, Movies, Classics"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              >
              </input>
            </div>
          </div>

          {channelType === 'series' && availableSeries.length > 0 && (
            <div className="p-3 bg-purple-950/20 border border-purple-900/40 rounded-xl space-y-1.5">
              <label className="block text-xs font-semibold text-purple-300">
                Dedicated 24/7 TV Series (Optional)
              </label>
              <select
                value={seriesName}
                onChange={e => {
                  setSeriesName(e.target.value);
                  if (e.target.value && !name) {
                    setName(e.target.value);
                  }
                }}
                className="w-full bg-slate-950 border border-purple-800/60 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-400"
              >
                <option value="">All TV Shows (Mixed Episodes)</option>
                {availableSeries.map(s => (
                  <option key={s.name} value={s.name}>
                    {s.name} ({s.episodeCount} episodes)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Playout Timing Mode</label>
              <select
                value={mode}
                onChange={e => setMode(e.target.value as any)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              >
                <option value="continuous">Continuous (Back-to-Back)</option>
                <option value="slotted">Time-Slotted Grid (Top-of-Hour)</option>
              </select>
            </div>
          </div>

          {mode === 'slotted' && (
            <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-lg">
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">
                Slot Length (Minutes)
              </label>
              <input
                type="number"
                min="15"
                step="15"
                value={slotDuration}
                onChange={e => setSlotDuration(parseInt(e.target.value, 10))}
                className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Movies align to recurring slots (e.g. every 120 mins). Shorter movies feature an intermission screen until the next slot.
              </p>
            </div>
          )}

          {/* Movie & Episode Bathroom Breaks / Intermissions */}
          <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Coffee className="w-3.5 h-3.5 text-amber-400" />
                  Bathroom Breaks & Intermissions
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Add a countdown break after every movie and episode, plus every 60 minutes during movies over 75 minutes (with a 5-second rewind on resume).
                </p>
              </div>
              <input
                type="checkbox"
                checked={enableIntermissions}
                onChange={e => setEnableIntermissions(e.target.checked)}
                className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-cyan-500 focus:ring-cyan-500 cursor-pointer"
              />
            </div>

            {enableIntermissions && (
              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-4">
                <label className="text-[11px] font-semibold text-slate-300">
                  Break Duration (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={intermissionBreakMinutes}
                  onChange={e => setIntermissionBreakMinutes(Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 5)))}
                  className="w-24 bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white font-mono focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}
          </div>

          {/* Channel Identity & Metadata */}
          <div className="p-4 bg-slate-950/60 border border-slate-800 rounded-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Channel Identity & Metadata</span>
              </h3>
              <span className="text-[11px] text-slate-500">Auto-generates badge if no logo is set</span>
            </div>

            {/* Logo Preview + URL + Upload */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div
                className="w-16 h-16 rounded-2xl bg-slate-900 border-2 flex flex-col items-center justify-center overflow-hidden shrink-0 shadow-md relative"
                style={{ borderColor: `${accentColor}88` }}
              >
                {logoUrl.trim() ? (
                  <img
                    src={
                      logoUrl.trim().startsWith('/') &&
                      !logoUrl.trim().startsWith('/api/') &&
                      channel?.id
                        ? `/api/channels/${channel.id}/logo`
                        : logoUrl.trim()
                    }
                    alt="Channel logo preview"
                    className="w-full h-full object-cover"
                    onError={e => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                ) : (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center relative"
                    style={{
                      background: `linear-gradient(135deg, ${accentColor}55 0%, #0b1120 65%, ${accentColor}18 100%)`,
                    }}
                  >
                    <span className="text-sm font-black text-white tracking-tight leading-none">
                      {deriveBadgePreview(name || 'Channel', callSign)}
                    </span>
                    <span
                      className="text-[9px] font-mono font-extrabold mt-1 leading-none"
                      style={{ color: accentColor }}
                    >
                      CH {number || 1}
                    </span>
                    <div
                      className="absolute bottom-0 left-0 right-0 h-1"
                      style={{ backgroundColor: accentColor }}
                    />
                  </div>
                )}
              </div>

              <div className="flex-1 w-full space-y-2">
                <label className="block text-xs font-semibold text-slate-400">Channel Logo URL or Upload</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="https://example.com/logo.png or upload below"
                    value={logoUrl}
                    onChange={e => {
                      setLogoUrl(e.target.value);
                      setLogoUploadError(null);
                    }}
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                    onChange={handleLogoFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Upload</span>
                  </button>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setLogoUrl('');
                        setLogoUploadError(null);
                      }}
                      className="px-2.5 py-2 bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-800 rounded-lg text-xs transition-colors"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {logoUploadError && (
                  <p className="text-[11px] text-rose-400">{logoUploadError}</p>
                )}
              </div>
            </div>

            {/* Call Sign & Accent Color */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Call Sign (Optional)</label>
                <input
                  type="text"
                  maxLength={12}
                  placeholder="e.g. MGTV, SCIFI"
                  value={callSign}
                  onChange={e => setCallSign(e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white font-mono uppercase focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Accent Color</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {ACCENT_PRESETS.map(hex => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setAccentColor(hex)}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        accentColor.toLowerCase() === hex ? 'border-white scale-110' : 'border-slate-800 hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                  <input
                    type="color"
                    value={accentColor}
                    onChange={e => setAccentColor(e.target.value)}
                    className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer p-0"
                    title="Custom color"
                  />
                  <span className="text-[11px] font-mono text-slate-400 ml-1">{accentColor}</span>
                </div>
              </div>
            </div>

            {/* Tagline */}
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Tagline / Slogan (Optional)</label>
              <input
                type="text"
                maxLength={160}
                placeholder="e.g. 24/7 Non-Stop Action Cinema"
                value={tagline}
                onChange={e => setTagline(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Language & Country */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Language (Optional)</label>
                <input
                  type="text"
                  maxLength={16}
                  placeholder="e.g. en"
                  value={language}
                  onChange={e => setLanguage(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Country (Optional)</label>
                <input
                  type="text"
                  maxLength={16}
                  placeholder="e.g. US"
                  value={country}
                  onChange={e => setCountry(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1.5">Description (Optional)</label>
              <input
                type="text"
                placeholder="Brief overview of what airs on this channel..."
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Smart Rules Section */}
          <div className="border-t border-slate-800 pt-5 space-y-4">
            <h3 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
              Smart Channel Rules & Filters
            </h3>

            {/* Genre Pills */}
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-2">Match Genres</label>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 bg-slate-950 rounded-lg border border-slate-800">
                {availableGenres.map(g => {
                  const isSelected = selectedGenres.includes(g);
                  return (
                    <button
                      type="button"
                      key={g}
                      onClick={() => toggleGenre(g)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all flex items-center gap-1 ${
                        isSelected
                          ? 'bg-cyan-500 text-slate-950 font-bold'
                          : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" />}
                      {g}
                    </button>
                  );
                })}
                {availableGenres.length === 0 && (
                  <span className="text-xs text-slate-500 p-1">No genres indexed yet.</span>
                )}
              </div>
            </div>

            {/* Year & Rating Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Min Release Year</label>
                <input
                  type="number"
                  placeholder="e.g. 1980"
                  value={minYear}
                  onChange={e => setMinYear(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Max Release Year</label>
                <input
                  type="number"
                  placeholder="e.g. 1989"
                  value={maxYear}
                  onChange={e => setMaxYear(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Min Rating (0 - 10)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="10"
                  placeholder="e.g. 7.5"
                  value={minRating}
                  onChange={e => setMinRating(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            </div>

            {/* Sort Order & Shuffle */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">Schedule Order</label>
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="random">Shuffle / Random</option>
                  <option value="year_asc">Chronological (Oldest First)</option>
                  <option value="year_desc">Reverse Chronological (Newest First)</option>
                  <option value="title">Alphabetical (Title A-Z)</option>
                  <option value="rating">Highest Rated First</option>
                </select>
              </div>

              <div className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  id="shuffleToggle"
                  checked={shuffle}
                  onChange={e => setShuffle(e.target.checked)}
                  className="w-4 h-4 rounded text-cyan-500 bg-slate-950 border-slate-800 focus:ring-cyan-500"
                />
                <label htmlFor="shuffleToggle" className="text-xs text-slate-300 select-none cursor-pointer">
                  Shuffle playout sequence automatically
                </label>
              </div>
            </div>
            {/* Daily Time Blocks / Daypart Programming */}
            <div className="border-t border-slate-800/80 pt-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-cyan-400" />
                    <h3 className="text-sm font-bold text-cyan-400 uppercase tracking-wider">
                      Daily Time Blocks & Schedule (Optional)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Define daily time slots for Movies, TV Show Binges (in sequence per series), or Off-Air sleeping hours.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={applyDefaultMixedBlocks}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-all flex items-center gap-1.5"
                    title="Load standard 24-hr cable template (Movies, Series marathon, Off-Air overnight)"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    Load Mixed Preset
                  </button>
                  <button
                    type="button"
                    onClick={addTimeBlock}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 transition-all flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Block
                  </button>
                </div>
              </div>

              {timeBlocks.length > 0 ? (
                <div className="space-y-2.5 bg-slate-950/60 p-3 rounded-xl border border-slate-800/70">
                  {timeBlocks.map((block, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row sm:items-center gap-2.5 p-2.5 rounded-lg bg-slate-900/80 border border-slate-800/80 text-xs text-slate-300"
                    >
                      <div className="flex-1">
                        <input
                          type="text"
                          value={block.name || ''}
                          placeholder="Block Name (e.g. Primetime Movies)"
                          onChange={e => updateTimeBlock(idx, 'name', e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500 font-medium"
                        />
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400 font-semibold">From:</span>
                        <select
                          value={block.startHour}
                          onChange={e => updateTimeBlock(idx, 'startHour', parseInt(e.target.value, 10))}
                          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                        >
                          {Array.from({ length: 24 }).map((_, h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00 {h >= 12 ? 'PM' : 'AM'}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400 font-semibold">To:</span>
                        <select
                          value={block.endHour}
                          onChange={e => updateTimeBlock(idx, 'endHour', parseInt(e.target.value, 10))}
                          className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                        >
                          {Array.from({ length: 24 }).map((_, h) => (
                            <option key={h} value={h}>
                              {String(h).padStart(2, '0')}:00 {h >= 12 ? 'PM' : 'AM'}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={block.type}
                          onChange={e => updateTimeBlock(idx, 'type', e.target.value)}
                          className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-cyan-300 font-semibold focus:outline-none focus:border-cyan-500"
                        >
                          <option value="daily_rotation">Daily TV Rotation (1 Ep/Day)</option>
                          <option value="series_marathon">TV Series Marathon (Sequential)</option>
                          <option value="movie">Movies</option>
                          <option value="off_air">Off-Air (Sleep / Blank)</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeTimeBlock(idx)}
                        className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-950/30 rounded transition-all ml-auto"
                        title="Remove Time Block"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-950/40 border border-dashed border-slate-800/80 text-center">
                  <p className="text-xs text-slate-500">
                    No time blocks configured. Playout runs continuously across the entire eligible media library.
                  </p>
                  <button
                    type="button"
                    onClick={applyDefaultMixedBlocks}
                    className="mt-2 text-xs text-cyan-400 hover:underline font-semibold"
                  >
                    Click to load 24-hour mixed cable preset (Movies, Series Marathon & Overnight Off-Air)
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="border-t border-slate-800 pt-4 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm text-slate-400 hover:text-white rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold rounded-lg text-sm shadow-md transition-all"
            >
              {saving ? 'Saving...' : channel ? 'Update Channel' : 'Create Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
