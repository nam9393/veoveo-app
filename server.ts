import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = 3000;
const HOST = '0.0.0.0';

app.use(cors());
app.use(express.json());

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac']);

function parseAudioMeta(filename: string) {
  const base = filename.replace(/\.[^/.]+$/, '');
  // Clean generated hash suffix if present (e.g. _6db7d2e3)
  const cleaned = base
    .replace(/_[0-9a-f]{6,10}$/i, '')
    .replace(/__+/g, ' - ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.includes(' - ')) {
    const parts = cleaned.split(' - ');
    return {
      title: parts[0].trim() || cleaned,
      artist: parts.slice(1).join(' · ').trim() || 'Thư mục nhạc',
    };
  }

  return {
    title: cleaned || filename,
    artist: 'Thư mục nhạc',
  };
}

// Endpoint: Auto-discover MP3/audio tracks from public/assets/aistudio and public/music
app.get('/api/music/list', (_req, res) => {
  try {
    const folders = [
      { dir: path.resolve(__dirname, 'public', 'assets', 'aistudio'), urlPrefix: 'assets/aistudio' },
      { dir: path.resolve(__dirname, 'public', 'music'), urlPrefix: 'music' },
    ];

    const tracks: Array<{
      id: string;
      title: string;
      artist: string;
      filename: string;
      urlPath: string;
      source: 'folder';
    }> = [];

    const seen = new Set<string>();

    for (const folder of folders) {
      if (!fs.existsSync(folder.dir)) continue;
      const files = fs.readdirSync(folder.dir).sort((a, b) => a.localeCompare(b));
      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        if (!AUDIO_EXTENSIONS.has(ext)) continue;
        const fullPath = path.join(folder.dir, file);
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size < 1024) continue; // skip empty placeholder files

        const key = `${folder.urlPrefix}/${file}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const meta = parseAudioMeta(file);
        tracks.push({
          id: `folder_${Buffer.from(key).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`,
          title: meta.title,
          artist: meta.artist,
          filename: file,
          urlPath: `${folder.urlPrefix}/${encodeURIComponent(file)}`,
          source: 'folder',
        });
      }
    }

    res.json({ tracks });
  } catch (err: any) {
    console.warn('Music folder scan error:', err?.message || err);
    res.status(500).json({ tracks: [], error: 'Failed to read music folder' });
  }
});

// Endpoint: Check whether server-side Gemini AI is configured
app.get('/api/gemini/status', (_req, res) => {
  res.json({ available: Boolean(process.env.GEMINI_API_KEY?.trim()) });
});

// Endpoint: Parse natural Vietnamese vehicle expense/income command via Gemini 4 Hydrogen
app.post('/api/gemini/parse-command', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: 'Server Gemini API key is not configured.',
      });
    }

    const { transcript, currentOdo, vehicleName } = req.body || {};
    if (!transcript || typeof transcript !== 'string') {
      return res.status(400).json({ ok: false, error: 'Missing transcript.' });
    }

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Phân tích câu lệnh ghi chép chi phí/thu nhập xe sau đây cho xe "${vehicleName || 'Phương tiện'}" (ODO hiện tại: ${Number(currentOdo) || 0} km):
"${transcript.trim()}"`,
      config: {
        systemInstruction:
          'Bạn là bộ phân tích câu lệnh quản lý chi phí xe bằng tiếng Việt. Trích xuất chính xác loại giao dịch (fuel, service, other, income), số tiền (VNĐ, ví dụ 500k = 500000), mốc ODO, số lít, đơn giá/lít, đầy bình hay không, loại xăng (e10, e5, ron95, other), tên phụ tùng nếu bảo dưỡng, ghi chú ngắn gọn, và câu giải thích ngắn bằng tiếng Việt.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            type: { type: Type.STRING, description: 'One of: fuel, service, other, income' },
            amount: { type: Type.NUMBER, description: 'Total amount in VND (e.g. 500000)' },
            odo: { type: Type.NUMBER, description: 'Odometer km if mentioned' },
            note: { type: Type.STRING, description: 'Concise Vietnamese note' },
            price: { type: Type.NUMBER, description: 'Unit fuel price per liter in VND if mentioned' },
            liters: { type: Type.NUMBER, description: 'Fuel liters if mentioned' },
            full: { type: Type.BOOLEAN, description: 'Whether tank was filled full' },
            ft: { type: Type.STRING, description: 'Fuel type: e10, e5, ron95, or other' },
            partName: { type: Type.STRING, description: 'Part name if service' },
            explanation: { type: Type.STRING, description: 'Short Vietnamese summary' },
          },
          required: ['type', 'amount', 'note', 'explanation'],
        },
      },
    });

    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText);
    const validTypes = new Set(['fuel', 'service', 'other', 'income']);
    const normalizedType = validTypes.has(parsed.type) ? parsed.type : 'other';

    return res.json({
      ok: true,
      command: {
        type: normalizedType,
        amount: Number(parsed.amount) || 0,
        odo: parsed.odo ? Number(parsed.odo) : Number(currentOdo) || undefined,
        note: typeof parsed.note === 'string' ? parsed.note : '',
        price: parsed.price ? Number(parsed.price) : undefined,
        liters: parsed.liters ? Number(parsed.liters) : undefined,
        full: typeof parsed.full === 'boolean' ? parsed.full : true,
        ft: typeof parsed.ft === 'string' ? parsed.ft : undefined,
        partName: typeof parsed.partName === 'string' ? parsed.partName : undefined,
        explanation: typeof parsed.explanation === 'string' ? parsed.explanation : 'Đã phân tích câu lệnh.',
        source: 'gemini-ai',
      },
    });
  } catch (err: any) {
    console.warn('Gemini parse-command error:', err?.message || err);
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Không thể phân tích câu lệnh qua Gemini API.',
    });
  }
});

// Setup Vite middleware for development or serve dist for production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.use((_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`🚗 Veo Automotive App running on http://${HOST}:${PORT}`);
  });
}

startServer();
