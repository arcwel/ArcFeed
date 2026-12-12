import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type UiLayout = 'bento_spatial' | 'studio_slate';
export type MotionStyle = 'aurora' | 'card_sheen' | 'mesh_grid';

const LAYOUT_STORAGE_KEY = 'arcfeed_ui_layout';
const MOTION_ENABLED_KEY = 'arcfeed_motion_enabled';
const MOTION_STYLE_KEY = 'arcfeed_motion_style';
const BOT_AVATAR_PREFIX = 'arcfeed_bot_avatars_';

export const MOTION_STYLE_OPTIONS: ReadonlyArray<{
  id: MotionStyle;
  name: string;
  tagline: string;
}> = [
  {
    id: 'aurora',
    name: 'Ambient Aurora',
    tagline: 'Slow-drifting top glow & gentle card lift (GPU-only)',
  },
  {
    id: 'card_sheen',
    name: 'Tactile Card Sheen',
    tagline: 'Diagonal glass sheen on card hover with crisp specular edge',
  },
  {
    id: 'mesh_grid',
    name: 'Pulse Grid',
    tagline: 'Subtle dot-matrix backdrop with whisper-quiet ambient pulse',
  },
];

export const UI_LAYOUT_OPTIONS: ReadonlyArray<{
  id: UiLayout;
  name: string;
  tagline: string;
  description: string;
  defaultLabel?: string;
  swatches: {
    canvas: string;
    surface: string;
    inset: string;
    accent: string;
    border: string;
  };
}> = [
  {
    id: 'bento_spatial',
    name: 'Bento Spatial',
    tagline: 'Floating obsidian Bento grid & violet accents',
    description:
      'Pure obsidian #07080A canvas, borderless floating navigation, rounded 20px modular Bento tiles, high-contrast white channel pills, violet decision trays, and floating mobile dock.',
    defaultLabel: 'Default',
    swatches: {
      canvas: '#07080A',
      surface: '#111318',
      inset: '#0B0D11',
      accent: '#8B5CF6',
      border: 'rgba(255, 255, 255, 0.14)',
    },
  },
  {
    id: 'studio_slate',
    name: 'Studio Slate',
    tagline: 'Architectural slate workbench & cobalt bands',
    description:
      'Rich blue-slate #0D1526 command workbench with a full-width top bar, crisp rail dividers, sharp 10px cards with tinted header/footer bands, ledger tables, and electric cobalt accents.',
    swatches: {
      canvas: '#0D1526',
      surface: '#152036',
      inset: '#0A111F',
      accent: '#3B82F6',
      border: 'rgba(148, 163, 184, 0.28)',
    },
  },
];

export function getStoredUiLayout(): UiLayout {
  if (typeof window === 'undefined') return 'bento_spatial';
  try {
    // One look since the AI Studio redesign: clear any saved Studio Slate choice.
    if (window.localStorage.getItem(LAYOUT_STORAGE_KEY) === 'studio_slate') {
      window.localStorage.setItem(LAYOUT_STORAGE_KEY, 'bento_spatial');
    }
  } catch {
    // Ignore storage errors
  }
  return 'bento_spatial';
}

export function getStoredMotionEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(MOTION_ENABLED_KEY);
    if (val === 'false' || val === '0') return false;
    if (val === 'true' || val === '1') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
  } catch {
    // Ignore storage errors
  }
  return true;
}

export function getStoredMotionStyle(): MotionStyle {
  if (typeof window === 'undefined') return 'aurora';
  try {
    const val = window.localStorage.getItem(MOTION_STYLE_KEY);
    if (val === 'aurora' || val === 'card_sheen' || val === 'mesh_grid') {
      return val;
    }
  } catch {
    // Ignore storage errors
  }
  return 'aurora';
}

export function applyUiLayout(layout: UiLayout): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-layout', layout);
  if (document.body) {
    document.body.setAttribute('data-layout', layout);
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', '#0B0B0D');
  }
}

export function applyMotionPreferences(enabled: boolean, style: MotionStyle): void {
  if (typeof document === 'undefined') return;
  const motionVal = enabled ? 'on' : 'off';
  document.documentElement.setAttribute('data-motion', motionVal);
  document.documentElement.setAttribute('data-motion-style', style);
  if (document.body) {
    document.body.setAttribute('data-motion', motionVal);
    document.body.setAttribute('data-motion-style', style);
  }
}

export function saveUiLayout(layout: UiLayout): void {
  applyUiLayout(layout);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, layout);
  } catch {
    // Ignore storage errors
  }
}

interface UiLayoutContextValue {
  uiLayout: UiLayout;
  isBento: boolean;
  isSlate: boolean;
  setUiLayout: (next: UiLayout) => void;
  motionEnabled: boolean;
  motionStyle: MotionStyle;
  setMotionEnabled: (enabled: boolean) => void;
  setMotionStyle: (style: MotionStyle) => void;
}

const UiLayoutContext = createContext<UiLayoutContextValue>({
  uiLayout: 'bento_spatial',
  isBento: true,
  isSlate: false,
  setUiLayout: () => {},
  motionEnabled: true,
  motionStyle: 'aurora',
  setMotionEnabled: () => {},
  setMotionStyle: () => {},
});

export const UiLayoutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [uiLayout, setUiLayoutState] = useState<UiLayout>(() => getStoredUiLayout());
  const [motionEnabled, setMotionEnabledState] = useState<boolean>(() => getStoredMotionEnabled());
  const [motionStyle, setMotionStyleState] = useState<MotionStyle>(() => getStoredMotionStyle());

  useEffect(() => {
    applyUiLayout(uiLayout);
  }, [uiLayout]);

  useEffect(() => {
    applyMotionPreferences(motionEnabled, motionStyle);
  }, [motionEnabled, motionStyle]);

  const setUiLayout = useCallback((next: UiLayout) => {
    setUiLayoutState(next);
    saveUiLayout(next);
  }, []);

  const setMotionEnabled = useCallback(
    (enabled: boolean) => {
      setMotionEnabledState(enabled);
      applyMotionPreferences(enabled, motionStyle);
      try {
        window.localStorage.setItem(MOTION_ENABLED_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    },
    [motionStyle],
  );

  const setMotionStyle = useCallback(
    (style: MotionStyle) => {
      setMotionStyleState(style);
      applyMotionPreferences(motionEnabled, style);
      try {
        window.localStorage.setItem(MOTION_STYLE_KEY, style);
      } catch {
        // Ignore storage errors
      }
    },
    [motionEnabled],
  );

  const value = useMemo<UiLayoutContextValue>(
    () => ({
      uiLayout,
      isBento: uiLayout === 'bento_spatial',
      isSlate: uiLayout === 'studio_slate',
      setUiLayout,
      motionEnabled,
      motionStyle,
      setMotionEnabled,
      setMotionStyle,
    }),
    [uiLayout, setUiLayout, motionEnabled, motionStyle, setMotionEnabled, setMotionStyle],
  );

  return React.createElement(UiLayoutContext.Provider, { value }, children);
};

export function useUiLayout(): UiLayoutContextValue {
  return useContext(UiLayoutContext);
}

export function getCustomBotAvatars(uid: string | null | undefined): Record<string, string> {
  if (!uid || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${BOT_AVATAR_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && value.startsWith('data:image/')) {
        clean[key] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function persistCustomBotAvatars(
  uid: string,
  avatars: Record<string, string>,
): Record<string, string> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${BOT_AVATAR_PREFIX}${uid}`, JSON.stringify(avatars));
    } catch {
      // Ignore quota errors
    }
  }
  return avatars;
}

/**
 * Center-crops and compresses a user-uploaded bot profile image into a crisp
 * 160x160 data URL so it stays tiny in localStorage and renders sharply at 2x Retina.
 */
export function processBotAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Please choose an image file (PNG, JPG, WebP, or GIF).'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image must be smaller than 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Invalid image file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Could not decode the selected image.'));
      img.onload = () => {
        try {
          const size = 160;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src);
            return;
          }
          const minDim = Math.min(img.width, img.height);
          const sx = Math.floor((img.width - minDim) / 2);
          const sy = Math.floor((img.height - minDim) / 2);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
          const out = canvas.toDataURL('image/webp', 0.86);
          resolve(out.startsWith('data:image/') ? out : canvas.toDataURL('image/jpeg', 0.86));
        } catch {
          resolve(src);
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}
