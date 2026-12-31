// Loads the pictures Blender rendered (art/render.py) from public/art.

import { COLORS, type Color } from '../config';
import { SKINS } from './balloons';

/** Power-up pictures cover this many units each way from the center. Matches FRAME in art/render.py. */
export const SPRITE_FRAME = 1.34;

type Skin = (typeof SKINS)[number];

export interface Sprites {
  /** In the order of SKINS. */
  skins: CanvasImageSource[];
  knot: Record<Skin, CanvasImageSource>;
  bomb: Record<Color, CanvasImageSource>;
  popper: CanvasImageSource;
  cake: CanvasImageSource;
}

export const artUrl = (name: string) => `${import.meta.env.BASE_URL}art/${name}.webp`;

async function load(name: string): Promise<CanvasImageSource> {
  const img = new Image();
  img.src = artUrl(name);
  await img.decode();
  // A bitmap draws faster than an <img>, mostly on phones.
  return typeof createImageBitmap === 'function' ? createImageBitmap(img).catch(() => img) : img;
}

async function loadAll<K extends string>(prefix: string, keys: readonly K[]): Promise<Record<K, CanvasImageSource>> {
  return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await load(prefix + k)]))) as Record<K, CanvasImageSource>;
}

export async function loadSprites(): Promise<Sprites> {
  const [skins, knot, bomb, popper, cake] = await Promise.all([
    Promise.all(SKINS.map((s) => load(`skin-${s}`))),
    loadAll('knot-', SKINS),
    loadAll('bomb-', COLORS),
    load('popper'),
    load('cake'),
  ]);
  return { skins, knot, bomb, popper, cake };
}
