import React, { useRef, useState } from 'react';
import { Vehicle, UserAccount } from '../types';
import { triggerSkidEffect } from '../utils/sound';
import { PWAInstallButton } from './PWAInstallButton';
import { ZipDownloadModal } from './ZipDownloadModal';
import { BackgroundMusicPlayer } from './BackgroundMusicPlayer';
import {
  getNotificationStatus,
  requestNotificationPermission,
  sendTestNotification,
} from '../services/notificationService';

interface HeaderProps {
  vehicles: Vehicle[];
  currentVehicleId: string | null;
  onSelectVehicle: (id: string) => void;
  period: string;
  onSelectPeriod: (p: string) => void;
  syncStatus: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  currentUser?: UserAccount | null;
  onOpenAuth: () => void;
  hasDriveToken?: boolean;
  onQuickSyncDrive?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  vehicles,
  currentVehicleId,
  onSelectVehicle,
  syncStatus,
  soundEnabled,
  onToggleSound,
  currentUser,
  onOpenAuth,
  hasDriveToken = false,
  onQuickSyncDrive,
}) => {
  const soundBtnRef = useRef<HTMLButtonElement>(null);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() => getNotificationStatus().permission);
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('veo_notif_enabled');
      return saved !== '0';
    } catch {
      return true;
    }
  });
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

  const handleSoundClick = () => {
    onToggleSound();
    if (!soundEnabled) {
      triggerSkidEffect(soundBtnRef.current, true);
    }
  };

  const showNotifFeedback = (msg: string) => {
    setNotifFeedback(msg);
    setTimeout(() => setNotifFeedback(null), 2000);
  };

  const handleToggleNotifications = async () => {
    if (notifEnabled) {
      // Turn OFF
      setNotifEnabled(false);
      try {
        localStorage.setItem('veo_notif_enabled', '0');
      } catch {}
      showNotifFeedback('🔕 Đã tắt thông báo');
      return;
    }

    // Turn ON
    setNotifEnabled(true);
    try {
      localStorage.setItem('veo_notif_enabled', '1');
    } catch {}

    if (notifPerm !== 'granted') {
      const p = await requestNotificationPermission();
      setNotifPerm(p);
      if (p === 'granted') {
        await sendTestNotification();
        showNotifFeedback('🔔 Thông báo đã bật!');
      } else if (p === 'denied') {
        showNotifFeedback('⚠️ Trình duyệt chặn thông báo');
      } else {
        showNotifFeedback('🔔 Đã bật thông báo nội bộ');
      }
    } else {
      await sendTestNotification();
      showNotifFeedback('🔔 Thông báo đã bật!');
    }
  };

  return (
    <div className="top">
      <div>
        <h1>🚗 Veo App - Lái mượt, Quản lý chuẩn</h1>
        {syncStatus && (
          <small id="sync" className="empty" role="status" style={{ display: 'block' }}>
            {syncStatus}
          </small>
        )}
      </div>

      <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
        {/* Vehicle Selector */}
        {vehicles.length > 0 && (
          <select
            id="veh"
            aria-label="Chọn xe"
            value={currentVehicleId || ''}
            onChange={(e) => onSelectVehicle(e.target.value)}
          >
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.plate ? ` · ${v.plate}` : ''}
              </option>
            ))}
          </select>
        )}

        {/* User Account / Google Drive Sync Button */}
        <button
          type="button"
          onClick={onOpenAuth}
          style={{
            padding: '4px 11px',
            borderRadius: '20px',
            background: currentUser
              ? currentUser.provider === 'google'
                ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.2) 0%, rgba(16, 185, 129, 0.2) 100%)'
                : 'rgba(56, 189, 248, 0.15)'
              : 'rgba(255, 255, 255, 0.08)',
            border: `1.5px solid ${
              currentUser
                ? currentUser.provider === 'google'
                  ? '#10b981'
                  : '#38bdf8'
                : 'rgba(255, 255, 255, 0.2)'
            }`,
            color: currentUser ? '#f8fafc' : 'var(--mut)',
            fontSize: '11.5px',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer',
            boxShadow: currentUser?.provider === 'google' ? '0 0 10px rgba(16, 185, 129, 0.3)' : 'none',
          }}
          title={
            currentUser
              ? `Tài khoản đã đăng nhập: ${currentUser.name} (${currentUser.email})`
              : 'Đăng nhập tài khoản / Google Drive'
          }
        >
          {currentUser?.avatar && currentUser.avatar.startsWith('http') ? (
            <img
              src={currentUser.avatar}
              alt={currentUser.name}
              style={{ width: '16px', height: '16px', borderRadius: '50%', objectFit: 'cover' }}
            />
          ) : (
            <span>{currentUser ? (currentUser.provider === 'google' ? '☁️' : '👤') : '🔑'}</span>
          )}
          <span style={{ maxWidth: '120px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {currentUser ? currentUser.name : 'Đăng nhập'}
          </span>
          {currentUser && (
            <span style={{ fontSize: '9px', color: currentUser.provider === 'google' && !hasDriveToken ? '#fbbf24' : '#10b981' }}>
              ●
            </span>
          )}
        </button>

        {/* Quick 1-Tap Google Drive Sync when switching between PC & Mobile */}
        {currentUser?.provider === 'google' && onQuickSyncDrive && (
          <button
            type="button"
            onClick={onQuickSyncDrive}
            style={{
              padding: '4px 10px',
              borderRadius: '20px',
              background: hasDriveToken ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.2)',
              border: `1.5px solid ${hasDriveToken ? '#10b981' : '#f59e0b'}`,
              color: hasDriveToken ? '#34d399' : '#fbbf24',
              fontSize: '11px',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
            }}
            title={
              hasDriveToken
                ? 'Đã kết nối Google Drive · Bấm để đồng bộ ngay'
                : 'Bấm để kết nối lại Google Drive & tải dữ liệu mới nhất từ PC/điện thoại'
            }
          >
            <span>🔄</span>
            <span>{hasDriveToken ? 'Đồng bộ' : 'Đồng bộ Drive'}</span>
          </button>
        )}

        {/* Sound FX Toggle */}
        <button
          ref={soundBtnRef}
          type="button"
          id="snd"
          aria-label="Âm thanh"
          title={soundEnabled ? 'Tắt âm thanh thao tác' : 'Bật âm thanh thao tác'}
          onClick={handleSoundClick}
        >
          {soundEnabled ? '🔊' : '🔇'}
        </button>

        {/* Mobile Tools Toggle Button */}
        <button
          type="button"
          className="mobile-tools-btn"
          onClick={() => setToolsOpen((p) => !p)}
          style={{
            padding: '4px 10px',
            borderRadius: '20px',
            background: toolsOpen ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.08)',
            border: `1px solid ${toolsOpen ? '#38bdf8' : 'rgba(255, 255, 255, 0.18)'}`,
            color: toolsOpen ? '#38bdf8' : 'var(--mut)',
            fontSize: '11.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
          title="Mở các tiện ích phụ"
        >
          <span>⚡ Tiện ích {toolsOpen ? '▲' : '▼'}</span>
        </button>

        {/* Utilities Group (Desktop inline / Mobile expandable) */}
        <div
          className={`header-tools-group ${toolsOpen ? 'open' : ''}`}
          style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
        >
          {/* MP3 Background Music Player: Built-in Playlist & Custom Upload */}
          <BackgroundMusicPlayer />

          {/* Browser Push Notifications Button */}
          <button
            type="button"
            onClick={handleToggleNotifications}
            style={{
              padding: '4px 9px',
              borderRadius: '20px',
              background: notifEnabled ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255, 255, 255, 0.08)',
              border: `1px solid ${notifEnabled ? '#10b981' : 'rgba(255, 255, 255, 0.18)'}`,
              color: notifEnabled ? '#34d399' : 'var(--mut)',
              fontSize: '11.5px',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
            title={
              notifEnabled
                ? 'Thông báo đẩy trình duyệt: Đã bật (Bấm để tắt)'
                : 'Bấm để bật thông báo trình duyệt nhắc lịch bảo dưỡng, nhiên liệu sắp cạn, mất GPS'
            }
          >
            <span>{notifEnabled ? '🔔' : '🔕'}</span>
            <span>{notifEnabled ? 'Thông báo ON' : 'Thông báo OFF'}</span>
          </button>
          {notifFeedback && (
            <span
              style={{
                fontSize: '10.5px',
                color: '#fef08a',
                fontWeight: 600,
                animation: 'fadeIn 0.3s ease',
                whiteSpace: 'nowrap',
              }}
            >
              {notifFeedback}
            </span>
          )}

          <ZipDownloadModal />
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );
};
