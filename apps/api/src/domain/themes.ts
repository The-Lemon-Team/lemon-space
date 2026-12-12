import {
  ActiveEpochsContext,
  Epoch,
  EpochPalette,
  EpochThemeDescriptor,
  SpaceCenterState,
  SpaceTheme,
} from './types';

export const SPACE_THEMES: Record<SpaceTheme, EpochThemeDescriptor> = {
  cyberpunk: {
    id: 'cyberpunk',
    label: 'Киберпанк',
    emoji: '🦾',
    cssClass: 'epoch-theme-cyberpunk',
    effects: ['neon-grid', 'cyber-skyline', 'scanline-glow'],
    tokens: {
      '--epoch-primary': '#22d3ee',
      '--epoch-secondary': '#ec4899',
      '--epoch-accent': '#a855f7',
      '--epoch-surface': '#090d1f',
      '--epoch-glow': 'rgba(34, 211, 238, 0.35)',
    },
  },
  newyear: {
    id: 'newyear',
    label: 'Новый Год',
    emoji: '🎄',
    cssClass: 'epoch-theme-newyear',
    effects: ['snowfall', 'festive-tree', 'garland-lights'],
    tokens: {
      '--epoch-primary': '#facc15',
      '--epoch-secondary': '#34d399',
      '--epoch-accent': '#f43f5e',
      '--epoch-surface': '#0b1d26',
      '--epoch-glow': 'rgba(250, 204, 21, 0.32)',
    },
  },
  cosmos: {
    id: 'cosmos',
    label: 'Космос',
    emoji: '🌌',
    cssClass: 'epoch-theme-cosmos',
    effects: ['starfield', 'moon', 'rocket'],
    tokens: {
      '--epoch-primary': '#818cf8',
      '--epoch-secondary': '#fbbf24',
      '--epoch-accent': '#38bdf8',
      '--epoch-surface': '#090d1a',
      '--epoch-glow': 'rgba(129, 140, 248, 0.3)',
    },
  },
  jungle: {
    id: 'jungle',
    label: 'Джунгли',
    emoji: '🌴',
    cssClass: 'epoch-theme-jungle',
    effects: ['sun-glow', 'palms', 'fireflies'],
    tokens: {
      '--epoch-primary': '#4ade80',
      '--epoch-secondary': '#facc15',
      '--epoch-accent': '#2dd4bf',
      '--epoch-surface': '#071e16',
      '--epoch-glow': 'rgba(74, 222, 128, 0.3)',
    },
  },
};

export const VALID_SPACE_THEMES = new Set<SpaceTheme>(['cosmos', 'jungle', 'newyear', 'cyberpunk']);

export function composeActiveEpochsContext(
  activeEpochs: Epoch[],
  spaceCenter: SpaceCenterState,
  at: number,
): ActiveEpochsContext {
  const ordered = [...activeEpochs].sort((a, b) => b.priority - a.priority || b.startsAt - a.startsAt);

  const combinedThemes: SpaceTheme[] = [];
  const pushTheme = (t: SpaceTheme) => {
    if (VALID_SPACE_THEMES.has(t) && !combinedThemes.includes(t)) combinedThemes.push(t);
  };

  for (const ep of ordered) {
    for (const th of ep.themes) pushTheme(th);
  }
  for (const th of spaceCenter.overlayThemes ?? []) {
    pushTheme(th);
  }
  if (combinedThemes.length === 0) {
    pushTheme(spaceCenter.theme);
  }

  const primaryTheme = combinedThemes[0] ?? spaceCenter.theme;
  const overlayThemes = combinedThemes.slice(1);

  const primaryEpoch = ordered[0];
  const secondaryEpoch = ordered[1];
  const blendedPalette: EpochPalette = primaryEpoch
    ? {
        primary: primaryEpoch.palette.primary,
        secondary: secondaryEpoch ? secondaryEpoch.palette.primary : primaryEpoch.palette.secondary,
        accent: secondaryEpoch ? secondaryEpoch.palette.accent : primaryEpoch.palette.accent,
        glow: primaryEpoch.palette.glow,
      }
    : {
        primary: SPACE_THEMES[primaryTheme].tokens['--epoch-primary'],
        secondary: SPACE_THEMES[primaryTheme].tokens['--epoch-secondary'],
        accent: SPACE_THEMES[primaryTheme].tokens['--epoch-accent'],
        glow: SPACE_THEMES[primaryTheme].tokens['--epoch-glow'],
      };

  const tags = Array.from(new Set(ordered.flatMap((e) => e.tags)));
  const announcements = ordered.map((e) => e.announcement).filter(Boolean);
  const combinedTitle =
    ordered.length > 0
      ? ordered.map((e) => `${e.emoji} ${e.title}`).join(' × ')
      : spaceCenter.epochTitle;

  return {
    at,
    activeEpochs: ordered,
    combinedTitle,
    primaryTheme,
    overlayThemes,
    combinedThemes,
    themeDescriptors: combinedThemes.map((id) => SPACE_THEMES[id]),
    blendedPalette,
    tags,
    announcements,
  };
}
