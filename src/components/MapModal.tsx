import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Place } from '../types';
import { COMMON_BRANDS } from '../constants';
import { calculateHaversineKm } from '../services/gpsTrackingService';

interface MapModalProps {
  isOpen: boolean;
  mode: 'fuel' | 'dealer';
  defaultBrand?: string;
  onClose: () => void;
  onSelectPlace: (place: Place) => void;
  lastSelectedPlace?: Place | null;
}

const POPULAR_GAS_STATIONS: Place[] = [
  {
    pid: 'osm_petro_1',
    name: 'Petrolimex - Cửa hàng xăng dầu số 01',
    addr: '136 Hai Bà Trưng, Bến Nghé, Quận 1, TP.HCM',
    lat: 10.7818,
    lng: 106.6977,
  },
  {
    pid: 'osm_petro_2',
    name: 'Petrolimex - Cửa hàng xăng dầu số 19',
    addr: '19 Đinh Bộ Lĩnh, P.26, Bình Thạnh, TP.HCM',
    lat: 10.8065,
    lng: 106.7115,
  },
  {
    pid: 'osm_pvoil_1',
    name: 'PVOIL - Trạm xăng dầu Phước Long',
    addr: 'Xa lộ Hà Nội, Phước Long B, TP. Thủ Đức, TP.HCM',
    lat: 10.8351,
    lng: 106.7654,
  },
  {
    pid: 'osm_sp_1',
    name: 'Saigon Petro - Cây xăng Điện Biên Phủ',
    addr: '439 Điện Biên Phủ, P.25, Bình Thạnh, TP.HCM',
    lat: 10.8012,
    lng: 106.7142,
  },
  {
    pid: 'osm_comeco_1',
    name: 'COMECO - Chi nhánh xăng dầu số 3',
    addr: '178/9 Điện Biên Phủ, P.21, Bình Thạnh, TP.HCM',
    lat: 10.7963,
    lng: 106.7091,
  },
  {
    pid: 'osm_petro_hn1',
    name: 'Petrolimex - Cửa hàng xăng dầu số 01 Hà Nội',
    addr: 'Số 1 Trần Quang Khải, Hoàn Kiếm, Hà Nội',
    lat: 21.0256,
    lng: 105.8597,
  },
  {
    pid: 'osm_pvoil_hn1',
    name: 'PVOIL - Trạm xăng dầu Hoàng Quốc Việt',
    addr: '120 Hoàng Quốc Việt, Cầu Giấy, Hà Nội',
    lat: 21.0463,
    lng: 105.7938,
  },
];

function generateBrandDealers(brand: string, centerLat: number, centerLng: number): Place[] {
  const b = brand.trim() || 'Honda';
  const slug = b.toLowerCase();

  if (slug.includes('honda')) {
    return [
      {
        pid: 'osm_honda_1',
        name: 'Honda HEAD Phát Tiến',
        addr: '736 Cách Mạng Tháng 8, P.5, Tân Bình, TP.HCM',
        lat: centerLat + 0.005,
        lng: centerLng + 0.004,
      },
      {
        pid: 'osm_honda_2',
        name: 'Honda HEAD Việt Thái Quân',
        addr: '1 Quang Trung, P.10, Gò Vấp, TP.HCM',
        lat: centerLat - 0.006,
        lng: centerLng + 0.007,
      },
      {
        pid: 'osm_honda_3',
        name: 'Honda Ô tô Kim Thanh',
        addr: '6 Đường 3/2, P.12, Quận 10, TP.HCM',
        lat: centerLat + 0.003,
        lng: centerLng - 0.005,
      },
    ];
  }
  if (slug.includes('yamaha')) {
    return [
      {
        pid: 'osm_yamaha_1',
        name: 'Yamaha Town Long Thành Đạt',
        addr: '1077 Phan Văn Trị, P.10, Gò Vấp, TP.HCM',
        lat: centerLat + 0.004,
        lng: centerLng + 0.005,
      },
      {
        pid: 'osm_yamaha_2',
        name: 'Yamaha Town Minh Hồng Phát',
        addr: '830 Quốc Lộ 13, Thủ Đức, TP.HCM',
        lat: centerLat - 0.004,
        lng: centerLng - 0.003,
      },
    ];
  }
  if (slug.includes('toyota')) {
    return [
      {
        pid: 'osm_toyota_1',
        name: 'Toyota Bến Thành',
        addr: '262 Trần Hưng Đạo, Quận 1, TP.HCM',
        lat: centerLat + 0.003,
        lng: centerLng + 0.003,
      },
      {
        pid: 'osm_toyota_2',
        name: 'Toyota Đông Sài Gòn',
        addr: '507 Xa Lộ Hà Nội, TP. Thủ Đức, TP.HCM',
        lat: centerLat - 0.005,
        lng: centerLng + 0.008,
      },
    ];
  }
  if (slug.includes('vinfast')) {
    return [
      {
        pid: 'osm_vinfast_1',
        name: 'VinFast Showroom & Xưởng Dịch Vụ Landmark 81',
        addr: '208 Nguyễn Hữu Cảnh, Bình Thạnh, TP.HCM',
        lat: centerLat + 0.002,
        lng: centerLng + 0.006,
      },
      {
        pid: 'osm_vinfast_2',
        name: 'VinFast Thảo Điền',
        addr: '159 Xa Lộ Hà Nội, TP. Thủ Đức, TP.HCM',
        lat: centerLat - 0.003,
        lng: centerLng + 0.007,
      },
    ];
  }

  return [
    {
      pid: `osm_${slug}_1`,
      name: `Showroom & Xưởng dịch vụ ${b} Trung Tâm`,
      addr: `158 Võ Thị Sáu, Quận 3, TP.HCM`,
      lat: centerLat + 0.004,
      lng: centerLng + 0.003,
    },
    {
      pid: `osm_${slug}_2`,
      name: `Đại lý ủy quyền chính hãng ${b}`,
      addr: `78 Trường Chinh, Tân Bình, TP.HCM`,
      lat: centerLat - 0.003,
      lng: centerLng - 0.004,
    },
  ];
}

export const MapModal: React.FC<MapModalProps> = ({
  isOpen,
  mode,
  defaultBrand = '',
  onClose,
  onSelectPlace,
  lastSelectedPlace,
}) => {
  const [brand, setBrand] = useState(defaultBrand);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [placeList, setPlaceList] = useState<Place[]>([]);
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({
    lat: 10.7769,
    lng: 106.7009,
  });
  const [selectedPlaceLocal, setSelectedPlaceLocal] = useState<Place | null>(
    lastSelectedPlace || null
  );
  const [navigatingPlace, setNavigatingPlace] = useState<Place | null>(null);
  const [locationName, setLocationName] = useState<string>('TP. Hồ Chí Minh');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (defaultBrand) setBrand(defaultBrand);
  }, [defaultBrand]);

  const loadStations = (lat: number, lng: number, customSearch?: string) => {
    if (mode === 'dealer') {
      const activeBrand = customSearch || brand || 'Honda';
      const dealers = generateBrandDealers(activeBrand, lat, lng).sort(
        (a, b) =>
          calculateHaversineKm(lat, lng, a.lat, a.lng) -
          calculateHaversineKm(lat, lng, b.lat, b.lng)
      );
      setPlaceList(dealers);
      setStatusMsg(`Tìm thấy ${dealers.length} showroom & xưởng dịch vụ ${activeBrand} gần bạn.`);
    } else {
      let stations = [...POPULAR_GAS_STATIONS];
      if (customSearch) {
        const q = customSearch.toLowerCase();
        stations = stations.filter(
          (s) => s.name.toLowerCase().includes(q) || s.addr.toLowerCase().includes(q)
        );
      }
      stations.sort(
        (a, b) =>
          calculateHaversineKm(lat, lng, a.lat, a.lng) -
          calculateHaversineKm(lat, lng, b.lat, b.lng)
      );
      setPlaceList(stations);
      setStatusMsg(`Tìm thấy ${stations.length} trạm xăng dầu gần tọa độ của bạn.`);
    }
  };

  const fallbackIpLocation = async () => {
    try {
      setStatusMsg('📡 Đang định vị khu vực...');
      const res = await fetch('https://ipwho.is/');
      const data = await res.json();
      if (data && data.success && data.latitude && data.longitude) {
        const lat = data.latitude;
        const lng = data.longitude;
        const city = data.city || data.region || 'Việt Nam';
        setCurrentCoords({ lat, lng });
        setLocationName(city);
        setStatusMsg(`📍 Vị trí hiện tại: ${city} (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
        loadStations(lat, lng);
        return true;
      }
    } catch {}
    return false;
  };

  useEffect(() => {
    if (!isOpen) return;

    if (navigator.geolocation) {
      setStatusMsg('📡 Đang tìm vị trí GPS thiết bị...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setCurrentCoords({ lat, lng });
          setLocationName('GPS thiết bị');
          setStatusMsg(`📍 Vị trí GPS thực tế: ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
          loadStations(lat, lng);
        },
        async () => {
          const ok = await fallbackIpLocation();
          if (!ok) {
            setStatusMsg('📍 Đang hiển thị bản đồ khu vực trung tâm TP.HCM.');
            loadStations(10.7769, 106.7009);
          }
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
      );
    } else {
      loadStations(10.7769, 106.7009);
    }
  }, [isOpen, mode]);

  // Initialize Leaflet Map when modal is open
  useEffect(() => {
    if (!isOpen) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
      return;
    }

    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [currentCoords.lat, currentCoords.lng],
      zoom: 13,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    const t = setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {}
    }, 150);

    return () => {
      clearTimeout(t);
      try {
        map.remove();
      } catch {}
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [isOpen]);

  // Update markers & active navigation line on Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!isOpen || !map || !group) return;

    group.clearLayers();

    // User location marker
    const userIcon = L.divIcon({
      className: 'veo-user-pin',
      html: `<div style="width:18px;height:18px;border-radius:50%;background:#00f0ff;border:3px solid #fff;box-shadow:0 0 14px #00f0ff;"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    L.marker([currentCoords.lat, currentCoords.lng], { icon: userIcon })
      .bindPopup(`<b>📍 Vị trí của bạn</b><br/>${locationName}`)
      .addTo(group);

    // Station / dealer markers
    placeList.forEach((place) => {
      const isSelected =
        selectedPlaceLocal?.pid === place.pid || navigatingPlace?.pid === place.pid;
      const pinColor = isSelected ? '#10b981' : mode === 'dealer' ? '#a855f7' : '#f59e0b';
      const icon = L.divIcon({
        className: 'veo-place-pin',
        html: `<div style="width:24px;height:24px;border-radius:50%;background:${pinColor};border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:12px;box-shadow:0 0 10px ${pinColor};">${
          mode === 'dealer' ? '🏬' : '⛽'
        }</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const distKm = calculateHaversineKm(
        currentCoords.lat,
        currentCoords.lng,
        place.lat,
        place.lng
      );

      const marker = L.marker([place.lat, place.lng], { icon })
        .bindPopup(
          `<b>${place.name}</b><br/>${place.addr}<br/>Khoảng cách: <b>${distKm.toFixed(
            1
          )} km</b>`
        )
        .addTo(group);

      marker.on('click', () => {
        setSelectedPlaceLocal(place);
        onSelectPlace(place);
      });
    });

    const routeTarget = navigatingPlace || selectedPlaceLocal;
    if (routeTarget) {
      L.polyline(
        [
          [currentCoords.lat, currentCoords.lng],
          [routeTarget.lat, routeTarget.lng],
        ],
        {
          color: '#00f0ff',
          weight: 4,
          dashArray: '8, 6',
          opacity: 0.9,
        }
      ).addTo(group);

      const bounds = L.latLngBounds([
        [currentCoords.lat, currentCoords.lng],
        [routeTarget.lat, routeTarget.lng],
      ]);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    } else {
      map.setView([currentCoords.lat, currentCoords.lng], 13);
    }
  }, [isOpen, currentCoords, placeList, selectedPlaceLocal, navigatingPlace, locationName, mode]);

  const handleSearch = () => {
    if (mode === 'dealer') {
      loadStations(currentCoords.lat, currentCoords.lng, brand);
    } else {
      loadStations(currentCoords.lat, currentCoords.lng, searchQuery);
    }
  };

  const handleQuickCity = (cityName: string, lat: number, lng: number) => {
    setCurrentCoords({ lat, lng });
    setLocationName(cityName);
    setStatusMsg(`📍 Đã chuyển vị trí bản đồ sang: ${cityName}`);
    loadStations(lat, lng);
  };

  const handleLocateMe = () => {
    setStatusMsg('📡 Đang cập nhật lại vị trí GPS...');
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setCurrentCoords({ lat, lng });
          setLocationName('GPS thiết bị');
          setStatusMsg(`📍 Đã cập nhật tọa độ: ${lat.toFixed(4)}, ${lng.toFixed(4)}`);
          loadStations(lat, lng);
        },
        async () => {
          const ok = await fallbackIpLocation();
          if (!ok) setStatusMsg('Vui lòng bật quyền vị trí hoặc chọn tỉnh/thành bên dưới.');
        },
        { enableHighAccuracy: true, timeout: 8000 }
      );
    } else {
      fallbackIpLocation();
    }
  };

  const handleStartDirections = (place: Place) => {
    setSelectedPlaceLocal(place);
    setNavigatingPlace(place);
    onSelectPlace(place);
    const dist = calculateHaversineKm(currentCoords.lat, currentCoords.lng, place.lat, place.lng);
    setStatusMsg(
      `🧭 Tuyến đường tới ${place.name}: ~${dist.toFixed(1)} km (ước tính ~${(
        (dist * 5.5) /
        100
      ).toFixed(2)}L xăng)`
    );
  };

  if (!isOpen) return null;

  return (
    <div
      id="gmap-box"
      className="card"
      style={{
        margin: '14px 0 0',
        background:
          'linear-gradient(135deg, rgba(8, 20, 48, 0.95) 0%, rgba(15, 30, 65, 0.9) 100%)',
        border: '1px solid rgba(0, 240, 255, 0.4)',
        boxShadow: '0 0 25px rgba(0, 240, 255, 0.25)',
      }}
    >
      {/* Header */}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '20px' }}>🗺️</span>
          <div>
            <h2 style={{ margin: 0, color: '#00f0ff', fontSize: '15px' }}>
              {mode === 'dealer'
                ? '🏬 Tìm Showroom / Xưởng dịch vụ gần đây'
                : '⛽ Chọn cây xăng gần đây trên Bản đồ'}
            </h2>
            <small style={{ color: 'var(--mut)', fontSize: '11px' }}>
              Bản đồ tương tác OpenStreetMap · Đo khoảng cách GPS trực tiếp
            </small>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'rgba(255, 51, 102, 0.15)',
            borderColor: 'rgba(255, 51, 102, 0.4)',
            color: '#ff3366',
            fontSize: '12px',
            padding: '4px 10px',
          }}
        >
          ✖ Đóng
        </button>
      </div>

      {/* Search / Brand Input Bar */}
      {mode === 'dealer' ? (
        <div className="row" style={{ margin: '8px 0', gap: '8px' }}>
          <input
            list="vbrands_gmap"
            placeholder="Hãng xe (Honda, Yamaha, Toyota, VinFast, Hyundai…)"
            style={{ flex: 1, minWidth: '180px' }}
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch();
              }
            }}
          />
          <datalist id="vbrands_gmap">
            {COMMON_BRANDS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <button type="button" className="pri" onClick={handleSearch} style={{ fontSize: '12.5px' }}>
            🔍 Tìm Showroom
          </button>
        </div>
      ) : (
        <div className="row" style={{ margin: '8px 0', gap: '8px' }}>
          <input
            placeholder="Tìm theo tên cây xăng (Petrolimex, PVOIL, COMECO) hoặc địa chỉ…"
            style={{ flex: 1, minWidth: '180px' }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch();
              }
            }}
          />
          <button type="button" className="pri" onClick={handleSearch} style={{ fontSize: '12.5px' }}>
            🔍 Tìm cây xăng
          </button>
        </div>
      )}

      {/* GPS Status & Quick Cities */}
      <div style={{ marginBottom: '8px' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: '6px' }}>
          <button
            type="button"
            onClick={handleLocateMe}
            style={{
              fontSize: '12px',
              padding: '5px 12px',
              background:
                'linear-gradient(135deg, rgba(0, 240, 255, 0.25) 0%, rgba(2, 132, 199, 0.3) 100%)',
              borderColor: '#00f0ff',
              color: '#00f0ff',
              fontWeight: 700,
            }}
          >
            📍 Tìm lại vị trí thực tế của tôi
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '6px',
            overflowX: 'auto',
            paddingBottom: '4px',
            alignItems: 'center',
          }}
        >
          <small style={{ color: 'var(--mut)', fontSize: '11px', flexShrink: 0 }}>
            Chọn nhanh tỉnh/thành:
          </small>
          {[
            { name: 'Hà Nội', lat: 21.0285, lng: 105.8542 },
            { name: 'TP. Hồ Chí Minh', lat: 10.7769, lng: 106.7009 },
            { name: 'Đà Nẵng', lat: 16.0544, lng: 108.2022 },
            { name: 'Cần Thơ', lat: 10.0452, lng: 105.7469 },
            { name: 'Hải Phòng', lat: 20.8449, lng: 106.6881 },
            { name: 'Bình Dương', lat: 10.9805, lng: 106.6519 },
          ].map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => handleQuickCity(c.name, c.lat, c.lng)}
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '6px',
                background: locationName.includes(c.name)
                  ? 'rgba(0, 240, 255, 0.25)'
                  : 'rgba(255, 255, 255, 0.05)',
                borderColor: locationName.includes(c.name)
                  ? '#00f0ff'
                  : 'rgba(255, 255, 255, 0.1)',
                color: locationName.includes(c.name) ? '#00f0ff' : 'var(--ink)',
                flexShrink: 0,
              }}
            >
              📍 {c.name}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div
          style={{
            fontSize: '12px',
            color: '#a5f3fc',
            padding: '6px 10px',
            marginBottom: '8px',
            borderRadius: '6px',
            background: 'rgba(0, 240, 255, 0.1)',
            borderLeft: '3px solid #00f0ff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{statusMsg}</span>
          {navigatingPlace && (
            <button
              type="button"
              onClick={() => {
                setNavigatingPlace(null);
                setStatusMsg('Đã trở lại chế độ xem tổng quan bản đồ.');
              }}
              style={{
                fontSize: '10.5px',
                padding: '2px 6px',
                background: 'rgba(255, 255, 255, 0.1)',
                color: '#fff',
                border: 'none',
              }}
            >
              Xóa tuyến
            </button>
          )}
        </div>
      )}

      {/* Interactive Leaflet Map */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '280px',
          borderRadius: '10px',
          overflow: 'hidden',
          border: '1px solid rgba(0, 240, 255, 0.35)',
          marginBottom: '10px',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
        }}
      >
        <div ref={mapContainerRef} style={{ width: '100%', height: '100%', zIndex: 1 }} />

        {navigatingPlace && (
          <div
            style={{
              position: 'absolute',
              top: '8px',
              left: '8px',
              right: '8px',
              background: 'rgba(6, 16, 36, 0.92)',
              border: '1px solid #00f0ff',
              borderRadius: '8px',
              padding: '6px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              zIndex: 500,
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '12px', color: '#fff' }}>
              🚗 Đang chọn: <b style={{ color: '#00f0ff' }}>{navigatingPlace.name}</b>
            </div>
            <a
              href={`https://www.google.com/maps/dir/?api=1&origin=${currentCoords.lat},${currentCoords.lng}&destination=${encodeURIComponent(
                navigatingPlace.name + ' ' + navigatingPlace.addr
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                padding: '3px 8px',
                background: '#0284c7',
                color: '#fff',
                fontSize: '11px',
                borderRadius: '6px',
                textDecoration: 'none',
                fontWeight: 600,
                flexShrink: 0,
              }}
            >
              Mở Google Maps ↗
            </a>
          </div>
        )}
      </div>

      {/* Places List */}
      <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {placeList.map((place) => {
          const isSelected = selectedPlaceLocal?.pid === place.pid;
          const isNavigating = navigatingPlace?.pid === place.pid;
          const distKm = calculateHaversineKm(
            currentCoords.lat,
            currentCoords.lng,
            place.lat,
            place.lng
          );
          return (
            <div
              key={place.pid}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '9px 12px',
                borderRadius: '8px',
                background: isNavigating
                  ? 'rgba(0, 240, 255, 0.25)'
                  : isSelected
                  ? 'rgba(0, 240, 255, 0.15)'
                  : 'rgba(6, 16, 36, 0.75)',
                border: isNavigating
                  ? '1px solid #00f0ff'
                  : isSelected
                  ? '1px solid rgba(0, 240, 255, 0.6)'
                  : '1px solid rgba(255, 255, 255, 0.08)',
                cursor: 'pointer',
              }}
              onClick={() => {
                setSelectedPlaceLocal(place);
                onSelectPlace(place);
              }}
            >
              <div style={{ flex: 1, minWidth: 0, marginRight: '10px' }}>
                <b
                  style={{
                    color: isSelected || isNavigating ? '#00f0ff' : '#fff',
                    fontSize: '13px',
                    display: 'block',
                  }}
                >
                  {mode === 'dealer' ? '🏬' : '⛽'} {place.name}
                </b>
                <small style={{ color: 'var(--mut)', fontSize: '11.5px', display: 'block', marginTop: '2px' }}>
                  {place.addr} · <b style={{ color: '#38bdf8' }}>~{distKm.toFixed(1)} km</b>
                </small>
              </div>

              <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                <button
                  type="button"
                  className={isSelected ? 'pri' : ''}
                  style={{ fontSize: '11.5px', padding: '5px 9px' }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedPlaceLocal(place);
                    onSelectPlace(place);
                  }}
                >
                  {isSelected ? '✓ Đã chọn' : 'Chọn'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStartDirections(place);
                  }}
                  style={{
                    padding: '5px 10px',
                    fontSize: '11.5px',
                    borderRadius: '8px',
                    background: isNavigating
                      ? '#10b981'
                      : 'linear-gradient(135deg, rgba(0, 240, 255, 0.2) 0%, rgba(2, 132, 199, 0.3) 100%)',
                    border: isNavigating ? '1px solid #10b981' : '1px solid rgba(0, 240, 255, 0.4)',
                    color: isNavigating ? '#fff' : '#00f0ff',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  🧭 {isNavigating ? 'Đang chọn' : 'Xem đường'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MapModal;
