import React, { useEffect, useState } from 'react';
import { Entry, EntryType, GpsTrip, Vehicle } from '../types';
import { ENTRY_TYPES, FUEL_TYPES } from '../constants';
import { fmtD, levels, money, num } from '../utils/calc';
import { triggerSkidEffect } from '../utils/sound';
import { RouteMiniMap } from './RouteMiniMap';
import {
  calculateSpeedConsumptionProfile,
  calculateTripLitersUsed,
  gpsTrackingService,
  GpsRoute,
  GpsTelemetryStatus,
} from '../services/gpsTrackingService';

interface HistoryListProps {
  currentVehicle: Vehicle | null;
  vehicles: Vehicle[];
  entries: Entry[];
  gpsRoutes?: GpsTrip[];
  soundEnabled: boolean;
  onEditEntry: (entry: Entry) => void;
  onDeleteEntry: (entryId: string) => void;
}

function getZoneBadgeInfo(zone?: string) {
  switch (zone) {
    case 'eco':
      return { text: '🟢 Chạy ổn định (−15% xăng)', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' };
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

export const HistoryList: React.FC<HistoryListProps> = ({
  currentVehicle,
  vehicles,
  entries,
  gpsRoutes = [],
  soundEnabled,
  onEditEntry,
  onDeleteEntry,
}) => {
  const [filter, setFilter] = useState<string>('all');
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [expandedMapEntryId, setExpandedMapEntryId] = useState<string | null>(null);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);
  const [showMasterMap, setShowMasterMap] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<GpsTelemetryStatus>(() =>
    gpsTrackingService.getStatus()
  );
  const [serviceRoutes, setServiceRoutes] = useState<GpsRoute[]>(() =>
    currentVehicle ? gpsTrackingService.getTraveledRoutes(currentVehicle.id) : []
  );

  // Quick manual GPS log state inside HistoryList
  const [showQuickGpsForm, setShowQuickGpsForm] = useState(false);
  const [quickStart, setQuickStart] = useState('');
  const [quickEnd, setQuickEnd] = useState('');
  const [quickKm, setQuickKm] = useState('8');
  const [quickSpeed, setQuickSpeed] = useState(50);

  useEffect(() => {
    if (!currentVehicle) return;
    setServiceRoutes(gpsTrackingService.getTraveledRoutes(currentVehicle.id));
    const unsubStatus = gpsTrackingService.subscribeStatus((st) => {
      setTelemetry(st);
    });
    const unsubRoutes = gpsTrackingService.subscribeRoutes((routes) => {
      setServiceRoutes(routes);
    });
    return () => {
      unsubStatus();
      unsubRoutes();
    };
  }, [currentVehicle?.id]);

  if (!currentVehicle) return null;

  const baseRate = currentVehicle.cons || 5.5;

  const handleFilterClick = (f: string, e: React.MouseEvent<HTMLButtonElement>) => {
    setFilter(f);
    triggerSkidEffect(e.currentTarget, soundEnabled);
  };

  const toggleEntryMap = (entryId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedMapEntryId((prev) => (prev === entryId ? null : entryId));
  };

  const LV = levels(currentVehicle.id, vehicles, entries);

  const vehicleEntries = entries
    .filter((e) => e.v === currentVehicle.id && (filter === 'all' || e.type === filter))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.odo || 0) - (a.odo || 0));

  const years: Record<string, Record<string, Entry[]>> = {};
  vehicleEntries.forEach((e) => {
    const y = e.date.slice(0, 4);
    const m = e.date.slice(0, 7);
    years[y] = years[y] || {};
    (years[y][m] = years[y][m] || []).push(e);
  });

  const sumCategory = (arr: Entry[], type: EntryType) =>
    arr.filter((e) => e.type === type).reduce((sum, e) => sum + e.amount, 0);

  const stateVehicleRoutes = gpsRoutes.filter((r) => r.vehicleId === currentVehicle.id);
  const seenRouteIds = new Set<string>();
  const recentTraveledRoutes = [...stateVehicleRoutes, ...serviceRoutes]
    .filter((r) => {
      if (seenRouteIds.has(r.id)) return false;
      seenRouteIds.add(r.id);
      return true;
    })
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  const latestRoute = recentTraveledRoutes[0];

  const filterTabs: [string, string][] = [
    ['all', '📋 Tất cả'],
    ['gps', `🛰️ Hành trình GPS (${recentTraveledRoutes.length})`],
    ['fuel', '⛽ Đổ xăng'],
    ['service', '🔧 Bảo dưỡng'],
    ['other', '🧾 Chi phí khác'],
    ['income', '💰 Thu nhập'],
  ];

  const handleToggleLiveTrip = () => {
    if (telemetry.isTripActive) {
      const saved = gpsTrackingService.stopAndSaveLiveTrip(currentVehicle.id);
      setServiceRoutes(gpsTrackingService.getTraveledRoutes(currentVehicle.id));
      if (saved) {
        setExpandedRouteId(saved.id);
      }
    } else {
      gpsTrackingService.startLiveTrip(currentVehicle.id, baseRate);
    }
  };

  const handleQuickGpsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const km = parseFloat(quickKm) || 5;
    const updated = gpsTrackingService.recordManualTrip(currentVehicle.id, {
      startAddr: quickStart,
      endAddr: quickEnd,
      distanceKm: km,
      avgSpeedKmh: quickSpeed,
      baseCons: baseRate,
    });
    setServiceRoutes(updated);
    if (updated[0]) {
      setExpandedRouteId(updated[0].id);
    }
    setShowQuickGpsForm(false);
    setQuickStart('');
    setQuickEnd('');
  };

  const handleDeleteRoute = (routeId: string) => {
    const updated = gpsTrackingService.deleteRoute(currentVehicle.id, routeId);
    setServiceRoutes(updated);
    if (expandedRouteId === routeId) setExpandedRouteId(null);
  };

  const showGpsSection = filter === 'all' || filter === 'gps';
  const showEntriesSection = filter !== 'gps';

  return (
    <details className="card fold" id="hd" open>
      <summary style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>🕘 Lịch sử & Nhật ký hành trình</h2>
      </summary>

      {/* Filter Tabs & Master Map Toggle */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '10px',
        }}
      >
        <div className="tabs" id="hf" style={{ margin: 0 }}>
          {filterTabs.map(([val, label]) => (
            <button
              key={val}
              type="button"
              data-hf={val}
              aria-pressed={val === filter}
              className={val === filter ? 'active' : ''}
              onClick={(e) => handleFilterClick(val, e)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Button to toggle master GPS route overview */}
        {latestRoute && (
          <button
            type="button"
            onClick={() => setShowMasterMap((prev) => !prev)}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              background: showMasterMap ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.08)',
              border: `1.5px solid ${showMasterMap ? '#38bdf8' : 'rgba(255, 255, 255, 0.15)'}`,
              color: showMasterMap ? '#38bdf8' : '#f8fafc',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <span>🗺️ {showMasterMap ? 'Ẩn bản đồ GPS' : 'Xem bản đồ chuyến mới nhất'}</span>
          </button>
        )}
      </div>

      {/* Master GPS Map View at Top of History */}
      {showMasterMap && latestRoute && (
        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '12px', color: '#38bdf8', fontWeight: 700, marginBottom: '6px' }}>
            🛰️ Tuyến đường xe vừa di chuyển ({latestRoute.startAddr} ➔ {latestRoute.endAddr}):
          </div>
          <RouteMiniMap route={latestRoute} compact={false} />
        </div>
      )}

      {/* GPS JOURNEY LOG SECTION */}
      {showGpsSection && (
        <div
          style={{
            marginBottom: '16px',
            padding: '12px',
            borderRadius: '10px',
            background: 'rgba(6, 14, 30, 0.72)',
            border: '1px solid rgba(56, 189, 248, 0.25)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              marginBottom: '10px',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '14px', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '6px' }}>
                🛰️ Nhật ký hành trình GPS ({recentTraveledRoutes.length} chuyến)
              </h3>
              <div style={{ fontSize: '11px', color: 'var(--mut)', marginTop: '2px' }}>
                {telemetry.statusMessage}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleToggleLiveTrip}
                style={{
                  padding: '5px 10px',
                  fontSize: '11.5px',
                  borderRadius: '7px',
                  background: telemetry.isTripActive
                    ? 'rgba(244, 63, 94, 0.25)'
                    : 'rgba(16, 185, 129, 0.2)',
                  border: `1px solid ${telemetry.isTripActive ? '#f43f5e' : '#10b981'}`,
                  color: telemetry.isTripActive ? '#fda4af' : '#34d399',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {telemetry.isTripActive
                  ? `⏹ Lưu chuyến đang ghi (${telemetry.liveTripKm.toFixed(2)} km)`
                  : '▶ Bắt đầu ghi chuyến GPS'}
              </button>

              <button
                type="button"
                onClick={() => setShowQuickGpsForm((p) => !p)}
                style={{
                  padding: '5px 10px',
                  fontSize: '11.5px',
                  borderRadius: '7px',
                  background: 'rgba(56, 189, 248, 0.16)',
                  border: '1px solid #38bdf8',
                  color: '#38bdf8',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {showQuickGpsForm ? '✕ Đóng' : '+ Ghi lộ trình GPS'}
              </button>
            </div>
          </div>

          {/* Live active GPS trip banner */}
          {telemetry.isTripActive && (
            <div
              style={{
                marginBottom: '10px',
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(16, 185, 129, 0.45)',
                fontSize: '11.5px',
                color: '#d1fae5',
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <span>
                ● <b>Đang ghi hành trình trực tiếp:</b> {telemetry.liveTripKm.toFixed(2)} km ·{' '}
                {telemetry.currentSpeedKmh} km/h · Đã trừ <b>−{telemetry.liveTripLiters.toFixed(2)}L</b>
              </span>
              <span style={{ color: '#6ee7b7' }}>
                Tự lưu khi dừng xe 4 phút hoặc bấm “Lưu chuyến đang ghi”
              </span>
            </div>
          )}

          {/* Quick inline manual GPS trip form */}
          {showQuickGpsForm && (
            <form
              onSubmit={handleQuickGpsSubmit}
              style={{
                marginBottom: '12px',
                padding: '10px',
                borderRadius: '8px',
                background: 'rgba(2, 6, 23, 0.75)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: '8px',
                alignItems: 'end',
              }}
            >
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--mut)', marginBottom: '3px' }}>
                  Điểm xuất phát
                </label>
                <input
                  type="text"
                  required
                  value={quickStart}
                  onChange={(e) => setQuickStart(e.target.value)}
                  placeholder="VD: Quận 1, TP.HCM"
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--mut)', marginBottom: '3px' }}>
                  Điểm đến
                </label>
                <input
                  type="text"
                  required
                  value={quickEnd}
                  onChange={(e) => setQuickEnd(e.target.value)}
                  placeholder="VD: Thủ Đức"
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--mut)', marginBottom: '3px' }}>
                  Quãng đường (km)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={quickKm}
                  onChange={(e) => setQuickKm(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--mut)', marginBottom: '3px' }}>
                  Tốc độ TB ({quickSpeed} km/h · −{calculateTripLitersUsed(parseFloat(quickKm) || 0, baseRate, quickSpeed).toFixed(2)}L)
                </label>
                <input
                  type="range"
                  min="10"
                  max="130"
                  step="5"
                  value={quickSpeed}
                  onChange={(e) => setQuickSpeed(Number(e.target.value))}
                  style={{ width: '100%' }}
                />
              </div>
              <button
                type="submit"
                style={{
                  padding: '8px 12px',
                  borderRadius: '7px',
                  background: '#0284c7',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 700,
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                Lưu hành trình
              </button>
            </form>
          )}

          {recentTraveledRoutes.length === 0 ? (
            <div
              style={{
                padding: '12px',
                borderRadius: '8px',
                background: 'rgba(2, 6, 23, 0.45)',
                border: '1px dashed rgba(255, 255, 255, 0.12)',
                color: 'var(--mut)',
                fontSize: '12px',
                textAlign: 'center',
              }}
            >
              Chưa có hành trình GPS nào được lưu cho {currentVehicle.name}. Hệ thống sẽ tự ghi khi xe di chuyển bằng GPS, hoặc bạn có thể bấm <b>▶ Bắt đầu ghi chuyến GPS</b> / <b>+ Ghi lộ trình GPS</b>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: filter === 'gps' ? 'none' : '320px', overflowY: 'auto' }}>
              {recentTraveledRoutes.map((trip) => {
                const startTime = new Date(trip.startTime);
                const timeStr = `${startTime.toLocaleDateString('vi-VN', {
                  day: '2-digit',
                  month: '2-digit',
                  year: '2-digit',
                })} ${startTime.toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`;
                const badge = getZoneBadgeInfo(
                  trip.efficiencyMode || calculateSpeedConsumptionProfile(trip.avgSpeedKmh || 0).zone
                );
                const isExpanded = expandedRouteId === trip.id;

                return (
                  <div
                    key={trip.id}
                    onClick={() => setExpandedRouteId(isExpanded ? null : trip.id)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: isExpanded ? 'rgba(15, 23, 42, 0.95)' : 'rgba(15, 23, 42, 0.72)',
                      border: `1px solid ${isExpanded ? '#38bdf8' : 'rgba(255, 255, 255, 0.08)'}`,
                      cursor: 'pointer',
                    }}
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                        <span style={{ fontSize: '19px' }}>📍</span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '12.5px', color: '#f8fafc' }}>
                            {trip.startAddr} <span style={{ color: '#38bdf8' }}>➔</span> {trip.endAddr}
                          </div>
                          <div
                            style={{
                              fontSize: '11px',
                              color: 'var(--mut)',
                              marginTop: '3px',
                              display: 'flex',
                              gap: '6px',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                            }}
                          >
                            <span>🕒 {timeStr}</span>
                            {trip.durationMins ? <span>· {trip.durationMins} phút</span> : null}
                            {trip.avgSpeedKmh ? (
                              <span>
                                · TB {trip.avgSpeedKmh} km/h (Max {trip.maxSpeedKmh || trip.avgSpeedKmh} km/h)
                              </span>
                            ) : null}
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
                            ⛽ −{trip.litersUsed}L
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
                          title="Xóa hành trình GPS này"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div style={{ marginTop: '8px' }} onClick={(e) => e.stopPropagation()}>
                        <RouteMiniMap route={trip} compact={true} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* FINANCIAL & MAINTENANCE ENTRIES LIST */}
      {showEntriesSection && (
        <div id="list">
          {Object.keys(years).length === 0 ? (
            recentTraveledRoutes.length === 0 ? (
              <div className="empty">Chưa có khoản chi phí hay hành trình GPS nào.</div>
            ) : null
          ) : (
            Object.keys(years)
              .sort()
              .reverse()
              .map((y) => {
                const months = years[y];
                const yearEntries = Object.values(months).flat();
                const yearExpense = yearEntries
                  .filter((e) => e.type !== 'income')
                  .reduce((s, e) => s + e.amount, 0);
                const yearIncome = yearEntries
                  .filter((e) => e.type === 'income')
                  .reduce((s, e) => s + e.amount, 0);
                const yKey = 'Y' + y;
                const isYearOpen = openKeys.has(yKey);

                return (
                  <details
                    key={y}
                    className="yr"
                    open={isYearOpen}
                    onToggle={(e) => {
                      const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                      setOpenKeys((prev) => {
                        const next = new Set(prev);
                        if (isOpen) next.add(yKey);
                        else next.delete(yKey);
                        return next;
                      });
                    }}
                  >
                    <summary>
                      <span className="st">📆 Năm {y}</span>
                      <span className="sm">
                        {yearEntries.length} khoản · <b>−{money(yearExpense)}</b>
                        {yearIncome > 0 && <b className="in"> +{money(yearIncome)}</b>}
                      </span>
                      <span className="ch2">
                        {(['fuel', 'service', 'other', 'income'] as EntryType[]).map((t) => {
                          const c = sumCategory(yearEntries, t);
                          if (!c) return null;
                          return (
                            <span
                              key={t}
                              className="ch"
                              style={{ color: `var(${ENTRY_TYPES[t].varColor})` }}
                            >
                              {ENTRY_TYPES[t].icon} {t === 'income' ? '+' : ''}
                              {money(c)}
                            </span>
                          );
                        })}
                      </span>
                    </summary>

                    {Object.keys(months)
                      .sort()
                      .reverse()
                      .map((mKey) => {
                        const monthEntries = months[mKey];
                        const monthExpense = monthEntries
                          .filter((e) => e.type !== 'income')
                          .reduce((s, e) => s + e.amount, 0);
                        const monthIncome = monthEntries
                          .filter((e) => e.type === 'income')
                          .reduce((s, e) => s + e.amount, 0);
                        const isMonthOpen = openKeys.has(mKey);

                        return (
                          <details
                            key={mKey}
                            className="mg"
                            open={isMonthOpen}
                            onToggle={(e) => {
                              const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                              setOpenKeys((prev) => {
                                const next = new Set(prev);
                                if (isOpen) next.add(mKey);
                                else next.delete(mKey);
                                return next;
                              });
                            }}
                          >
                            <summary>
                              <span className="st">
                                📅 Tháng {mKey.slice(5)}/{y}
                              </span>
                              <span className="sm">
                                {monthEntries.length} khoản · <b>−{money(monthExpense)}</b>
                                {monthIncome > 0 && <b className="in"> +{money(monthIncome)}</b>}
                              </span>
                              <span className="ch2">
                                {(['fuel', 'service', 'other', 'income'] as EntryType[]).map((t) => {
                                  const c = sumCategory(monthEntries, t);
                                  if (!c) return null;
                                  return (
                                    <span
                                      key={t}
                                      className="ch"
                                      style={{ color: `var(${ENTRY_TYPES[t].varColor})` }}
                                    >
                                      {ENTRY_TYPES[t].icon} {t === 'income' ? '+' : ''}
                                      {money(c)}
                                    </span>
                                  );
                                })}
                              </span>
                            </summary>

                            {monthEntries.map((e) => {
                              const T = ENTRY_TYPES[e.type];
                              const isInc = e.type === 'income';
                              const isMapOpen = expandedMapEntryId === e.id;
                              const subParts: string[] = [
                                fmtD(e.date),
                                e.odo ? `${e.odo.toLocaleString('vi-VN')} km` : '',
                              ];

                              if (e.type === 'fuel' && e.liters) {
                                let fuelDetails = `${num(e.liters)} L`;
                                if (e.price) fuelDetails += ` · ${money(e.price)}/L`;
                                if (e.ft && FUEL_TYPES[e.ft]) fuelDetails += ` · ${FUEL_TYPES[e.ft][1]}`;
                                if (e.full) fuelDetails += ` · đầy bình`;
                                if (
                                  LV.tank &&
                                  LV.m &&
                                  LV.m[e.id] &&
                                  LV.m[e.id].after !== null
                                ) {
                                  fuelDetails += ` · sau đổ ~${Math.round(
                                    (LV.m[e.id].after! / LV.tank) * 100
                                  )}%`;
                                }
                                subParts.push(fuelDetails);
                              }

                              if (e.place?.name) {
                                subParts.push(`📍 ${e.place.name}`);
                              }

                              const sub = subParts.filter(Boolean).join(' · ');
                              const entryRoute = gpsTrackingService.getRouteForEntry(
                                currentVehicle.id,
                                e.id,
                                e.date,
                                e.place?.name
                              );

                              return (
                                <div
                                  key={e.id}
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                                    padding: '4px 0',
                                  }}
                                >
                                  <div
                                    className="item"
                                    onClick={() => toggleEntryMap(e.id)}
                                    style={{
                                      cursor: 'pointer',
                                      borderRadius: '8px',
                                      padding: '8px 6px',
                                      transition: 'background 0.2s ease',
                                      background: isMapOpen ? 'rgba(56, 189, 248, 0.08)' : 'transparent',
                                    }}
                                    title="Nhấp vào mục này để xem bản đồ nhỏ tọa độ GPS Polyline"
                                  >
                                    <span
                                      className="tag"
                                      style={{ background: `var(${T.varColor})` }}
                                    />
                                    <div className="t">
                                      <b style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span>{T.icon} {e.note || T.label}</span>
                                        <span
                                          style={{
                                            fontSize: '10px',
                                            padding: '1px 5px',
                                            borderRadius: '4px',
                                            background: isMapOpen ? '#0284c7' : 'rgba(255, 255, 255, 0.08)',
                                            color: isMapOpen ? '#fff' : 'var(--mut)',
                                            fontWeight: 600,
                                          }}
                                        >
                                          🗺️ {isMapOpen ? 'Đóng bản đồ' : 'Bản đồ GPS'}
                                        </span>
                                      </b>
                                      <small>
                                        {T.label} · {sub}
                                      </small>
                                    </div>
                                    <span
                                      className="amt"
                                      style={{ color: `var(${T.varColor})` }}
                                    >
                                      {isInc ? '+' : '−'}
                                      {money(e.amount)}
                                    </span>
                                    <button
                                      type="button"
                                      className="lnk"
                                      data-edit={e.id}
                                      aria-label="Sửa khoản này"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        onEditEntry(e);
                                      }}
                                    >
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      className="lnk"
                                      data-del={e.id}
                                      aria-label="Xóa khoản này"
                                      onClick={(ev) => {
                                        ev.stopPropagation();
                                        onDeleteEntry(e.id);
                                      }}
                                    >
                                      Xóa
                                    </button>
                                  </div>

                                  {isMapOpen && (
                                    <div
                                      style={{
                                        padding: '0 8px 10px',
                                        animation: 'fadeIn 0.25s ease',
                                      }}
                                      onClick={(ev) => ev.stopPropagation()}
                                    >
                                      <RouteMiniMap route={entryRoute} compact={true} />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </details>
                        );
                      })}
                  </details>
                );
              })
          )}
        </div>
      )}
    </details>
  );
};
