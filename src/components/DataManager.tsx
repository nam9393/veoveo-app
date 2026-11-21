import React, { useRef, useState } from 'react';
import { AppState, Vehicle } from '../types';
import { ENTRY_TYPES } from '../constants';
import { today } from '../utils/calc';
import { getStoredClientId, saveClientId } from '../utils/sync';
import {
  getGeminiApiKey,
  setGeminiApiKey,
  getAIPersona,
  setAIPersona,
  AIPersona,
} from '../services/geminiService';
import { gpsTrackingService } from '../services/gpsTrackingService';

interface DataManagerProps {
  state: AppState;
  currentVehicle: Vehicle | null;
  onAddVehicle: () => void;
  onEditVehicle: () => void;
  onDeleteVehicle: () => void;
  onMergeState: (imported: any) => void;
  onConnectDrive: () => void;
}

export const DataManager: React.FC<DataManagerProps> = ({
  state,
  currentVehicle,
  onAddVehicle,
  onEditVehicle,
  onDeleteVehicle,
  onMergeState,
  onConnectDrive,
}) => {
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [msg, setMsg] = useState(
    'Dữ liệu được bảo mật và lưu trữ an toàn trong trình duyệt thiết bị này. Hãy tải bản sao lưu định kỳ để phòng mất dữ liệu.'
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [clientId, setClientId] = useState(getStoredClientId());
  const [showCidBox, setShowCidBox] = useState(false);
  const [apiKey, setApiKeyState] = useState(getGeminiApiKey());
  const [persona, setPersonaState] = useState<AIPersona>(getAIPersona());
  const [keySavedMsg, setKeySavedMsg] = useState('');

  const handleSaveApiKey = () => {
    setGeminiApiKey(apiKey);
    setKeySavedMsg('✅ Đã lưu Google Gemini API Key thành công!');
    setTimeout(() => setKeySavedMsg(''), 3500);
  };

  const handleSelectPersona = (p: AIPersona) => {
    setPersonaState(p);
    setAIPersona(p);
  };

  const handleLoadDemoGps = () => {
    if (!currentVehicle) {
      alert('Vui lòng thêm hoặc chọn xe trước khi nạp dữ liệu mẫu!');
      return;
    }
    gpsTrackingService.populateDemoRoutes(currentVehicle.id);
    alert(`Đã nạp 4 chuyến đi mẫu cho xe ${currentVehicle.name}! Vui lòng sang tab Tổng Quan để xem.`);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDeleteClick = () => {
    if (!currentVehicle) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setDeleteArmed(false);
    onDeleteVehicle();
  };

  const handleDownloadFile = (filename: string, content: string, type: string) => {
    try {
      const blob = new Blob([content], { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setMsg(`Đã tải file ${filename}.`);
    } catch {
      setMsg('Không tải được file.');
    }
  };

  const handleExportJson = () => {
    const data = JSON.stringify(
      {
        app: 'so-xe',
        version: 1,
        exported: today(),
        vehicles: state.vehicles,
        entries: state.entries,
        parts: state.parts,
      },
      null,
      1
    );
    handleDownloadFile(`veo-app-sao-luu-${today()}.json`, data, 'application/json');
  };

  const handleExportCsv = () => {
    const q = (v: any) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const rows: (string | number)[][] = [
      ['Xe', 'Biển số', 'Ngày', 'Loại', 'Số km', 'Số lít', 'Giá/lít', 'Số tiền', 'Đầy bình', 'Cây xăng', 'Ghi chú'],
    ];

    state.entries
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .forEach((e) => {
        const v = state.vehicles.find((x) => x.id === e.v) || ({} as Vehicle);
        rows.push([
          v.name || '',
          v.plate || '',
          e.date,
          ENTRY_TYPES[e.type].label,
          e.odo || '',
          e.liters || '',
          e.price || '',
          e.amount,
          e.type === 'fuel' ? (e.full ? 'Có' : 'Không') : '',
          e.place?.name || '',
          e.note || '',
        ]);
      });

    const csvContent =
      '\ufeff' + rows.map((r) => r.map(q).join(';')).join('\r\n');
    handleDownloadFile(`veo-app-${today()}.csv`, csvContent, 'text/csv;charset=utf-8');
  };

  const handleCopyBackup = async () => {
    const txt = JSON.stringify({
      app: 'so-xe',
      version: 1,
      exported: today(),
      vehicles: state.vehicles,
      entries: state.entries,
      parts: state.parts,
    });
    try {
      await navigator.clipboard.writeText(txt);
      setMsg(
        'Đã sao chép bản sao lưu vào Clipboard. Bạn có thể dán vào file .json hoặc gửi tin nhắn an toàn.'
      );
    } catch {
      setManualOpen(true);
      setManualText(txt);
      setMsg(
        'Trình duyệt không cho sao chép tự động. Hãy chọn toàn bộ nội dung trong ô bên dưới và sao chép.'
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result as string);
        onMergeState(parsed);
        setMsg('Khôi phục dữ liệu từ file JSON thành công!');
      } catch {
        setMsg('File không hợp lệ. Hãy chọn đúng file .json do Veo App tạo ra.');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const handleShowManualData = () => {
    setManualText(
      JSON.stringify({
        app: 'so-xe',
        version: 1,
        vehicles: state.vehicles,
        entries: state.entries,
        parts: state.parts,
      })
    );
  };

  const handleRestoreFromManual = () => {
    try {
      const parsed = JSON.parse(manualText);
      onMergeState(parsed);
      setManualText('');
      setMsg('Đã khôi phục dữ liệu từ ô văn bản thành công!');
    } catch {
      setMsg('Dữ liệu không hợp lệ. Hãy dán lại toàn bộ nội dung đã sao chép.');
    }
  };

  const handleSaveClientId = () => {
    const val = clientId.trim();
    if (!val.endsWith('.apps.googleusercontent.com')) {
      setMsg('Client ID phải kết thúc bằng .apps.googleusercontent.com');
      return;
    }
    saveClientId(val);
    window.location.reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Card 1: Data Backup & Management */}
      <div className="card">
        <h2 style={{ fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
          <span>☁️</span> Quản Lý Dữ Liệu & Bản Sao Lưu
        </h2>

        {/* Action Buttons Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <button type="button" id="exp" onClick={handleExportJson} style={{ padding: '9px 12px', fontSize: '12.5px' }}>
            💾 Tải file sao lưu (.json)
          </button>

          <button type="button" id="csv" onClick={handleExportCsv} style={{ padding: '9px 12px', fontSize: '12.5px' }}>
            📊 Xuất Excel (.csv)
          </button>

          <button type="button" id="cp" onClick={handleCopyBackup} style={{ padding: '9px 12px', fontSize: '12.5px' }}>
            📋 Sao chép bản sao lưu
          </button>

          <button
            type="button"
            id="imp"
            onClick={() => fileInputRef.current?.click()}
            style={{ padding: '9px 12px', fontSize: '12.5px' }}
          >
            📂 Mở file sao lưu JSON…
          </button>

          <button
            type="button"
            id="gsign"
            className="pri"
            onClick={onConnectDrive}
            style={{ padding: '9px 12px', fontSize: '12.5px' }}
          >
            ☁️ Kết nối Google Drive
          </button>

          <button
            type="button"
            onClick={() => setShowCidBox((prev) => !prev)}
            style={{ padding: '9px 12px', fontSize: '12.5px' }}
          >
            ⚙️ Cài đặt Google Client ID
          </button>

          <input
            ref={fileInputRef}
            id="file"
            type="file"
            accept=".json,application/json"
            hidden
            onChange={handleFileChange}
          />
        </div>

        {/* Current Vehicle Manage Actions */}
        {currentVehicle && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              background: 'rgba(2, 6, 23, 0.45)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              gap: '8px',
              alignItems: 'center',
              flexWrap: 'wrap',
              marginBottom: '12px',
            }}
          >
            <span style={{ fontSize: '12px', color: 'var(--mut)' }}>
              Xe hiện tại: <b>{currentVehicle.name} ({currentVehicle.plate || 'Chưa có biển'})</b>
            </span>
            <button
              type="button"
              id="editv"
              onClick={onEditVehicle}
              style={{ padding: '5px 12px', fontSize: '11.5px' }}
            >
              ✏️ Sửa xe này
            </button>
            <button
              type="button"
              id="delv"
              onClick={handleDeleteClick}
              style={{
                padding: '5px 12px',
                fontSize: '11.5px',
                background: deleteArmed ? 'var(--out)' : 'rgba(239, 68, 68, 0.15)',
                color: deleteArmed ? '#fff' : '#f87171',
                border: '1px solid #ef4444',
              }}
            >
              {deleteArmed ? 'Bấm lần nữa để xác nhận xóa xe' : '🗑️ Xóa xe này'}
            </button>
          </div>
        )}

        {/* Status Message */}
        <p
          id="msg"
          style={{
            fontSize: '12px',
            color: '#a5f3fc',
            padding: '8px 12px',
            borderRadius: '8px',
            background: 'rgba(0, 240, 255, 0.08)',
            borderLeft: '3px solid #00f0ff',
            margin: '0 0 10px',
          }}
        >
          {msg}
        </p>

        {showCidBox && (
          <div
            id="cidbox"
            style={{
              display: 'flex',
              gap: '8px',
              marginTop: '10px',
              padding: '10px',
              borderRadius: '8px',
              background: 'rgba(0, 0, 0, 0.3)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              flexWrap: 'wrap',
            }}
          >
            <input
              id="cid"
              placeholder="Dán Google Client ID (…apps.googleusercontent.com)"
              style={{ flex: 1, minWidth: '220px', padding: '8px 10px', fontSize: '12px' }}
              aria-label="Google Client ID"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
            <button type="button" id="cidsave" className="pri" onClick={handleSaveClientId} style={{ padding: '8px 16px' }}>
              Lưu Client ID
            </button>
          </div>
        )}

        {/* Manual Backup Area Toggle */}
        <div style={{ marginTop: '10px' }}>
          <button
            type="button"
            onClick={() => setManualOpen((p) => !p)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--mut)',
              fontSize: '11.5px',
              cursor: 'pointer',
              textDecoration: 'underline',
              padding: 0,
            }}
          >
            {manualOpen ? '▲ Thu gọn ô dán dữ liệu thủ công' : '▼ Nhập/xuất dữ liệu thủ công dạng văn bản thô'}
          </button>

          {manualOpen && (
            <div style={{ marginTop: '8px' }}>
              <textarea
                id="bk"
                placeholder="Dán dữ liệu sao lưu JSON cũ vào đây để khôi phục..."
                aria-label="Dữ liệu sao lưu"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                style={{ width: '100%', minHeight: '80px', fontSize: '11.5px', padding: '8px' }}
              />
              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button type="button" id="exp2" onClick={handleShowManualData} style={{ padding: '6px 12px', fontSize: '11.5px' }}>
                  Hiện dữ liệu hiện tại
                </button>
                <button type="button" id="imp2" onClick={handleRestoreFromManual} style={{ padding: '6px 12px', fontSize: '11.5px' }}>
                  Khôi phục từ ô văn bản
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Card 2: AI Voice Command & Gemini API Configuration */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(30, 41, 59, 0.9) 100%)',
          border: '1.5px solid rgba(56, 189, 248, 0.25)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ margin: 0, fontSize: '15px', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>🤖</span> Cấu Hình Nhận Diện Lệnh Giọng Nói & Gemini AI
          </h3>
          <span
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              borderRadius: '12px',
              background: apiKey ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
              color: apiKey ? '#34d399' : '#fbbf24',
              border: `1px solid ${apiKey ? '#10b981' : '#f59e0b'}`,
            }}
          >
            {apiKey ? '● Đang dùng Gemini 1.5 Flash' : '○ Đang dùng Bộ phân tích Lệnh Offline'}
          </span>
        </div>

        <p style={{ fontSize: '12px', color: '#94a3b8', margin: '0 0 12px', lineHeight: 1.5 }}>
          Để hỗ trợ nhận diện các câu lệnh phức tạp bằng trí tuệ nhân tạo Gemini 1.5 Flash, bạn có thể dán API Key miễn phí từ{' '}
          <a
            href="https://aistudio.google.com/app/apikey"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#38bdf8', textDecoration: 'underline' }}
          >
            Google AI Studio
          </a>{' '}
          (chỉ lưu cục bộ trên thiết bị của bạn):
        </p>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
          <input
            type="password"
            placeholder="Dán Gemini API Key (AIzaSy...)"
            value={apiKey}
            onChange={(e) => setApiKeyState(e.target.value)}
            style={{
              flex: 1,
              minWidth: '220px',
              padding: '8px 12px',
              fontSize: '12px',
              borderRadius: '8px',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              background: 'rgba(0, 0, 0, 0.3)',
              color: '#fff',
            }}
          />
          <button
            type="button"
            onClick={handleSaveApiKey}
            className="pri"
            style={{ padding: '8px 16px', fontSize: '12px', borderRadius: '8px', whiteSpace: 'nowrap' }}
          >
            💾 Lưu API Key
          </button>
          {apiKey && (
            <button
              type="button"
              onClick={() => {
                setApiKeyState('');
                setGeminiApiKey('');
                setKeySavedMsg('Đã xóa API Key!');
                setTimeout(() => setKeySavedMsg(''), 2500);
              }}
              style={{
                padding: '8px 12px',
                fontSize: '12px',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.15)',
                color: '#f87171',
                border: '1px solid #ef4444',
              }}
            >
              Xóa Key
            </button>
          )}
        </div>

        {keySavedMsg && (
          <div style={{ fontSize: '12px', color: '#10b981', marginBottom: '10px', fontWeight: 600 }}>
            {keySavedMsg}
          </div>
        )}

        {/* Demo GPS Data Loader */}
        <div style={{ marginTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <b style={{ fontSize: '12.5px', color: '#f8fafc' }}>📍 Dữ liệu GPS hành trình mẫu</b>
              <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                Nạp 4 chuyến đi mẫu (Quận 1, Landmark 81, Tân Sơn Nhất, Sala) cho xe đang chọn để xem mô phỏng GPS.
              </div>
            </div>
            <button
              type="button"
              onClick={handleLoadDemoGps}
              style={{
                padding: '6px 14px',
                fontSize: '11.5px',
                borderRadius: '8px',
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                color: '#f8fafc',
                cursor: 'pointer',
              }}
            >
              + Nạp chuyến đi mẫu
            </button>
          </div>
        </div>
      </div>

      {/* Card 3: Download Source Code & Web Distribution */}
      <div className="card">
        <h3 style={{ margin: '0 0 10px', fontSize: '15px', color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span>📦</span> Tải Mã Nguồn & Bản Web Đóng Gói
        </h3>
        <p style={{ fontSize: '12px', color: 'var(--mut)', margin: '0 0 12px', lineHeight: 1.5 }}>
          Bạn có thể tải gói ZIP mã nguồn TypeScript hoặc gói web tĩnh đóng gói sẵn để triển khai lên máy chủ riêng hoặc lưu trữ dự phòng:
        </p>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <a
            href="./veoveo-app-source.zip"
            download="veoveo-app-source.zip"
            className="pri"
            style={{
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '8px',
              fontSize: '12.5px',
            }}
          >
            📦 Tải Toàn Bộ Mã Nguồn (.ZIP)
          </a>

          <a
            href="./veoveo-app-web-dist.zip"
            download="veoveo-app-web-dist.zip"
            style={{
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 14px',
              borderRadius: '8px',
              fontSize: '12.5px',
              background: 'rgba(245, 158, 11, 0.15)',
              border: '1px solid var(--acc)',
              color: 'var(--acc)',
              fontWeight: 700,
            }}
          >
            🚀 Tải Bản Web Tĩnh Build Sẵn (.ZIP)
          </a>
        </div>
      </div>
    </div>
  );
};

export default DataManager;
