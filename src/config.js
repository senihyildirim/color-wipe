// Shared constants for Color Wipe.

export const COLORS = {
  red: '#ff2f2f',
  yellow: '#ffc400',
  green: '#52d61c',
  cyan: '#0fcbe8',
  blue: '#1f6fff',
  purple: '#9038ff',
  pink: '#ff38ad',
};

export const COLOR_LABELS = {
  red: 'RED',
  yellow: 'YELLOW',
  green: 'GREEN',
  cyan: 'CYAN',
  blue: 'BLUE',
  purple: 'PURPLE',
  pink: 'PINK',
};

// World units: one grid cell is 1 x 1, one tower layer is LAYER_H tall.
export const LAYER_H = 0.6;

// Pieces are washed out toward this grey. Covered pieces are almost fully
// grey; exposed pieces below the top layer get a subtle wash per layer down.
export const FADE_COLOR = '#a19fa8';
export const COVERED_FADE = 0.93;
export const EXPOSED_FADE_STEP = 0.07;
export const EXPOSED_FADE_MAX = 0.28;

export const STORAGE_KEY = 'colorwipe.save.v1';
export const START_COINS = 300;
