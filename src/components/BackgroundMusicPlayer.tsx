import React, { useState, useEffect, useRef } from 'react';
import {
  getBgMusicState,
  playBgMusic,
  pauseBgMusic,
  toggleBgMusic,
  setBgMusicVolume,
  seekBgMusic,
  playNextTrack,
  playPrevTrack,
  selectTrack,
  cycleLoopMode,
  toggleShuffle,
  addCustomTrackFromFile,
  addCustomTrackByUrl,
  removeCustomTrack,
  subscribeBgMusic,
  BgMusicState,
} from '../utils/bgMusic';

export const BackgroundMusicPlayer: React.FC = () => {
  const [musicState, setMusicState] = useState<BgMusicState>(getBgMusicState());
  const [isOpen, setIsOpen] = useState(false);
  const [showAddUrl, setShowAddUrl] = useState(false);
  const [urlTitle, setUrlTitle] = useState('');
  const [urlArtist, setUrlArtist] = useState('');
  const [urlLink, setUrlLink] = useState('');
  const [addNotice, setAddNotice] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsubscribe = subscribeBgMusic((state) => {
      setMusicState(state);
    });
    return () => unsubscribe();
  }, []);

  const formatTime = (secs: number): string => {
    if (isNaN(secs) || secs < 0) return '00:00';
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const progressPercent =
    musicState.duration > 0 ? (musicState.currentTime / musicState.duration) * 100 : 0;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    try {
      const file = files[0];
      const track = await addCustomTrackFromFile(file);
      setAddNotice(`✨ Đã thêm bài hát: ${track.title}`);
      setTimeout(() => setAddNotice(null), 3000);
    } catch {
      setAddNotice('❌ Không thể mở file âm thanh này.');
      setTimeout(() => setAddNotice(null), 3000);
    }
    e.target.value = '';
  };

  const handleAddUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlLink.trim()) return;

    try {
      const track = await addCustomTrackByUrl(urlTitle, urlArtist, urlLink);
      setAddNotice(`✨ Đã thêm: ${track.title}`);
      setUrlTitle('');
      setUrlArtist('');
      setUrlLink('');
      setShowAddUrl(false);
      setTimeout(() => setAddNotice(null), 3000);
    } catch {
      setAddNotice('❌ Lỗi khi thêm URL bài hát.');
      setTimeout(() => setAddNotice(null), 3000);
    }
  };

  const loopLabel =
    musicState.loopMode === 'one' ? '🔂 Lặp 1 bài' : musicState.loopMode === 'all' ? '🔁 Lặp tất cả' : '➡️ Chạy hết';

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      {/* Cockpit Music Button on Header Bar */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '4px 11px',
          borderRadius: '20px',
          background: musicState.isPlaying
            ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(217, 119, 6, 0.38) 100%)'
            : 'rgba(255, 255, 255, 0.08)',
          border: `1.5px solid ${musicState.isPlaying ? '#f59e0b' : 'rgba(255, 255, 255, 0.18)'}`,
          color: musicState.isPlaying ? '#fef08a' : 'var(--mut)',
          fontSize: '11.5px',
          fontWeight: 700,
          cursor: 'pointer',
          boxShadow: musicState.isPlaying ? '0 0 14px rgba(245, 158, 11, 0.5)' : undefined,
          transition: 'all 0.2s ease',
        }}
        title={`Đang phát: ${musicState.track.title} - Bấm để mở danh sách bài hát`}
      >
        <span style={{ fontSize: '13px' }}>{musicState.isPlaying ? '🎵' : '🎼'}</span>
        <span style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {musicState.isPlaying ? musicState.track.title : 'Nhạc MP3 Chill'}
        </span>

        {musicState.isPlaying && (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
              height: '10px',
              marginLeft: '2px',
            }}
          >
            <span
              style={{
                width: '2.5px',
                height: '100%',
                backgroundColor: '#10b981',
                borderRadius: '1px',
                animation: 'waveBounce 0.8s ease-in-out infinite alternate',
              }}
            />
            <span
              style={{
                width: '2.5px',
                height: '70%',
                backgroundColor: '#10b981',
                borderRadius: '1px',
                animation: 'waveBounce 0.6s ease-in-out 0.2s infinite alternate',
              }}
            />
            <span
              style={{
                width: '2.5px',
                height: '90%',
                backgroundColor: '#10b981',
                borderRadius: '1px',
                animation: 'waveBounce 0.7s ease-in-out 0.4s infinite alternate',
              }}
            />
          </span>
        )}
      </button>

      {/* Floating Glassmorphic Music Player Popover */}
      {isOpen && (
        <>
          {/* Backdrop overlay */}
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9998,
              background: 'rgba(0, 0, 0, 0.5)',
              backdropFilter: 'blur(3px)',
            }}
            onClick={() => setIsOpen(false)}
          />

          <div
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 9999,
              width: '380px',
              maxWidth: '94vw',
              maxHeight: '92vh',
              overflowY: 'auto',
              background: 'linear-gradient(145deg, rgba(15, 23, 42, 0.98) 0%, rgba(30, 41, 59, 0.96) 100%)',
              backdropFilter: 'blur(16px)',
              borderRadius: '18px',
              border: '1.5px solid rgba(245, 158, 11, 0.4)',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.85), 0 0 30px rgba(245, 158, 11, 0.2)',
              padding: '18px',
              color: '#f8fafc',
              fontFamily: 'inherit',
            }}
          >
            {/* Header Row */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📻</span>
                <div>
                  <div style={{ fontSize: '12px', color: '#f59e0b', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Trình Phát Nhạc Lái Xe Veo
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--mut)' }}>
                    Danh sách phát ({musicState.playlist.length} bài)
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: 'none',
                  color: 'var(--mut)',
                  borderRadius: '50%',
                  width: '26px',
                  height: '26px',
                  fontSize: '13px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                }}
                title="Đóng trình phát"
              >
                ✕
              </button>
            </div>

            {addNotice && (
              <div
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.2)',
                  border: '1px solid #10b981',
                  color: '#34d399',
                  fontSize: '11.5px',
                  marginBottom: '12px',
                  textAlign: 'center',
                  fontWeight: 600,
                }}
              >
                {addNotice}
              </div>
            )}

            {/* Currently Playing Track Card */}
            <div
              style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                padding: '12px',
                borderRadius: '12px',
                background: 'rgba(2, 6, 23, 0.75)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                marginBottom: '14px',
              }}
            >
              {/* Spinning Disc / Cover */}
              <div
                style={{
                  width: '50px',
                  height: '50px',
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, #f59e0b 0%, #b45309 60%, #1e1b4b 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: musicState.isPlaying ? '0 0 18px rgba(245, 158, 11, 0.7)' : 'none',
                  animation: musicState.isPlaying ? 'spinDisc 6s linear infinite' : 'none',
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    background: '#0f172a',
                    border: '2px solid rgba(255,255,255,0.4)',
                  }}
                />
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: '#fef08a',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {musicState.track.title}
                </div>
                <div
                  style={{
                    fontSize: '11.5px',
                    color: '#cbd5e1',
                    marginTop: '2px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {musicState.track.artist}
                </div>
                <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px', display: 'flex', gap: '6px' }}>
                  <span>{musicState.track.isCustom ? '⭐ Nhạc tải lên' : '📻 Mặc định'}</span>
                  <span>•</span>
                  <span>Bài {musicState.trackIndex + 1}/{musicState.playlist.length}</span>
                </div>
              </div>
            </div>

            {/* Scrub Bar / Timeline */}
            <div style={{ marginBottom: '14px' }}>
              <div
                style={{
                  width: '100%',
                  height: '6px',
                  background: 'rgba(255, 255, 255, 0.12)',
                  borderRadius: '3px',
                  cursor: 'pointer',
                  position: 'relative',
                  overflow: 'hidden',
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const clickX = e.clientX - rect.left;
                  const ratio = Math.max(0, Math.min(1, clickX / rect.width));
                  seekBgMusic(ratio * musicState.duration);
                }}
              >
                <div
                  style={{
                    width: `${progressPercent}%`,
                    height: '100%',
                    background: 'linear-gradient(90deg, #f59e0b 0%, #10b981 100%)',
                    borderRadius: '3px',
                    transition: 'width 0.1s linear',
                  }}
                />
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '10.5px',
                  color: 'var(--mut)',
                  marginTop: '5px',
                }}
              >
                <span>{formatTime(musicState.currentTime)}</span>
                <span>{formatTime(musicState.duration)}</span>
              </div>
            </div>

            {/* Playback Controls Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '12px',
                marginBottom: '16px',
              }}
            >
              {/* Loop Toggle */}
              <button
                type="button"
                onClick={() => cycleLoopMode()}
                style={{
                  background: musicState.loopMode !== 'none' ? 'rgba(245, 158, 11, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                  border: `1px solid ${musicState.loopMode !== 'none' ? '#f59e0b' : 'rgba(255, 255, 255, 0.15)'}`,
                  color: musicState.loopMode !== 'none' ? '#fef08a' : 'var(--mut)',
                  borderRadius: '8px',
                  padding: '5px 8px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title={loopLabel}
              >
                {loopLabel}
              </button>

              {/* Prev Track */}
              <button
                type="button"
                onClick={() => playPrevTrack()}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.18)',
                  color: '#fff',
                  fontSize: '15px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
                title="Bài trước (hoặc phát lại từ đầu)"
              >
                ⏮
              </button>

              {/* Play/Pause Button */}
              <button
                type="button"
                onClick={() => toggleBgMusic()}
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  background: musicState.isPlaying
                    ? 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)'
                    : 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                  border: 'none',
                  color: '#fff',
                  fontSize: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  boxShadow: musicState.isPlaying
                    ? '0 4px 18px rgba(245, 158, 11, 0.6)'
                    : '0 4px 18px rgba(16, 185, 129, 0.5)',
                  transition: 'transform 0.1s ease',
                }}
                title={musicState.isPlaying ? 'Tạm dừng nhạc' : 'Phát nhạc MP3'}
              >
                {musicState.isPlaying ? '⏸' : '▶'}
              </button>

              {/* Next Track */}
              <button
                type="button"
                onClick={() => playNextTrack()}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.18)',
                  color: '#fff',
                  fontSize: '15px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
                title="Bài kế tiếp"
              >
                ⏭
              </button>

              {/* Shuffle Button */}
              <button
                type="button"
                onClick={() => toggleShuffle()}
                style={{
                  background: musicState.isShuffle ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.05)',
                  border: `1px solid ${musicState.isShuffle ? '#38bdf8' : 'rgba(255, 255, 255, 0.15)'}`,
                  color: musicState.isShuffle ? '#38bdf8' : 'var(--mut)',
                  borderRadius: '8px',
                  padding: '5px 8px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title={musicState.isShuffle ? 'Đang bật trộn bài ngẫu nhiên' : 'Bật trộn bài ngẫu nhiên'}
              >
                🔀
              </button>
            </div>

            {/* Volume Slider */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 12px',
                borderRadius: '10px',
                background: 'rgba(2, 6, 23, 0.5)',
                border: '1px solid rgba(255, 255, 255, 0.06)',
                marginBottom: '16px',
              }}
            >
              <span
                style={{ fontSize: '13px', cursor: 'pointer' }}
                onClick={() => setBgMusicVolume(musicState.volume > 0 ? 0 : 0.45)}
                title="Bật/Tắt âm"
              >
                {musicState.volume === 0 ? '🔇' : musicState.volume < 0.5 ? '🔉' : '🔊'}
              </span>
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={musicState.volume}
                onChange={(e) => setBgMusicVolume(parseFloat(e.target.value))}
                style={{ flex: 1, accentColor: '#f59e0b', cursor: 'pointer' }}
              />
              <span style={{ fontSize: '11px', color: 'var(--mut)', width: '32px', textAlign: 'right' }}>
                {Math.round(musicState.volume * 100)}%
              </span>
            </div>

            {/* Add Custom Songs Actions */}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a"
                hidden
                onChange={handleFileUpload}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(5, 150, 105, 0.25) 100%)',
                  border: '1px solid #10b981',
                  color: '#34d399',
                  fontSize: '11.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <span>➕ Tự thêm file MP3 từ máy</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAddUrl((p) => !p)}
                style={{
                  padding: '7px 10px',
                  borderRadius: '8px',
                  background: showAddUrl ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                  border: `1px solid ${showAddUrl ? '#38bdf8' : 'rgba(255, 255, 255, 0.15)'}`,
                  color: showAddUrl ? '#38bdf8' : 'var(--mut)',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                }}
              >
                🌐 Thêm URL
              </button>
            </div>

            {/* Add URL Form */}
            {showAddUrl && (
              <form
                onSubmit={handleAddUrlSubmit}
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  background: 'rgba(2, 6, 23, 0.8)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  marginBottom: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '11.5px', color: '#38bdf8', fontWeight: 600 }}>Thêm bài hát từ đường link MP3:</div>
                <input
                  type="text"
                  placeholder="Tên bài hát (VD: Bài ca người lái xe)"
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                  style={{ padding: '6px 8px', fontSize: '11.5px', width: '100%' }}
                />
                <input
                  type="text"
                  placeholder="Ca sĩ / Tác giả (tùy chọn)"
                  value={urlArtist}
                  onChange={(e) => setUrlArtist(e.target.value)}
                  style={{ padding: '6px 8px', fontSize: '11.5px', width: '100%' }}
                />
                <input
                  type="url"
                  required
                  placeholder="Link file audio https://...mp3"
                  value={urlLink}
                  onChange={(e) => setUrlLink(e.target.value)}
                  style={{ padding: '6px 8px', fontSize: '11.5px', width: '100%' }}
                />
                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setShowAddUrl(false)}
                    style={{ padding: '4px 8px', fontSize: '11px', background: 'transparent', border: 'none', color: 'var(--mut)' }}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="pri"
                    style={{ padding: '4px 12px', fontSize: '11.5px', borderRadius: '6px' }}
                  >
                    Lưu bài hát
                  </button>
                </div>
              </form>
            )}

            {/* Playlist Track List */}
            <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.1)', paddingTop: '10px' }}>
              <div style={{ fontSize: '11.5px', color: 'var(--mut)', marginBottom: '8px', fontWeight: 600 }}>
                DANH SÁCH BÀI HÁT TRONG ALBUM:
              </div>

              <div
                style={{
                  maxHeight: '180px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                  paddingRight: '2px',
                }}
              >
                {musicState.playlist.map((item, idx) => {
                  const isCurrent = idx === musicState.trackIndex;
                  return (
                    <div
                      key={item.id}
                      onClick={() => selectTrack(idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '7px 10px',
                        borderRadius: '8px',
                        background: isCurrent ? 'rgba(245, 158, 11, 0.18)' : 'rgba(255, 255, 255, 0.03)',
                        border: `1px solid ${isCurrent ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255, 255, 255, 0.05)'}`,
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '11px', color: isCurrent ? '#f59e0b' : 'var(--mut)', width: '16px' }}>
                          {isCurrent ? (musicState.isPlaying ? '▶' : '⏸') : idx + 1}
                        </span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: '12px',
                              fontWeight: isCurrent ? 700 : 500,
                              color: isCurrent ? '#fef08a' : '#e2e8f0',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.title}
                          </div>
                          <div
                            style={{
                              fontSize: '10.5px',
                              color: 'var(--mut)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.artist}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '6px' }}>
                        {item.isCustom && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm(`Xóa bài hát "${item.title}" khỏi danh sách?`)) {
                                removeCustomTrack(item.id);
                              }
                            }}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#f87171',
                              fontSize: '12px',
                              cursor: 'pointer',
                              padding: '2px 4px',
                            }}
                            title="Xóa bài hát này"
                          >
                            🗑️
                          </button>
                        )}
                        <span style={{ fontSize: '10.5px', color: 'var(--mut)' }}>
                          {formatTime(item.duration || 180)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Global CSS Keyframes for Wave & Disc Rotation */}
      <style>{`
        @keyframes waveBounce {
          0% { height: 20%; }
          100% { height: 100%; }
        }
        @keyframes spinDisc {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};
