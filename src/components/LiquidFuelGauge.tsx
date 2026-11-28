import React, { useState, useRef, useEffect } from 'react';
import { num } from '../utils/calc';
import {
  calculateSpeedConsumptionProfile,
  calculateTripLitersUsed,
  gpsTrackingService,
  GpsRoute,
  GpsTelemetryStatus,
} from '../services/gpsTrackingService';
import { checkAndNotifyFuel } from '../services/notificationService';
import { RouteMiniMap } from './RouteMiniMap';

interface LiquidFuelGaugeProps {
  vehicleId: string;
  vehicleName: string;
  tankCapacity: number;
  ratedCons?: number; // L/100km
  stateRoutes?: GpsRoute[];
  onUpdateVehicleCons?: (newCons: number) => void;
  lastFuelDateFromEntry?: string | null;
  lastFuelPercentFromEntry?: number | null;
}

function playSloshSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.45);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(820, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + 0.45);

    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.46);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.48);
  } catch {}
}

function getZoneBadgeInfo(zone?: string) {
  switch (zone) {
    case 'eco':
      return { text: '🟢 Chạy ổn định · Ít hao xăng (−15%)', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' };
    case 'traffic':
      return { text: '🟡 Kẹt xe / Chậm (+25% hao)', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)' };
    case 'fast':
      return { text: '🔴 Chạy nhanh (+32% hao)', color: '#fb7185', bg: 'rgba(244, 63, 94, 0.15)' };
    case 'high_speed':
      return { text: '🔥 Tốc độ cao (+55% hao)', color: '#f43f5e', bg: 'rgba(244, 63, 94, 0.22)' };
    default:
      return { text: '🔵 Đô thị tiêu chuẩn', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.15)' };
  }
}

export const LiquidFuelGauge: React.FC<LiquidFuelGaugeProps> = ({
  vehicleId,
  vehicleName,
  tankCapacity,
  ratedCons = 5.5,
  stateRoutes,
  onUpdateVehicleCons,
  lastFuelPercentFromEntry,
}) => {
  const effRate = ratedCons || 5.5;

  const readInitialPercent = (vId: string, fallbackPct?: number | null) => {
    try {
      const saved = localStorage.getItem(`soxe_fuel_pct_${vId}`);
      if (saved !== null) return Number(saved);
    } catch {}
    return fallbackPct != null ? fallbackPct : 100;
  };

  const [initialPercent, setInitialPercentState] = useState<number>(() =>
    readInitialPercent(vehicleId, lastFuelPercentFromEntry)
  );

  // Sync initialPercent when user switches vehicle
  useEffect(() => {
    setInitialPercentState(readInitialPercent(vehicleId, lastFuelPercentFromEntry));
  }, [vehicleId, lastFuelPercentFromEntry]);

  const [telemetry, setTelemetry] = useState<GpsTelemetryStatus>(() =>
    gpsTrackingService.getStatus()
  );
  const [traveledRoutes, setTraveledRoutes] = useState<GpsRoute[]>(() =>
    gpsTrackingService.getTraveledRoutes(vehicleId)
  );

  // Interactive UI states
  const [isSloshing, setIsSloshing] = useState(false);
  const [sloshCount, setSloshCount] = useState(0);
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([]);
  const [showLiveMap, setShowLiveMap] = useState(true);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);

  // Manual trip modal state (with speed control)
  const [showAddTripModal, setShowAddTripModal] = useState(false);
  const [newTripStart, setNewTripStart] = useState('');
  const [newTripEnd, setNewTripEnd] = useState('');
  const [newTripKm, setNewTripKm] = useState('10');
  const [newTripSpeed, setNewTripSpeed] = useState(50);

  // Customizable fuel consumption rate (L/100km) per vehicle
  const [isEditingCons, setIsEditingCons] = useState(false);
  const [consInput, setConsInput] = useState<string>(String(effRate));

  useEffect(() => {
    setConsInput(String(effRate));
    setIsEditingCons(false);
  }, [vehicleId, effRate]);

  const handleSaveCustomCons = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const parsed = parseFloat(consInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0.5 || parsed > 50) return;
    const rounded = Math.round(parsed * 100) / 100;
    gpsTrackingService.setBaseConsumption(vehicleId, rounded);
    onUpdateVehicleCons?.(rounded);
    setConsInput(String(rounded));
    setIsEditingCons(false);
  };

  const tankRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gpsTrackingService.startTracking(vehicleId, effRate);

    const unsubStatus = gpsTrackingService.subscribeStatus((st) => {
      setTelemetry(st);
    });

    const unsubRoutes = gpsTrackingService.subscribeRoutes((routes) => {
      setTraveledRoutes(routes);
    });

    setTraveledRoutes(gpsTrackingService.getTraveledRoutes(vehicleId));

    return () => {
      unsubStatus();
      unsubRoutes();
    };
  }, [vehicleId, effRate]);

  useEffect(() => {
    if (stateRoutes) {
      setTraveledRoutes(gpsTrackingService.getTraveledRoutes(vehicleId));
    }
  }, [vehicleId, stateRoutes]);

  const setInitialPercent = (val: number) => {
    setInitialPercentState(val);
    try {
      localStorage.setItem(`soxe_fuel_pct_${vehicleId}`, String(val));
    } catch {}
  };

  // Accurate speed-weighted fuel deduction from tank:
  const isTelemetryForThisVehicle = telemetry.vehicleId === vehicleId;
  const gpsDrivenKm = isTelemetryForThisVehicle
    ? telemetry.accumulatedDistanceKm
    : gpsTrackingService.getAccumulatedKm(vehicleId);
  const burnedLiters = isTelemetryForThisVehicle
    ? telemetry.accumulatedLitersUsed
    : gpsTrackingService.getAccumulatedLiters(vehicleId);

  const initialLiters = tankCapacity ? (initialPercent / 100) * tankCapacity : 0;
  const currentLiters = Math.max(0, initialLiters - burnedLiters);
  const currentPercentage = tankCapacity
    ? Math.max(0, Math.min(100, (currentLiters / tankCapacity) * 100))
    : 0;
  const burnedPercent = tankCapacity ? (burnedLiters / tankCapacity) * 100 : 0;

  useEffect(() => {
    checkAndNotifyFuel(currentPercentage, vehicleName);
  }, [currentPercentage, vehicleName]);

  const triggerSlosh = (e?: React.MouseEvent | React.TouchEvent) => {
    setIsSloshing(true);
    setSloshCount((c) => c + 1);
    playSloshSound();

    if (e && tankRef.current) {
      const rect = tankRef.current.getBoundingClientRect();
      const clientX =
        'clientX' in e
          ? e.clientX
          : (e as any).touches?.[0]?.clientX || rect.left + rect.width / 2;
      const clientY =
        'clientY' in e
          ? e.clientY
          : (e as any).touches?.[0]?.clientY || rect.top + rect.height / 2;
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      const newRipple = { id: Date.now(), x, y };
      setRipples((prev) => [...prev.slice(-3), newRipple]);
      setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== newRipple.id));
      }, 900);
    }

    setTimeout(() => {
      setIsSloshing(false);
    }, 1200);
  };

  const handleRefuelFull = () => {
    setInitialPercent(100);
    gpsTrackingService.resetOdometryKm(vehicleId);
    triggerSlosh();
  };

  const handleToggleLiveTrip = () => {
    if (telemetry.isTripActive) {
      const saved = gpsTrackingService.stopAndSaveLiveTrip(vehicleId);
      setTraveledRoutes(gpsTrackingService.getTraveledRoutes(vehicleId));
      if (saved) {
        setExpandedRouteId(saved.id);
      }
      triggerSlosh();
    } else {
      gpsTrackingService.startLiveTrip(vehicleId, effRate);
      setShowLiveMap(true);
    }
  };

  const handleSimulateDrive = (mode: 'eco' | 'fast') => {
    setShowLiveMap(true);
    gpsTrackingService.simulateGpsDrive(vehicleId, effRate, mode, (saved) => {
      setTraveledRoutes(gpsTrackingService.getTraveledRoutes(vehicleId));
      if (saved) {
        setExpandedRouteId(saved.id);
      }
      triggerSlosh();
    });
  };

  const handleAddTrip = (e: React.FormEvent) => {
    e.preventDefault();
    const km = parseFloat(newTripKm) || 5;
    const updated = gpsTrackingService.recordManualTrip(vehicleId, {
      startAddr: newTripStart,
      endAddr: newTripEnd,
      distanceKm: km,
      avgSpeedKmh: newTripSpeed,
      baseCons: effRate,
    });
    setTraveledRoutes(updated);
    if (updated[0]) {
      setExpandedRouteId(updated[0].id);
    }
    setShowAddTripModal(false);
    setNewTripStart('');
    setNewTripEnd('');
    triggerSlosh();
  };

  const handleDeleteRoute = (routeId: string) => {
    const updated = gpsTrackingService.deleteRoute(vehicleId, routeId);
    setTraveledRoutes(updated);
    if (expandedRouteId === routeId) setExpandedRouteId(null);
  };

  // Three-Stage Smart Fuel Color
  const isCritical = currentPercentage <= 15;
  const isWarning = currentPercentage > 15 && currentPercentage <= 30;

  let fluidPrimary = '#00f0ff';
  let fluidSecondary = '#0284c7';
  let fluidGradientTop = '#00f0ff';
  let fluidGradientBottom = '#0284c7';
  let fluidThemeName = 'Xanh ngọc Neon (An toàn)';

  if (isCritical) {
    fluidPrimary = '#f43f5e';
    fluidSecondary = '#be123c';
    fluidGradientTop = '#fb7185';
    fluidGradientBottom = '#9f1239';
    fluidThemeName = 'Đỏ Ruby (Khẩn cấp)';
  } else if (isWarning) {
    fluidPrimary = '#f59e0b';
    fluidSecondary = '#d97706';
    fluidGradientTop = '#fbbf24';
    fluidGradientBottom = '#b45309';
    fluidThemeName = 'Vàng hổ phách (Sắp hết xăng)';
  }

  const verticalMarkers = [
    { label: 'F (Đầy)', pct: 100 },
    { label: '3/4', pct: 75 },
    { label: '1/2', pct: 50 },
    { label: '1/4', pct: 25 },
    { label: 'E (Trống)', pct: 0 },
  ];

  // Live route object for live map display
  const liveMapRoute: GpsRoute = {
    id: `live-map-${vehicleId}`,
    vehicleId,
    startTime: new Date().toISOString(),
    endTime: new Date().toISOString(),
    startAddr: 'Vị trí bắt đầu GPS',
    endAddr: telemetry.currentCoord
      ? `${telemetry.currentCoord.lat.toFixed(4)}, ${telemetry.currentCoord.lng.toFixed(4)}`
      : 'Đang định vị...',
    distanceKm: telemetry.liveTripKm || gpsDrivenKm,
    durationMins: 1,
    avgSpeedKmh: telemetry.liveTripAvgSpeedKmh || telemetry.currentSpeedKmh || 0,
    maxSpeedKmh: telemetry.liveTripMaxSpeedKmh || telemetry.currentSpeedKmh || 0,
    litersUsed: Number((telemetry.liveTripLiters || burnedLiters).toFixed(2)),
    waypoints:
      telemetry.liveTripWaypoints.length > 0
        ? telemetry.liveTripWaypoints
        : telemetry.currentCoord
        ? [
            {
              lat: telemetry.currentCoord.lat,
              lng: telemetry.currentCoord.lng,
              time: telemetry.currentCoord.timestamp,
              speedKmh: telemetry.currentCoord.speedKmh,
            },
          ]
        : [
            {
              lat: 10.7769,
              lng: 106.7009,
              time: Date.now(),
              speedKmh: 0,
            },
          ],
  };

  const previewManualLiters = calculateTripLitersUsed(
    parseFloat(newTripKm) || 0,
    effRate,
    newTripSpeed
  );
  const previewManualProfile = calculateSpeedConsumptionProfile(newTripSpeed);

  return (
    <div style={{ marginTop: '10px' }}>
      <style>{`
        @keyframes oceanWaveRollLeftRight1 {
          0% { transform: translate3d(-35%, 0, 0); }
          50% { transform: translate3d(-10%, 0, 0); }
          100% { transform: translate3d(-35%, 0, 0); }
        }
        @keyframes oceanWaveRollLeftRight2 {
          0% { transform: translate3d(-10%, 0, 0); }
          50% { transform: translate3d(-38%, 0, 0); }
          100% { transform: translate3d(-10%, 0, 0); }
        }
        @keyframes oceanWaveRollLeftRight3 {
          0% { transform: translate3d(-25%, 0, 0); }
          50% { transform: translate3d(-5%, 0, 0); }
          100% { transform: translate3d(-25%, 0, 0); }
        }
        @keyframes fullTankBodyBubbleRising {
          0% { transform: translateY(0) translateX(0) scale(0.6); opacity: 0; }
          10% { opacity: 0.9; }
          85% { opacity: 0.85; transform: translateY(-240px) translateX(var(--drift, 4px)) scale(1.05); }
          100% { transform: translateY(-278px) translateX(var(--drift, 4px)) scale(1.2); opacity: 0; }
        }
        @keyframes rubyEmergencyPulse {
          0% { box-shadow: 0 0 16px rgba(244, 63, 94, 0.4), inset 0 0 12px rgba(244, 63, 94, 0.3); border-color: #f43f5e; }
          100% { box-shadow: 0 0 42px rgba(244, 63, 94, 0.95), inset 0 0 24px rgba(244, 63, 94, 0.7); border-color: #ff2a55; }
        }
        @keyframes rippleTouchEffect {
          0% { transform: scale(0.2); opacity: 1; }
          100% { transform: scale(2.6); opacity: 0; }
        }
        .veo-route-history-scroll::-webkit-scrollbar { width: 5px; }
        .veo-route-history-scroll::-webkit-scrollbar-track { background: rgba(2, 6, 23, 0.4); border-radius: 4px; }
        .veo-route-history-scroll::-webkit-scrollbar-thumb { background: rgba(56, 189, 248, 0.3); border-radius: 4px; }
      `}</style>

      <div
        className="liquid-wave-container"
        style={{
          border: `1.5px solid ${fluidPrimary}88`,
          boxShadow: isCritical
            ? '0 0 35px rgba(244, 63, 94, 0.4), inset 0 2px 14px rgba(0, 0, 0, 0.8)'
            : isWarning
            ? '0 0 30px rgba(245, 158, 11, 0.35), inset 0 2px 14px rgba(0, 0, 0, 0.8)'
            : `0 8px 30px ${fluidPrimary}22, inset 0 2px 14px rgba(0, 0, 0, 0.8)`,
          padding: '16px',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '22px' }}>🛢️</span>
            <div>
              <h3 style={{ margin: 0, fontSize: '15.5px', color: '#f8fafc', fontWeight: 800 }}>
                Bình Xăng GPS & Tiêu Hao Theo Tốc Độ
              </h3>
              <small style={{ color: 'var(--mut)', fontSize: '11px' }}>
                Đo quãng đường thực tế · Chạy nhanh hao hơn · Chạy ổn định tiết kiệm hơn
              </small>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: '6px',
                background: telemetry.isSimulating
                  ? 'rgba(245, 158, 11, 0.2)'
                  : telemetry.isTracking
                  ? 'rgba(16, 185, 129, 0.15)'
                  : 'rgba(148, 163, 184, 0.15)',
                color: telemetry.isSimulating
                  ? '#fbbf24'
                  : telemetry.isTracking
                  ? '#34d399'
                  : '#cbd5e1',
                border: `1px solid ${
                  telemetry.isSimulating ? '#f59e0b' : telemetry.isTracking ? '#10b981' : '#64748b'
                }`,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: telemetry.isSimulating
                    ? '#f59e0b'
                    : telemetry.isTracking
                    ? '#10b981'
                    : '#94a3b8',
                }}
              />
              {telemetry.isSimulating
                ? 'Đang chạy thử GPS'
                : telemetry.isTracking
                ? 'GPS Live'
                : 'GPS Sẵn sàng'}
            </span>
          </div>
        </div>

        {/* CUSTOMIZABLE PER-VEHICLE FUEL CONSUMPTION RATE BAR */}
        <div
          style={{
            marginBottom: '12px',
            padding: '8px 12px',
            borderRadius: '10px',
            background: 'rgba(6, 14, 30, 0.72)',
            border: '1px solid rgba(56, 189, 248, 0.22)',
          }}
        >
          {!isEditingCons ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                ⚙️ Định mức tiêu hao riêng của <b style={{ color: '#f8fafc' }}>{vehicleName}</b>:{' '}
                <b style={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: '13px' }}>
                  {effRate} L/100km
                </b>{' '}
                <span style={{ fontSize: '11px', color: 'var(--mut)' }}>
                  (Tự động nhân hệ số theo tốc độ GPS)
                </span>
              </div>
              {onUpdateVehicleCons && (
                <button
                  type="button"
                  onClick={() => {
                    setConsInput(String(effRate));
                    setIsEditingCons(true);
                  }}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11px',
                    borderRadius: '6px',
                    background: 'rgba(56, 189, 248, 0.16)',
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    color: '#38bdf8',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ✏️ Tùy chỉnh L/100km
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleSaveCustomCons}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                }}
              >
                <label
                  htmlFor={`custom-cons-${vehicleId}`}
                  style={{ fontSize: '12px', color: '#e2e8f0', fontWeight: 600 }}
                >
                  Định mức chuẩn (L/100km):
                </label>
                <input
                  id={`custom-cons-${vehicleId}`}
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="50"
                  required
                  value={consInput}
                  onChange={(e) => setConsInput(e.target.value)}
                  style={{
                    width: '90px',
                    padding: '4px 8px',
                    fontSize: '12.5px',
                    fontFamily: 'monospace',
                    fontWeight: 700,
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: '4px 12px',
                    fontSize: '11.5px',
                    borderRadius: '6px',
                    background: 'rgba(16, 185, 129, 0.22)',
                    border: '1px solid #10b981',
                    color: '#34d399',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ✓ Lưu định mức
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConsInput(String(effRate));
                    setIsEditingCons(false);
                  }}
                  style={{
                    padding: '4px 10px',
                    fontSize: '11.5px',
                    borderRadius: '6px',
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: 'var(--mut)',
                    cursor: 'pointer',
                  }}
                >
                  Hủy
                </button>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '10.5px', color: 'var(--mut)' }}>Mức phổ biến:</span>
                {[
                  { val: 2.2, label: '2.2L (Xe máy)' },
                  { val: 5.5, label: '5.5L (Sedan/Hatchback)' },
                  { val: 7.5, label: '7.5L (SUV/MPV)' },
                  { val: 10.5, label: '10.5L (Bán tải/Tải nhẹ)' },
                ].map((preset) => (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => setConsInput(String(preset.val))}
                    style={{
                      padding: '2px 8px',
                      fontSize: '10.5px',
                      borderRadius: '5px',
                      background:
                        Number(consInput) === preset.val
                          ? 'rgba(56, 189, 248, 0.25)'
                          : 'rgba(255, 255, 255, 0.06)',
                      border: `1px solid ${
                        Number(consInput) === preset.val ? '#38bdf8' : 'rgba(255, 255, 255, 0.12)'
                      }`,
                      color: Number(consInput) === preset.val ? '#38bdf8' : '#cbd5e1',
                      cursor: 'pointer',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </form>
          )}
        </div>

        {/* LIVE SPEED & FUEL TELEMETRY KPI STRIP */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <div
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'rgba(6, 14, 30, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <small style={{ color: 'var(--mut)', fontSize: '10px', display: 'block' }}>
              🚀 Tốc độ GPS hiện tại
            </small>
            <b style={{ fontSize: '15px', color: telemetry.speedProfile.color, fontFamily: 'monospace' }}>
              {telemetry.currentSpeedKmh} km/h
            </b>
            <div style={{ fontSize: '10px', color: telemetry.speedProfile.color, marginTop: '2px' }}>
              {telemetry.speedProfile.shortLabel}
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'rgba(6, 14, 30, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <small style={{ color: 'var(--mut)', fontSize: '10px', display: 'block' }}>
              🛣️ Quãng đường GPS
            </small>
            <b style={{ fontSize: '15px', color: '#38bdf8', fontFamily: 'monospace' }}>
              {gpsDrivenKm.toFixed(2)} km
            </b>
            <div style={{ fontSize: '10px', color: 'var(--mut)', marginTop: '2px' }}>
              Định mức chuẩn: {effRate}L/100km
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'rgba(6, 14, 30, 0.78)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <small style={{ color: 'var(--mut)', fontSize: '10px', display: 'block' }}>
              🔥 Xăng đã tiêu hao
            </small>
            <b style={{ fontSize: '15px', color: '#f43f5e', fontFamily: 'monospace' }}>
              −{burnedLiters.toFixed(2)} L
            </b>
            <div style={{ fontSize: '10px', color: '#fda4af', marginTop: '2px' }}>
              Thực tế: {telemetry.effectiveConsPer100Km}L/100km
            </div>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'rgba(6, 14, 30, 0.78)',
              border: `1px solid ${fluidPrimary}66`,
            }}
          >
            <small style={{ color: 'var(--mut)', fontSize: '10px', display: 'block' }}>
              ⛽ Xăng còn lại
            </small>
            <b style={{ fontSize: '15px', color: fluidPrimary, fontFamily: 'monospace' }}>
              {currentLiters.toFixed(2)} / {tankCapacity}L
            </b>
            <div style={{ fontSize: '10px', color: fluidPrimary, marginTop: '2px' }}>
              Còn {Math.round(currentPercentage)}% bình
            </div>
          </div>
        </div>

        {/* MAIN CAN & SCALE ROW */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '24px',
            margin: '10px 0 16px',
            flexWrap: 'wrap',
          }}
        >
          {/* GLASS FUEL TANK */}
          <div
            ref={tankRef}
            onClick={(e) => triggerSlosh(e)}
            onTouchStart={(e) => triggerSlosh(e)}
            style={{
              position: 'relative',
              width: '180px',
              height: '270px',
              borderRadius: '26px',
              background:
                'linear-gradient(135deg, rgba(255, 255, 255, 0.08) 0%, rgba(15, 23, 42, 0.45) 50%, rgba(2, 6, 23, 0.85) 100%)',
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
              border: `2px solid ${fluidPrimary}`,
              boxShadow: isCritical
                ? '0 0 32px rgba(244, 63, 94, 0.7), inset 0 0 20px rgba(244, 63, 94, 0.4)'
                : `0 0 25px ${fluidPrimary}44, inset 0 0 18px rgba(0, 0, 0, 0.85)`,
              cursor: 'pointer',
              userSelect: 'none',
              transformOrigin: 'bottom center',
              flexShrink: 0,
              overflow: 'hidden',
              animation: isCritical ? 'rubyEmergencyPulse 0.9s infinite alternate ease-in-out' : undefined,
            }}
            title="Chạm hoặc nhấp vào bình xăng để tạo sóng sánh!"
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: '8px',
                background: 'linear-gradient(180deg, rgba(255, 255, 255, 0.25) 0%, rgba(255, 255, 255, 0) 100%)',
                zIndex: 25,
              }}
            />

            {ripples.map((rip) => (
              <span
                key={rip.id}
                style={{
                  position: 'absolute',
                  left: rip.x - 45,
                  top: rip.y - 45,
                  width: '90px',
                  height: '90px',
                  borderRadius: '50%',
                  border: `2px solid ${fluidPrimary}`,
                  pointerEvents: 'none',
                  zIndex: 35,
                  animation: 'rippleTouchEffect 0.8s ease-out forwards',
                }}
              />
            ))}

            {/* Rising Micro-bubbles */}
            <div style={{ position: 'absolute', inset: 0, zIndex: 18, pointerEvents: 'none', overflow: 'hidden' }}>
              {[
                { left: 8, size: 4, dur: 2.8, delay: 0, drift: '4px' },
                { left: 18, size: 6, dur: 3.4, delay: 0.4, drift: '-5px' },
                { left: 28, size: 5, dur: 2.7, delay: 1.1, drift: '6px' },
                { left: 39, size: 6, dur: 3.2, delay: 0.7, drift: '-5px' },
                { left: 49, size: 7, dur: 3.9, delay: 1.8, drift: '7px' },
                { left: 61, size: 5, dur: 2.9, delay: 0.3, drift: '-4px' },
                { left: 72, size: 7, dur: 3.6, delay: 1.0, drift: '6px' },
                { left: 83, size: 6, dur: 3.3, delay: 0.6, drift: '5px' },
                { left: 92, size: 5, dur: 3.0, delay: 1.9, drift: '4px' },
              ].map((b, idx) => (
                <span
                  key={idx + (isSloshing ? '_slosh_' + sloshCount : '')}
                  style={
                    {
                      position: 'absolute',
                      left: `${b.left}%`,
                      bottom: '-8px',
                      width: `${b.size}px`,
                      height: `${b.size}px`,
                      borderRadius: '50%',
                      background:
                        'radial-gradient(circle at 35% 35%, #ffffff 0%, rgba(255, 255, 255, 0.45) 75%)',
                      boxShadow: `0 0 6px rgba(255, 255, 255, 0.95), 0 0 10px ${fluidPrimary}55`,
                      animation: `fullTankBodyBubbleRising ${b.dur}s ease-in-out infinite`,
                      animationDelay: `${b.delay}s`,
                      '--drift': b.drift,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>

            {/* Fluid Mass */}
            {(() => {
              const maxFluidHeight = 90;
              const fluidHeightPct = Math.max(
                4,
                Math.min(maxFluidHeight, (currentPercentage / 100) * maxFluidHeight)
              );

              return (
                <div
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    height: `${fluidHeightPct}%`,
                    transition: isSloshing
                      ? 'height 0.2s cubic-bezier(0.2, 0.8, 0.2, 1)'
                      : 'height 0.75s cubic-bezier(0.4, 0, 0.2, 1)',
                    zIndex: 10,
                    overflow: 'visible',
                  }}
                >
                  <svg
                    viewBox="0 0 1600 120"
                    preserveAspectRatio="none"
                    style={{
                      position: 'absolute',
                      top: isSloshing ? '-26px' : '-16px',
                      left: 0,
                      width: '250%',
                      height: isSloshing ? '40px' : '28px',
                      fill: fluidSecondary,
                      opacity: 0.65,
                      animation: `oceanWaveRollLeftRight1 ${isSloshing ? '0.9s' : '3.8s'} ease-in-out infinite`,
                      zIndex: 2,
                    }}
                  >
                    <path d="M0,30 C200,70 400,-10 600,35 C800,80 1000,-10 1200,35 C1400,80 1600,-10 1600,35 L1600,120 L0,120 Z" />
                  </svg>

                  <svg
                    viewBox="0 0 1600 120"
                    preserveAspectRatio="none"
                    style={{
                      position: 'absolute',
                      top: isSloshing ? '-24px' : '-14px',
                      left: 0,
                      width: '250%',
                      height: isSloshing ? '36px' : '26px',
                      fill: fluidPrimary,
                      opacity: 0.85,
                      animation: `oceanWaveRollLeftRight2 ${isSloshing ? '0.7s' : '2.9s'} ease-in-out infinite`,
                      zIndex: 3,
                    }}
                  >
                    <path d="M0,20 C200,-15 400,60 600,20 C800,-20 1000,55 1200,20 C1400,-15 1600,55 1600,20 L1600,120 L0,120 Z" />
                  </svg>

                  <svg
                    viewBox="0 0 1600 120"
                    preserveAspectRatio="none"
                    style={{
                      position: 'absolute',
                      top: isSloshing ? '-20px' : '-12px',
                      left: 0,
                      width: '250%',
                      height: isSloshing ? '34px' : '24px',
                      fill: fluidPrimary,
                      opacity: 0.98,
                      animation: `oceanWaveRollLeftRight3 ${isSloshing ? '0.6s' : '2.3s'} ease-in-out infinite`,
                      zIndex: 4,
                      filter: `drop-shadow(0 -3px 8px ${fluidPrimary})`,
                    }}
                  >
                    <path d="M0,15 C200,-25 400,50 600,18 C800,-25 1000,45 1200,15 C1400,-20 1600,45 1600,15 L1600,120 L0,120 Z" />
                  </svg>

                  <div
                    style={{
                      position: 'absolute',
                      top: '-2px',
                      left: 0,
                      right: 0,
                      height: '3.5px',
                      background: '#ffffff',
                      boxShadow: `0 0 12px #fff, 0 0 18px ${fluidPrimary}`,
                      zIndex: 5,
                      opacity: 0.95,
                    }}
                  />

                  <div
                    style={{
                      position: 'absolute',
                      top: '12px',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      background: `linear-gradient(180deg, ${fluidGradientTop}dd 0%, ${fluidGradientBottom}fa 100%)`,
                      boxShadow: `inset 0 0 20px ${fluidPrimary}aa`,
                    }}
                  />
                </div>
              );
            })()}

            <div
              style={{
                position: 'absolute',
                top: 0,
                left: '8px',
                width: '16px',
                bottom: 0,
                background: 'linear-gradient(90deg, rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0) 100%)',
                zIndex: 25,
                pointerEvents: 'none',
              }}
            />

            <div
              style={{
                position: 'absolute',
                bottom: '8px',
                left: 0,
                right: 0,
                textAlign: 'center',
                fontSize: '10px',
                color: '#fff',
                opacity: 0.9,
                fontWeight: 800,
                letterSpacing: '0.06em',
                fontFamily: 'monospace',
                textTransform: 'uppercase',
                zIndex: 26,
              }}
            >
              {currentLiters.toFixed(1)}L / {tankCapacity}L
            </div>
          </div>

          {/* Vertical Graduation Scale */}
          <div
            style={{
              flex: 1,
              minWidth: '150px',
              height: '250px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: '6px 0',
              userSelect: 'none',
            }}
          >
            {verticalMarkers.map((marker) => {
              const isPassed = currentPercentage >= marker.pct;
              const isNearest = Math.abs(currentPercentage - marker.pct) < 13;

              return (
                <div
                  key={marker.label}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    opacity: isPassed ? 1 : 0.45,
                    transition: 'all 0.3s ease',
                  }}
                >
                  <div
                    style={{
                      width: marker.pct === 100 || marker.pct === 0 ? '24px' : '14px',
                      height: '2.5px',
                      background: isPassed ? fluidPrimary : 'rgba(255, 255, 255, 0.25)',
                      boxShadow: isPassed ? `0 0 8px ${fluidPrimary}` : undefined,
                    }}
                  />
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                    <b
                      style={{
                        fontSize: marker.pct === 100 || marker.pct === 0 ? '14px' : '13px',
                        color: isPassed ? '#f8fafc' : 'var(--mut)',
                        fontFamily: 'monospace',
                        fontWeight: isPassed ? 800 : 500,
                      }}
                    >
                      {marker.label}
                    </b>
                    <span
                      style={{
                        fontSize: '11px',
                        color: isPassed ? fluidPrimary : 'rgba(148, 163, 184, 0.7)',
                        fontWeight: isNearest ? 700 : 400,
                      }}
                    >
                      ({marker.pct}%) {isNearest ? '📍 Mức hiện tại' : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* WARNING ALERTS */}
        {isCritical && (
          <div
            style={{
              marginBottom: '12px',
              padding: '12px 14px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, rgba(225, 29, 72, 0.28) 0%, rgba(159, 18, 57, 0.45) 100%)',
              border: '2px solid #f43f5e',
              animation: 'rubyEmergencyPulse 0.8s infinite alternate ease-in-out',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span style={{ fontSize: '26px' }}>🚨</span>
            <div>
              <div style={{ color: '#fff', fontWeight: 800, fontSize: '13px' }}>
                CẢNH BÁO KHẨN CẤP DƯỚI 15% (Còn {Math.round(currentPercentage)}% · ~{num(currentLiters)}L)!
              </div>
              <div style={{ color: '#fecdd3', fontSize: '11.5px', marginTop: '2px' }}>
                Hãy ghé trạm xăng gần nhất ngay lập tức để tránh hụt xăng giữa đường.
              </div>
            </div>
          </div>
        )}

        {isWarning && (
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.2) 0%, rgba(180, 83, 9, 0.35) 100%)',
              border: '1.5px solid #f59e0b',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
            }}
          >
            <span style={{ fontSize: '24px' }}>⚠️</span>
            <div>
              <div style={{ color: '#fbbf24', fontWeight: 800, fontSize: '12.5px' }}>
                Mức xăng thấp ({Math.round(currentPercentage)}% · Còn ~{num(currentLiters)}L)
              </div>
              <div style={{ color: '#fef3c7', fontSize: '11px' }}>
                Nên giữ tốc độ ổn định 40–65 km/h để tiết kiệm xăng tới trạm tiếp theo.
              </div>
            </div>
          </div>
        )}

        {/* ACTION CONTROLS BAR */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'rgba(5, 12, 28, 0.8)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: fluidPrimary,
                boxShadow: `0 0 10px ${fluidPrimary}`,
              }}
            />
            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>
              Bình: <b style={{ color: fluidPrimary }}>{fluidThemeName}</b>
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleToggleLiveTrip}
              style={{
                padding: '5px 11px',
                fontSize: '11.5px',
                borderRadius: '8px',
                background: telemetry.isTripActive
                  ? 'rgba(244, 63, 94, 0.25)'
                  : 'rgba(56, 189, 248, 0.2)',
                border: `1px solid ${telemetry.isTripActive ? '#f43f5e' : '#38bdf8'}`,
                color: telemetry.isTripActive ? '#fda4af' : '#38bdf8',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {telemetry.isTripActive
                ? `⏹ Lưu chuyến GPS (${telemetry.liveTripKm.toFixed(1)}km)`
                : '▶ Bắt đầu chuyến GPS'}
            </button>

            <button
              type="button"
              onClick={() => setShowLiveMap((prev) => !prev)}
              style={{
                padding: '5px 11px',
                fontSize: '11.5px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.18)',
                color: '#f8fafc',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              🗺️ {showLiveMap ? 'Ẩn bản đồ' : 'Xem bản đồ GPS'}
            </button>

            <button
              type="button"
              onClick={handleRefuelFull}
              style={{
                padding: '5px 11px',
                fontSize: '11.5px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1px solid #10b981',
                color: '#34d399',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ⚡ Đầy bình (Reset 0 km)
            </button>
          </div>
        </div>

        {/* GPS STATUS + QUICK SPEED TEST SIMULATORS */}
        <div
          style={{
            marginTop: '10px',
            fontSize: '11.5px',
            color: 'var(--mut)',
            lineHeight: 1.6,
            background: 'rgba(3, 7, 18, 0.55)',
            padding: '10px 12px',
            borderRadius: '8px',
            border: '1px solid rgba(255, 255, 255, 0.06)',
          }}
        >
          <div>
            🛰️ <b>Trạng thái GPS:</b> {telemetry.statusMessage}.{' '}
            Đã chạy <b style={{ color: '#00f0ff' }}>{gpsDrivenKm.toFixed(2)} km</b> · Đã trừ{' '}
            <b style={{ color: '#f43f5e' }}>−{burnedLiters.toFixed(2)}L (−{Math.round(burnedPercent)}%)</b>{' '}
            → Còn lại <b style={{ color: fluidPrimary }}>{currentLiters.toFixed(2)}L / {tankCapacity}L</b>.
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginTop: '8px',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '11px', color: '#94a3b8' }}>Kiểm thử GPS & Tốc độ thực tế (5 km):</span>
            <button
              type="button"
              disabled={telemetry.isSimulating}
              onClick={() => handleSimulateDrive('eco')}
              style={{
                padding: '4px 10px',
                fontSize: '11px',
                borderRadius: '6px',
                background: 'rgba(16, 185, 129, 0.18)',
                border: '1px solid #10b981',
                color: '#34d399',
                fontWeight: 700,
                cursor: telemetry.isSimulating ? 'wait' : 'pointer',
              }}
            >
              🟢 Chạy ổn định 50 km/h (−{calculateTripLitersUsed(5, effRate, 50).toFixed(2)}L)
            </button>
            <button
              type="button"
              disabled={telemetry.isSimulating}
              onClick={() => handleSimulateDrive('fast')}
              style={{
                padding: '4px 10px',
                fontSize: '11px',
                borderRadius: '6px',
                background: 'rgba(244, 63, 94, 0.18)',
                border: '1px solid #f43f5e',
                color: '#fda4af',
                fontWeight: 700,
                cursor: telemetry.isSimulating ? 'wait' : 'pointer',
              }}
            >
              🔥 Chạy nhanh 110 km/h (−{calculateTripLitersUsed(5, effRate, 110).toFixed(2)}L)
            </button>
          </div>
        </div>

        {/* LIVE INTERACTIVE OPENSTREETMAP GPS VIEW */}
        {showLiveMap && (
          <RouteMiniMap
            route={liveMapRoute}
            compact={false}
            liveMode={true}
            currentSpeedKmh={telemetry.currentSpeedKmh}
          />
        )}

        {/* ROUTE HISTORY SECTION */}
        <div
          style={{
            marginTop: '16px',
            paddingTop: '14px',
            borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <h4 style={{ margin: 0, fontSize: '13.5px', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
              🗺️ Lịch sử lộ trình GPS ({traveledRoutes.length} chuyến · Nhấp vào chuyến để xem bản đồ)
            </h4>
            <button
              type="button"
              onClick={() => setShowAddTripModal(true)}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                background: 'rgba(56, 189, 248, 0.18)',
                border: '1px solid #38bdf8',
                color: '#38bdf8',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              + Ghi nhận lộ trình mới
            </button>
          </div>

          <div className="veo-route-history-scroll" style={{ maxHeight: '360px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {traveledRoutes.length === 0 ? (
              <div
                style={{
                  padding: '16px',
                  textAlign: 'center',
                  background: 'rgba(2, 6, 23, 0.4)',
                  borderRadius: '8px',
                  border: '1px dashed rgba(255, 255, 255, 0.1)',
                  color: 'var(--mut)',
                  fontSize: '12px',
                }}
              >
                Chưa có lộ trình nào được lưu. Nhấn <b>▶ Bắt đầu chuyến GPS</b>, dùng nút <b>Chạy thử</b> hoặc <b>+ Ghi nhận lộ trình mới</b> để xem trừ xăng theo tốc độ!
              </div>
            ) : (
              traveledRoutes.map((trip) => {
                const startTime = new Date(trip.startTime);
                const timeStr = `${startTime.toLocaleDateString('vi-VN', {
                  day: '2-digit',
                  month: '2-digit',
                })} ${startTime.toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`;
                const badge = getZoneBadgeInfo(
                  trip.efficiencyMode || calculateSpeedConsumptionProfile(trip.avgSpeedKmh).zone
                );
                const isExpanded = expandedRouteId === trip.id;

                return (
                  <div
                    key={trip.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: isExpanded ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.7)',
                      border: `1px solid ${isExpanded ? '#38bdf8' : 'rgba(255, 255, 255, 0.08)'}`,
                      cursor: 'pointer',
                    }}
                    onClick={() => setExpandedRouteId(isExpanded ? null : trip.id)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '20px' }}>🚗</span>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '12.5px', color: '#f8fafc' }}>
                            {trip.startAddr} <span style={{ color: '#38bdf8' }}>➔</span> {trip.endAddr}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--mut)', marginTop: '2px', display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span>🕒 {timeStr}</span>
                            {trip.durationMins ? <span>· {trip.durationMins} phút</span> : null}
                            {trip.avgSpeedKmh ? <span>· TB {trip.avgSpeedKmh} km/h (Max {trip.maxSpeedKmh || trip.avgSpeedKmh} km/h)</span> : null}
                            <span
                              style={{
                                fontSize: '10px',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                background: badge.bg,
                                color: badge.color,
                                fontWeight: 700,
                              }}
                            >
                              {badge.text}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#38bdf8' }}>
                            {trip.distanceKm} km
                          </div>
                          <div style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 700 }}>
                            ⛽ −{trip.litersUsed}L xăng
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteRoute(trip.id);
                          }}
                          style={{
                            padding: '4px 7px',
                            fontSize: '11px',
                            background: 'rgba(239, 68, 68, 0.12)',
                            border: '1px solid rgba(239, 68, 68, 0.35)',
                            color: '#f87171',
                            borderRadius: '6px',
                            cursor: 'pointer',
                          }}
                          title="Xóa lộ trình này"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div onClick={(e) => e.stopPropagation()}>
                        <RouteMiniMap route={trip} compact={true} />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Add Trip Modal with Speed Slider & Live Consumption Preview */}
          {showAddTripModal && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 10000,
                background: 'rgba(2, 6, 23, 0.85)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px',
              }}
              onClick={() => setShowAddTripModal(false)}
            >
              <div
                className="card"
                style={{
                  width: '100%',
                  maxWidth: '410px',
                  background: 'rgba(15, 23, 42, 0.96)',
                  border: '1.5px solid #38bdf8',
                  padding: '16px',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 style={{ margin: '0 0 12px', fontSize: '15px', color: '#f8fafc' }}>
                  📍 Ghi nhận lộ trình & Trừ xăng theo tốc độ
                </h3>
                <form onSubmit={handleAddTrip} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--mut)', marginBottom: '3px' }}>
                      Điểm xuất phát:
                    </label>
                    <input
                      type="text"
                      required
                      value={newTripStart}
                      onChange={(e) => setNewTripStart(e.target.value)}
                      placeholder="VD: Quận 1, TP.HCM"
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--mut)', marginBottom: '3px' }}>
                      Điểm đến:
                    </label>
                    <input
                      type="text"
                      required
                      value={newTripEnd}
                      onChange={(e) => setNewTripEnd(e.target.value)}
                      placeholder="VD: Sân bay Tân Sơn Nhất"
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--mut)', marginBottom: '3px' }}>
                      Quãng đường đã đi (km):
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      required
                      value={newTripKm}
                      onChange={(e) => setNewTripKm(e.target.value)}
                      style={{ width: '100%' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--mut)', marginBottom: '4px' }}>
                      Tốc độ chạy trung bình: <b style={{ color: previewManualProfile.color }}>{newTripSpeed} km/h</b>
                    </label>
                    <input
                      type="range"
                      min="10"
                      max="130"
                      step="5"
                      value={newTripSpeed}
                      onChange={(e) => setNewTripSpeed(Number(e.target.value))}
                      style={{ width: '100%' }}
                    />
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
                      {[
                        { spd: 15, label: '15 km/h (Kẹt xe)' },
                        { spd: 50, label: '50 km/h (Ổn định)' },
                        { spd: 80, label: '80 km/h (Đều)' },
                        { spd: 110, label: '110 km/h (Cao tốc)' },
                      ].map((p) => (
                        <button
                          key={p.spd}
                          type="button"
                          onClick={() => setNewTripSpeed(p.spd)}
                          style={{
                            padding: '3px 8px',
                            fontSize: '10.5px',
                            borderRadius: '6px',
                            background: newTripSpeed === p.spd ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.06)',
                            border: `1px solid ${newTripSpeed === p.spd ? '#38bdf8' : 'rgba(255, 255, 255, 0.12)'}`,
                            color: newTripSpeed === p.spd ? '#38bdf8' : '#cbd5e1',
                            cursor: 'pointer',
                          }}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(2, 6, 23, 0.65)',
                      border: `1px solid ${previewManualProfile.color}66`,
                      fontSize: '11.5px',
                    }}
                  >
                    <div style={{ color: previewManualProfile.color, fontWeight: 700 }}>
                      {previewManualProfile.label}
                    </div>
                    <div style={{ color: '#e2e8f0', marginTop: '2px' }}>
                      Xăng sẽ trừ khỏi bình: <b style={{ color: '#f59e0b' }}>−{previewManualLiters.toFixed(2)} L</b>{' '}
                      (Hệ số {previewManualProfile.factor.toFixed(2)}x × {effRate} L/100km)
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setShowAddTripModal(false)}
                      style={{
                        padding: '6px 12px',
                        background: 'rgba(255, 255, 255, 0.1)',
                        border: 'none',
                        color: 'var(--mut)',
                        borderRadius: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      style={{
                        padding: '6px 14px',
                        background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                        border: 'none',
                        color: '#fff',
                        fontWeight: 700,
                        borderRadius: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      Lưu & Trừ xăng
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LiquidFuelGauge;
