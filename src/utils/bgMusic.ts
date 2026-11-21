/**
 * Background Music Service (High-Fidelity Audio Playlist Engine)
 * Supports built-in chill driving playlist and custom user-uploaded MP3s
 */

export interface BgMusicTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  src: string;
  duration?: number;
  isCustom?: boolean;
}

export type LoopMode = 'all' | 'one' | 'none';

export interface BgMusicState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  loopMode: LoopMode;
  isShuffle: boolean;
  trackIndex: number;
  track: BgMusicTrack;
  playlist: BgMusicTrack[];
}

const FALLBACK_URL =
  'https://raw.githubusercontent.com/nam9393/veoveo-app/main/public/assets/aistudio/Forever_tonight__PETER_CATERA___JULIE__6db7d2e3.mp3';

const getBaseTrackSrc = (): string => {
  if (typeof window !== 'undefined') {
    const base = (import.meta as any).env?.BASE_URL || './';
    const cleanBase = base.endsWith('/') ? base : base + '/';
    return `${cleanBase}assets/aistudio/Forever_tonight__PETER_CATERA___JULIE__6db7d2e3.mp3`;
  }
  return FALLBACK_URL;
};

// Built-in driving preset playlist
export const BUILTIN_PLAYLIST: BgMusicTrack[] = [
  {
    id: 'track-forever-tonight',
    title: 'Forever Tonight',
    artist: 'Peter Cetera & Julie',
    album: 'Classic Driving Duet',
    src: getBaseTrackSrc(),
    duration: 277,
  },
  {
    id: 'track-night-highway-chill',
    title: 'Midnight Highway Cruise',
    artist: 'Veo Lo-Fi Chill',
    album: 'Night Drive Sessions',
    src: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
    duration: 147,
  },
  {
    id: 'track-coastal-breeze',
    title: 'Coastal Sunset Drive',
    artist: 'Acoustic Road trip',
    album: 'Highway Memories',
    src: 'https://cdn.pixabay.com/download/audio/2022/01/18/audio_d0a13f69d2.mp3?filename=ambient-piano-amp-strings-10711.mp3',
    duration: 118,
  },
  {
    id: 'track-cyber-cockpit',
    title: 'Neon Horizon',
    artist: 'Synthwave Cruiser',
    album: 'Cyberpunk Cockpit',
    src: 'https://cdn.pixabay.com/download/audio/2022/10/14/audio_9939f77cb7.mp3?filename=synthwave-80s-110045.mp3',
    duration: 135,
  },
];

const STORAGE_CUSTOM_TRACKS = 'veo_bgm_custom_tracks';
const STORAGE_VOLUME = 'veo_bgm_vol';
const STORAGE_ENABLED = 'veo_bgm_enabled';
const STORAGE_LOOP_MODE = 'veo_bgm_loop_mode';

// In-memory track blobs for user-uploaded MP3s in this session
const customBlobMap = new Map<string, string>();

function getStoredCustomTracks(): BgMusicTrack[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_TRACKS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((t) => ({
          ...t,
          // Re-link blob if stored in memory
          src: customBlobMap.get(t.id) || t.src,
        }));
      }
    }
  } catch {}
  return [];
}

let activePlaylist: BgMusicTrack[] = [...BUILTIN_PLAYLIST, ...getStoredCustomTracks()];
let currentTrackIndex = 0;
let isAudioPlaying = false;
let audioInstance: HTMLAudioElement | null = null;
let isShuffle = false;

let loopMode: LoopMode = (() => {
  try {
    const m = localStorage.getItem(STORAGE_LOOP_MODE) as LoopMode;
    if (m === 'all' || m === 'one' || m === 'none') return m;
  } catch {}
  return 'all';
})();

let currentVolume = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_VOLUME);
    if (saved) {
      const v = parseFloat(saved);
      if (!isNaN(v) && v >= 0 && v <= 1) return v;
    }
  } catch {}
  return 0.45;
})();

const listeners = new Set<(state: BgMusicState) => void>();

function notifyListeners() {
  const state = getBgMusicState();
  listeners.forEach((l) => {
    try {
      l(state);
    } catch (e) {
      console.warn('BgMusic listener error:', e);
    }
  });
}

function getCurrentTrack(): BgMusicTrack {
  if (currentTrackIndex < 0 || currentTrackIndex >= activePlaylist.length) {
    currentTrackIndex = 0;
  }
  return activePlaylist[currentTrackIndex] || BUILTIN_PLAYLIST[0];
}

function getOrCreateAudio(): HTMLAudioElement {
  if (audioInstance) return audioInstance;

  const audio = new Audio();
  audio.preload = 'auto';
  audio.volume = currentVolume;
  audio.src = getCurrentTrack().src;

  audio.onplay = () => {
    isAudioPlaying = true;
    try {
      localStorage.setItem(STORAGE_ENABLED, '1');
    } catch {}
    notifyListeners();
  };

  audio.onpause = () => {
    isAudioPlaying = false;
    notifyListeners();
  };

  audio.ontimeupdate = () => {
    notifyListeners();
  };

  audio.onloadedmetadata = () => {
    notifyListeners();
  };

  audio.onended = () => {
    if (loopMode === 'one') {
      audio.currentTime = 0;
      audio.play().catch(() => {});
    } else {
      playNextTrack();
    }
  };

  audio.onerror = () => {
    const track = getCurrentTrack();
    // If primary Forever Tonight local path failed, try GitHub raw fallback
    if (track.id === 'track-forever-tonight' && audio.src !== FALLBACK_URL) {
      console.warn('BgMusic: switching Forever Tonight to fallback URL');
      audio.src = FALLBACK_URL;
      if (isAudioPlaying) {
        audio.play().catch(() => {});
      }
    } else {
      console.warn('BgMusic track failed to play:', track.title);
      // Auto advance to next playable track if current errors out
      setTimeout(() => {
        if (activePlaylist.length > 1) {
          playNextTrack();
        } else {
          isAudioPlaying = false;
          notifyListeners();
        }
      }, 500);
    }
  };

  audioInstance = audio;
  return audio;
}

export function getBgMusicState(): BgMusicState {
  const audio = audioInstance;
  const track = getCurrentTrack();
  return {
    isPlaying: isAudioPlaying,
    currentTime: audio?.currentTime || 0,
    duration: audio?.duration || track.duration || 180,
    volume: currentVolume,
    loopMode,
    isShuffle,
    trackIndex: currentTrackIndex,
    track,
    playlist: activePlaylist,
  };
}

export async function playBgMusic(): Promise<boolean> {
  const audio = getOrCreateAudio();
  const track = getCurrentTrack();

  if (audio.src !== track.src) {
    audio.src = track.src;
    audio.load();
  }

  try {
    audio.volume = currentVolume;
    await audio.play();
    isAudioPlaying = true;
    try {
      localStorage.setItem(STORAGE_ENABLED, '1');
    } catch {}
    notifyListeners();
    return true;
  } catch (err) {
    console.warn('Autoplay blocked or audio load error:', err);
    return false;
  }
}

export function pauseBgMusic(): void {
  if (audioInstance) {
    try {
      audioInstance.pause();
    } catch {}
    isAudioPlaying = false;
    try {
      localStorage.setItem(STORAGE_ENABLED, '0');
    } catch {}
    notifyListeners();
  }
}

export async function toggleBgMusic(): Promise<boolean> {
  if (isAudioPlaying) {
    pauseBgMusic();
    return false;
  } else {
    return await playBgMusic();
  }
}

export async function selectTrack(index: number): Promise<boolean> {
  if (index < 0 || index >= activePlaylist.length) return false;
  currentTrackIndex = index;
  const audio = getOrCreateAudio();
  const track = getCurrentTrack();
  audio.src = track.src;
  audio.currentTime = 0;
  return await playBgMusic();
}

export async function playNextTrack(): Promise<boolean> {
  if (activePlaylist.length === 0) return false;

  if (isShuffle && activePlaylist.length > 1) {
    let nextIdx = Math.floor(Math.random() * activePlaylist.length);
    while (nextIdx === currentTrackIndex) {
      nextIdx = Math.floor(Math.random() * activePlaylist.length);
    }
    currentTrackIndex = nextIdx;
  } else {
    currentTrackIndex = (currentTrackIndex + 1) % activePlaylist.length;
  }

  return await selectTrack(currentTrackIndex);
}

export async function playPrevTrack(): Promise<boolean> {
  if (activePlaylist.length === 0) return false;

  // If already playing more than 3s, rewind to start of current song first
  if (audioInstance && audioInstance.currentTime > 3) {
    audioInstance.currentTime = 0;
    notifyListeners();
    return true;
  }

  currentTrackIndex = (currentTrackIndex - 1 + activePlaylist.length) % activePlaylist.length;
  return await selectTrack(currentTrackIndex);
}

export function setBgMusicVolume(vol: number): void {
  const clamped = Math.max(0, Math.min(1, vol));
  currentVolume = clamped;
  if (audioInstance) {
    audioInstance.volume = clamped;
  }
  try {
    localStorage.setItem(STORAGE_VOLUME, clamped.toFixed(2));
  } catch {}
  notifyListeners();
}

export function seekBgMusic(seconds: number): void {
  if (audioInstance && !isNaN(seconds)) {
    try {
      audioInstance.currentTime = Math.max(0, Math.min(audioInstance.duration || 600, seconds));
      notifyListeners();
    } catch {}
  }
}

export function cycleLoopMode(): LoopMode {
  const modes: LoopMode[] = ['all', 'one', 'none'];
  const nextIdx = (modes.indexOf(loopMode) + 1) % modes.length;
  loopMode = modes[nextIdx];
  try {
    localStorage.setItem(STORAGE_LOOP_MODE, loopMode);
  } catch {}
  notifyListeners();
  return loopMode;
}

export function toggleShuffle(): boolean {
  isShuffle = !isShuffle;
  notifyListeners();
  return isShuffle;
}

/**
 * Allows user to add their own custom audio file (MP3 / WAV / OGG) from their device
 */
export async function addCustomTrackFromFile(file: File): Promise<BgMusicTrack> {
  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const objectUrl = URL.createObjectURL(file);
  customBlobMap.set(id, objectUrl);

  // Extract pretty title from filename
  const cleanName = file.name.replace(/\.[^/.]+$/, '');

  const newTrack: BgMusicTrack = {
    id,
    title: cleanName,
    artist: 'Nhạc của tôi (Cục bộ)',
    album: 'Bộ sưu tập riêng',
    src: objectUrl,
    duration: 180,
    isCustom: true,
  };

  activePlaylist.push(newTrack);

  // Save metadata to localStorage
  try {
    const customList = activePlaylist.filter((t) => t.isCustom);
    localStorage.setItem(STORAGE_CUSTOM_TRACKS, JSON.stringify(customList));
  } catch {}

  notifyListeners();

  // Auto switch to newly added song and play
  await selectTrack(activePlaylist.length - 1);

  return newTrack;
}

/**
 * Add custom audio by direct URL link
 */
export async function addCustomTrackByUrl(title: string, artist: string, url: string): Promise<BgMusicTrack> {
  const id = `custom-url-${Date.now()}`;
  const newTrack: BgMusicTrack = {
    id,
    title: title.trim() || 'Bài hát mới',
    artist: artist.trim() || 'Nguồn trực tuyến',
    album: 'Tùy chỉnh',
    src: url.trim(),
    duration: 180,
    isCustom: true,
  };

  activePlaylist.push(newTrack);

  try {
    const customList = activePlaylist.filter((t) => t.isCustom);
    localStorage.setItem(STORAGE_CUSTOM_TRACKS, JSON.stringify(customList));
  } catch {}

  notifyListeners();
  await selectTrack(activePlaylist.length - 1);
  return newTrack;
}

/**
 * Remove a custom track
 */
export function removeCustomTrack(id: string): void {
  const idx = activePlaylist.findIndex((t) => t.id === id);
  if (idx < 0) return;

  activePlaylist = activePlaylist.filter((t) => t.id !== id);

  try {
    const customList = activePlaylist.filter((t) => t.isCustom);
    localStorage.setItem(STORAGE_CUSTOM_TRACKS, JSON.stringify(customList));
  } catch {}

  if (currentTrackIndex >= activePlaylist.length) {
    currentTrackIndex = Math.max(0, activePlaylist.length - 1);
  }

  notifyListeners();
}

export function isBgMusicPlaying(): boolean {
  return isAudioPlaying;
}

export function subscribeBgMusic(listener: (state: BgMusicState) => void): () => void {
  listeners.add(listener);
  listener(getBgMusicState());
  return () => {
    listeners.delete(listener);
  };
}

export function initAutoPlayOnUserGesture(): void {
  const shouldAutoPlay = (() => {
    try {
      return localStorage.getItem(STORAGE_ENABLED) !== '0';
    } catch {
      return true;
    }
  })();

  if (!shouldAutoPlay) return;

  const onGesture = () => {
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
    window.removeEventListener('click', onGesture);

    if (!isAudioPlaying) {
      playBgMusic().catch(() => {});
    }
  };

  window.addEventListener('pointerdown', onGesture, { once: true, passive: true });
  window.addEventListener('keydown', onGesture, { once: true, passive: true });
  window.addEventListener('click', onGesture, { once: true, passive: true });
}
