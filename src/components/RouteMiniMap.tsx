import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  calculateSpeedConsumptionProfile,
  GpsRoute,
} from '../services/gpsTrackingService';

interface RouteMiniMapProps {
  route: GpsRoute;
  compact?: boolean;
  liveMode?: boolean;
  currentSpeedKmh?: number;
}

export const RouteMiniMap: React.FC<RouteMiniMapProps> = ({
  route,
  compact = false,
  liveMode = false,
  currentSpeedKmh,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const [mapStyle, setMapStyle] = useState<'dark' | 'street'>('dark');

  const waypoints =
    route.waypoints && route.waypoints.length > 0
      ? route.waypoints
      : [
          { lat: 10.7769, lng: 106.7009, time: Date.now() - 1200000, speedKmh: 28 },
          { lat: 10.785, lng: 106.7115, time: Date.now() - 600000, speedKmh: 50 },
          { lat: 10.7938, lng: 106.7215, time: Date.now(), speedKmh: 45 },
        ];

  const firstWaypoint = waypoints[0];
  const lastWaypoint = waypoints[waypoints.length - 1];
  const googleMapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&origin=${firstWaypoint.lat},${firstWaypoint.lng}&destination=${lastWaypoint.lat},${lastWaypoint.lng}`;
  const mapHeight = compact ? 185 : 245;

  // Initialize Leaflet Map once per mount
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [lastWaypoint.lat, lastWaypoint.lng],
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const layerGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    layerGroupRef.current = layerGroup;

    // Ensure Leaflet renders tiles properly if mounted inside collapsible/modal containers
    const resizeTimer = setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {}
    }, 150);

    return () => {
      clearTimeout(resizeTimer);
      try {
        map.remove();
      } catch {}
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  // Switch tile theme (CartoDB DarkMatter vs OpenStreetMap Street)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const tileUrl =
      mapStyle === 'dark'
        ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const tileLayer = L.tileLayer(tileUrl, {
      maxZoom: 19,
      subdomains: mapStyle === 'dark' ? 'abcd' : 'abc',
    }).addTo(map);

    tileLayerRef.current = tileLayer;
  }, [mapStyle]);

  // Render speed-colored polyline segments & markers whenever waypoints update
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (waypoints.length === 1) {
      const pt = waypoints[0];
      const liveIcon = L.divIcon({
        className: 'veo-gps-marker',
        html: `<div style="width:18px;height:18px;border-radius:50%;background:#00f0ff;border:3px solid #fff;box-shadow:0 0 14px #00f0ff;"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      L.marker([pt.lat, pt.lng], { icon: liveIcon })
        .bindPopup(
          `<b>Vị trí hiện tại</b><br/>Tốc độ: ${currentSpeedKmh ?? pt.speedKmh} km/h<br/>${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`
        )
        .addTo(group);
      map.setView([pt.lat, pt.lng], 15);
      return;
    }

    // Draw speed-colored polyline segments
    for (let i = 0; i < waypoints.length - 1; i++) {
      const p1 = waypoints[i];
      const p2 = waypoints[i + 1];
      const segSpeed = p2.speedKmh || p1.speedKmh || route.avgSpeedKmh || 45;
      const profile = calculateSpeedConsumptionProfile(segSpeed);
      const color = profile.zone === 'parked' ? '#38bdf8' : profile.color;

      // Subtle glow underlay
      L.polyline(
        [
          [p1.lat, p1.lng],
          [p2.lat, p2.lng],
        ],
        {
          color,
          weight: 8,
          opacity: 0.28,
          lineCap: 'round',
        }
      ).addTo(group);

      // Crisp main segment
      L.polyline(
        [
          [p1.lat, p1.lng],
          [p2.lat, p2.lng],
        ],
        {
          color,
          weight: 4,
          opacity: 0.95,
          lineCap: 'round',
        }
      )
        .bindPopup(
          `<b>Đoạn ${i + 1}</b><br/>Tốc độ: <b>${segSpeed} km/h</b><br/>${profile.label}`
        )
        .addTo(group);
    }

    // Start Marker
    const startIcon = L.divIcon({
      className: 'veo-gps-start',
      html: `<div style="width:14px;height:14px;border-radius:50%;background:#10b981;border:2.5px solid #fff;box-shadow:0 0 10px #10b981;"></div>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    });
    L.marker([firstWaypoint.lat, firstWaypoint.lng], { icon: startIcon })
      .bindPopup(`<b>🟢 Xuất phát</b><br/>${route.startAddr}`)
      .addTo(group);

    // End / Live Vehicle Marker
    const endIcon = L.divIcon({
      className: 'veo-gps-end',
      html: liveMode
        ? `<div style="width:22px;height:22px;border-radius:50%;background:#0284c7;border:2.5px solid #fff;box-shadow:0 0 14px #00f0ff;display:flex;align-items:center;justify-content:center;font-size:12px;">🚗</div>`
        : `<div style="width:15px;height:15px;border-radius:50%;background:#f43f5e;border:2.5px solid #fff;box-shadow:0 0 10px #f43f5e;"></div>`,
      iconSize: liveMode ? [22, 22] : [15, 15],
      iconAnchor: liveMode ? [11, 11] : [7, 7],
    });
    L.marker([lastWaypoint.lat, lastWaypoint.lng], { icon: endIcon })
      .bindPopup(
        liveMode
          ? `<b>🚗 Xe đang di chuyển</b><br/>Tốc độ: ${currentSpeedKmh ?? lastWaypoint.speedKmh} km/h`
          : `<b>🏁 Điểm đến</b><br/>${route.endAddr}`
      )
      .addTo(group);

    const bounds = L.latLngBounds(waypoints.map((w) => [w.lat, w.lng] as [number, number]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [26, 26], maxZoom: 16 });
    }
  }, [waypoints, liveMode, currentSpeedKmh, route.startAddr, route.endAddr, route.avgSpeedKmh]);

  return (
    <div
      style={{
        marginTop: '10px',
        borderRadius: '12px',
        overflow: 'hidden',
        background: 'linear-gradient(180deg, #070d19 0%, #03060f 100%)',
        border: '1.5px solid rgba(56, 189, 248, 0.32)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
        position: 'relative',
      }}
    >
      {/* Header bar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 12px',
          background: 'rgba(15, 23, 42, 0.9)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          fontSize: '11.5px',
          flexWrap: 'wrap',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ color: '#00f0ff' }}>{liveMode ? '📡' : '🛰️'}</span>
          <b style={{ color: '#f8fafc' }}>
            {liveMode ? 'Bản đồ GPS Trực Tiếp (OpenStreetMap)' : 'Bản đồ hành trình GPS'}
          </b>
          <span
            style={{
              padding: '1px 6px',
              borderRadius: '4px',
              background: 'rgba(56, 189, 248, 0.15)',
              color: '#38bdf8',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            {waypoints.length} tọa độ
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMapStyle((prev) => (prev === 'dark' ? 'street' : 'dark'));
            }}
            style={{
              padding: '3px 8px',
              borderRadius: '6px',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              color: '#e2e8f0',
              fontSize: '10.5px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {mapStyle === 'dark' ? '☀️ Bản đồ sáng' : '🌙 Bản đồ tối'}
          </button>
          <a
            href={googleMapsDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              padding: '3px 8px',
              borderRadius: '6px',
              background: 'rgba(2, 132, 199, 0.25)',
              border: '1px solid #0284c7',
              color: '#38bdf8',
              textDecoration: 'none',
              fontSize: '10.5px',
              fontWeight: 600,
            }}
          >
            🗺️ Google Maps ↗
          </a>
        </div>
      </div>

      {/* Interactive Leaflet Map Container */}
      <div
        ref={mapContainerRef}
        style={{
          width: '100%',
          height: `${mapHeight}px`,
          background: '#09111f',
          zIndex: 1,
        }}
      />

      {/* Speed Legend + Route Telemetry Footer */}
      <div
        style={{
          padding: '8px 12px',
          background: 'rgba(3, 7, 18, 0.9)',
          borderTop: '1px solid rgba(255, 255, 255, 0.06)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          fontSize: '11px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '6px',
          }}
        >
          <div style={{ color: '#f8fafc' }}>
            <b>{route.startAddr}</b> <span style={{ color: '#00f0ff' }}>➔</span>{' '}
            <b>{route.endAddr}</b>
          </div>
          <div style={{ display: 'flex', gap: '8px', color: 'var(--mut)', flexWrap: 'wrap' }}>
            <span>
              📏 <b style={{ color: '#00f0ff' }}>{route.distanceKm} km</b>
            </span>
            <span>
              ⚡ <b>TB {route.avgSpeedKmh} km/h</b>
            </span>
            <span>
              ⏱️ <b>{route.durationMins || 15} phút</b>
            </span>
            <span>
              ⛽ <b style={{ color: '#f59e0b' }}>−{route.litersUsed}L</b>
            </span>
          </div>
        </div>

        {/* Speed-Color Legend */}
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '10px', color: '#94a3b8' }}>
          <span>
            <span style={{ color: '#10b981' }}>●</span> 38–68 km/h: Ổn định (−15% xăng)
          </span>
          <span>
            <span style={{ color: '#38bdf8' }}>●</span> Đô thị chuẩn
          </span>
          <span>
            <span style={{ color: '#f59e0b' }}>●</span> &lt;20 km/h: Kẹt xe (+25%)
          </span>
          <span>
            <span style={{ color: '#f43f5e' }}>●</span> &gt;85 km/h: Chạy nhanh (+32%~+55%)
          </span>
        </div>
      </div>
    </div>
  );
};

export default RouteMiniMap;
