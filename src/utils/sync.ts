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
const GIS_SCOPES = `${DRIVE_APPDATA_SCOPE} openid email profile`;
const DRIVE_BACKUP_FILE = 'so-xe.json';

// Initialize Firebase once using provisioned config
const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const firebaseAuth = getAuth(firebaseApp);

export interface SyncUserIdentity {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

// Strict in-memory token & profile cache (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedTokenExpiry = 0;
let cachedGisUser: SyncUserIdentity | null = null;
let isSigningIn = false;
let needsConsentPrompt = false;

let fileId: string | null = null;
let isBusy = false;
let again = false;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

let authListeners: Array<
  (signedIn: boolean, hasToken: boolean, user: SyncUserIdentity | null) => void
> = [];

function getActiveUserIdentity(): SyncUserIdentity | null {
  const fb = firebaseAuth.currentUser;
  if (fb) {
    return {
      uid: fb.uid,
      displayName: fb.displayName,
      email: fb.email,
      photoURL: fb.photoURL,
    };
  }
  return cachedGisUser;
}

function notifyAuthListeners() {
  const user = getActiveUserIdentity();
  const hasTok = hasActiveDriveToken();
  const signedIn = Boolean(user || hasTok);
  authListeners.forEach((cb) => cb(signedIn, hasTok, user));
}

onAuthStateChanged(firebaseAuth, (user) => {
  if (!user && !isSigningIn && !cachedGisUser) {
    cachedAccessToken = null;
    cachedTokenExpiry = 0;
    fileId = null;
  }
  notifyAuthListeners();
});

export function subscribeDriveAuth(
  cb: (signedIn: boolean, hasToken: boolean, user: SyncUserIdentity | null) => void
): () => void {
  authListeners.push(cb);
  const user = getActiveUserIdentity();
  const hasTok = hasActiveDriveToken();
  cb(Boolean(user || hasTok), hasTok, user);
  return () => {
    authListeners = authListeners.filter((x) => x !== cb);
  };
}

export function getDefaultClientId(): string {
  return firebaseConfig.oAuthClientId || DEF_CID;
}

export function getStoredClientId(): string {
  try {
    return localStorage.getItem('soxe_cid')?.trim() || getDefaultClientId();
  } catch {
    return getDefaultClientId();
  }
}

export function hasCustomClientId(): boolean {
  try {
    const custom = localStorage.getItem('soxe_cid')?.trim();
    return Boolean(custom && custom !== getDefaultClientId());
  } catch {
    return false;
  }
}

export function saveClientId(id: string) {
  try {
    const clean = id.trim();
    if (!clean || clean === getDefaultClientId()) {
      localStorage.removeItem('soxe_cid');
    } else {
      localStorage.setItem('soxe_cid', clean);
    }
  } catch {}
}

export function clearCustomClientId() {
  try {
    localStorage.removeItem('soxe_cid');
  } catch {}
}

export function hasActiveDriveToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < cachedTokenExpiry - 60000);
}

export function getFirebaseCurrentUser(): User | null {
  return firebaseAuth.currentUser;
}

function createGoogleProvider(forceSelectAccount = false): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_APPDATA_SCOPE);
  if (needsConsentPrompt && forceSelectAccount) {
    provider.setCustomParameters({ prompt: 'select_account consent' });
  } else if (needsConsentPrompt) {
    provider.setCustomParameters({ prompt: 'consent' });
  } else if (forceSelectAccount) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }
  return provider;
}

function toIdentity(user: User): SyncUserIdentity {
  return {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    photoURL: user.photoURL,
  };
}

async function ensureGsiLoaded(timeoutMs = 8000): Promise<any> {
  const w = window as any;
  if (w.google?.accounts?.oauth2?.initTokenClient) {
    return w.google.accounts.oauth2;
  }

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="accounts.google.com/gsi/client"]'
    );
    const start = Date.now();

    const timer = setInterval(() => {
      if (w.google?.accounts?.oauth2?.initTokenClient) {
        clearInterval(timer);
        resolve(w.google.accounts.oauth2);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(
          new Error(
            'Không tải được thư viện Google Identity Services. Vui lòng kiểm tra kết nối mạng.'
          )
        );
      }
    }, 100);

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        clearInterval(timer);
        reject(new Error('Không thể tải Google Sign-In SDK (accounts.google.com).'));
      };
      document.head.appendChild(script);
    }
  });
}

async function fetchUserInfoFromAccessToken(token: string): Promise<SyncUserIdentity> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const info = await res.json();
      return {
        uid: info.sub || info.email || `gis-${Date.now()}`,
        displayName: info.name || info.given_name || null,
        email: info.email || null,
        photoURL: info.picture || null,
      };
    }
  } catch {}

  try {
    const driveRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (driveRes.ok) {
      const d = await driveRes.json();
      if (d?.user) {
        return {
          uid: d.user.permissionId || d.user.emailAddress || `gis-${Date.now()}`,
          displayName: d.user.displayName || null,
          email: d.user.emailAddress || null,
          photoURL: d.user.photoLink || null,
        };
      }
    }
  } catch {}

  return {
    uid: `gis-${Date.now()}`,
    displayName: null,
    email: null,
    photoURL: null,
  };
}

async function signInWithGisTokenClient(
  forceSelectAccount: boolean
): Promise<{ user: SyncUserIdentity; accessToken: string }> {
  const oauth2 = await ensureGsiLoaded();
  const clientId = getStoredClientId();
  if (!clientId || !clientId.endsWith('.apps.googleusercontent.com')) {
    throw new Error('Google Client ID không hợp lệ. Vui lòng kiểm tra lại cấu hình Client ID.');
  }

  const promptMode = needsConsentPrompt
    ? forceSelectAccount
      ? 'select_account consent'
      : 'consent'
    : forceSelectAccount
    ? 'select_account'
    : '';

  const tokenResp = await new Promise<{
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  }>((resolve, reject) => {
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Quá thời gian chờ cửa sổ đăng nhập Google. Vui lòng thử lại.'));
      }
    }, 120000);

    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: GIS_SCOPES,
        prompt: promptMode,
        callback: (resp: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (resp?.error) {
            reject(new Error(resp.error_description || resp.error));
          } else {
            resolve(resp);
          }
        },
        error_callback: (err: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timerFallback(timeout));
          const type = err?.type || '';
          if (type === 'popup_closed') {
            reject(new Error('Bạn đã đóng cửa sổ đăng nhập Google.'));
          } else if (type === 'popup_failed_to_open') {
            reject(
              new Error(
                'Trình duyệt chặn cửa sổ đăng nhập. Vui lòng cho phép Pop-up rồi bấm lại.'
              )
            );
          } else {
            reject(new Error(err?.message || 'Lỗi cửa sổ đăng nhập Google OAuth.'));
          }
        },
      });
      client.requestAccessToken({ prompt: promptMode });
    } catch (e) {
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(e);
      }
    }
  });

  function timerFallback(t: ReturnType<typeof setTimeout>) {
    return t;
  }

  const accessToken = tokenResp.access_token;
  if (!accessToken) {
    throw new Error('Không nhận được mã truy cập (access token) từ Google.');
  }

  // Verify whether Google Drive scope was actually granted
  if (tokenResp.scope && !tokenResp.scope.includes('drive.appdata')) {
    needsConsentPrompt = true;
    throw new Error(
      'Bạn chưa tích chọn quyền Google Drive trong cửa sổ cấp quyền Google. Vui lòng bấm Đăng nhập lại và tích chọn đầy đủ quyền.'
    );
  }

  const expiresInSec = Number(tokenResp.expires_in) || 3300;
  cachedAccessToken = accessToken;
  cachedTokenExpiry = Date.now() + Math.max(300, expiresInSec - 120) * 1000;
  needsConsentPrompt = false;
  fileId = null;

  const user = await fetchUserInfoFromAccessToken(accessToken);
  cachedGisUser = user;

  try {
    localStorage.setItem('soxe_gd', '1');
  } catch {}

  notifyAuthListeners();
  return { user, accessToken };
}

const FIREBASE_FALLBACK_CODES = new Set([
  'auth/unauthorized-domain',
  'auth/operation-not-allowed',
  'auth/internal-error',
  'auth/web-storage-unsupported',
  'auth/network-request-failed',
  'auth/missing-or-invalid-nonce',
]);

/**
 * Interactive Google Sign-In via Firebase Auth (primary) with automatic
 * Google Identity Services (GIS) OAuth2 fallback for GitHub Pages, custom domains,
 * or browsers where Firebase cross-origin popup iframe storage is restricted.
 * Must be triggered by a user gesture (button click) so popups are never blocked.
 */
export async function googleSignInForDrive(
  forceSelectAccount = false
): Promise<{ user: SyncUserIdentity; accessToken: string }> {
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
    // If user configured a custom Google Client ID (e.g., for GitHub Pages), use GIS directly
    if (hasCustomClientId()) {
      return await signInWithGisTokenClient(forceSelectAccount);
    }

    try {
      const provider = createGoogleProvider(forceSelectAccount);
      const result = await signInWithPopup(firebaseAuth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        cachedAccessToken = credential.accessToken;
        cachedTokenExpiry = Date.now() + 55 * 60 * 1000;
        cachedGisUser = null;
        needsConsentPrompt = false;
        fileId = null;

        try {
          localStorage.setItem('soxe_gd', '1');
        } catch {}

        const identity = toIdentity(result.user);
        notifyAuthListeners();
        return { user: identity, accessToken: cachedAccessToken };
      }
      // Firebase Auth succeeded without returning OAuth accessToken -> acquire Drive token via GIS
      return await signInWithGisTokenClient(false);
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
      if (FIREBASE_FALLBACK_CODES.has(code) || !code) {
        try {
          return await signInWithGisTokenClient(forceSelectAccount);
        } catch (gisErr: any) {
          if (code === 'auth/unauthorized-domain') {
            throw new Error(
              `Tên miền (${window.location.origin}) chưa nằm trong danh sách tên miền cho phép hoặc Google Client ID mặc định chưa hỗ trợ tên miền này. Nếu bạn chạy trên GitHub Pages, hãy nhập Google Client ID riêng của bạn ở mục Cấu hình Client ID bên dưới. (${gisErr?.message || code})`
            );
          }
          throw gisErr;
        }
      }
      throw err;
    }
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
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedTokenExpiry = 0;
  cachedGisUser = null;
  needsConsentPrompt = false;
  fileId = null;
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  try {
    localStorage.removeItem('soxe_gd');
  } catch {}
  try {
    if (tokenToRevoke && (window as any).google?.accounts?.oauth2?.revoke) {
      (window as any).google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    }
  } catch {}
  try {
    await signOut(firebaseAuth);
  } catch {}
  notifyAuthListeners();
}

/**
 * Retrieves the authentic name, email, and avatar of the signed-in Google account
 */
export async function fetchGoogleUserProfile(): Promise<{
  name?: string;
  email?: string;
  avatar?: string;
} | null> {
  const active = getActiveUserIdentity();
  if (active && (active.displayName || active.email)) {
    return {
      name: active.displayName || undefined,
      email: active.email || undefined,
      avatar: active.photoURL || undefined,
    };
  }

  if (hasActiveDriveToken() && cachedAccessToken) {
    const info = await fetchUserInfoFromAccessToken(cachedAccessToken);
    if (info.displayName || info.email) {
      return {
        name: info.displayName || undefined,
        email: info.email || undefined,
        avatar: info.photoURL || undefined,
      };
    }
  }
  return null;
}

async function parseGoogleDriveError(r: Response): Promise<{
  reason: string;
  message: string;
}> {
  const raw = await r.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw);
    const errObj = parsed?.error || {};
    const reason =
      errObj?.errors?.[0]?.reason ||
      errObj?.details?.[0]?.reason ||
      errObj?.status ||
      '';
    const message = errObj?.message || raw.slice(0, 140);
    return { reason, message };
  } catch {
    return { reason: '', message: raw.slice(0, 140) };
  }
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
    notifyAuthListeners();
    throw new Error('Phiên Google Drive đã hết hạn. Vui lòng bấm "Đồng bộ Drive" để kết nối lại.');
  }

  if (!r.ok) {
    const { reason, message } = await parseGoogleDriveError(r);
    if (
      r.status === 403 &&
      (reason === 'insufficientPermissions' ||
        reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' ||
        /insufficient authentication scopes/i.test(message))
    ) {
      cachedAccessToken = null;
      cachedTokenExpiry = 0;
      needsConsentPrompt = true;
      notifyAuthListeners();
      throw new Error(
        'Tài khoản chưa được cấp đủ quyền Google Drive. Vui lòng bấm "Đồng bộ Drive" và tích chọn ô cấp quyền Google Drive trong cửa sổ xác nhận.'
      );
    }
    if (r.status === 403 && reason === 'accessNotConfigured') {
      throw new Error(
        'Google Drive API chưa được kích hoạt trên dự án Google Cloud. Vui lòng bật Drive API hoặc kiểm tra Client ID.'
      );
    }
    const err = new Error(
      `Lỗi Google Drive (${r.status})${message ? ': ' + message.slice(0, 120) : ''}`
    ) as Error & { status?: number };
    err.status = r.status;
    throw err;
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

  try {
    const res = await gd(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
    const text = await res.text();
    if (!text || !text.trim()) return null;
    return JSON.parse(text);
  } catch (err: any) {
    if (err?.status === 404) {
      fileId = null;
      return null;
    }
    if (err instanceof SyntaxError) {
      return null;
    }
    throw err;
  }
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
    // Check once before POST to prevent duplicate so-xe.json files across devices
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

  const createMultipart = async () => {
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
  };

  if (!fileId) {
    await createMultipart();
  } else {
    try {
      await gd(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
    } catch (err: any) {
      // If cached fileId was deleted externally on Drive, clear and re-create cleanly
      if (err?.status === 404) {
        fileId = null;
        await createMultipart();
      } else {
        throw err;
      }
    }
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

  const cloudTomb = d?.tomb || {};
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

  (d?.vehicles || []).forEach((v: Vehicle) => take(vehicles, v));
  (d?.entries || []).forEach((e: Entry) => take(entries, e));
  (d?.parts || []).forEach((p: Part) => take(parts, p));

  const nv = vehicles.filter((x) => !dead(x));
  const ne = entries.filter((x) => !dead(x));
  const np = parts.filter((x) => !dead(x));

  if (nv.length !== vehicles.length || ne.length !== entries.length || np.length !== parts.length) {
    ch++;
  }

  const validVehicleIds = new Set(nv.map((v) => v.id));
  const gpsRoutes: GpsTrip[] = [...(state.gpsRoutes || [])];
  const seenRoutes = new Set(gpsRoutes.map((r) => r.id));
  (d?.gpsRoutes || []).forEach((r: GpsTrip) => {
    if (!r || !r.id || !r.vehicleId) return;
    seen.add(r.id);
    if (tomb[r.id] || !validVehicleIds.has(r.vehicleId)) return;
    if (!seenRoutes.has(r.id)) {
      gpsRoutes.push(r);
      seenRoutes.add(r.id);
      ch++;
    }
  });
  const ng = gpsRoutes
    .filter((r) => !tomb[r.id] && validVehicleIds.has(r.vehicleId))
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, 200);
  if (ng.length !== gpsRoutes.length) ch++;

  [...nv, ...ne, ...np, ...ng].forEach((x) => {
    if (!seen.has(x.id)) back++;
  });

  let cur = state.cur;
  if ((!cur || !nv.some((v) => v.id === cur)) && d?.cur && nv.some((v) => v.id === d.cur)) {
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

/**
 * Connects Google account and attempts initial 2-way Drive sync.
 * Decouples auth success from Drive sync errors: if Google sign-in succeeds,
 * the caller ALWAYS receives { user, accessToken } along with optional syncError
 * so a temporary Drive API failure never locks the user out of the app.
 */
export async function connectGoogleDrive(
  onStatus: (status: string) => void,
  onRemoteUpdate: (updater: (prev: AppState) => AppState) => void,
  getState: () => AppState,
  forceSelectAccount = false
): Promise<{ user: SyncUserIdentity; accessToken: string; syncError?: string }> {
  const authRes = await googleSignInForDrive(forceSelectAccount);
  try {
    await syncNow(onStatus, onRemoteUpdate, getState);
    return authRes;
  } catch (err: any) {
    const syncError = err?.message || 'Chưa đồng bộ được Google Drive.';
    onStatus(syncError);
    return { ...authRes, syncError };
  }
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
