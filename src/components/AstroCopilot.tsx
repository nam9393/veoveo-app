import React, { useState, useEffect, useRef } from 'react';
import { ParsedCommand, parseVoiceKeywordCommand } from '../utils/voiceParser';
import {
  hasGeminiApiKey,
  parseCommandWithGemini,
} from '../services/geminiService';
import { playChimeSound, playConfirmSound } from '../utils/sound';
import { Vehicle } from '../types';

interface AstroCopilotProps {
  currentVehicle: Vehicle | null;
  currentOdo: number;
  soundEnabled: boolean;
  onApplyCommand: (cmd: ParsedCommand) => void;
}

export const AstroCopilot: React.FC<AstroCopilotProps> = ({
  currentVehicle,
  currentOdo,
  soundEnabled,
  onApplyCommand,
}) => {
  // Command input voice state
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [commandInput, setCommandInput] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);

  const commandRecognitionRef = useRef<any>(null);
  const commandSilenceTimerRef = useRef<any>(null);
  const latestCommandTranscriptRef = useRef<string>('');

  const processTextCommand = async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;

    setIsProcessing(true);
    setStatusMessage('⚡ Đang phân tích câu lệnh...');

    // 1. Fast offline keyword check first
    const fastParsed = parseVoiceKeywordCommand(text, currentOdo);
    if (fastParsed && fastParsed.amount > 0) {
      playConfirmSound(soundEnabled);
      setIsProcessing(false);
      setStatusMessage(`✨ Đã tự động điền: ${fastParsed.explanation}`);
      onApplyCommand(fastParsed);
      setCommandInput('');
      setTranscript('');
      latestCommandTranscriptRef.current = '';
      return;
    }

    // 2. Deep Gemini AI parsing if API key is present
    try {
      const geminiParsed = await parseCommandWithGemini(
        text,
        currentOdo,
        currentVehicle?.name || 'Phương tiện'
      );
      if (geminiParsed && (geminiParsed.amount > 0 || geminiParsed.note)) {
        playConfirmSound(soundEnabled);
        setStatusMessage(`🚗 Đã tự động điền: ${geminiParsed.explanation || 'Đã áp dụng vào form!'}`);
        onApplyCommand(geminiParsed);
        setCommandInput('');
        setTranscript('');
        latestCommandTranscriptRef.current = '';
      } else {
        if (fastParsed) {
          playConfirmSound(soundEnabled);
          setStatusMessage(`✨ Đã tự động điền: ${fastParsed.explanation}`);
          onApplyCommand(fastParsed);
          setCommandInput('');
          setTranscript('');
          latestCommandTranscriptRef.current = '';
        } else {
          setStatusMessage(
            'Chưa rõ số tiền. Hãy nói rõ: "lệnh: đổ xăng, giá tiền: 500k" hoặc "thay nhớt 250k".'
          );
        }
      }
    } catch {
      if (fastParsed) {
        playConfirmSound(soundEnabled);
        setStatusMessage(`✨ Tự động nhận diện: ${fastParsed.explanation}`);
        onApplyCommand(fastParsed);
        setCommandInput('');
        setTranscript('');
        latestCommandTranscriptRef.current = '';
      } else {
        setStatusMessage('Đã nhận lệnh thoại, bạn có thể kiểm tra và lưu vào sổ chi tiêu.');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Setup Command Voice Recognition
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'vi-VN';

      recognition.onstart = () => {
        setIsListening(true);
        setStatusMessage('🎙️ Đang lắng nghe... Hãy nói lệnh, app sẽ tự động nhận diện và điền form khi bạn dứt câu!');
        playChimeSound(soundEnabled);
      };

      recognition.onresult = (event: any) => {
        let interimText = '';
        let finalText = '';

        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            finalText += res[0].transcript + ' ';
          } else {
            interimText += res[0].transcript;
          }
        }

        const combinedText = (finalText + interimText).trim();
        setTranscript(combinedText);
        setCommandInput(combinedText);
        latestCommandTranscriptRef.current = combinedText;

        if (commandSilenceTimerRef.current) clearTimeout(commandSilenceTimerRef.current);
        commandSilenceTimerRef.current = setTimeout(() => {
          if (latestCommandTranscriptRef.current.trim()) {
            setStatusMessage('⚡ Đã nhận diện xong câu nói, đang tự động điền form...');
            if (commandRecognitionRef.current) {
              try {
                commandRecognitionRef.current.stop();
              } catch {}
            }
            setIsListening(false);
            processTextCommand(latestCommandTranscriptRef.current);
          }
        }, 1600);
      };

      recognition.onerror = (event: any) => {
        console.warn('Speech recognition warning:', event?.error);
        if (event?.error !== 'no-speech') {
          setIsListening(false);
          setStatusMessage('Không thu được âm thanh rõ. Bạn có thể nhấn mic để nói lại.');
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      commandRecognitionRef.current = recognition;
    }

    return () => {
      if (commandSilenceTimerRef.current) clearTimeout(commandSilenceTimerRef.current);
    };
  }, [soundEnabled, currentOdo, currentVehicle?.name]);

  const handleToggleCommandMic = () => {
    if (!commandRecognitionRef.current) {
      setStatusMessage('Trình duyệt chưa hỗ trợ Web Speech API. Bạn có thể gõ trực tiếp câu lệnh.');
      return;
    }

    if (isListening) {
      if (commandSilenceTimerRef.current) clearTimeout(commandSilenceTimerRef.current);
      commandRecognitionRef.current.stop();
      setIsListening(false);
      if (latestCommandTranscriptRef.current.trim()) {
        processTextCommand(latestCommandTranscriptRef.current);
      }
    } else {
      setTranscript('');
      latestCommandTranscriptRef.current = '';
      setStatusMessage('Đang kích hoạt micro... Hãy đọc lệnh (ví dụ: "đổ xăng 500k" hoặc "thay nhớt 250k")');
      try {
        commandRecognitionRef.current.start();
      } catch {
        commandRecognitionRef.current.stop();
        setTimeout(() => {
          try {
            commandRecognitionRef.current.start();
          } catch {}
        }, 200);
      }
    }
  };

  return (
    <div
      className="card"
      style={{
        background: 'linear-gradient(145deg, rgba(10, 16, 32, 0.94), rgba(255, 255, 255, 0.02))',
        borderColor: isListening ? 'var(--acc)' : 'var(--line)',
        boxShadow: isListening ? '0 4px 20px var(--card-glow)' : undefined,
        marginBottom: '14px',
      }}
    >
      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          marginBottom: isCollapsed ? 0 : '8px',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '18px' }}>🎙️</span>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <h2 style={{ margin: 0, fontSize: '14px', color: 'var(--acc)' }}>
                Đọc Lệnh Giọng Nói Tự Điền Form
              </h2>
              <span
                style={{
                  fontSize: '10px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: hasGeminiApiKey() ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 255, 255, 0.08)',
                  color: hasGeminiApiKey() ? '#34d399' : 'var(--mut)',
                  border: `1px solid ${hasGeminiApiKey() ? '#10b981' : 'rgba(255, 255, 255, 0.15)'}`,
                }}
              >
                {hasGeminiApiKey() ? '✨ Gemini AI' : '💡 Nhận diện Offline'}
              </span>
            </div>
            {!isCollapsed && (
              <small style={{ color: 'var(--mut)', fontSize: '11px', display: 'block' }}>
                Bấm micro hoặc gõ lệnh: Tự động nhận diện chi phí và điền form khi dứt câu
              </small>
            )}
          </div>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            style={{
              fontSize: '11px',
              padding: '4px 8px',
              background: 'rgba(255, 255, 255, 0.05)',
              borderColor: 'var(--line)',
              color: 'var(--mut)',
              borderRadius: '8px',
              cursor: 'pointer',
            }}
            title={isCollapsed ? 'Mở rộng khung Ra lệnh' : 'Thu gọn khung Ra lệnh'}
          >
            {isCollapsed ? 'Mở rộng ▼' : 'Thu gọn ▲'}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>
          {/* Voice Quick Command Bar */}
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={handleToggleCommandMic}
              title={isListening ? 'Bấm để dừng và điền ngay' : 'Bật micro ra lệnh giọng nói'}
              style={{
                width: '46px',
                height: '46px',
                borderRadius: '50%',
                padding: 0,
                flexShrink: 0,
                background: isListening ? '#ef4444' : 'var(--acc)',
                borderColor: isListening ? '#f87171' : 'var(--acc)',
                boxShadow: isListening
                  ? '0 4px 14px rgba(239, 68, 68, 0.4)'
                  : '0 4px 14px var(--card-glow)',
                color: isListening ? '#fff' : 'var(--accT)',
                fontSize: '20px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              {isListening ? '⏹️' : '🎙️'}
            </button>

            <div style={{ flex: 1, position: 'relative' }}>
              <input
                type="text"
                placeholder='Đọc hoặc gõ: "lệnh: đổ xăng, giá tiền: 500k" hoặc "thay nhớt 250k"'
                value={commandInput}
                onChange={(e) => {
                  setCommandInput(e.target.value);
                  latestCommandTranscriptRef.current = e.target.value;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    processTextCommand(commandInput);
                  }
                }}
                style={{
                  width: '100%',
                  borderColor: isListening ? 'var(--acc)' : undefined,
                  paddingRight: isProcessing ? '40px' : '10px',
                }}
              />
              {isProcessing && (
                <div
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    fontSize: '14px',
                    color: 'var(--acc)',
                  }}
                >
                  ⚡
                </div>
              )}
            </div>
          </div>

          {/* Live Voice Waves & Status */}
          {isListening && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px' }}>
              <div className="voice-wave">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <span style={{ fontSize: '12.5px', color: '#00f0ff', fontStyle: 'italic' }}>
                {transcript || 'Nói tự nhiên: "lệnh: đổ xăng 500k ron95" hoặc "bảo dưỡng bugi 120k"...'}
              </span>
            </div>
          )}

          {statusMessage && !isListening && (
            <div
              style={{
                fontSize: '12px',
                color: '#a5f3fc',
                marginTop: '8px',
                padding: '4px 8px',
                borderRadius: '6px',
                background: 'rgba(0, 240, 255, 0.08)',
                borderLeft: '3px solid #00f0ff',
              }}
            >
              {statusMessage}
            </div>
          )}

          {/* Suggested Quick Commands */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>
            <small style={{ color: 'var(--mut)', alignSelf: 'center', fontSize: '11px', marginRight: '4px' }}>
              Lệnh mẫu bấm nhanh:
            </small>
            {[
              'lệnh: đổ xăng, giá tiền: 500k',
              'bảo dưỡng thay nhớt 250k',
              'đổ xăng 400k ron95',
              'rửa xe bọt tuyết 80k',
              'thu nhập chạy xe 450k',
            ].map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => {
                  setCommandInput(cmd);
                  processTextCommand(cmd);
                }}
                style={{
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: '6px',
                  background: 'rgba(6, 16, 36, 0.7)',
                  borderColor: 'rgba(0, 240, 255, 0.2)',
                  color: '#cce6ff',
                  cursor: 'pointer',
                }}
              >
                {cmd}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default AstroCopilot;
