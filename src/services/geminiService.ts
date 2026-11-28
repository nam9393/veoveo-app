import { ParsedCommand, parseVoiceKeywordCommand } from '../utils/voiceParser';

export type AIPersona = 'vy' | 'chuyen_gia' | 'tiet_kiem';

const PERSONA_KEY = 'veo_ai_persona';
const LEGACY_API_KEY = 'veo_gemini_key';

let serverGeminiAvailable: boolean | null = null;

// Check server-side Gemini availability lazily without blocking UI
export async function refreshGeminiServerStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/gemini/status');
    if (res.ok) {
      const data = await res.json();
      serverGeminiAvailable = Boolean(data?.available);
      return serverGeminiAvailable;
    }
  } catch {
    // Ignore offline / static build environments
  }
  serverGeminiAvailable = false;
  return false;
}

export function getGeminiApiKey(): string {
  try {
    return localStorage.getItem(LEGACY_API_KEY) || '';
  } catch {
    return '';
  }
}

export function setGeminiApiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(LEGACY_API_KEY, key.trim());
    } else {
      localStorage.removeItem(LEGACY_API_KEY);
    }
  } catch {}
}

export function hasGeminiApiKey(): boolean {
  if (serverGeminiAvailable !== null) {
    return serverGeminiAvailable;
  }
  return Boolean(getGeminiApiKey());
}

export function getAIPersona(): AIPersona {
  try {
    const saved = localStorage.getItem(PERSONA_KEY);
    if (saved === 'vy' || saved === 'chuyen_gia' || saved === 'tiet_kiem') {
      return saved;
    }
  } catch {}
  return 'vy';
}

export function setAIPersona(persona: AIPersona): void {
  try {
    localStorage.setItem(PERSONA_KEY, persona);
  } catch {}
}

/**
 * Parses natural Vietnamese voice/text commands into structured Entry data
 * via the server-side Gemini API endpoint (/api/gemini/parse-command),
 * with deterministic offline fallback.
 */
export async function parseCommandWithGemini(
  transcript: string,
  currentOdo: number,
  vehicleName: string
): Promise<ParsedCommand | null> {
  const clean = transcript.trim();
  if (!clean) return null;

  try {
    const res = await fetch('/api/gemini/parse-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: clean,
        currentOdo,
        vehicleName,
        persona: getAIPersona(),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.ok && data?.command) {
        serverGeminiAvailable = true;
        return {
          ...data.command,
          source: 'gemini-ai',
        } as ParsedCommand;
      }
    }
  } catch {
    // Network/static hosting fallback below
  }

  return parseVoiceKeywordCommand(clean, currentOdo);
}
