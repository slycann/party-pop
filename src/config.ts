// Every number worth tuning lives here. Lengths are in "field units": the play field is always
// FIELD.w x FIELD.h, whatever the screen size, so every player gets the same game.

/** Balloon colors, in the order they join the party. */
export const COLORS = ['pink', 'yellow', 'blue', 'green', 'purple', 'aqua', 'orange'] as const;
export type Color = (typeof COLORS)[number];

export const POWERS = ['bomb', 'popper', 'rainbow', 'cake'] as const;
export type Power = (typeof POWERS)[number];

/** Flat versions of the balloon colors, for confetti, text and highlights. */
export const HEX: Record<Color, string> = {
  pink: '#ff3d8b',
  yellow: '#ffcf1a',
  blue: '#1fa2ff',
  green: '#2fd05f',
  purple: '#9b4dff',
  aqua: '#3fe9e2',
  orange: '#ff7a1a',
};

export const CONFIG = {
  field: { w: 720, h: 1120, /** The party is over when the pile stays above this. */ line: 170 },

  balloon: { radii: [46, 53, 60], powerRadius: 56 },

  physics: {
    substeps: 6,
    gravity: 1100,
    /** Air drag per second. Terminal speed is gravity / drag. */
    drag: 1.3,
    /**
     * How far (as a share of its radius) a balloon gives under its own weight, against another balloon and
     * against the tank. Pressing twice as far takes four times the push. Water doesn't squash, so balloons
     * barely sink into each other; the flat sides and bulges you see come from src/render/jelly.ts.
     */
    give: 0.022,
    giveTank: 0.05,
    contactDamping: 32,
    friction: 20,
    maxSpeed: 1500,
    /** Balloons this close (edge to edge) count as touching. */
    touchGap: 9,
    /** Shove given to balloons next to a pop. */
    popKick: 260,
  },

  match: {
    min: 3,
    /** Seconds between pops as a chain goes off, first picked to last. */
    chainDelay: 0.04,
    /** Delay between pops in a power-up's blast, per unit of distance from it. */
    rippleDelay: 0.00055,
    /** Balloons this close to the finger count as under it. */
    fingerGap: 10,
    /** Each balloon picked keeps a streak alive at least this many seconds more, so long chains don't end it. */
    pickGrace: 0.8,
  },

  spawn: {
    opening: 34,
    openingRate: 14,
    /** Balloons per second at level 1, how much each level adds, and the most it gets to. */
    rate: 1.25,
    perLevel: 0.22,
    max: 9,
    /** With fewer balloons than this in the tank, they come faster so nobody waits around. */
    lowPile: 26,
    lowPileBoost: 3,
    /** Chance that a falling balloon copies the color it's about to land on, so matches keep turning up. */
    kindness: 0.6,
    /** A Color Bomb falls in by itself this many seconds (from, to) after the last one is gone. */
    bombEvery: [20, 35],
  },

  levels: {
    startColors: 5,
    /** Level where the 6th and 7th colors join. */
    extraColorsAt: [5, 9],
    /** Balloons to pop to finish level 1, and how many more each level after. */
    first: 30,
    more: 10,
  },

  score: {
    /** A group of n is worth n x (n - 1) x this. */
    group: 5,
    /** Each balloon popped by a power-up. */
    blast: 10,
    /** Pops in a row for each multiplier, and the seconds you get for the next pop while at it. */
    streakTiers: [
      { at: 0, mult: 1, window: 2.8 },
      { at: 4, mult: 2, window: 2.3 },
      { at: 12, mult: 3, window: 1.8 },
      { at: 25, mult: 4, window: 1.4 },
    ],
  },

  powers: {
    /** A group this big leaves a power-up behind; a bigger one leaves a Color Bomb. */
    makeAt: 7,
    bombAt: 10,
    /** No more than this many in the tank at once: it's mostly about the balloons. */
    maxInTank: 2,
    weights: { bomb: 1, popper: 3, rainbow: 3, cake: 2 } as Record<Power, number>,
    /** The bomb shows each color for this long. */
    bombCycle: 1.15,
    popperRadius: 215,
    cakeSeconds: 7,
  },

  danger: { /** Seconds the pile can stay over the line. */ limit: 4, recover: 1.6 },
  /** Idle seconds before a matching group wiggles as a hint. */
  hintAfter: 5,
  /** With no match in the tank for this long, a power-up drops in to help. */
  stuckAfter: 3,
};

export const POWER_INFO: Record<Power, { name: string; text: string }> = {
  bomb: { name: 'Color Bomb', text: 'Its color keeps changing. Tap it to pop every balloon of the color it shows.' },
  rainbow: { name: 'Rainbow Balloon', text: 'Matches any color.' },
  popper: { name: 'Party Popper', text: 'Pops everything around it.' },
  cake: { name: 'Birthday Cake', text: 'Cake break! No new balloons for 7 seconds.' },
};
