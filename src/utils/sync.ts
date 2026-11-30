import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { AppState, Entry, GpsTrip, Part, Vehicle } from '../types';
import { DEF_CID } from '../constants';

const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_BACKUP_FILE = 'so-xe.json';

// Initialize Firebase once using provisioned config
const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const firebaseAuth = getAuth(firebaseApp);

function createGoogleProvider(forceSelectAccount = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_APPDATA_SCOPE);
  if (forceSelectAccount) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  return provider;
}

// Strict in-memory token cache (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedTokenExpiry = 0;
let isSigningIn = false;

let fileId: string | null = null;
let isBusy = false;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

// Optional fallback listener notifications
let authListeners: Array<(signedIn: boolean, hasToken: boolean, user: User | null) => void> = [];

onAuthStateChanged(firebaseAuth, (user) => {
  if (!user && !isSigningIn) {
    cachedAccessToken = null;
    cachedTokenExpiry = 0;
    fileId = null;
  }
  const hasTok = hasActiveDriveToken();
  authListeners.forEach((cb) => cb(!!user, hasTok, user));
});

export function subscribeDriveAuth(
  cb: (signedIn: boolean, hasToken: boolean, user: User | null) => void
): () => void {
  authListeners.push(cb);
  cb(!!firebaseAuth.currentUser, hasActiveDriveToken(), firebaseAuth.currentUser);
  return () => {
    authListeners = authListeners.filter((x) => x !== cb);
  };
}

export function getStoredClientId(): string {
  try {
    return localStorage.getItem('soxe_cid') || firebaseConfig.oAuthClientId || DEF_CID;
  } catch {
    return firebaseConfig.oAuthClientId || DEF_CID;
  }
}

export function saveClientId(id: string) {
  try {
    localStorage.setItem('soxe_cid', id);
  } catch {}
}

export function hasActiveDriveToken(): boolean {
  return !!cachedAccessToken && Date.now() < cachedTokenExpiry - 60000;
}

export function getFirebaseCurrentUser(): User | null {
  return firebaseAuth.currentUser;
}

/**
 * Interactive Google Sign-In via Firebase Auth + Drive AppData scope.
 * Must be triggered by a user gesture (button click) so popups are never blocked.
 */
export async function googleSignInForDrive(
  forceSelectAccount = false
): Promise<{ user: User; accessToken: string }> {
  if (
    /Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|; wv\)/i.test(
      navigator.userAgent || ''
    )
  ) {
    throw new Error(
      'Bạn đang mở trong trình duyệt nội bộ (Zalo, Facebook…). Hãy mở bằng Chrome hoặc Safari để đăng nhập Google.'
    );
  }

  isSigningIn = true;
  try {
    const provider = createGoogleProvider(forceSelectAccount);
    const result = await signInWithPopup(firebaseAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Không nhận được quyền truy cập Google Drive từ Google.');
    }

    cachedAccessToken = credential.accessToken;
    cachedTokenExpiry = Date.now() + 55 * 60 * 1000; // ~55 min lifetime
    fileId = null; // Reset cached fileId for the signed-in account

    try {
      localStorage.setItem('soxe_gd', '1');
    } catch {}

    authListeners.forEach((cb) => cb(true, true, result.user));
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err: any) {
    const code = err?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Trình duyệt chặn cửa sổ đăng nhập. Vui lòng cho phép Pop-up rồi bấm lại.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Bạn đã đóng cửa sổ đăng nhập Google.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `Tên miền (${window.location.hostname}) chưa được cấp quyền đăng nhập Google. Bạn hãy mở trên link chính của ứng dụng hoặc dùng Tài khoản thiết bị + Sao lưu JSON.`
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function getToken(): Promise<string> {
  if (hasActiveDriveToken() && cachedAccessToken) {
    return cachedAccessToken;
  }
  const { accessToken } = await googleSignInForDrive(false);
  return accessToken;
}

export async function signOutGoogleSync(): Promise<void> {
  cachedAccessToken = null;
  cachedTokenExpiry = 0;
  fileId = null;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  try {
    localStorage.removeItem('soxe_gd');
  } catch {}
  try {
    await signOut(firebaseAuth);
  } catch {}
  authListeners.forEach((cb) => cb(false, false, null));
}

/**
 * Retrieves the authentic name, email, and avatar of the signed-in Google account
 */
export async function fetchGoogleUserProfile(): Promise<{
  name?: string;
  email?: string;
  avatar?: string;
} | null> {
  const fbUser = firebaseAuth.currentUser;
  if (fbUser && (fbUser.displayName || fbUser.email)) {
    return {
      name: fbUser.displayName || undefined,
      email: fbUser.email || undefined,
      avatar: fbUser.photoURL || undefined,
    };
  }

  try {
    if (!hasActiveDriveToken() || !cachedAccessToken) return null;
    const driveRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
      headers: { Authorization: `Bearer ${cachedAccessToken}` },
    });
    if (driveRes.ok) {
      const d = await driveRes.json();
      if (d?.user) {
        return {
          name: d.user.displayName || undefined,
          email: d.user.emailAddress || undefined,
          avatar: d.user.photoLink || undefined,
        };
      }
    }
  } catch {}
  return null;
}

async function gd(url: string, opt: RequestInit = {}): Promise<Response> {
  const t = await getToken();
  const r = await fetch(url, {
    ...opt,
    headers: {
      Authorization: 'Bearer ' + t,
      ...(opt.headers || {}),
    },
  });
  if (r.status === 401) {
    cachedAccessToken = null;
    cachedTokenExpiry = 0;
    throw new Error('Phiên Google Drive đã hết hạn. Vui lòng bấm Kết nối lại.');
  }
  if (!r.ok) {
    const errText = await r.text().catch(() => '');
    throw new Error(`Lỗi Google Drive (${r.status})${errText ? ': ' + errText.slice(0, 120) : ''}`);
  }
  return r;
}

export async function pullDrive(): Promise<any> {
  const q = encodeURIComponent(`name='${DRIVE_BACKUP_FILE}' and trashed=false`);
  const j = await (
    await gd(
      `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime desc&fields=files(id,modifiedTime)`
    )
  ).json();
  fileId = j.files && j.files[0] ? j.files[0].id : null;
  if (!fileId) return null;
  return (await gd(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`)).json();
}

export async function uploadDrive(state: AppState): Promise<void> {
  const body = JSON.stringify({
    app: 'so-xe',
    version: 2,
    updatedAt: Date.now(),
    vehicles: state.vehicles,
    entries: state.entries,
    parts: state.parts,
    gpsRoutes: state.gpsRoutes || [],
    cur: state.cur || null,
    tomb: state.tomb,
  });

  if (!fileId) {
    // Check once before POST to prevent duplicate so-xe.json files on another device
    try {
      const q = encodeURIComponent(`name='${DRIVE_BACKUP_FILE}' and trashed=false`);
      const existing = await (
        await gd(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`)
      ).json();
      if (existing.files && existing.files[0]?.id) {
        fileId = existing.files[0].id;
      }
    } catch {}
  }

  if (!fileId) {
    const b = 'soxe' + Date.now();
    const m = JSON.stringify({ name: DRIVE_BACKUP_FILE, parents: ['appDataFolder'] });
    const r = await gd(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=' + b },
        body:
          '--' +
          b +
          '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
          m +
          '\r\n--' +
          b +
          '\r\nContent-Type: application/json\r\n\r\n' +
          body +
          '\r\n--' +
          b +
          '--',
      }
    );
    fileId = (await r.json()).id;
  } else {
    await gd(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  }
}

export function mergeCloud(
  state: AppState,
  d: any
): { nextState: AppState; changed: boolean; back: number } {
  let ch = 0;
  let back = 0;
  const tomb = { ...(state.tomb || {}) };
  const vehicles = [...(state.vehicles || [])];
  const entries = [...(state.entries || [])];
  const parts = [...(state.parts || [])];

  const cloudTomb = d.tomb || {};
  Object.keys(cloudTomb).forEach((id) => {
    if ((tomb[id] || 0) < cloudTomb[id]) {
      tomb[id] = cloudTomb[id];
      ch++;
    }
  });
  Object.keys(tomb).forEach((id) => {
    if ((cloudTomb[id] || 0) < tomb[id]) back++;
  });

  const dead = (it: { id: string; u?: number }) => (tomb[it.id] || 0) >= (it.u || 0);
  const seen = new Set<string>();

  const take = <T extends { id: string; u?: number }>(arr: T[], it: T) => {
    if (!it || !it.id) return;
    seen.add(it.id);
    if (dead(it)) return;
    const i = arr.findIndex((x) => x.id === it.id);
    const c = JSON.parse(JSON.stringify(it));
    if (i < 0) {
      arr.push(c);
      ch++;
    } else if ((it.u || 0) > (arr[i].u || 0)) {
      arr[i] = c;
      ch++;
    } else if ((it.u || 0) < (arr[i].u || 0)) {
      back++;
    }
  };

  (d.vehicles || []).forEach((v: Vehicle) => take(vehicles, v));
  (d.entries || []).forEach((e: Entry) => take(entries, e));
  (d.parts || []).forEach((p: Part) => take(parts, p));

  const nv = vehicles.filter((x) => !dead(x));
  const ne = entries.filter((x) => !dead(x));
  const np = parts.filter((x) => !dead(x));

  if (nv.length !== vehicles.length || ne.length !== entries.length || np.length !== parts.length) {
    ch++;
  }

  const gpsRoutes: GpsTrip[] = [...(state.gpsRoutes || [])];
  const seenRoutes = new Set(gpsRoutes.map((r) => r.id));
  (d.gpsRoutes || []).forEach((r: GpsTrip) => {
    if (!r || !r.id || !r.vehicleId) return;
    seen.add(r.id);
    if (tomb[r.id]) return;
    if (!seenRoutes.has(r.id)) {
      gpsRoutes.push(r);
      seenRoutes.add(r.id);
      ch++;
    }
  });
  const ng = gpsRoutes
    .filter((r) => !tomb[r.id])
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, 200);
  if (ng.length !== gpsRoutes.length) ch++;

  [...nv, ...ne, ...np, ...ng].forEach((x) => {
    if (!seen.has(x.id)) back++;
  });

  let cur = state.cur;
  if ((!cur || !nv.some((v) => v.id === cur)) && d.cur && nv.some((v) => v.id === d.cur)) {
    cur = d.cur;
    ch++;
  } else if ((!cur || !nv.some((v) => v.id === cur)) && nv[0]) {
    cur = nv[0].id;
    ch++;
  }

  return {
    nextState: {
      vehicles: nv,
      entries: ne,
      parts: np,
      gpsRoutes: ng,
      cur,
      tomb,
    },
    changed: ch > 0,
    back,
  };
}

export function initGoogleSync(
  onStatus: (status: string) => void,
  _onRemoteUpdate: (updater: (prev: AppState) => AppState) => void,
  _getState: () => AppState
) {
  let remembered = false;
  try {
    remembered = localStorage.getItem('soxe_gd') === '1';
  } catch {}

  if (hasActiveDriveToken()) {
    onStatus('Google Drive đang đồng bộ tự động');
  } else if (remembered || firebaseAuth.currentUser) {
    onStatus('Đã liên kết Google · Bấm "Đồng bộ Drive" để tải dữ liệu mới nhất');
  } else {
    onStatus('Chưa kết nối Google Drive');
  }
}

export async function connectGoogleDrive(
  onStatus: (status: string) => void,
  onRemoteUpdate: (updater: (prev: AppState) => AppState) => void,
  getState: () => AppState,
  forceSelectAccount = false
): Promise<{ user: User; accessToken: string }> {
  const authRes = await googleSignInForDrive(forceSelectAccount);
  await syncNow(onStatus, onRemoteUpdate, getState);
  return authRes;
}

export async function syncNow(
  onStatus: (status: string) => void,
  onRemoteUpdate: (updater: (prev: AppState) => AppState) => void,
  getState: () => AppState
) {
  if (isBusy) {
    again = true;
    return;
  }
  isBusy = true;
  onStatus('Đang đồng bộ Google Drive…');

  try {
    const cloudData = await pullDrive();
    const localSnapshot = getState();
    let finalStateToUpload: AppState = localSnapshot;
    let needsUpload = !cloudData;

    if (cloudData) {
      // Compute merge synchronously BEFORE updating React state so we never
      // read stale pre-merge state when deciding/uploading back to Drive.
      const res = mergeCloud(localSnapshot, cloudData);
      finalStateToUpload = res.nextState;
      if (res.changed) {
        onRemoteUpdate(() => res.nextState);
      }
      if (res.back > 0) {
        needsUpload = true;
      }
    }

    if (needsUpload) {
      await uploadDrive(finalStateToUpload);
    }

    onStatus(
      'Đã đồng bộ Google Drive lúc ' +
        new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    );
  } catch (e: any) {
    const msg = e?.message || 'Chưa đồng bộ được. Bấm "Kết nối Google Drive" để thử lại';
    onStatus(msg);
    throw e;
  } finally {
    isBusy = false;
    if (again) {
      again = false;
      scheduleDrivePush(onStatus, onRemoteUpdate, getState);
    }
  }
}

export function scheduleDrivePush(
  onStatus: (status: string) => void,
  onRemoteUpdate: (updater: (prev: AppState) => AppState) => void,
  getState: () => AppState
) {
  if (!hasActiveDriveToken()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    syncNow(onStatus, onRemoteUpdate, getState).catch(() => {});
  }, 700);
}
