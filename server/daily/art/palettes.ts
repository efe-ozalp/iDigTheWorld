/** One set of inks. A sticker is printed in a single set, as if it had been run off on one press. */
export interface Palette {
  name: string;
  /** Outlines, and the darkest text. */
  ink: string;
  sky: string;
  /** Rays and haze over the sky. */
  glow: string;
  sun: string;
  /** Hills and ranges, from the furthest to the nearest. */
  far: string;
  mid: string;
  near: string;
  /** Bare mountains. */
  rock: string;
  leaf: string;
  leafDark: string;
  water: string;
  foam: string;
  sand: string;
  sandDark: string;
  /** Walls and roofs. */
  wall: string;
  roof: string;
  /** The ribbon that carries the name. */
  ribbon: string;
  ribbonDark: string;
  ribbonText: string;
  /** The foot of the sticker, under the ribbon. */
  panel: string;
  panelText: string;
}

const CREAM = '#fff8e4';

export const PALETTES: readonly Palette[] = [
  {
    name: 'noon',
    ink: '#1b2445',
    sky: '#86cdf0',
    glow: '#bfe6f6',
    sun: '#ffc928',
    far: '#7393cc',
    mid: '#55ab5f',
    near: '#2f7f46',
    rock: '#8d97c0',
    leaf: '#2f8f3f',
    leafDark: '#1b6233',
    water: '#1f74c4',
    foam: '#f1fafd',
    sand: '#f2c76b',
    sandDark: '#d9964a',
    wall: '#fff0cf',
    roof: '#e2583a',
    ribbon: '#d2342a',
    ribbonDark: '#8f1d16',
    ribbonText: CREAM,
    panel: '#1f3f94',
    panelText: CREAM,
  },
  {
    name: 'sunset',
    ink: '#3a1233',
    sky: '#f7863a',
    glow: '#fbb549',
    sun: '#fff1a6',
    far: '#c4476a',
    mid: '#8c3168',
    near: '#5a2158',
    rock: '#a03a68',
    leaf: '#2f6b57',
    leafDark: '#1d4740',
    water: '#2b7ba6',
    foam: '#ffe6b8',
    sand: '#f3b04c',
    sandDark: '#d1662f',
    wall: '#ffe2ad',
    roof: '#c4343c',
    ribbon: '#1f5fbf',
    ribbonDark: '#123b7c',
    ribbonText: CREAM,
    panel: '#5a2158',
    panelText: '#ffe6b8',
  },
  {
    name: 'dusk',
    ink: '#14183a',
    sky: '#5546a0',
    glow: '#7d62c2',
    sun: '#ffe9c2',
    far: '#3576ad',
    mid: '#1f9490',
    near: '#15616c',
    rock: '#5b5fae',
    leaf: '#1f8a68',
    leafDark: '#125546',
    water: '#1c86b0',
    foam: '#d3f6ee',
    sand: '#e0a878',
    sandDark: '#a9688a',
    wall: '#f3dcc8',
    roof: '#e06a4e',
    ribbon: '#f5b700',
    ribbonDark: '#b57a00',
    ribbonText: '#14183a',
    panel: '#14183a',
    panelText: '#ffe9c2',
  },
  {
    name: 'dawn',
    ink: '#40201a',
    sky: '#ffdc8c',
    glow: '#fff0c4',
    sun: '#ee5636',
    far: '#93bba6',
    mid: '#5f9f74',
    near: '#33705a',
    rock: '#c98f6c',
    leaf: '#3c8c55',
    leafDark: '#235c3e',
    water: '#2f9db5',
    foam: '#fffbee',
    sand: '#f6cd7c',
    sandDark: '#e08f4f',
    wall: '#fff6df',
    roof: '#c2412d',
    ribbon: '#13786c',
    ribbonDark: '#0a4a43',
    ribbonText: CREAM,
    panel: '#c2412d',
    panelText: '#fff0c4',
  },
  {
    name: 'lagoon',
    ink: '#24114a',
    sky: '#1fb8b2',
    glow: '#6fd9ce',
    sun: '#ffd53d',
    far: '#7c55b8',
    mid: '#e35d86',
    near: '#6a3f9a',
    rock: '#8a5cc4',
    leaf: '#239a5b',
    leafDark: '#15653f',
    water: '#205fc4',
    foam: '#dffcf6',
    sand: '#ffcf70',
    sandDark: '#ee8b4d',
    wall: '#fff2cf',
    roof: '#f0693f',
    ribbon: '#e23d77',
    ribbonDark: '#98204c',
    ribbonText: CREAM,
    panel: '#3b1f73',
    panelText: '#dffcf6',
  },
  {
    name: 'park',
    ink: '#2b2312',
    sky: '#f2dca6',
    glow: '#faecc9',
    sun: '#dd652c',
    far: '#bf9263',
    mid: '#84994d',
    near: '#4a6b33',
    rock: '#a57f55',
    leaf: '#4f7c39',
    leafDark: '#2f5226',
    water: '#3b8c9e',
    foam: '#faf2da',
    sand: '#e8b866',
    sandDark: '#bd7a3d',
    wall: '#fbeed0',
    roof: '#a8432a',
    ribbon: '#3f6230',
    ribbonDark: '#243d1b',
    ribbonText: '#faf2da',
    panel: '#8f3d20',
    panelText: '#faecc9',
  },
  {
    name: 'frost',
    ink: '#12294c',
    sky: '#b4def1',
    glow: '#dcf2fa',
    sun: '#ffe06a',
    far: '#86aed6',
    mid: '#5b8ec4',
    near: '#32639c',
    rock: '#5b8ec4',
    leaf: '#2b7566',
    leafDark: '#184b45',
    water: '#1f62a6',
    foam: '#ffffff',
    sand: '#efd9a3',
    sandDark: '#c9a06a',
    wall: '#fff7e2',
    roof: '#d2342a',
    ribbon: '#e2641e',
    ribbonDark: '#97380b',
    ribbonText: CREAM,
    panel: '#12294c',
    panelText: '#dcf2fa',
  },
  {
    name: 'berry',
    ink: '#3a0f2b',
    sky: '#f6a3b4',
    glow: '#fccfd0',
    sun: '#fff2a8',
    far: '#cf6c97',
    mid: '#97468e',
    near: '#5c2a72',
    rock: '#a9508f',
    leaf: '#2f8560',
    leafDark: '#1b5640',
    water: '#3a80d2',
    foam: '#fff8f4',
    sand: '#fbc777',
    sandDark: '#e08158',
    wall: '#fff0d8',
    roof: '#d23f52',
    ribbon: '#2f8f3f',
    ribbonDark: '#1a5a27',
    ribbonText: CREAM,
    panel: '#5c2a72',
    panelText: '#fccfd0',
  },
];
