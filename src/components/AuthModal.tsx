import React, { useState, useEffect } from 'react';
import { UserAccount, AppState } from '../types';
import {
  connectGoogleDrive,
  uploadDrive,
  pullDrive,
  mergeCloud,
  syncNow,
  fetchGoogleUserProfile,
  hasActiveDriveToken,
  signOutGoogleSync,
  getStoredClientId,
  getDefaultClientId,
  saveClientId,
  clearCustomClientId,
  hasCustomClientId,
} from '../utils/sync';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserAccount | null;
  onUserChange: (user: UserAccount | null) => void;
  appState: AppState;
  getLatestState?: () => AppState;
  onRestoreState: (state: AppState) => void;
  syncStatus: string;
  onUpdateSyncStatus: (status: string) => void;
  hasDriveToken?: boolean;
  isLocked?: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUserChange,
  appState,
  getLatestState,
  onRestoreState,
  syncStatus,
  onUpdateSyncStatus,
  hasDriveToken = hasActiveDriveToken(),
  isLocked = false,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [pin, setPin] = useState('');
  const [remember, setRemember] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingAction, setPendingAction] = useState<'upload' | 'restore' | null>(null);
  const [notice, setNotice] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showClientIdConfig, setShowClientIdConfig] = useState(false);
  const [clientIdInput, setClientIdInput] = useState(() => getStoredClientId());

  useEffect(() => {
    if (notice && notice.type !== 'error') {
      const t = setTimeout(() => setNotice(null), 6000);
      return () => clearTimeout(t);
    }
  }, [notice]);

  if (!isOpen) return null;

  const latestState = () => (getLatestState ? getLatestState() : appState);

  const saveUserSession = (usr: UserAccount, keepSignedIn: boolean) => {
    try {
      if (keepSignedIn) {
        localStorage.setItem('veo_user_account', JSON.stringify(usr));
        sessionStorage.removeItem('veo_user_account');
        if (usr.provider === 'google') {
          localStorage.setItem('soxe_gd', '1');
        }
      } else {
        sessionStorage.setItem('veo_user_account', JSON.stringify(usr));
        localStorage.removeItem('veo_user_account');
      }
    } catch {}
  };

  // Google Sign-In via Firebase Auth (primary) + GIS fallback + Drive AppData sync
  const handleGoogleSignIn = async (forceSelectAccount = false) => {
    setIsSyncing(true);
    setPendingAction(null);
    setNotice({
      msg: 'Đang mở đăng nhập Google và đồng bộ dữ liệu từ Google Drive...',
      type: 'info',
    });

    try {
      const authRes = await connectGoogleDrive(
        (st) => onUpdateSyncStatus(st),
        (updater) => {
          onRestoreState(updater(latestState()));
        },
        latestState,
        forceSelectAccount
      );
      const { user, syncError } = authRes;

      const profile = await fetchGoogleUserProfile();
      const realName = user.displayName || profile?.name || name || 'Tài khoản Google';
      const realEmail = user.email || profile?.email || email || 'google.user@gmail.com';
      const realAvatar = user.photoURL || profile?.avatar || '🚗';
      const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

      const googleUser: UserAccount = {
        id: `usr-g-${user.uid || Date.now()}`,
        email: realEmail,
        name: realName,
        avatar: realAvatar,
        provider: 'google',
        createdAt: currentUser?.createdAt || new Date().toISOString(),
        lastSync: syncError ? 'Chưa đồng bộ được Drive' : `Đã đồng bộ lúc ${nowStr}`,
        remember,
      };

      saveUserSession(googleUser, remember);
      onUserChange(googleUser);

      if (syncError) {
        setNotice({
          msg: `Đã đăng nhập Google (${realEmail}), nhưng đồng bộ Drive chưa hoàn tất: ${syncError}`,
          type: 'error',
        });
      } else {
        setNotice({
          msg: `Chào mừng ${realName}! Dữ liệu xe và nhật ký GPS đã đồng bộ qua Google Drive.`,
          type: 'success',
        });
        if (!isLocked) {
          setTimeout(() => {
            onClose();
          }, 1100);
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Chưa đăng nhập được Google. Vui lòng thử lại.';
      setNotice({ msg, type: 'error' });
      if (/tên miền|client id|origin|unauthorized-domain/i.test(msg)) {
        setShowClientIdConfig(true);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  // Local Account Sign Up / Sign In
  const handleLocalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !pin.trim()) {
      setNotice({ msg: 'Vui lòng nhập Email và Mật khẩu / Mã PIN', type: 'error' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (tab === 'login') {
      const savedPin = localStorage.getItem(`veo_pin_${cleanEmail}`);
      if (savedPin && savedPin !== pin) {
        setNotice({ msg: 'Mã PIN / Mật khẩu chưa đúng cho tài khoản nội bộ này.', type: 'error' });
        return;
      }
    }

    const localUser: UserAccount = {
      id: `usr-loc-${Date.now()}`,
      email: cleanEmail,
      name: name.trim() || email.split('@')[0] || 'Tài xế Veo',
      avatar: '👤',
      provider: 'local',
      createdAt: new Date().toISOString(),
      lastSync: 'Lưu trên thiết bị này',
      remember,
    };

    saveUserSession(localUser, remember);
    if (remember || tab === 'register') {
      localStorage.setItem(`veo_pin_${localUser.email}`, pin);
    }

    onUserChange(localUser);
    setNotice({
      msg: tab === 'register' ? 'Đăng ký tài khoản thành công!' : 'Đăng nhập thành công!',
      type: 'success',
    });
    setTimeout(() => {
      onClose();
    }, 800);
  };

  const withTimeout = <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
    return Promise.race([
      promise,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`${label}: quá thời gian chờ (${ms / 1000}s). Vui lòng thử lại.`)),
          ms
        )
      ),
    ]);
  };

  // Bi-directional 2-way sync (Pull -> Merge -> Upload if needed)
  const handleTwoWaySyncNow = async () => {
    setIsSyncing(true);
    setPendingAction(null);
    setNotice({ msg: 'Đang đồng bộ 2 chiều với Google Drive (PC ↔ Điện thoại)...', type: 'info' });
    try {
      let signedInUser = currentUser;
      if (!hasActiveDriveToken()) {
        const authRes = await connectGoogleDrive(
          (st) => onUpdateSyncStatus(st),
          (updater) => onRestoreState(updater(latestState())),
          latestState,
          false
        );
        const profile = await fetchGoogleUserProfile();
        const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        signedInUser = {
          id: currentUser?.provider === 'google' ? currentUser.id : `usr-g-${authRes.user.uid || Date.now()}`,
          email: authRes.user.email || profile?.email || currentUser?.email || 'google.user@gmail.com',
          name: authRes.user.displayName || profile?.name || currentUser?.name || 'Tài khoản Google',
          avatar: authRes.user.photoURL || profile?.avatar || currentUser?.avatar || '🚗',
          provider: 'google',
          createdAt: currentUser?.createdAt || new Date().toISOString(),
          lastSync: authRes.syncError ? 'Chưa đồng bộ được Drive' : `Đồng bộ lúc ${nowStr}`,
          remember,
        };
        onUserChange(signedInUser);
        saveUserSession(signedInUser, remember);
        if (authRes.syncError) {
          throw new Error(authRes.syncError);
        }
      } else {
        await withTimeout(
          syncNow(
            (st) => onUpdateSyncStatus(st),
            (updater) => onRestoreState(updater(latestState())),
            latestState
          ),
          15000,
          'Đồng bộ Google Drive'
        );
        const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        if (signedInUser) {
          const updated = { ...signedInUser, lastSync: `Đồng bộ lúc ${nowStr}` };
          onUserChange(updated);
          saveUserSession(updated, remember);
        }
      }

      setNotice({
        msg: 'Đồng bộ 2 chiều Google Drive thành công! Dữ liệu trên thiết bị này đã khớp với đám mây.',
        type: 'success',
      });
    } catch (err: any) {
      setNotice({
        msg: err?.message || 'Chưa đồng bộ được với Google Drive.',
        type: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Confirmed manual upload to Google Drive
  const executeManualUpload = async () => {
    setPendingAction(null);
    setIsSyncing(true);
    setNotice({ msg: 'Đang tải toàn bộ xe, chi phí và nhật ký GPS lên Google Drive...', type: 'info' });

    try {
      if (!hasActiveDriveToken()) {
        const authRes = await connectGoogleDrive(
          (st) => onUpdateSyncStatus(st),
          (updater) => onRestoreState(updater(latestState())),
          latestState,
          false
        );
        if (authRes.syncError && !hasActiveDriveToken()) {
          throw new Error(authRes.syncError);
        }
      }
      const snapshot = latestState();
      await withTimeout(uploadDrive(snapshot), 12000, 'Tải lên Drive');
      const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
      onUpdateSyncStatus(`Đã lưu đám mây lúc ${nowStr}`);
      if (currentUser) {
        const updated = { ...currentUser, provider: 'google' as const, lastSync: `Tải lên lúc ${nowStr}` };
        onUserChange(updated);
        saveUserSession(updated, remember);
      }
      setNotice({ msg: 'Đã cập nhật bản sao lưu mới nhất lên Google Drive!', type: 'success' });
    } catch (err: any) {
      setNotice({
        msg: `Lỗi tải lên Drive: ${err?.message || 'Kiểm tra kết nối'}`,
        type: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Confirmed pull & merge from Google Drive
  const executeRestoreFromDrive = async () => {
    setPendingAction(null);
    setIsSyncing(true);
    setNotice({ msg: 'Đang tải và gộp dữ liệu từ Google Drive...', type: 'info' });

    try {
      if (!hasActiveDriveToken()) {
        const authRes = await connectGoogleDrive(
          (st) => onUpdateSyncStatus(st),
          (updater) => onRestoreState(updater(latestState())),
          latestState,
          false
        );
        if (authRes.syncError && !hasActiveDriveToken()) {
          throw new Error(authRes.syncError);
        }
      }
      const data = await withTimeout(pullDrive(), 12000, 'Tải từ Drive');
      if (!data) {
        setNotice({ msg: 'Chưa tìm thấy bản sao lưu nào trên Google Drive.', type: 'info' });
        return;
      }
      if (data.vehicles && Array.isArray(data.vehicles)) {
        const merged = mergeCloud(latestState(), data);
        onRestoreState(merged.nextState);
        const nowStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        onUpdateSyncStatus(`Đã tải từ Google Drive lúc ${nowStr}`);
        if (currentUser) {
          const updated = { ...currentUser, provider: 'google' as const, lastSync: `Khôi phục lúc ${nowStr}` };
          onUserChange(updated);
          saveUserSession(updated, remember);
        }
        setNotice({
          msg: `Đã tải & đồng bộ ${merged.nextState.vehicles.length} xe và ${(merged.nextState.gpsRoutes || []).length} chuyến GPS từ Google Drive!`,
          type: 'success',
        });
      }
    } catch (err: any) {
      setNotice({
        msg: `Không thể tải dữ liệu: ${err?.message || 'Lỗi kết nối'}`,
        type: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveClientId = () => {
    const val = clientIdInput.trim();
    if (!val.endsWith('.apps.googleusercontent.com')) {
      setNotice({
        msg: 'Client ID phải kết thúc bằng .apps.googleusercontent.com',
        type: 'error',
      });
      return;
    }
    saveClientId(val);
    setNotice({
      msg: 'Đã lưu Google Client ID! Hãy bấm "Đăng nhập với Google" để kết nối.',
      type: 'success',
    });
  };

  const handleResetClientId = () => {
    clearCustomClientId();
    const defId = getDefaultClientId();
    setClientIdInput(defId);
    setNotice({
      msg: 'Đã khôi phục Google Client ID mặc định của ứng dụng.',
      type: 'info',
    });
  };

  const handleLogout = async () => {
    await signOutGoogleSync();
    localStorage.removeItem('veo_user_account');
    sessionStorage.removeItem('veo_user_account');
    onUserChange(null);
    setPendingAction(null);
    setNotice({ msg: 'Đã đăng xuất tài khoản.', type: 'info' });
  };

  const snap = latestState();
  const isHttpAvatar = Boolean(currentUser?.avatar && currentUser.avatar.startsWith('http'));

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        background: 'rgba(2, 6, 23, 0.85)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        overflowY: 'auto',
      }}
      onClick={isLocked ? undefined : onClose}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: '440px',
          margin: 0,
          background: 'rgba(15, 23, 42, 0.96)',
          border: '1.5px solid rgba(56, 189, 248, 0.3)',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8), 0 0 30px rgba(56, 189, 248, 0.15)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h2 style={{ margin: 0, fontSize: '17px', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            🔐 {currentUser ? 'Tài khoản & Đồng bộ Google Drive' : 'Đăng nhập / Đồng bộ Đám mây'}
          </h2>
          {!isLocked && (
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--mut)',
                fontSize: '18px',
                cursor: 'pointer',
                padding: '4px 8px',
              }}
            >
              ✕
            </button>
          )}
        </div>

        {/* Notice alert */}
        {notice && (
          <div
            style={{
              marginBottom: '12px',
              padding: '8px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              background:
                notice.type === 'success'
                  ? 'rgba(16, 185, 129, 0.2)'
                  : notice.type === 'error'
                  ? 'rgba(244, 63, 94, 0.2)'
                  : 'rgba(56, 189, 248, 0.2)',
              border: `1px solid ${
                notice.type === 'success' ? '#10b981' : notice.type === 'error' ? '#f43f5e' : '#38bdf8'
              }`,
              color: '#f8fafc',
              lineHeight: 1.5,
            }}
          >
            {notice.msg}
          </div>
        )}

        {currentUser ? (
          /* LOGGED IN VIEW */
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px',
                borderRadius: '12px',
                background: 'rgba(30, 41, 59, 0.6)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                marginBottom: '14px',
              }}
            >
              <div
                style={{
                  width: '46px',
                  height: '46px',
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #0284c7, #38bdf8)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '22px',
                  overflow: 'hidden',
                  flexShrink: 0,
                  boxShadow: '0 0 14px rgba(56, 189, 248, 0.4)',
                }}
              >
                {isHttpAvatar ? (
                  <img
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  currentUser.avatar || '👤'
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: '15px', color: '#f8fafc' }}>{currentUser.name}</div>
                <div style={{ fontSize: '12px', color: 'var(--mut)', wordBreak: 'break-all' }}>{currentUser.email}</div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '4px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: currentUser.provider === 'google' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.2)',
                      color: currentUser.provider === 'google' ? '#34d399' : '#38bdf8',
                      fontWeight: 700,
                    }}
                  >
                    {currentUser.provider === 'google' ? '🌐 Tài khoản Google' : '💻 Tài khoản thiết bị'}
                  </span>
                  {currentUser.provider === 'google' && (
                    <span
                      style={{
                        fontSize: '10px',
                        color: hasDriveToken ? '#34d399' : '#fbbf24',
                        fontWeight: 700,
                      }}
                    >
                      {hasDriveToken ? '● Drive Live' : '● Cần bấm Đồng bộ'}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Cloud Sync Status info */}
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: 'rgba(2, 6, 23, 0.5)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                fontSize: '12px',
                marginBottom: '12px',
                lineHeight: 1.6,
              }}
            >
              <div>
                ☁️ <b>Trạng thái Drive:</b>{' '}
                <span style={{ color: '#38bdf8' }}>{syncStatus || 'Sẵn sàng đồng bộ'}</span>
              </div>
              <div style={{ color: 'var(--mut)', fontSize: '11px', marginTop: '2px' }}>
                Dữ liệu hiện tại: <b>{snap.vehicles.length}</b> xe · <b>{snap.entries.length}</b> ghi chép ·{' '}
                <b>{(snap.gpsRoutes || []).length}</b> chuyến GPS
              </div>
              {currentUser.lastSync && (
                <div style={{ color: 'var(--mut)', fontSize: '11px', marginTop: '2px' }}>
                  Lần đồng bộ gần nhất: <b>{currentUser.lastSync}</b>
                </div>
              )}
            </div>

            {/* Inline Confirmation Dialog for Mutating Drive Operations */}
            {pendingAction && (
              <div
                style={{
                  padding: '12px',
                  borderRadius: '10px',
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1.5px solid #f59e0b',
                  marginBottom: '12px',
                  fontSize: '12px',
                  lineHeight: 1.5,
                }}
              >
                <div style={{ fontWeight: 700, color: '#fbbf24', marginBottom: '6px' }}>
                  {pendingAction === 'upload'
                    ? '⚠️ Xác nhận cập nhật dữ liệu lên Google Drive?'
                    : '⚠️ Xác nhận tải & gộp dữ liệu từ Google Drive?'}
                </div>
                <div style={{ color: '#fef3c7', marginBottom: '10px' }}>
                  {pendingAction === 'upload'
                    ? `Sẽ lưu đè file sao lưu trên Google Drive với ${snap.vehicles.length} xe, ${snap.entries.length} khoản chi phí và ${(snap.gpsRoutes || []).length} hành trình GPS.`
                    : 'Sẽ tải bản sao lưu mới nhất từ Google Drive và gộp các xe, chi phí, phụ tùng và hành trình GPS vào thiết bị này.'}
                </div>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '6px',
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: 'none',
                      color: '#e2e8f0',
                      cursor: 'pointer',
                      fontSize: '11.5px',
                    }}
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={pendingAction === 'upload' ? executeManualUpload : executeRestoreFromDrive}
                    style={{
                      padding: '6px 14px',
                      borderRadius: '6px',
                      background: '#f59e0b',
                      border: 'none',
                      color: '#0f172a',
                      fontWeight: 800,
                      cursor: 'pointer',
                      fontSize: '11.5px',
                    }}
                  >
                    ✓ Xác nhận thực hiện
                  </button>
                </div>
              </div>
            )}

            {/* Sync Actions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={handleTwoWaySyncNow}
                disabled={isSyncing}
                style={{
                  padding: '10px',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '13px',
                  cursor: isSyncing ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                {isSyncing ? '⏳ Đang đồng bộ...' : '🔄 Đồng bộ 2 chiều ngay (PC ↔ Điện thoại)'}
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setPendingAction('upload')}
                  disabled={isSyncing}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    color: '#f8fafc',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    fontWeight: 600,
                    fontSize: '11.5px',
                    cursor: isSyncing ? 'wait' : 'pointer',
                  }}
                >
                  ☁️ Đẩy lên Drive
                </button>

                <button
                  type="button"
                  onClick={() => setPendingAction('restore')}
                  disabled={isSyncing}
                  style={{
                    padding: '8px 10px',
                    borderRadius: '8px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    color: '#f8fafc',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    fontWeight: 600,
                    fontSize: '11.5px',
                    cursor: isSyncing ? 'wait' : 'pointer',
                  }}
                >
                  📥 Tải về từ Drive
                </button>
              </div>

              {currentUser.provider !== 'google' && (
                <button
                  type="button"
                  onClick={() => handleGoogleSignIn(true)}
                  disabled={isSyncing}
                  style={{
                    padding: '9px',
                    borderRadius: '8px',
                    background: '#ffffff',
                    color: '#0f172a',
                    border: 'none',
                    fontWeight: 700,
                    fontSize: '12.5px',
                    cursor: isSyncing ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  🌐 Chuyển sang đăng nhập Google để đồng bộ
                </button>
              )}
            </div>

            {/* Logout / Switch account */}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px', flexWrap: 'wrap', gap: '8px' }}>
              {currentUser.provider === 'google' && (
                <button
                  type="button"
                  onClick={() => handleGoogleSignIn(true)}
                  disabled={isSyncing}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#38bdf8',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  🔁 Đổi tài khoản Google
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#f43f5e',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginLeft: 'auto',
                }}
              >
                🚪 Đăng xuất
              </button>
            </div>
          </div>
        ) : (
          /* NOT LOGGED IN: SIGN IN OR REGISTER */
          <div>
            {/* Official-style Google Sign In Button */}
            <button
              type="button"
              onClick={() => handleGoogleSignIn(true)}
              disabled={isSyncing}
              className="gsi-material-button"
              style={{
                width: '100%',
                padding: '12px 16px',
                borderRadius: '10px',
                background: '#ffffff',
                color: '#1f1f1f',
                border: '1px solid #dadce0',
                fontWeight: 700,
                fontSize: '14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                cursor: isSyncing ? 'wait' : 'pointer',
                boxShadow: '0 4px 14px rgba(255, 255, 255, 0.16)',
                marginBottom: '10px',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 48 48" style={{ display: 'block' }}>
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSyncing ? 'Đang đăng nhập & đồng bộ...' : 'Đăng nhập với Google (Đồng bộ Drive)'}</span>
            </button>
            <div style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'center', marginBottom: '8px' }}>
              Đăng nhập cùng 1 tài khoản Google trên PC và điện thoại để dữ liệu tự động khớp nhau.
            </div>

            {/* Collapsible Client ID config for GitHub Pages / custom domain */}
            <div style={{ textAlign: 'center', marginBottom: '10px' }}>
              <button
                type="button"
                onClick={() => setShowClientIdConfig((p) => !p)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: hasCustomClientId() ? '#34d399' : '#38bdf8',
                  fontSize: '11px',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                  padding: 0,
                }}
              >
                {showClientIdConfig
                  ? '▲ Ẩn cấu hình Google Client ID'
                  : '⚙️ Cấu hình Google Client ID (GitHub Pages / Tên miền riêng)'}
              </button>

              {showClientIdConfig && (
                <div
                  style={{
                    marginTop: '8px',
                    padding: '10px',
                    borderRadius: '8px',
                    background: 'rgba(2, 6, 23, 0.6)',
                    border: '1px solid rgba(56, 189, 248, 0.25)',
                    textAlign: 'left',
                    fontSize: '11px',
                    color: '#cbd5e1',
                  }}
                >
                  <div style={{ marginBottom: '6px', lineHeight: 1.4 }}>
                    Origin hiện tại: <code style={{ color: '#fbbf24' }}>{window.location.origin}</code>
                  </div>
                  <input
                    type="text"
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder="Dán Google Client ID (.apps.googleusercontent.com)"
                    style={{ width: '100%', padding: '7px 9px', fontSize: '11.5px', marginBottom: '6px' }}
                  />
                  <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      onClick={handleResetClientId}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '6px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: 'none',
                        color: '#cbd5e1',
                        fontSize: '11px',
                        cursor: 'pointer',
                      }}
                    >
                      Mặc định
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveClientId}
                      className="pri"
                      style={{ padding: '5px 10px', borderRadius: '6px', fontSize: '11px' }}
                    >
                      Lưu Client ID
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Divider */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                margin: '12px 0',
                color: 'var(--mut)',
                fontSize: '11px',
              }}
            >
              <div style={{ flex: 1, height: '1px', background: 'rgba(255, 255, 255, 0.1)' }} />
              <span style={{ padding: '0 8px' }}>HOẶC DÙNG TÀI KHOẢN THIẾT BỊ</span>
              <div style={{ flex: 1, height: '1px', background: 'rgba(255, 255, 255, 0.1)' }} />
            </div>

            {/* Tab switch between Sign In and Register */}
            <div className="tabs" style={{ marginBottom: '12px' }}>
              <button
                type="button"
                className={tab === 'login' ? 'active' : ''}
                onClick={() => setTab('login')}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                className={tab === 'register' ? 'active' : ''}
                onClick={() => setTab('register')}
              >
                Đăng ký tài khoản mới
              </button>
            </div>

            <form onSubmit={handleLocalSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {tab === 'register' && (
                <div>
                  <label style={{ display: 'block', fontSize: '12px', color: 'var(--mut)', marginBottom: '4px' }}>
                    Họ và tên chủ xe:
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="VD: Nguyễn Văn Nam"
                    style={{ width: '100%' }}
                  />
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '12px', color: 'var(--mut)', marginBottom: '4px' }}>
                  Địa chỉ Email:
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="driver@example.com"
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', color: 'var(--mut)', marginBottom: '4px' }}>
                  Mật khẩu hoặc Mã PIN (4-6 số):
                </label>
                <input
                  type="password"
                  required
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••"
                  style={{ width: '100%' }}
                />
              </div>

              {/* Remember Account Checkbox */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  fontSize: '12px',
                  color: '#e2e8f0',
                  marginTop: '4px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: '#0284c7' }}
                />
                <span>Ghi nhớ tài khoản trên thiết bị này</span>
              </label>

              <button
                type="submit"
                style={{
                  marginTop: '6px',
                  padding: '11px',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '13.5px',
                  cursor: 'pointer',
                }}
              >
                {tab === 'register' ? '🚀 Tạo tài khoản & Bắt đầu' : '🔑 Đăng nhập'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
