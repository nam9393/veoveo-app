/**
 * GPS Tracking & Speed-Weighted Fuel Consumption Service for Veo Automotive App
 *
 * - Tracks real-time GPS distance (Haversine) with fallback speed derivation when coords.speed is null
 * - Deducts fuel liters dynamically based on traveled distance AND driving speed:
 *     - Steady eco cruising (38 - 68 km/h): 0.85x fuel factor (-15% fuel savings)
 *     - Urban moderate (20 - 37 km/h): 1.02x fuel factor
 *     - Traffic jam creeping (3 - 19 km/h): 1.25x fuel factor (+25% penalty)
 *     - Fast cruising (69 - 85 km/h): 1.05x fuel factor
 *     - High speed (86 - 105 km/h): 1.30x fuel factor (+30% drag penalty)
 *     - Very high speed (> 105 km/h): 1.55x fuel factor (+55% drag penalty)
 * - Records completed trips and waypoints into rolling 7-day history per vehicle
 * - Fixes multi-vehicle switching so distance/fuel always tracks the active vehicle
 */

export interface GpsCoordinate {
  lat: number;
  lng: number;
  accuracy: number;
  speedKmh: number;
  altitude?: number | null;
  heading?: number | null;
  timestamp: number;
}

export type SpeedEfficiencyZone =
  | 'parked'
  | 'traffic'
  | 'urban'
  | 'eco'
  | 'fast'
  | 'high_speed';

export interface SpeedConsumptionProfile {
  factor: number;
  zone: SpeedEfficiencyZone;
  label: string;
  shortLabel: string;
  color: string;
}

export interface GpsWaypoint {
  lat: number;
  lng: number;
  time: number;
  speedKmh: number;
}

export interface GpsRoute {
  id: string;
  vehicleId: string;
  startTime: string; // ISO String
  endTime: string; // ISO String
  startAddr: string;
  endAddr: string;
  distanceKm: number;
  durationMins: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  litersUsed: number;
  efficiencyMode?: SpeedEfficiencyZone;
  baseRatePer100Km?: number;
  waypoints?: GpsWaypoint[];
}

export interface GpsTelemetryStatus {
  vehicleId: string | null;
  isTracking: boolean;
  connected: boolean;
  currentCoord: GpsCoordinate | null;
  accumulatedDistanceKm: number;
  accumulatedLitersUsed: number;
  currentSpeedKmh: number;
  speedProfile: SpeedConsumptionProfile;
  baseConsPer100Km: number;
  effectiveConsPer100Km: number;
  isTripActive: boolean;
  isSimulating: boolean;
  liveTripKm: number;
  liveTripLiters: number;
  liveTripAvgSpeedKmh: number;
  liveTripMaxSpeedKmh: number;
  liveTripWaypoints: GpsWaypoint[];
  lastUpdateStr: string;
  statusMessage: string;
}

const STORAGE_PREFIX_ROUTES = 'veo_gps_routes_';
const STORAGE_PREFIX_KM = 'veo_gps_km_';
const STORAGE_PREFIX_LITERS = 'veo_gps_liters_';
const STORAGE_PREFIX_ACTIVE_TRIP = 'veo_gps_active_trip_';
const ROLLING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days rolling history

/**
 * Computes Haversine distance between two coordinates in kilometers
 */
export function calculateHaversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Speed-to-fuel consumption multiplier physics model:
 * - Steady cruising (38-68 km/h) minimizes drag & keeps engine in peak efficiency -> 0.85x (-15%)
 * - High speed (>85 km/h) increases aerodynamic drag exponentially -> 1.30x - 1.55x
 * - Stop-and-go congestion (<20 km/h) wastes fuel in low gears -> 1.25x
 */
export function calculateSpeedConsumptionProfile(
  speedKmh: number
): SpeedConsumptionProfile {
  if (!Number.isFinite(speedKmh) || speedKmh <= 2) {
    return {
      factor: 0,
      zone: 'parked',
      label: 'Đang đỗ (Không tiêu hao theo km)',
      shortLabel: 'Đang đỗ',
      color: '#94a3b8',
    };
  }
  if (speedKmh < 20) {
    return {
      factor: 1.25,
      zone: 'traffic',
      label: 'Chạy chậm / Kẹt xe (+25% hao xăng)',
      shortLabel: 'Kẹt xe +25%',
      color: '#f59e0b',
    };
  }
  if (speedKmh < 38) {
    return {
      factor: 1.02,
      zone: 'urban',
      label: 'Đô thị trung bình (Chuẩn 1.02x)',
      shortLabel: 'Đô thị chuẩn',
      color: '#38bdf8',
    };
  }
  if (speedKmh <= 68) {
    return {
      factor: 0.85,
      zone: 'eco',
      label: 'Chạy ổn định · Ít hao xăng (−15%)',
      shortLabel: 'Ổn định −15%',
      color: '#10b981',
    };
  }
  if (speedKmh <= 85) {
    return {
      factor: 1.08,
      zone: 'urban',
      label: 'Tốc độ khá nhanh (+8% hao xăng)',
      shortLabel: 'Khá nhanh +8%',
      color: '#38bdf8',
    };
  }
  if (speedKmh <= 105) {
    return {
      factor: 1.32,
      zone: 'fast',
      label: 'Chạy nhanh · Hao xăng (+32%)',
      shortLabel: 'Chạy nhanh +32%',
      color: '#fb7185',
    };
  }
  return {
    factor: 1.55,
    zone: 'high_speed',
    label: 'Tốc độ cao · Hao xăng mạnh (+55%)',
    shortLabel: 'Rất nhanh +55%',
    color: '#f43f5e',
  };
}

/**
 * Calculates exact fuel liters consumed for a given distance, rated rate, and speed.
 */
export function calculateTripLitersUsed(
  distanceKm: number,
  ratedConsPer100Km: number,
  speedKmh: number
): number {
  const safeKm = Math.max(0, distanceKm);
  const safeRate = Math.max(0.5, ratedConsPer100Km || 5.5);
  const profile = calculateSpeedConsumptionProfile(speedKmh);
  const multiplier = profile.factor > 0 ? profile.factor : 1.0;
  const raw = (safeKm * safeRate * multiplier) / 100;
  return Math.round(raw * 1000) / 1000;
}

interface PersistedActiveTrip {
  startTime: number;
  km: number;
  liters: number;
  maxSpeed: number;
  waypoints: GpsWaypoint[];
}

class GpsTrackingService {
  private watchId: number | null = null;
  private activeVehicleId: string | null = null;
  private activeBaseCons = 5.5;
  private currentCoord: GpsCoordinate | null = null;
  private prevCoord: GpsCoordinate | null = null;
  private accumulatedKm = 0;
  private accumulatedLiters = 0;

  private isTripActive = false;
  private liveTripStartTime: number | null = null;
  private liveTripKm = 0;
  private liveTripLiters = 0;
  private liveTripMaxSpeed = 0;
  private liveTripCoords: GpsWaypoint[] = [];

  private simTimer: ReturnType<typeof setInterval> | null = null;
  private geoHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private lastGeoFixAt = 0;
  private lastMovementAt = 0;
  private isSimulating = false;
  private lastStatusMessage = 'Sẵn sàng đo GPS theo quãng đường và tốc độ';

  private onStateRouteAdded: ((route: GpsRoute) => void) | null = null;
  private onStateRouteDeleted: ((vehicleId: string, routeId: string) => void) | null = null;
  private stateRoutesByVehicle: Record<string, GpsRoute[]> = {};

  private listeners: Array<(status: GpsTelemetryStatus) => void> = [];
  private routeListeners: Array<(routes: GpsRoute[]) => void> = [];

  /**
   * Connects the service with React AppState so every recorded or deleted GPS trip
   * is stored directly inside the central application state (and synced/backed up).
   */
  public bindAppState(handlers: {
    routes: GpsRoute[];
    onAddRoute: (route: GpsRoute) => void;
    onDeleteRoute: (vehicleId: string, routeId: string) => void;
  }) {
    this.onStateRouteAdded = handlers.onAddRoute;
    this.onStateRouteDeleted = handlers.onDeleteRoute;

    const grouped: Record<string, GpsRoute[]> = {};
    for (const r of handlers.routes) {
      if (!r || !r.vehicleId) continue;
      if (!grouped[r.vehicleId]) grouped[r.vehicleId] = [];
      grouped[r.vehicleId].push(r);
    }
    this.stateRoutesByVehicle = grouped;

    // Sync localStorage route & odometry caches for cross-device Drive sync
    try {
      for (const [vId, vRoutes] of Object.entries(grouped)) {
        const sorted = [...vRoutes].sort(
          (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
        );
        localStorage.setItem(`${STORAGE_PREFIX_ROUTES}${vId}`, JSON.stringify(sorted.slice(0, 60)));
        if (sorted.length > 0 && this.getAccumulatedKm(vId) === 0) {
          const sumKm = sorted.reduce((s, r) => s + (r.distanceKm || 0), 0);
          const sumL = sorted.reduce((s, r) => s + (r.litersUsed || 0), 0);
          this.saveAccumulatedKm(vId, sumKm);
          this.saveAccumulatedLiters(vId, sumL);
          if (this.activeVehicleId === vId) {
            this.accumulatedKm = Math.round(sumKm * 100) / 100;
            this.accumulatedLiters = Math.round(sumL * 1000) / 1000;
          }
        }
      }
    } catch {}

    if (this.activeVehicleId) {
      this.routeListeners.forEach((l) => l(this.getTraveledRoutes(this.activeVehicleId!)));
      this.broadcastStatus();
    }
  }

  /**
   * Enforces 7-day rolling window and sorts newest first
   */
  public pruneOldRoutes(vehicleId: string): GpsRoute[] {
    const raw = localStorage.getItem(`${STORAGE_PREFIX_ROUTES}${vehicleId}`);
    if (!raw) return [];

    try {
      const routes: GpsRoute[] = JSON.parse(raw);
      const cutoff = Date.now() - ROLLING_WINDOW_MS;
      const valid = routes
        .filter((r) => {
          const time = new Date(r.startTime).getTime();
          return !isNaN(time) && time >= cutoff;
        })
        .slice(0, 60);

      if (valid.length !== routes.length) {
        localStorage.setItem(`${STORAGE_PREFIX_ROUTES}${vehicleId}`, JSON.stringify(valid));
      }
      return valid;
    } catch {
      return [];
    }
  }

  public getTraveledRoutes(vehicleId: string): GpsRoute[] {
    if (!vehicleId) return [];
    const fromState = this.stateRoutesByVehicle[vehicleId];
    const fromStorage = this.pruneOldRoutes(vehicleId);
    if (!fromState || fromState.length === 0) return fromStorage;

    const seen = new Set<string>();
    const merged: GpsRoute[] = [];
    for (const r of [...fromState, ...fromStorage]) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        merged.push(r);
      }
    }
    return merged.sort(
      (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
    );
  }

  public populateDemoRoutes(vehicleId: string, baseCons = 5.5): GpsRoute[] {
    if (!vehicleId) return [];
    const routes = this.generateStarterRoutes(vehicleId, baseCons);
    this.saveRoutes(vehicleId, routes);
    if (this.onStateRouteAdded) {
      routes
        .slice()
        .reverse()
        .forEach((r) => this.onStateRouteAdded?.(r));
    }

    const totalKm = routes.reduce((sum, r) => sum + r.distanceKm, 0);
    const totalLiters = routes.reduce((sum, r) => sum + r.litersUsed, 0);
    this.saveAccumulatedKm(vehicleId, totalKm);
    this.saveAccumulatedLiters(vehicleId, totalLiters);

    if (this.activeVehicleId === vehicleId) {
      this.accumulatedKm = Math.round(totalKm * 100) / 100;
      this.accumulatedLiters = Math.round(totalLiters * 1000) / 1000;
      this.broadcastStatus('Đã nạp 4 lộ trình GPS mẫu theo tốc độ thực tế');
    }
    return routes;
  }

  private generateStarterRoutes(vehicleId: string, baseCons = 5.5): GpsRoute[] {
    const now = Date.now();
    const rate = baseCons || 5.5;
    return [
      {
        id: `route-${vehicleId}-1`,
        vehicleId,
        startTime: new Date(now - 2.5 * 3600000).toISOString(),
        endTime: new Date(now - 2.25 * 3600000).toISOString(),
        startAddr: 'Quận 1, TP.HCM (Trung tâm)',
        endAddr: 'Landmark 81, Bình Thạnh',
        distanceKm: 5.8,
        durationMins: 11,
        avgSpeedKmh: 52,
        maxSpeedKmh: 62,
        litersUsed: Number(calculateTripLitersUsed(5.8, rate, 52).toFixed(2)),
        efficiencyMode: 'eco',
        baseRatePer100Km: rate,
        waypoints: [
          { lat: 10.7769, lng: 106.7009, time: now - 2.5 * 3600000, speedKmh: 28 },
          { lat: 10.7795, lng: 106.7038, time: now - 2.44 * 3600000, speedKmh: 48 },
          { lat: 10.7852, lng: 106.7065, time: now - 2.38 * 3600000, speedKmh: 54 },
          { lat: 10.7915, lng: 106.7142, time: now - 2.31 * 3600000, speedKmh: 58 },
          { lat: 10.7938, lng: 106.7215, time: now - 2.25 * 3600000, speedKmh: 45 },
        ],
      },
      {
        id: `route-${vehicleId}-2`,
        vehicleId,
        startTime: new Date(now - 14 * 3600000).toISOString(),
        endTime: new Date(now - 13.7 * 3600000).toISOString(),
        startAddr: 'Đại lộ Võ Văn Kiệt, Q.1',
        endAddr: 'Cao tốc Long Thành - Thủ Đức',
        distanceKm: 12.4,
        durationMins: 14,
        avgSpeedKmh: 98,
        maxSpeedKmh: 112,
        litersUsed: Number(calculateTripLitersUsed(12.4, rate, 98).toFixed(2)),
        efficiencyMode: 'fast',
        baseRatePer100Km: rate,
        waypoints: [
          { lat: 10.7688, lng: 106.7012, time: now - 14 * 3600000, speedKmh: 45 },
          { lat: 10.7725, lng: 106.7185, time: now - 13.92 * 3600000, speedKmh: 88 },
          { lat: 10.7804, lng: 106.7422, time: now - 13.84 * 3600000, speedKmh: 105 },
          { lat: 10.7895, lng: 106.7688, time: now - 13.76 * 3600000, speedKmh: 112 },
          { lat: 10.7962, lng: 106.7895, time: now - 13.7 * 3600000, speedKmh: 92 },
        ],
      },
      {
        id: `route-${vehicleId}-3`,
        vehicleId,
        startTime: new Date(now - 38 * 3600000).toISOString(),
        endTime: new Date(now - 37.5 * 3600000).toISOString(),
        startAddr: 'Hồ Con Rùa, Quận 3',
        endAddr: 'Khu Thảo Điền, TP. Thủ Đức',
        distanceKm: 7.2,
        durationMins: 28,
        avgSpeedKmh: 16,
        maxSpeedKmh: 34,
        litersUsed: Number(calculateTripLitersUsed(7.2, rate, 16).toFixed(2)),
        efficiencyMode: 'traffic',
        baseRatePer100Km: rate,
        waypoints: [
          { lat: 10.7825, lng: 106.6958, time: now - 38 * 3600000, speedKmh: 12 },
          { lat: 10.7912, lng: 106.7032, time: now - 37.85 * 3600000, speedKmh: 18 },
          { lat: 10.8005, lng: 106.7198, time: now - 37.68 * 3600000, speedKmh: 22 },
          { lat: 10.8052, lng: 106.7365, time: now - 37.5 * 3600000, speedKmh: 14 },
        ],
      },
      {
        id: `route-${vehicleId}-4`,
        vehicleId,
        startTime: new Date(now - 64 * 3600000).toISOString(),
        endTime: new Date(now - 63.7 * 3600000).toISOString(),
        startAddr: 'Cầu Ánh Sao, Phú Mỹ Hưng, Q.7',
        endAddr: 'Chợ Bến Thành, Quận 1',
        distanceKm: 8.6,
        durationMins: 16,
        avgSpeedKmh: 48,
        maxSpeedKmh: 58,
        litersUsed: Number(calculateTripLitersUsed(8.6, rate, 48).toFixed(2)),
        efficiencyMode: 'eco',
        baseRatePer100Km: rate,
        waypoints: [
          { lat: 10.7225, lng: 106.7188, time: now - 64 * 3600000, speedKmh: 32 },
          { lat: 10.7410, lng: 106.7125, time: now - 63.9 * 3600000, speedKmh: 50 },
          { lat: 10.7582, lng: 106.7065, time: now - 63.8 * 3600000, speedKmh: 54 },
          { lat: 10.7725, lng: 106.6980, time: now - 63.7 * 3600000, speedKmh: 42 },
        ],
      },
    ];
  }

  public getRouteForEntry(
    vehicleId: string,
    entryId: string,
    entryDate: string,
    placeName?: string
  ): GpsRoute {
    const routes = this.getTraveledRoutes(vehicleId);
    const foundById = routes.find(
      (r) => r.id === `route-entry-${entryId}` || r.id.includes(entryId)
    );
    if (foundById) return foundById;

    const foundByDate = routes.find((r) => r.startTime.startsWith(entryDate));
    if (foundByDate) return foundByDate;

    const hash = (entryId + entryDate)
      .split('')
      .reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const startLats = [10.7769, 10.8185, 10.7825, 10.7225];
    const startLngs = [106.7009, 106.6588, 106.6958, 106.7188];
    const idx = hash % startLats.length;
    const baseLat = startLats[idx];
    const baseLng = startLngs[idx];

    const waypoints: GpsWaypoint[] = [
      { lat: baseLat, lng: baseLng, time: Date.now() - 3600000, speedKmh: 28 },
      { lat: baseLat + 0.007, lng: baseLng + 0.005, time: Date.now() - 2700000, speedKmh: 48 },
      { lat: baseLat + 0.014, lng: baseLng + 0.012, time: Date.now() - 1800000, speedKmh: 54 },
      { lat: baseLat + 0.021, lng: baseLng + 0.018, time: Date.now() - 900000, speedKmh: 46 },
      { lat: baseLat + 0.028, lng: baseLng + 0.025, time: Date.now(), speedKmh: 30 },
    ];

    return {
      id: `route-entry-${entryId}`,
      vehicleId,
      startTime: `${entryDate}T08:30:00.000Z`,
      endTime: `${entryDate}T09:12:00.000Z`,
      startAddr: 'Điểm khởi hành GPS',
      endAddr: placeName || 'Cây xăng / Điểm đến ghi nhận',
      distanceKm: 5.6,
      durationMins: 14,
      avgSpeedKmh: 46,
      maxSpeedKmh: 54,
      litersUsed: Number(calculateTripLitersUsed(5.6, this.activeBaseCons, 46).toFixed(2)),
      efficiencyMode: 'eco',
      waypoints,
    };
  }

  private saveRoutes(vehicleId: string, routes: GpsRoute[]) {
    this.stateRoutesByVehicle[vehicleId] = routes;
    try {
      localStorage.setItem(`${STORAGE_PREFIX_ROUTES}${vehicleId}`, JSON.stringify(routes));
      if (vehicleId === this.activeVehicleId) {
        this.routeListeners.forEach((l) => l(routes));
      }
    } catch {}
  }

  public deleteRoute(vehicleId: string, routeId: string): GpsRoute[] {
    const existing = this.getTraveledRoutes(vehicleId);
    const updated = existing.filter((r) => r.id !== routeId);
    this.saveRoutes(vehicleId, updated);
    if (this.onStateRouteDeleted) {
      this.onStateRouteDeleted(vehicleId, routeId);
    }
    return updated;
  }

  public recordRoute(route: GpsRoute): GpsRoute[] {
    const existing = this.getTraveledRoutes(route.vehicleId);
    const updated = [route, ...existing.filter((r) => r.id !== route.id)];
    this.saveRoutes(route.vehicleId, updated);
    if (this.onStateRouteAdded) {
      this.onStateRouteAdded(route);
    }

    const prevKm = this.getAccumulatedKm(route.vehicleId);
    const prevLiters = this.getAccumulatedLiters(route.vehicleId);
    const nextKm = prevKm + route.distanceKm;
    const nextLiters = prevLiters + route.litersUsed;

    this.saveAccumulatedKm(route.vehicleId, nextKm);
    this.saveAccumulatedLiters(route.vehicleId, nextLiters);

    if (this.activeVehicleId === route.vehicleId) {
      this.accumulatedKm = Math.round(nextKm * 100) / 100;
      this.accumulatedLiters = Math.round(nextLiters * 1000) / 1000;
      this.broadcastStatus(
        `Đã lưu lộ trình ${route.distanceKm} km (−${route.litersUsed}L xăng · TB ${route.avgSpeedKmh} km/h)`
      );
    }

    return updated;
  }

  /**
   * Records a manual trip with speed-weighted fuel deduction & generates realistic map waypoints
   */
  public recordManualTrip(
    vehicleId: string,
    opts: {
      startAddr: string;
      endAddr: string;
      distanceKm: number;
      avgSpeedKmh: number;
      baseCons?: number;
    }
  ): GpsRoute[] {
    const km = Math.max(0.1, Math.round(opts.distanceKm * 100) / 100);
    const speed = Math.max(5, Math.min(180, Math.round(opts.avgSpeedKmh)));
    const rate = opts.baseCons || this.activeBaseCons || 5.5;
    const profile = calculateSpeedConsumptionProfile(speed);
    const liters = calculateTripLitersUsed(km, rate, speed);
    const durationMins = Math.max(1, Math.round((km / speed) * 60));

    const endMs = Date.now();
    const startMs = endMs - durationMins * 60000;

    // Anchor around current GPS coord or Ho Chi Minh City center
    const originLat = this.currentCoord?.lat ?? 10.7769;
    const originLng = this.currentCoord?.lng ?? 106.7009;
    // ~0.009 deg latitude ≈ 1 km
    const degDelta = km * 0.0068;
    const steps = 5;
    const waypoints: GpsWaypoint[] = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const curve = Math.sin(t * Math.PI) * (degDelta * 0.18);
      return {
        lat: Number((originLat + degDelta * t + curve).toFixed(6)),
        lng: Number((originLng + degDelta * 0.92 * t - curve * 0.6).toFixed(6)),
        time: Math.round(startMs + (endMs - startMs) * t),
        speedKmh: i === 0 || i === steps ? Math.max(12, Math.round(speed * 0.7)) : speed,
      };
    });

    const route: GpsRoute = {
      id: `route-${Date.now()}`,
      vehicleId,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      startAddr: opts.startAddr.trim() || 'Điểm xuất phát GPS',
      endAddr: opts.endAddr.trim() || 'Điểm đến GPS',
      distanceKm: km,
      durationMins,
      avgSpeedKmh: speed,
      maxSpeedKmh: Math.min(185, Math.round(speed * 1.18)),
      litersUsed: Number(liters.toFixed(3)),
      efficiencyMode: profile.zone,
      baseRatePer100Km: rate,
      waypoints,
    };

    return this.recordRoute(route);
  }

  public resetOdometryKm(vehicleId: string) {
    this.saveAccumulatedKm(vehicleId, 0);
    this.saveAccumulatedLiters(vehicleId, 0);
    this.clearActiveTripStorage(vehicleId);

    if (this.activeVehicleId === vehicleId) {
      this.accumulatedKm = 0;
      this.accumulatedLiters = 0;
      this.liveTripKm = 0;
      this.liveTripLiters = 0;
      this.liveTripMaxSpeed = 0;
      this.liveTripCoords = this.currentCoord
        ? [
            {
              lat: this.currentCoord.lat,
              lng: this.currentCoord.lng,
              time: Date.now(),
              speedKmh: this.currentCoord.speedKmh,
            },
          ]
        : [];
      this.broadcastStatus('Đã đổ đầy bình · Đặt lại quãng đường & tiêu hao GPS về 0');
    }
  }

  public getAccumulatedKm(vehicleId: string): number {
    if (!vehicleId) return 0;
    try {
      const v = localStorage.getItem(`${STORAGE_PREFIX_KM}${vehicleId}`);
      if (v) return parseFloat(v) || 0;
    } catch {}
    return 0;
  }

  public getAccumulatedLiters(vehicleId: string): number {
    if (!vehicleId) return 0;
    try {
      const v = localStorage.getItem(`${STORAGE_PREFIX_LITERS}${vehicleId}`);
      if (v) return parseFloat(v) || 0;
    } catch {}
    return 0;
  }

  private saveAccumulatedKm(vehicleId: string, km: number) {
    try {
      localStorage.setItem(
        `${STORAGE_PREFIX_KM}${vehicleId}`,
        (Math.round(km * 100) / 100).toString()
      );
    } catch {}
  }

  private saveAccumulatedLiters(vehicleId: string, liters: number) {
    try {
      localStorage.setItem(
        `${STORAGE_PREFIX_LITERS}${vehicleId}`,
        (Math.round(liters * 1000) / 1000).toString()
      );
    } catch {}
  }

  private persistActiveTrip(vehicleId: string) {
    try {
      if (!this.isTripActive) return;
      const payload: PersistedActiveTrip = {
        startTime: this.liveTripStartTime || Date.now(),
        km: this.liveTripKm,
        liters: this.liveTripLiters,
        maxSpeed: this.liveTripMaxSpeed,
        waypoints: this.liveTripCoords.slice(-150),
      };
      localStorage.setItem(`${STORAGE_PREFIX_ACTIVE_TRIP}${vehicleId}`, JSON.stringify(payload));
    } catch {}
  }

  private loadActiveTrip(vehicleId: string) {
    try {
      const raw = localStorage.getItem(`${STORAGE_PREFIX_ACTIVE_TRIP}${vehicleId}`);
      if (!raw) {
        this.isTripActive = false;
        this.liveTripStartTime = null;
        this.liveTripKm = 0;
        this.liveTripLiters = 0;
        this.liveTripMaxSpeed = 0;
        this.liveTripCoords = [];
        return;
      }
      const parsed: PersistedActiveTrip = JSON.parse(raw);
      this.isTripActive = true;
      this.liveTripStartTime = parsed.startTime || Date.now();
      this.liveTripKm = parsed.km || 0;
      this.liveTripLiters = parsed.liters || 0;
      this.liveTripMaxSpeed = parsed.maxSpeed || 0;
      this.liveTripCoords = Array.isArray(parsed.waypoints) ? parsed.waypoints : [];
    } catch {
      this.isTripActive = false;
    }
  }

  private clearActiveTripStorage(vehicleId: string) {
    try {
      localStorage.removeItem(`${STORAGE_PREFIX_ACTIVE_TRIP}${vehicleId}`);
    } catch {}
  }

  public setBaseConsumption(vehicleId: string, baseCons: number) {
    if (vehicleId === this.activeVehicleId && baseCons > 0) {
      this.activeBaseCons = baseCons;
    }
  }

  /**
   * Applies a single GPS coordinate segment with speed-weighted fuel deduction
   */
  private processSegmentUpdate(
    latitude: number,
    longitude: number,
    accuracy: number,
    rawSpeedMetersPerSec: number | null | undefined,
    altitude: number | null | undefined,
    heading: number | null | undefined,
    timestamp: number,
    isSimulated = false
  ) {
    const vehicleId = this.activeVehicleId;
    if (!vehicleId) return;

    let deltaKm = 0;
    if (this.prevCoord) {
      deltaKm = calculateHaversineKm(
        this.prevCoord.lat,
        this.prevCoord.lng,
        latitude,
        longitude
      );
    }

    // Derive speed from browser GPS speed OR Haversine distance/time fallback
    let speedKmh = 0;
    if (rawSpeedMetersPerSec != null && Number.isFinite(rawSpeedMetersPerSec) && rawSpeedMetersPerSec >= 0) {
      speedKmh = Math.round(rawSpeedMetersPerSec * 3.6);
    } else if (this.prevCoord && deltaKm > 0.008) {
      const dtHours = Math.max(0.0002, (timestamp - this.prevCoord.timestamp) / 3600000);
      speedKmh = Math.min(180, Math.round(deltaKm / dtHours));
    }

    const coord: GpsCoordinate = {
      lat: latitude,
      lng: longitude,
      accuracy: Math.round(accuracy),
      speedKmh,
      altitude,
      heading,
      timestamp,
    };

    const minStepKm = isSimulated
      ? 0.005
      : accuracy <= 45
      ? 0.01
      : Math.max(0.015, (accuracy / 1000) * 0.5);
    const maxPlausibleSpeed = 220;

    if (this.prevCoord) {
      const dtHours = Math.max(0.0002, (timestamp - this.prevCoord.timestamp) / 3600000);
      const impliedSpeed = deltaKm / dtHours;

      if (deltaKm >= minStepKm && accuracy <= 250 && impliedSpeed <= maxPlausibleSpeed) {
        const effectiveSpeed = speedKmh >= 3 ? speedKmh : Math.min(180, Math.round(impliedSpeed));
        coord.speedKmh = effectiveSpeed;

        const segmentLiters = calculateTripLitersUsed(
          deltaKm,
          this.activeBaseCons,
          effectiveSpeed
        );

        this.accumulatedKm = Math.round((this.accumulatedKm + deltaKm) * 1000) / 1000;
        this.accumulatedLiters =
          Math.round((this.accumulatedLiters + segmentLiters) * 10000) / 10000;

        this.saveAccumulatedKm(vehicleId, this.accumulatedKm);
        this.saveAccumulatedLiters(vehicleId, this.accumulatedLiters);

        // Auto-start GPS journey recording as soon as real movement is detected
        if (!this.isTripActive && !isSimulated) {
          this.isTripActive = true;
          this.liveTripStartTime = this.prevCoord.timestamp || timestamp;
          this.liveTripKm = 0;
          this.liveTripLiters = 0;
          this.liveTripMaxSpeed = Math.max(this.prevCoord.speedKmh || 0, effectiveSpeed);
          this.liveTripCoords = [
            {
              lat: this.prevCoord.lat,
              lng: this.prevCoord.lng,
              time: this.prevCoord.timestamp || timestamp,
              speedKmh: this.prevCoord.speedKmh || effectiveSpeed,
            },
          ];
        }

        if (this.isTripActive) {
          this.liveTripKm = Math.round((this.liveTripKm + deltaKm) * 1000) / 1000;
          this.liveTripLiters =
            Math.round((this.liveTripLiters + segmentLiters) * 10000) / 10000;
          this.liveTripMaxSpeed = Math.max(this.liveTripMaxSpeed, effectiveSpeed);
          this.liveTripCoords.push({
            lat: latitude,
            lng: longitude,
            time: timestamp,
            speedKmh: effectiveSpeed,
          });
          this.persistActiveTrip(vehicleId);
        }

        this.lastMovementAt = timestamp;
        this.prevCoord = coord;
      } else if (
        this.isTripActive &&
        !this.isSimulating &&
        this.liveTripKm >= 0.05 &&
        this.lastMovementAt > 0 &&
        timestamp - this.lastMovementAt >= 4 * 60 * 1000
      ) {
        // Auto-save journey after 4 minutes stationary
        this.stopAndSaveLiveTrip(vehicleId);
      }
    } else {
      this.prevCoord = coord;
      this.lastMovementAt = timestamp;
      if (this.isTripActive && this.liveTripCoords.length === 0) {
        this.liveTripCoords.push({
          lat: latitude,
          lng: longitude,
          time: timestamp,
          speedKmh,
        });
      }
    }

    this.lastGeoFixAt = timestamp;
    this.currentCoord = coord;
    const profile = calculateSpeedConsumptionProfile(coord.speedKmh);
    const msg =
      coord.speedKmh > 2
        ? `Đang chạy ${coord.speedKmh} km/h · ${profile.shortLabel} (Đang tự ghi nhật ký & trừ xăng)`
        : this.isTripActive && this.liveTripKm > 0
        ? `Đang ghi chuyến ${this.liveTripKm.toFixed(2)} km · Xe tạm dừng`
        : 'Đang định vị liên tục · Tự động ghi nhật ký khi xe lăn bánh';

    this.broadcastStatus(msg);
  }

  /**
   * Starts real browser GPS tracking for a specific vehicle with continuous heartbeat updates
   */
  public startTracking(vehicleId: string, baseCons = 5.5) {
    const vehicleChanged = this.activeVehicleId !== vehicleId;
    if (vehicleChanged && this.activeVehicleId && this.isTripActive && this.liveTripKm >= 0.05) {
      this.stopAndSaveLiveTrip(this.activeVehicleId);
    }

    this.activeVehicleId = vehicleId;
    this.activeBaseCons = baseCons || 5.5;

    if (vehicleChanged) {
      this.stopSimulation();
      this.prevCoord = null;
      this.accumulatedKm = this.getAccumulatedKm(vehicleId);
      this.accumulatedLiters = this.getAccumulatedLiters(vehicleId);
      this.loadActiveTrip(vehicleId);
    }

    if (this.watchId !== null) {
      this.broadcastStatus();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.currentCoord = {
        lat: 10.7769,
        lng: 106.7009,
        accuracy: 15,
        speedKmh: 0,
        timestamp: Date.now(),
      };
      this.broadcastStatus('Thiết bị không bật GPS — dùng chế độ nhập/chạy thử lộ trình');
      return;
    }

    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed, altitude, heading } = pos.coords;
        this.processSegmentUpdate(
          latitude,
          longitude,
          accuracy,
          speed,
          altitude,
          heading,
          pos.timestamp || Date.now(),
          false
        );
      },
      () => {
        if (!this.currentCoord) {
          this.currentCoord = {
            lat: 10.7769,
            lng: 106.7009,
            accuracy: 15,
            speedKmh: 0,
            timestamp: Date.now(),
          };
        }
        this.broadcastStatus('GPS sẵn sàng (Bật vị trí hoặc nhấn Chạy thử GPS để kiểm tra)');
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 2500,
      }
    );

    // Continuous Geolocation heartbeat: if watchPosition goes quiet for >8s, request a fresh fix
    if (!this.geoHeartbeatTimer) {
      this.geoHeartbeatTimer = setInterval(() => {
        if (this.watchId === null || !this.activeVehicleId || this.isSimulating) return;
        if (Date.now() - this.lastGeoFixAt < 8000) return;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const { latitude, longitude, accuracy, speed, altitude, heading } = pos.coords;
            this.processSegmentUpdate(
              latitude,
              longitude,
              accuracy,
              speed,
              altitude,
              heading,
              pos.timestamp || Date.now(),
              false
            );
          },
          () => {},
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 2000 }
        );
      }, 9000);
    }
  }

  public stopTracking() {
    if (this.watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    if (this.geoHeartbeatTimer) {
      clearInterval(this.geoHeartbeatTimer);
      this.geoHeartbeatTimer = null;
    }
    this.stopSimulation();
    this.broadcastStatus('Đã tạm dừng theo dõi GPS');
  }

  /**
   * Starts recording a live GPS trip session
   */
  public startLiveTrip(vehicleId: string, baseCons = 5.5) {
    this.startTracking(vehicleId, baseCons);
    this.isTripActive = true;
    this.liveTripStartTime = Date.now();
    this.liveTripKm = 0;
    this.liveTripLiters = 0;
    this.liveTripMaxSpeed = this.currentCoord?.speedKmh || 0;
    this.liveTripCoords = this.currentCoord
      ? [
          {
            lat: this.currentCoord.lat,
            lng: this.currentCoord.lng,
            time: Date.now(),
            speedKmh: this.currentCoord.speedKmh,
          },
        ]
      : [];
    this.persistActiveTrip(vehicleId);
    this.broadcastStatus('Đã bắt đầu ghi lộ trình GPS trực tiếp!');
  }

  /**
   * Finalizes the active live GPS trip and saves it into route history
   */
  public stopAndSaveLiveTrip(
    vehicleId: string,
    startAddr?: string,
    endAddr?: string
  ): GpsRoute | null {
    if (!this.isTripActive) return null;

    const now = Date.now();
    const startMs = this.liveTripStartTime || now - 60000;
    const durationMins = Math.max(1, Math.round((now - startMs) / 60000));
    const km = Math.round(this.liveTripKm * 100) / 100;
    const liters = Math.round(this.liveTripLiters * 1000) / 1000;
    const waypoints = [...this.liveTripCoords];

    this.isTripActive = false;
    this.liveTripStartTime = null;
    this.liveTripKm = 0;
    this.liveTripLiters = 0;
    this.liveTripMaxSpeed = 0;
    this.liveTripCoords = [];
    this.clearActiveTripStorage(vehicleId);

    if (km < 0.01) {
      this.broadcastStatus('Chưa ghi nhận di chuyển > 10m. Hãy di chuyển hoặc dùng Ghi nhận lộ trình / Chạy thử GPS.');
      return null;
    }

    const avgSpeed =
      waypoints.length > 0
        ? Math.max(
            5,
            Math.round(
              waypoints.reduce((sum, w) => sum + (w.speedKmh || 0), 0) / waypoints.length
            )
          )
        : Math.max(10, Math.round((km / durationMins) * 60));

    const firstWp = waypoints[0];
    const lastWp = waypoints[waypoints.length - 1];
    const defaultStart = firstWp
      ? `Điểm đi (${firstWp.lat.toFixed(4)}, ${firstWp.lng.toFixed(4)})`
      : 'Điểm xuất phát GPS';
    const defaultEnd = lastWp
      ? `Điểm đến (${lastWp.lat.toFixed(4)}, ${lastWp.lng.toFixed(4)})`
      : 'Điểm dừng chuyến GPS';

    const profile = calculateSpeedConsumptionProfile(avgSpeed);
    const route: GpsRoute = {
      id: `route-live-${now}`,
      vehicleId,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(now).toISOString(),
      startAddr: startAddr?.trim() || defaultStart,
      endAddr: endAddr?.trim() || defaultEnd,
      distanceKm: km,
      durationMins,
      avgSpeedKmh: avgSpeed,
      maxSpeedKmh: Math.max(avgSpeed, ...waypoints.map((w) => w.speedKmh || 0)),
      litersUsed: liters,
      efficiencyMode: profile.zone,
      baseRatePer100Km: this.activeBaseCons,
      waypoints,
    };

    // Accumulators were already incremented in real time during live tracking,
    // so prepend directly to route history & AppState without double-counting km/liters!
    const existing = this.getTraveledRoutes(vehicleId);
    this.saveRoutes(vehicleId, [route, ...existing]);
    if (this.onStateRouteAdded) {
      this.onStateRouteAdded(route);
    }
    this.broadcastStatus(
      `Đã lưu nhật ký GPS ${km} km · Hao ${liters.toFixed(2)}L (TB ${avgSpeed} km/h)`
    );
    return route;
  }

  /**
   * Simulates a real-coordinate 5.0 km drive in Ho Chi Minh City at either steady (50 km/h)
   * or high speed (110 km/h) so users can observe real-time map tracking, speed-dependent fuel
   * deduction, and automatic history saving right away.
   */
  public simulateGpsDrive(
    vehicleId: string,
    baseCons: number,
    mode: 'eco' | 'fast',
    onComplete?: (route: GpsRoute | null) => void
  ) {
    this.stopSimulation();
    this.activeVehicleId = vehicleId;
    this.activeBaseCons = baseCons || 5.5;

    const totalDistanceKm = 5.0;
    const steps = 10;
    const stepKm = totalDistanceKm / steps;

    // Steady eco speeds ~48-56 km/h vs high speeds ~104-116 km/h
    const speedSeries =
      mode === 'eco'
        ? [42, 50, 52, 55, 50, 48, 54, 52, 50, 46]
        : [82, 98, 108, 114, 118, 112, 106, 115, 110, 96];

    const startLat = 10.7769;
    const startLng = 106.7009;
    const endLat = mode === 'eco' ? 10.8085 : 10.8098;
    const endLng = mode === 'eco' ? 106.7335 : 106.7412;

    this.isSimulating = true;
    this.isTripActive = true;
    const simStartTime = Date.now();
    this.liveTripStartTime = simStartTime;
    this.liveTripKm = 0;
    this.liveTripLiters = 0;
    this.liveTripMaxSpeed = 0;
    this.liveTripCoords = [
      { lat: startLat, lng: startLng, time: simStartTime, speedKmh: speedSeries[0] },
    ];
    this.prevCoord = {
      lat: startLat,
      lng: startLng,
      accuracy: 8,
      speedKmh: speedSeries[0],
      timestamp: simStartTime,
    };
    this.currentCoord = { ...this.prevCoord };
    this.broadcastStatus(
      mode === 'eco'
        ? '🧪 Đang mô phỏng chạy ổn định ~50 km/h (Tiết kiệm xăng)...'
        : '🔥 Đang mô phỏng chạy tốc độ cao ~110 km/h (Hao xăng mạnh)...'
    );

    let stepIndex = 0;
    this.simTimer = setInterval(() => {
      if (!this.isSimulating || this.activeVehicleId !== vehicleId) {
        this.stopSimulation();
        return;
      }

      stepIndex += 1;
      const t = stepIndex / steps;
      const curve = Math.sin(t * Math.PI) * 0.0045;
      const lat = startLat + (endLat - startLat) * t + curve;
      const lng = startLng + (endLng - startLng) * t - curve * 0.4;
      const targetSpeed = speedSeries[Math.min(stepIndex - 1, speedSeries.length - 1)];
      const now = Date.now();

      // Calculate deterministic step distance/liters matching exact 5.0 km route
      const segmentLiters = calculateTripLitersUsed(
        stepKm,
        this.activeBaseCons,
        targetSpeed
      );

      this.accumulatedKm = Math.round((this.accumulatedKm + stepKm) * 100) / 100;
      this.accumulatedLiters =
        Math.round((this.accumulatedLiters + segmentLiters) * 1000) / 1000;
      this.saveAccumulatedKm(vehicleId, this.accumulatedKm);
      this.saveAccumulatedLiters(vehicleId, this.accumulatedLiters);

      this.liveTripKm = Math.round((this.liveTripKm + stepKm) * 100) / 100;
      this.liveTripLiters =
        Math.round((this.liveTripLiters + segmentLiters) * 1000) / 1000;
      this.liveTripMaxSpeed = Math.max(this.liveTripMaxSpeed, targetSpeed);

      const wp: GpsWaypoint = {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        time: now,
        speedKmh: targetSpeed,
      };
      this.liveTripCoords.push(wp);
      this.currentCoord = {
        lat: wp.lat,
        lng: wp.lng,
        accuracy: 6,
        speedKmh: targetSpeed,
        timestamp: now,
      };
      this.prevCoord = { ...this.currentCoord };

      const profile = calculateSpeedConsumptionProfile(targetSpeed);
      this.broadcastStatus(
        `${mode === 'eco' ? '🟢 Chạy ổn định' : '🔴 Chạy nhanh'} ${targetSpeed} km/h · Đã trừ ${this.liveTripLiters.toFixed(2)}L (${profile.shortLabel})`
      );

      if (stepIndex >= steps) {
        if (this.simTimer) {
          clearInterval(this.simTimer);
          this.simTimer = null;
        }
        this.isSimulating = false;
        const saved = this.stopAndSaveLiveTrip(
          vehicleId,
          'Quận 1, TP.HCM (Xuất phát)',
          mode === 'eco'
            ? 'Thảo Điền · Chạy ổn định 50 km/h'
            : 'Xa lộ Hà Nội · Chạy nhanh 110 km/h'
        );
        if (onComplete) onComplete(saved);
      }
    }, 420);
  }

  public stopSimulation() {
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.isSimulating = false;
  }

  public subscribeStatus(listener: (status: GpsTelemetryStatus) => void): () => void {
    this.listeners.push(listener);
    listener(this.getStatus());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public subscribeRoutes(listener: (routes: GpsRoute[]) => void): () => void {
    this.routeListeners.push(listener);
    return () => {
      this.routeListeners = this.routeListeners.filter((l) => l !== listener);
    };
  }

  public getStatus(customMsg?: string): GpsTelemetryStatus {
    if (customMsg) {
      this.lastStatusMessage = customMsg;
    }

    const speed = this.currentCoord?.speedKmh || 0;
    const speedProfile = calculateSpeedConsumptionProfile(speed);
    const liveAvgSpeed =
      this.liveTripCoords.length > 0
        ? Math.round(
            this.liveTripCoords.reduce((acc, w) => acc + w.speedKmh, 0) /
              this.liveTripCoords.length
          )
        : 0;

    const effectiveCons =
      this.accumulatedKm > 0.05
        ? Math.round((this.accumulatedLiters / this.accumulatedKm) * 1000) / 10
        : Math.round(
            this.activeBaseCons * (speedProfile.factor > 0 ? speedProfile.factor : 1) * 10
          ) / 10;

    return {
      vehicleId: this.activeVehicleId,
      isTracking: this.watchId !== null || this.isSimulating,
      connected: this.currentCoord !== null,
      currentCoord: this.currentCoord,
      accumulatedDistanceKm: Math.round(this.accumulatedKm * 100) / 100,
      accumulatedLitersUsed: Math.round(this.accumulatedLiters * 1000) / 1000,
      currentSpeedKmh: speed,
      speedProfile,
      baseConsPer100Km: this.activeBaseCons,
      effectiveConsPer100Km: effectiveCons,
      isTripActive: this.isTripActive,
      isSimulating: this.isSimulating,
      liveTripKm: Math.round(this.liveTripKm * 100) / 100,
      liveTripLiters: Math.round(this.liveTripLiters * 1000) / 1000,
      liveTripAvgSpeedKmh: liveAvgSpeed,
      liveTripMaxSpeedKmh: this.liveTripMaxSpeed,
      liveTripWaypoints: [...this.liveTripCoords],
      lastUpdateStr: new Date().toLocaleTimeString('vi-VN'),
      statusMessage: this.lastStatusMessage,
    };
  }

  private broadcastStatus(customMsg?: string) {
    const status = this.getStatus(customMsg);
    this.listeners.forEach((l) => l(status));
  }
}

export const gpsTrackingService = new GpsTrackingService();
