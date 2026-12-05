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

// World units: one grid cell is 1 x 1, one tower layer is LAYER_H tall. The
// bottom PLATE_H of every layer is the floor plate its pieces stand on.
export const LAYER_H = 0.7;
export const PLATE_H = 0.1;

// Covered pieces are washed out toward this colour.
export const FADE_COLOR = '#d9caf7';
export const FADE_AMOUNT = 0.74;

export const STORAGE_KEY = 'colorwipe.save.v1';
export const START_COINS = 300;
