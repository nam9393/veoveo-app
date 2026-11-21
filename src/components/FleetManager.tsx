import React, { useState, useMemo } from 'react';
import { Vehicle, Entry, Part, AppState } from '../types';
import { curOdoOf } from '../utils/calc';

interface FleetManagerProps {
  vehicles: Vehicle[];
  entries: Entry[];
  parts: Part[];
  onSelectVehicle: (id: string) => void;
  onNavigateTab: (tab: 'dashboard' | 'entry') => void;
  onAddVehicle: () => void;
  onEditVehicle: (v: Vehicle) => void;
  onDeleteVehicle: (id: string) => void;
  onBatchUpdateState: (newState: AppState) => void;
}

export const FleetManager: React.FC<FleetManagerProps> = ({
  vehicles,
  entries,
  parts,
  onSelectVehicle,
  onNavigateTab,
  onAddVehicle,
  onEditVehicle,
  onDeleteVehicle,
  onBatchUpdateState,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [fleetNotice, setFleetNotice] = useState<string | null>(null);

  // Compute metrics for each vehicle
  const vehicleStats = useMemo(() => {
    return vehicles.map((v) => {
      const vEntries = entries.filter((e) => e.v === v.id);
      const vParts = parts.filter((p) => p.v === v.id);
      const curOdo = curOdoOf(v.id, vehicles, entries);

      // Total spent
      const totalCost = vEntries
        .filter((e) => e.type !== 'income')
        .reduce((sum, e) => sum + (e.amount || 0), 0);

      // Latest fuel level estimation (% remaining in tank)
      const lastFuelEntry = vEntries
        .filter((e) => e.type === 'fuel')
        .sort((a, b) => b.date.localeCompare(a.date))[0];

      let fuelPercent = 85;
      if (lastFuelEntry) {
        if (lastFuelEntry.full) {
          fuelPercent = 95;
        } else if (v.tank && lastFuelEntry.liters) {
          fuelPercent = Math.min(100, Math.round((lastFuelEntry.liters / v.tank) * 100));
        }
      }

      // Check maintenance status
      let urgentPartsCount = 0;
      let nearPartsCount = 0;
      vParts.forEach((p) => {
        const dueOdo = p.odo + p.km;
        if (curOdo >= dueOdo) {
          urgentPartsCount++;
        } else if (dueOdo - curOdo <= 500) {
          nearPartsCount++;
        }
      });

      let healthStatus: 'good' | 'warning' | 'urgent' = 'good';
      if (urgentPartsCount > 0) healthStatus = 'urgent';
      else if (nearPartsCount > 0 || fuelPercent <= 25) healthStatus = 'warning';

      return {
        vehicle: v,
        curOdo,
        totalCost,
        entryCount: vEntries.length,
        fuelPercent,
        urgentPartsCount,
        nearPartsCount,
        healthStatus,
      };
    });
  }, [vehicles, entries, parts]);

  // Overall Fleet KPI summary
  const fleetSummary = useMemo(() => {
    const totalVehicles = vehicles.length;
    const totalFleetCost = vehicleStats.reduce((sum, s) => sum + s.totalCost, 0);
    const urgentCount = vehicleStats.filter((s) => s.healthStatus === 'urgent').length;
    const warningCount = vehicleStats.filter((s) => s.healthStatus === 'warning').length;
    const lowFuelCount = vehicleStats.filter((s) => s.fuelPercent <= 25).length;
    const activeCount = vehicleStats.filter((s) => s.healthStatus === 'good').length;

    // Average odometer
    const avgOdo =
      totalVehicles > 0
        ? Math.round(vehicleStats.reduce((sum, s) => sum + s.curOdo, 0) / totalVehicles)
        : 0;

    return {
      totalVehicles,
      totalFleetCost,
      urgentCount,
      warningCount,
      lowFuelCount,
      activeCount,
      avgOdo,
    };
  }, [vehicleStats, vehicles.length]);

  // Filtered vehicles
  const filteredVehicles = useMemo(() => {
    return vehicleStats.filter((item) => {
      const v = item.vehicle;
      const term = searchTerm.toLowerCase().trim();
      const matchSearch =
        !term ||
        v.name.toLowerCase().includes(term) ||
        (v.plate && v.plate.toLowerCase().includes(term)) ||
        (v.driverName && v.driverName.toLowerCase().includes(term)) ||
        (v.department && v.department.toLowerCase().includes(term));

      const matchCategory =
        filterCategory === 'all' || v.category === filterCategory;

      const matchStatus =
        filterStatus === 'all' ||
        (filterStatus === 'urgent' && item.healthStatus === 'urgent') ||
        (filterStatus === 'warning' && item.healthStatus === 'warning') ||
        (filterStatus === 'lowFuel' && item.fuelPercent <= 25) ||
        (filterStatus === 'good' && item.healthStatus === 'good');

      return matchSearch && matchCategory && matchStatus;
    });
  }, [vehicleStats, searchTerm, filterCategory, filterStatus]);

  // Helper to load 10 or 20 Demo Fleet
  const handleLoadDemoFleet = (count: 10 | 20) => {
    const demoVehiclesRaw: Array<{
      name: string;
      plate: string;
      odo: number;
      tank: number;
      cons: number;
      brand: string;
      category: 'car' | 'suv' | 'truck' | 'motorcycle';
      driverName: string;
      driverPhone: string;
      department: string;
    }> = [
      { name: 'Ford Transit 16 Chỗ', plate: '51B-128.45', odo: 68500, tank: 80, cons: 9.5, brand: 'Ford', category: 'car', driverName: 'Trần Văn Hùng', driverPhone: '0903123456', department: 'Đưa đón nhân viên' },
      { name: 'Hyundai Porter H150 1.5T', plate: '50H-882.19', odo: 42100, tank: 65, cons: 8.5, brand: 'Hyundai', category: 'truck', driverName: 'Nguyễn Văn Nam', driverPhone: '0912345678', department: 'Kho vận & Giao hàng' },
      { name: 'Toyota Fortuner 2.4G', plate: '51A-993.42', odo: 51200, tank: 80, cons: 7.8, brand: 'Toyota', category: 'suv', driverName: 'Lê Hoàng Cường', driverPhone: '0933445566', department: 'Ban Giám Đốc' },
      { name: 'Isuzu QKR 270 2.8T', plate: '50H-712.33', odo: 84300, tank: 100, cons: 11.2, brand: 'Isuzu', category: 'truck', driverName: 'Phạm Minh Tuấn', driverPhone: '0988776655', department: 'Vận chuyển liên tỉnh' },
      { name: 'Kia Carnival 2.2D', plate: '51K-456.78', odo: 29400, tank: 72, cons: 7.2, brand: 'Kia', category: 'suv', driverName: 'Vũ Đức Thịnh', driverPhone: '0977112233', department: 'Đón tiếp đối tác VIP' },
      { name: 'Toyota Innova Cross', plate: '51A-338.90', odo: 38900, tank: 52, cons: 6.5, brand: 'Toyota', category: 'car', driverName: 'Đặng Quốc Bảo', driverPhone: '0966554433', department: 'Phòng Dự án & Công trình' },
      { name: 'Ford Ranger Wildtrak 4x4', plate: '51D-891.24', odo: 59700, tank: 80, cons: 8.8, brand: 'Ford', category: 'suv', driverName: 'Bùi Thế Anh', driverPhone: '0944112299', department: 'Khảo sát hiện trường' },
      { name: 'Honda City RS', plate: '51H-671.12', odo: 31500, tank: 40, cons: 5.6, brand: 'Honda', category: 'car', driverName: 'Nguyễn Thùy Linh', driverPhone: '0908889999', department: 'Phòng Kinh Doanh 1' },
      { name: 'Hyundai Mighty EX8 7.5T', plate: '50H-554.89', odo: 112000, tank: 100, cons: 14.5, brand: 'Hyundai', category: 'truck', driverName: 'Hoàng Văn Dũng', driverPhone: '0911223344', department: 'Kho vận & Phân phối' },
      { name: 'Mitsubishi Xpander AT', plate: '51K-223.11', odo: 45800, tank: 45, cons: 6.8, brand: 'Mitsubishi', category: 'car', driverName: 'Phan Tuấn Kiệt', driverPhone: '0938112233', department: 'Phòng Kỹ thuật & Hỗ trợ' },
      // Extra 10 vehicles for 20-vehicle fleet
      { name: 'Ford Transit Limousine 10C', plate: '51B-902.14', odo: 41200, tank: 80, cons: 9.8, brand: 'Ford', category: 'car', driverName: 'Đỗ Hữu Nghĩa', driverPhone: '0901223344', department: 'Tuyến VIP Cần Thơ' },
      { name: 'Hino 300 Series 3.5T', plate: '50H-631.90', odo: 98400, tank: 100, cons: 12.0, brand: 'Isuzu', category: 'truck', driverName: 'Cao Văn Lộc', driverPhone: '0978998877', department: 'Logistics Miền Tây' },
      { name: 'Toyota Camry 2.5Q', plate: '51A-777.89', odo: 23100, tank: 60, cons: 7.5, brand: 'Toyota', category: 'car', driverName: 'Mai Trọng Tấn', driverPhone: '0919223344', department: 'Chủ Tịch HĐQT' },
      { name: 'Mazda CX-5 2.0 Premium', plate: '51H-441.29', odo: 36700, tank: 56, cons: 7.3, brand: 'Mazda', category: 'suv', driverName: 'Lý Quốc Huy', driverPhone: '0966778899', department: 'Giám Đốc Marketing' },
      { name: 'Suzuki Carry Pro 940kg', plate: '50D-119.82', odo: 54100, tank: 43, cons: 6.2, brand: 'Suzuki', category: 'truck', driverName: 'Trịnh Văn Phát', driverPhone: '0909112244', department: 'Giao hàng nội ô TP.HCM' },
      { name: 'Hyundai Solati 16 Chỗ', plate: '51B-883.21', odo: 73200, tank: 75, cons: 10.2, brand: 'Hyundai', category: 'car', driverName: 'Võ Minh Trí', driverPhone: '0944556677', department: 'Đưa đón chuyên gia' },
      { name: 'Isuzu D-Max Type Z 4x4', plate: '51D-332.88', odo: 48900, tank: 76, cons: 7.9, brand: 'Isuzu', category: 'suv', driverName: 'Đoàn Hùng Cường', driverPhone: '0988112233', department: 'Bảo hành lưu động' },
      { name: 'Toyota Vios 1.5G', plate: '51H-992.34', odo: 58900, tank: 42, cons: 5.8, brand: 'Toyota', category: 'car', driverName: 'Hà Văn Sang', driverPhone: '0933778899', department: 'Phòng Kinh Doanh 2' },
      { name: 'Hyundai Accent 1.4 AT', plate: '51K-114.77', odo: 33400, tank: 45, cons: 5.9, brand: 'Hyundai', category: 'car', driverName: 'Tô Thanh Hải', driverPhone: '0918776655', department: 'Hành chính & Pháp chế' },
      { name: 'Kia K250 2.4T', plate: '50H-441.65', odo: 76500, tank: 65, cons: 9.0, brand: 'Kia', category: 'truck', driverName: 'Dương Văn Long', driverPhone: '0966332211', department: 'Kho vận Đồng Nai' },
    ];

    const slice = demoVehiclesRaw.slice(0, count);
    const newVehicles: Vehicle[] = slice.map((item, idx) => ({
      id: `fleet-veh-${Date.now()}-${idx + 1}`,
      name: item.name,
      plate: item.plate,
      odo: item.odo,
      tank: item.tank,
      cons: item.cons,
      brand: item.brand,
      category: item.category,
      driverName: item.driverName,
      driverPhone: item.driverPhone,
      department: item.department,
      fleetStatus: idx % 6 === 0 ? 'maintenance' : 'active',
      u: Date.now(),
    }));

    // Create realistic entries and parts for the fleet
    const newEntries: Entry[] = [];
    const newParts: Part[] = [];
    const now = new Date();

    newVehicles.forEach((v, vIdx) => {
      // 2-3 fuel entries per vehicle
      newEntries.push({
        id: `e-fuel-${v.id}-1`,
        v: v.id,
        type: 'fuel',
        date: new Date(now.getTime() - (vIdx * 2 + 1) * 86400000).toISOString().slice(0, 10),
        odo: (v.odo || 50000) - 450,
        amount: Math.round(((v.tank || 60) * 0.7 * 23500) / 1000) * 1000,
        liters: Math.round((v.tank || 60) * 0.7 * 10) / 10,
        price: 23500,
        full: true,
        note: 'Đổ xăng định kỳ tuyến đường',
        u: Date.now(),
      });

      newEntries.push({
        id: `e-fuel-${v.id}-2`,
        v: v.id,
        type: 'fuel',
        date: new Date(now.getTime() - (vIdx + 1) * 86400000).toISOString().slice(0, 10),
        odo: v.odo || 50000,
        amount: Math.round(((v.tank || 60) * 0.6 * 23500) / 1000) * 1000,
        liters: Math.round((v.tank || 60) * 0.6 * 10) / 10,
        price: 23500,
        full: true,
        note: 'Tiếp nhiên liệu xuất bến',
        u: Date.now(),
      });

      // Essential parts
      const odo = v.odo || 50000;
      newParts.push({
        id: `part-${v.id}-oil`,
        v: v.id,
        name: 'Dầu nhớt động cơ',
        km: 5000,
        mo: 6,
        odo: odo - (vIdx % 3 === 0 ? 5100 : 2500), // Some vehicles are overdue
        date: new Date(now.getTime() - 40 * 86400000).toISOString().slice(0, 10),
        pct: vIdx % 3 === 0 ? 0 : 50,
        u: Date.now(),
      });

      newParts.push({
        id: `part-${v.id}-filter`,
        v: v.id,
        name: 'Lọc gió & Lọc dầu',
        km: 10000,
        mo: 12,
        odo: odo - 4000,
        date: new Date(now.getTime() - 70 * 86400000).toISOString().slice(0, 10),
        pct: 60,
        u: Date.now(),
      });
    });

    onBatchUpdateState({
      vehicles: newVehicles,
      entries: newEntries,
      parts: newParts,
      cur: newVehicles[0].id,
      tomb: {},
    });

    setFleetNotice(`🎉 Đã nạp thành công đội xe công ty gồm ${count} xe chuyên nghiệp kèm tài xế & nhật ký!`);
    setTimeout(() => setFleetNotice(null), 5000);
  };

  // Export fleet summary to CSV
  const handleExportFleetCsv = () => {
    const q = (v: any) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows: (string | number)[][] = [
      [
        'STT',
        'Tên Phương Tiện',
        'Biển Số Xe',
        'Phân Loại',
        'Tài Xế Phụ Trách',
        'Số Điện Thoại',
        'Phòng Ban',
        'Odo Hiện Tại (km)',
        'Dung Tích Bình (L)',
        'Mức Xăng Ước Tính (%)',
        'Tổng Chi Phí Đã Ghi (VNĐ)',
        'Tình Trạng Kỹ Thuật',
      ],
    ];

    vehicleStats.forEach((item, idx) => {
      const v = item.vehicle;
      const statusStr =
        item.healthStatus === 'urgent'
          ? 'Cần bảo dưỡng ngay'
          : item.healthStatus === 'warning'
          ? 'Cảnh báo / Sắp đến hạn'
          : 'Hoạt động tốt';

      rows.push([
        idx + 1,
        v.name,
        v.plate || 'Chưa có biển',
        v.category === 'truck' ? 'Xe tải' : v.category === 'suv' ? 'SUV / Bán tải' : 'Xe con',
        v.driverName || 'Chưa phân công',
        v.driverPhone || '',
        v.department || 'Đội xe chung',
        item.curOdo,
        v.tank || 50,
        `${item.fuelPercent}%`,
        item.totalCost,
        statusStr,
      ]);
    });

    const csvContent =
      '\ufeff' + rows.map((r) => r.map(q).join(';')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bao-cao-doi-xe-veo-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Notice Banner */}
      {fleetNotice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'rgba(16, 185, 129, 0.25)',
            border: '1.5px solid #10b981',
            color: '#34d399',
            fontWeight: 700,
            fontSize: '13px',
            textAlign: 'center',
            boxShadow: '0 4px 16px rgba(16, 185, 129, 0.3)',
          }}
        >
          {fleetNotice}
        </div>
      )}

      {/* Fleet Hero Header & KPI Cards */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)',
          borderColor: 'rgba(56, 189, 248, 0.3)',
          boxShadow: '0 12px 36px rgba(0, 0, 0, 0.6)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            paddingBottom: '12px',
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>🏢</span> Trung Tâm Quản Lý & Giám Sát Đội Xe Doanh Nghiệp
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--mut)', marginTop: '2px' }}>
              Theo dõi tình trạng nhiên liệu, chu kỳ bảo dưỡng, chi phí và tài xế toàn đội xe (10 - 20 xe)
            </div>
          </div>

          {/* Quick Actions Group */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => handleLoadDemoFleet(10)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                border: 'none',
                color: '#fff',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: '0 2px 8px rgba(2, 132, 199, 0.4)',
              }}
              title="Tạo nhanh đội xe công ty gồm 10 phương tiện thực tế"
            >
              <span>⚡</span> Nạp Đội Xe Mẫu (10 Xe)
            </button>

            <button
              type="button"
              onClick={() => handleLoadDemoFleet(20)}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
                border: 'none',
                color: '#fff',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: '0 2px 8px rgba(139, 92, 246, 0.4)',
              }}
              title="Tạo nhanh đội xe doanh nghiệp vận tải quy mô lớn (20 phương tiện)"
            >
              <span>🚀</span> Nạp Đội Xe Lớn (20 Xe)
            </button>

            <button
              type="button"
              onClick={handleExportFleetCsv}
              disabled={vehicles.length === 0}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.15)',
                border: '1px solid #10b981',
                color: '#34d399',
                fontSize: '12px',
                fontWeight: 700,
                cursor: vehicles.length > 0 ? 'pointer' : 'not-allowed',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title="Xuất bảng đối soát chi phí đội xe ra file Excel (.CSV)"
            >
              <span>📊</span> Xuất Excel Báo Cáo
            </button>

            <button
              type="button"
              onClick={onAddVehicle}
              className="pri"
              style={{ padding: '7px 12px', fontSize: '12px', borderRadius: '8px' }}
            >
              + Thêm xe mới
            </button>
          </div>
        </div>

        {/* Fleet KPI Numbers Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
            gap: '10px',
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>Quy mô đội xe</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#38bdf8', marginTop: '2px' }}>
              {fleetSummary.totalVehicles} <span style={{ fontSize: '12px', fontWeight: 500 }}>xe</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>🟢 Sẵn sàng</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#10b981', marginTop: '2px' }}>
              {fleetSummary.activeCount} <span style={{ fontSize: '12px', fontWeight: 500 }}>xe</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>🔴 Quá hạn bảo dưỡng</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#f87171', marginTop: '2px' }}>
              {fleetSummary.urgentCount} <span style={{ fontSize: '12px', fontWeight: 500 }}>xe</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(245, 158, 11, 0.2)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>⛽ Xăng dưới 25%</div>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#fbbf24', marginTop: '2px' }}>
              {fleetSummary.lowFuelCount} <span style={{ fontSize: '12px', fontWeight: 500 }}>xe</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>Tổng chi phí đội</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#fef08a', marginTop: '2px' }}>
              {fleetSummary.totalFleetCost.toLocaleString('vi-VN')} <span style={{ fontSize: '11px', fontWeight: 500 }}>đ</span>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.5)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div style={{ fontSize: '11px', color: 'var(--mut)', textTransform: 'uppercase' }}>ODO trung bình</div>
            <div style={{ fontSize: '18px', fontWeight: 800, color: '#e2e8f0', marginTop: '2px' }}>
              {fleetSummary.avgOdo.toLocaleString('vi-VN')} <span style={{ fontSize: '11px', fontWeight: 500 }}>km</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Toolbar */}
      <div
        className="card"
        style={{
          padding: '12px 16px',
          background: 'rgba(15, 23, 42, 0.85)',
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: '220px', position: 'relative' }}>
          <input
            type="text"
            placeholder="🔍 Tìm kiếm theo Biển số, Tên xe, Tên tài xế hoặc Phòng ban..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', padding: '8px 12px', fontSize: '12.5px' }}
          />
        </div>

        {/* Filter Category */}
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          style={{ padding: '8px 12px', fontSize: '12px', minWidth: '130px' }}
        >
          <option value="all">Tất cả loại xe</option>
          <option value="car">Xe con (4 - 7 chỗ)</option>
          <option value="suv">SUV & Bán tải</option>
          <option value="truck">Xe tải & Xe chuyên dụng</option>
        </select>

        {/* Filter Status */}
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          style={{ padding: '8px 12px', fontSize: '12px', minWidth: '140px' }}
        >
          <option value="all">Tất cả trạng thái</option>
          <option value="urgent">🔴 Cần bảo dưỡng</option>
          <option value="warning">🟡 Cảnh báo hạn / Xăng</option>
          <option value="lowFuel">⛽ Nhiên liệu thấp</option>
          <option value="good">🟢 Hoạt động tốt</option>
        </select>

        <span style={{ fontSize: '12px', color: 'var(--mut)', whiteSpace: 'nowrap' }}>
          Hiển thị: <b>{filteredVehicles.length}</b>/{vehicles.length} xe
        </span>
      </div>

      {/* Fleet Vehicles Grid */}
      {filteredVehicles.length === 0 ? (
        <div
          className="card"
          style={{
            textAlign: 'center',
            padding: '36px 20px',
            color: 'var(--mut)',
            background: 'rgba(15, 23, 42, 0.6)',
          }}
        >
          <div style={{ fontSize: '36px', marginBottom: '8px' }}>🚗</div>
          <div style={{ fontSize: '15px', color: '#f8fafc', fontWeight: 600 }}>Không tìm thấy xe nào phù hợp</div>
          <p style={{ fontSize: '12.5px', maxWidth: '400px', margin: '6px auto 16px' }}>
            Hãy thử tìm bằng từ khóa khác hoặc bấm nạp nhanh 10 xe / 20 xe công ty để bắt đầu theo dõi.
          </p>
          <button
            type="button"
            onClick={() => handleLoadDemoFleet(10)}
            className="pri"
            style={{ padding: '8px 16px', fontSize: '12.5px' }}
          >
            ⚡ Nạp nhanh Đội Xe 10 Xe Mẫu
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '14px',
          }}
        >
          {filteredVehicles.map(({ vehicle: v, curOdo, totalCost, fuelPercent, urgentPartsCount, nearPartsCount, healthStatus }) => {
            const statusBadgeColor =
              healthStatus === 'urgent' ? '#ef4444' : healthStatus === 'warning' ? '#f59e0b' : '#10b981';

            const statusText =
              healthStatus === 'urgent'
                ? `🔴 Có ${urgentPartsCount} linh kiện quá hạn!`
                : healthStatus === 'warning'
                ? `🟡 Cảnh báo: Sắp đến hạn / Xăng thấp`
                : `🟢 Bình thường (Sẵn sàng)`;

            const categoryIcon =
              v.category === 'truck' ? '🚛' : v.category === 'suv' ? '🚙' : '🚗';

            return (
              <div
                key={v.id}
                className="card"
                style={{
                  margin: 0,
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  background: 'linear-gradient(145deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.85) 100%)',
                  border: `1.5px solid ${statusBadgeColor}44`,
                  boxShadow: '0 6px 20px rgba(0, 0, 0, 0.5)',
                  transition: 'transform 0.15s ease, border-color 0.15s ease',
                }}
              >
                <div>
                  {/* Card Header: Name, Plate, Status Badge */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div style={{ minWidth: 0, flex: 1, paddingRight: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '18px' }}>{categoryIcon}</span>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: '14.5px',
                            color: '#f8fafc',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {v.name}
                        </h3>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '3px' }}>
                        <span
                          style={{
                            fontFamily: 'monospace',
                            fontSize: '12px',
                            fontWeight: 800,
                            color: '#fbbf24',
                            background: 'rgba(245, 158, 11, 0.15)',
                            padding: '1px 6px',
                            borderRadius: '4px',
                            border: '1px solid rgba(245, 158, 11, 0.3)',
                          }}
                        >
                          {v.plate || 'Chưa có biển'}
                        </span>
                        {v.department && (
                          <span style={{ fontSize: '11px', color: 'var(--mut)' }}>
                            • {v.department}
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      style={{
                        fontSize: '10px',
                        padding: '2px 7px',
                        borderRadius: '10px',
                        fontWeight: 700,
                        background: `${statusBadgeColor}20`,
                        color: statusBadgeColor,
                        border: `1px solid ${statusBadgeColor}50`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {statusText}
                    </span>
                  </div>

                  {/* Driver Information Card */}
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(2, 6, 23, 0.5)',
                      border: '1px solid rgba(255, 255, 255, 0.06)',
                      fontSize: '11.5px',
                      marginBottom: '10px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ color: 'var(--mut)', fontSize: '10px' }}>TÀI XẾ PHỤ TRÁCH</div>
                      <b style={{ color: '#f8fafc' }}>{v.driverName || 'Chưa phân công'}</b>
                    </div>
                    {v.driverPhone && (
                      <a
                        href={`tel:${v.driverPhone}`}
                        style={{
                          color: '#38bdf8',
                          textDecoration: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          background: 'rgba(56, 189, 248, 0.15)',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontWeight: 600,
                        }}
                        title={`Gọi tài xế ${v.driverName}`}
                      >
                        📞 {v.driverPhone}
                      </a>
                    )}
                  </div>

                  {/* Gauges & Telemetry Bar */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
                    <div style={{ background: 'rgba(0, 0, 0, 0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                      <span style={{ fontSize: '10px', color: 'var(--mut)' }}>ODO HIỆN TẠI</span>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#38bdf8' }}>
                        {curOdo.toLocaleString('vi-VN')} <span style={{ fontSize: '10px', color: 'var(--mut)' }}>km</span>
                      </div>
                    </div>

                    <div style={{ background: 'rgba(0, 0, 0, 0.25)', padding: '6px 8px', borderRadius: '6px' }}>
                      <span style={{ fontSize: '10px', color: 'var(--mut)' }}>TỔNG CHI PHÍ</span>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#fef08a' }}>
                        {totalCost.toLocaleString('vi-VN')} <span style={{ fontSize: '10px', color: 'var(--mut)' }}>đ</span>
                      </div>
                    </div>
                  </div>

                  {/* Fuel Tank Level Bar */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '3px' }}>
                      <span style={{ color: 'var(--mut)' }}>Mức nhiên liệu:</span>
                      <b style={{ color: fuelPercent <= 25 ? '#ef4444' : '#10b981' }}>{fuelPercent}%</b>
                    </div>
                    <div style={{ width: '100%', height: '6px', background: 'rgba(255, 255, 255, 0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${fuelPercent}%`,
                          height: '100%',
                          background:
                            fuelPercent <= 25
                              ? 'linear-gradient(90deg, #ef4444, #f97316)'
                              : 'linear-gradient(90deg, #10b981, #06b6d4)',
                          borderRadius: '3px',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Card Actions Footer */}
                <div
                  style={{
                    display: 'flex',
                    gap: '6px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    paddingTop: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectVehicle(v.id);
                      onNavigateTab('dashboard');
                    }}
                    style={{
                      flex: 1,
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)',
                      border: 'none',
                      color: '#fff',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                    }}
                    title="Mở bảng điều khiển chi tiết và bình xăng 3D của xe này"
                  >
                    🚗 Tổng Quan
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectVehicle(v.id);
                      onNavigateTab('entry');
                    }}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: 'rgba(16, 185, 129, 0.15)',
                      border: '1px solid #10b981',
                      color: '#34d399',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                    title="Ghi chi phí (đổ xăng, bảo dưỡng) cho xe này"
                  >
                    ⚡ Ghi Chép
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditVehicle(v)}
                    style={{
                      padding: '6px 8px',
                      borderRadius: '8px',
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      color: 'var(--mut)',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                    }}
                    title="Sửa thông tin xe & tài xế"
                  >
                    ✏️
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`Bạn có chắc chắn muốn xóa xe "${v.name} (${v.plate})"?`)) {
                        onDeleteVehicle(v.id);
                      }
                    }}
                    style={{
                      padding: '6px 8px',
                      borderRadius: '8px',
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid #ef4444',
                      color: '#f87171',
                      fontSize: '11.5px',
                      cursor: 'pointer',
                    }}
                    title="Xóa xe này khỏi đội"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FleetManager;
