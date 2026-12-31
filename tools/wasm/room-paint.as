/*
 * A room's scenery painted at the size the map shows it (AssemblyScript, built by
 * tools/build-wasm.mjs): each sprite cut from its texture by its own shape, laid over what is behind
 * it, and the whole graded as the room is, then kept to where the player can go.
 *
 * It keeps its own buffers and is handed sizes, never where to write: what the caller writes (`room`)
 * is read back checked. Colours are 32-bit floats, 0 to 1, each times its own alpha, the top row first.
 */

@external("mabel", "input_read")
declare function input_read(handle: i32, offset: i64, length: i32, ptr: i32): void;

/* the answers (PAINT_FAULTS in room-paint.ts) */
const OK = 0;
const NO_MEMORY = -1;
const BAD_SIZE = -2;
const BAD_TEXTURE = -3;
const BAD_SHAPE = -4;

const RGBA32 = 4;
const DXT5 = 12;
const BC7 = 25;

const MAX_SIDE = 8192;

const MAX_SHEETS = 2048;
const BLOCKS = 4096;
/* a texture is read a square at a time, the ones a room is cut from: a room has little of most */
const TILE_SHIFT = 7;
const TILE = 1 << TILE_SHIFT;
const MAX_TILES = 1 << 18;
const MAX_HELD = 16384;
/* how each texture is packed, its width and height, and its first tile: a word each */
const SHEET_BYTES = 16;
const SHEETS: usize = (__heap_base + 15) & ~15;
/* where each tile is, a texture's together, row by row: 0 for one that isn't held */
const TILE_AT: usize = SHEETS + MAX_SHEETS * SHEET_BYTES;
/* the tiles held, in the order they lie in: where its place is written in TILE_AT, and its bytes */
const HELD: usize = TILE_AT + MAX_TILES * 4;
/* unpacked blocks, each in the one place its address gives it */
const BLOCK_OF: usize = HELD + MAX_HELD * 8;
const BLOCK_PIXELS: usize = BLOCK_OF + BLOCKS * 4;
/* of each cell of a floor: its group, and whether it is a place that opens onto the rest of that */
const MOST_CELLS = 4096;
const CELLS: usize = BLOCK_PIXELS + BLOCKS * 64;
const HEAP: usize = CELLS + MOST_CELLS * 8;

@inline
function even(bytes: usize): usize { return (bytes + 15) & ~15; }

function fits(end: usize): bool {
  const want = <i32>((end + 65535) >>> 16);
  const have = memory.size();
  return want <= have || memory.grow(want - have) >= 0;
}

// ---- textures, kept from one room to the next ----

let sheets: i32 = 0;
/* the tiles of all of them, and those held */
let known: i32 = 0;
let tiles: i32 = 0;
/* the floor's picture, when one is being made, lies before the textures */
let texturesStart: usize = HEAP;
let texturesEnd: usize = HEAP;

@inline
function bytesOf(format: i32, width: i32, height: i32): usize {
  return format == RGBA32 ? <usize>width * height * 4 : <usize>((width + 3) >> 2) * ((height + 3) >> 2) * 16;
}

/** A texture, none of it read yet: its number, or why not. */
export function sheet(format: i32, width: i32, height: i32): i32 {
  if (sheets >= MAX_SHEETS || width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return BAD_SIZE;
  if (format != RGBA32 && format != DXT5 && format != BC7) return BAD_TEXTURE;
  const count = tilesOf(width) * tilesOf(height);
  if (known + count > MAX_TILES) return NO_MEMORY;
  const row = SHEETS + <usize>sheets * SHEET_BYTES;
  store<i32>(row, format);
  store<i32>(row, width, 4);
  store<i32>(row, height, 8);
  store<i32>(row, known, 12);
  known += count;
  return sheets++;
}

@inline
function tilesOf(side: i32): i32 { return (side + TILE - 1) >> TILE_SHIFT; }

@inline
function placeOf(row: usize, n: i32): usize { return TILE_AT + (<usize>(load<i32>(row, 12) + n) << 2); }

/** Reads tile `n` of a texture, whose pixels start at `offset` of an input: its bytes, or why not.
 * Not while a room is being painted. */
export function tile(sheet: i32, n: i32, handle: i32, offset: f64): i32 {
  if (sheet < 0 || sheet >= sheets || !(offset >= 0)) return BAD_TEXTURE;
  const row = SHEETS + <usize>sheet * SHEET_BYTES;
  const format = load<i32>(row);
  const width = load<i32>(row, 4);
  const height = load<i32>(row, 8);
  const across = tilesOf(width);
  if (n < 0 || n >= across * tilesOf(height) || load<u32>(placeOf(row, n))) return BAD_SIZE;
  const left = n % across * TILE;
  const top = n / across * TILE;
  const wide = min(TILE, width - left);
  const rows = min(TILE, height - top);
  const bytes = <i32>bytesOf(format, wide, rows);
  if (tiles >= MAX_HELD || !fits(texturesEnd + bytes)) return NO_MEMORY;
  /* a line is a row of pixels, or of blocks: read together where the tile is as wide as its texture */
  const deep = format == RGBA32 ? 1 : 4;
  const line = <i32>bytesOf(format, wide, deep);
  const whole = <i32>bytesOf(format, width, deep);
  const from = <i64>offset + <i64>(top / deep) * whole + bytesOf(format, left, deep);
  if (line == whole) input_read(handle, from, bytes, <i32>texturesEnd);
  else for (let at = 0, down: i64 = 0; at < bytes; at += line, down += whole)
    input_read(handle, from + down, line, <i32>texturesEnd + at);
  store<u32>(placeOf(row, n), <u32>texturesEnd);
  store<u32>(HELD + (<usize>tiles << 3), <u32>placeOf(row, n));
  store<i32>(HELD + (<usize>tiles << 3), bytes, 4);
  tiles++;
  texturesEnd = even(texturesEnd + bytes);
  return bytes;
}

/** Lets a tile go; `pack` closes the gaps. */
export function drop(sheet: i32, n: i32): i32 {
  if (sheet < 0 || sheet >= sheets) return BAD_TEXTURE;
  const row = SHEETS + <usize>sheet * SHEET_BYTES;
  const count = tilesOf(load<i32>(row, 4)) * tilesOf(load<i32>(row, 8));
  if (n < 0 || n >= count || !load<u32>(placeOf(row, n))) return BAD_TEXTURE;
  store<u32>(placeOf(row, n), 0);
  return OK;
}

/** Moves what is held together, in the order it lies in. Not while a room is being painted. */
export function pack(): i32 {
  let at = texturesStart;
  let from = texturesStart;
  let kept = 0;
  for (let i = 0; i < tiles; i++) {
    const row = HELD + (<usize>i << 3);
    const place = <usize>load<u32>(row);
    const bytes = load<i32>(row, 4);
    if (load<u32>(place)) {
      if (at != from) memory.copy(at, from, bytes);
      store<u32>(place, <u32>at);
      store<u32>(HELD + (<usize>kept << 3), <u32>place);
      store<i32>(HELD + (<usize>kept << 3), bytes, 4);
      kept++;
      at = even(at + bytes);
    }
    from = even(from + bytes);
  }
  tiles = kept;
  texturesEnd = at;
  forgetBlocks();
  return OK;
}

/** Bytes the tiles held take. */
export function held(): i32 { return <i32>(texturesEnd - texturesStart); }

function forgetBlocks(): void { memory.fill(BLOCK_OF, 0, BLOCKS * 4); }

let places: usize = 0;
/* a pixel was wanted of a tile that wasn't read */
let isLacking: bool = false;
let format: i32 = 0;
let sheetWidth: i32 = 0;
let sheetHeight: i32 = 0;

@inline
function pixelAt(x: i32, y: i32): u32 {
  const n = (y >> TILE_SHIFT) * tilesOf(sheetWidth) + (x >> TILE_SHIFT);
  const texels = <usize>load<u32>(places + (<usize>n << 2));
  if (!texels) { isLacking = true; return 0; }
  const row = y & (TILE - 1);
  const column = x & (TILE - 1);
  const wide = min(TILE, sheetWidth - (x - column));
  if (format == RGBA32) return load<u32>(texels + ((<usize>row * wide + column) << 2));
  const at = texels + (<usize>((row >> 2) * ((wide + 3) >> 2) + (column >> 2)) << 4);
  const slot = (<u32>(at >> 4) * 0x9e3779b1) >>> 20;
  const pixels = BLOCK_PIXELS + (<usize>slot << 6);
  if (load<u32>(BLOCK_OF + (<usize>slot << 2)) != <u32>at) {
    if (format == DXT5) unpackDxt5(at, pixels);
    else unpackBc7(at, pixels);
    store<u32>(BLOCK_OF + (<usize>slot << 2), <u32>at);
  }
  return load<u32>(pixels + ((((y & 3) << 2) | (x & 3)) << 2));
}

const COLOURS = memory.data(16);
const ALPHAS = memory.data(8);

@inline
function wide(word: u32): u32 {
  const r = word >> 11;
  const g = (word >> 5) & 63;
  const b = word & 31;
  return ((r << 3) | (r >> 2)) | (((g << 2) | (g >> 4)) << 8) | (((b << 3) | (b >> 2)) << 16);
}

@inline
function between(a: u32, b: u32, k: u32): u32 {
  let out: u32 = 0;
  for (let s: u32 = 0; s < 24; s += 8) out |= (((3 - k) * ((a >> s) & 255) + k * ((b >> s) & 255)) / 3) << s;
  return out;
}

/* a block is four pixels square: eight bytes of alpha, then eight of colour */
function unpackDxt5(at: usize, out: usize): void {
  const a = <u32>load<u8>(at);
  const b = <u32>load<u8>(at, 1);
  store<u8>(ALPHAS, <u8>a);
  store<u8>(ALPHAS, <u8>b, 1);
  const steps: u32 = a > b ? 7 : 5;
  for (let i: u32 = 1; i < steps; i++) store<u8>(ALPHAS + i, <u8>(((steps - i) * a + i * b) / steps), 1);
  if (a <= b) { store<u8>(ALPHAS, 0, 6); store<u8>(ALPHAS, 255, 7); }
  const from = wide(load<u16>(at, 8));
  const to = wide(load<u16>(at, 10));
  store<u32>(COLOURS, from);
  store<u32>(COLOURS, to, 4);
  store<u32>(COLOURS, between(from, to, 1), 8);
  store<u32>(COLOURS, between(from, to, 2), 12);
  let picks = load<u64>(at) >> 16;
  let colours = load<u32>(at, 12);
  for (let i = 0; i < 16; i++) {
    const alpha = <u32>load<u8>(ALPHAS + <usize>(picks & 7));
    store<u32>(out + (i << 2), load<u32>(COLOURS + ((colours & 3) << 2)) | (alpha << 24));
    picks >>= 3;
    colours >>= 2;
  }
}

// ---- BC7 (the format's own tables, as its public description gives them) ----

/* a mode: how many parts, then the bits of: which parts, a turn, which index is whose, a colour's end,
 * an alpha's, a last bit of each end, one of each part, an index, and a second one */
const MODES = memory.data<u8>([
  3, 4, 0, 0, 4, 0, 1, 0, 3, 0,
  2, 6, 0, 0, 6, 0, 0, 1, 3, 0,
  3, 6, 0, 0, 5, 0, 0, 0, 2, 0,
  2, 6, 0, 0, 7, 0, 1, 0, 2, 0,
  1, 0, 2, 1, 5, 6, 0, 0, 2, 3,
  1, 0, 2, 0, 7, 8, 0, 0, 2, 2,
  1, 0, 0, 0, 7, 7, 1, 0, 4, 0,
  2, 6, 0, 0, 5, 5, 1, 0, 2, 0,
]);
/* which of two parts each pixel is in, a bit each; of three, two bits each */
const IN_TWO = memory.data<u16>([
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
  0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
  0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
  0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22,
]);
const IN_THREE = memory.data<u32>([
  0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050,
  0xaa550000, 0xaa555500, 0xaaaa5500, 0x90909090, 0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250,
  0xa5945040, 0x0a425054, 0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040, 0xa4a45000, 0x1a1a0500,
  0x0050a4a4, 0xaaa59090, 0x14696914, 0x69691400, 0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200,
  0xa9a58000, 0x5090a0a8, 0xa8a09050, 0x24242424, 0x00aa5500, 0x24924924, 0x24499224, 0x50a50a50,
  0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0, 0x50a050a0, 0x69286928, 0x44aaaa44, 0x66666600,
  0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580, 0xaa141414, 0x96960000,
  0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000, 0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254,
]);
/* the pixel of the second part, and of the third, whose index is a bit shorter */
const SHORT_IN_TWO = memory.data<u8>([
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
  15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15,
]);
const SHORT_IN_THREE = memory.data<u8>([
  3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15,
  8, 15, 3, 5, 6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3,
]);
const SHORT_LAST = memory.data<u8>([
  15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8,
  15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8,
]);
/* how far between its two ends an index is, in 64ths, for two, three and four bits */
const SHARES = memory.data<u8>([
  0, 21, 43, 64, 0, 9, 18, 27, 37, 46, 55, 64, 0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64,
]);
/* four channels of each end of three parts */
const ENDS = memory.data(3 * 2 * 4);
const FIRST_INDEX = memory.data(16);
const SECOND_INDEX = memory.data(16);

let low: u64 = 0;
let high: u64 = 0;

@inline
function bitsOf(n: i32): u32 {
  if (n == 0) return 0;
  const v = <u32>(low & ((<u64>1 << n) - 1));
  low = (low >> n) | (high << (64 - n));
  high >>= n;
  return v;
}

@inline
function mixed(a: u32, b: u32, bits: i32, index: u32): u32 {
  const w = <u32>load<u8>(SHARES + ((1 << bits) - 4) + index);
  return ((64 - w) * a + w * b + 32) >> 6;
}

function unpackBc7(at: usize, out: usize): void {
  low = load<u64>(at);
  high = load<u64>(at, 8);
  const kind = <i32>ctz(low);
  if (kind > 7) { memory.fill(out, 0, 64); return; }
  bitsOf(kind + 1);
  const mode = MODES + kind * 10;
  const parts = <i32>load<u8>(mode);
  const which = bitsOf(load<u8>(mode, 1));
  const turn = bitsOf(load<u8>(mode, 2));
  const swapped = bitsOf(load<u8>(mode, 3));
  readEnds(mode, parts);
  const bits = <i32>load<u8>(mode, 8);
  const more = <i32>load<u8>(mode, 9);
  readIndexes(FIRST_INDEX, bits, parts, which);
  if (more) readIndexes(SECOND_INDEX, more, 1, 0);
  for (let i = 0; i < 16; i++) {
    const ends = ENDS + (partOf(parts, which, i) << 3);
    let colourBits = bits;
    let colourIndex = <u32>load<u8>(FIRST_INDEX + i);
    let alphaBits = bits;
    let alphaIndex = colourIndex;
    if (more) {
      alphaBits = more;
      alphaIndex = load<u8>(SECOND_INDEX + i);
      if (swapped) {
        const b = colourBits; colourBits = alphaBits; alphaBits = b;
        const n = colourIndex; colourIndex = alphaIndex; alphaIndex = n;
      }
    }
    const pixel = out + (i << 2);
    for (let c = 0; c < 3; c++) store<u8>(pixel + c, <u8>mixed(load<u8>(ends + c), load<u8>(ends + c, 4), colourBits, colourIndex));
    store<u8>(pixel, <u8>mixed(load<u8>(ends, 3), load<u8>(ends, 7), alphaBits, alphaIndex), 3);
    if (turn) {
      const channel = pixel + turn - 1;
      const v = load<u8>(channel);
      store<u8>(channel, load<u8>(pixel, 3));
      store<u8>(pixel, v, 3);
    }
  }
}

@inline
function partOf(parts: i32, which: u32, i: i32): i32 {
  if (parts == 1) return 0;
  if (parts == 2) return (<i32>load<u16>(IN_TWO + (which << 1)) >> i) & 1;
  return <i32>((load<u32>(IN_THREE + (which << 2)) >> (i << 1)) & 3);
}

function readEnds(mode: usize, parts: i32): void {
  const colour = <i32>load<u8>(mode, 4);
  const alpha = <i32>load<u8>(mode, 5);
  const each = load<u8>(mode, 6);
  const shared = load<u8>(mode, 7);
  for (let c = 0; c < 4; c++)
    for (let e = 0; e < parts * 2; e++) store<u8>(ENDS + (e << 2) + c, <u8>bitsOf(c < 3 ? colour : alpha));
  const extra = each | shared;
  let last: u32 = 0;
  for (let e = 0; e < parts * 2; e++) {
    if (each || (shared && !(e & 1))) last = bitsOf(1);
    for (let c = 0; c < 4; c++) {
      const n = (c < 3 ? colour : alpha) + <i32>extra;
      const end = ENDS + (e << 2) + c;
      if (c == 3 && !alpha) { store<u8>(end, 255); continue; }
      let v = <u32>load<u8>(end);
      if (extra) v = (v << 1) | last;
      v <<= 8 - n;
      store<u8>(end, <u8>(v | (v >> n)));
    }
  }
}

function readIndexes(out: usize, bits: i32, parts: i32, which: u32): void {
  const second = parts == 2 ? <i32>load<u8>(SHORT_IN_TWO + which) : parts == 3 ? <i32>load<u8>(SHORT_IN_THREE + which) : 0;
  const third = parts == 3 ? <i32>load<u8>(SHORT_LAST + which) : 0;
  for (let i = 0; i < 16; i++) store<u8>(out + i, <u8>bitsOf(i == 0 || i == second || i == third ? bits - 1 : bits));
}

// ---- a room: what the caller writes, the picture, then the canvas a band of it is painted on ----

/* a shape: where its corners and its triangles start, how many of each, and its texture */
const SHAPE_WORDS = 5;
/* a corner is three floats about the sprite's own point, the last unused */
const CORNER_BYTES = 12;
/* a drawing: its shape, how it is laid, from the sprite's own units to the canvas (6) and to its
 * texture (4), and its colour (4) */
const DRAWING_WORDS = 16;
/* how it is laid over what is there */
const OVER = 0;
const SCREEN = 1;
const LINEAR_LIGHT = 2;

let input: usize = 0;
let inputEnd: usize = 0;
/* the picture: four bytes a pixel */
let out: usize = 0;
/* the band being painted, and the sprite being laid on it: sixteen bytes a pixel each */
let canvas: usize = 0;
let layer: usize = 0;
let end: usize = 0;
/* rows painted at once: a whole room's canvases came to a third of a gigabyte */
const BAND = 128;
let bandTop: i32 = 0;
let bandBottom: i32 = 0;
let width: i32 = 0;
let height: i32 = 0;

/** Room for a room's `bytes` of input and its picture: where to write the input, or why not. */
export function room(bytes: i32, w: i32, h: i32): i32 {
  if (bytes < 0 || w < 1 || h < 1 || w > 4 * MAX_SIDE || h > 4 * MAX_SIDE) return BAD_SIZE;
  const area = <usize>w * h;
  const band = <usize>w * min(h, BAND);
  input = texturesEnd;
  inputEnd = input + bytes;
  out = even(inputEnd);
  /* the picture, then itself at half its size */
  canvas = even(out + (area << 2) + area);
  layer = canvas + (band << 4);
  end = layer + (band << 4);
  if (area > 1 << 25 || !fits(end)) return NO_MEMORY;
  width = w;
  height = h;
  memory.fill(layer, 0, band << 4);
  return <i32>input;
}

/* ---- one sprite ---- */

let samples: i32 = 1;
/* drawn bigger than it is: its pixels run into each other, as the game has them */
let isSoft: bool = false;
let left: i32 = 0;
let right: i32 = 0;
let top: i32 = 0;
let bottom: i32 = 0;
/* from a canvas place to a texture's pixel */
let ux: f64 = 0; let uy: f64 = 0; let u0: f64 = 0;
let vx: f64 = 0; let vy: f64 = 0; let v0: f64 = 0;

const CORNERS = memory.data(6 * 8);

/** Paints `drawings` of the input, which starts with `shapes` shapes, then the drawings, a band of the
 * picture at a time, and finishes each. `at` bytes in are the look, then a square of the ground each
 * byte, the bottom row first. Gives where the pixels are, or why not. */
export function paint(shapes: i32, drawings: i32, at: i32, squaresAcross: i32, squaresUp: i32): i32 {
  const first = input + <usize>shapes * SHAPE_WORDS * 4;
  if (shapes < 0 || drawings < 0 || first + <usize>drawings * DRAWING_WORDS * 4 > inputEnd) return BAD_SIZE;
  const ready = readLook(at, squaresAcross, squaresUp);
  if (ready != OK) return ready;
  isLacking = false;
  for (bandTop = 0; bandTop < height; bandTop += BAND) {
    bandBottom = min(height, bandTop + BAND);
    memory.fill(canvas, 0, (<usize>(bandBottom - bandTop) * width) << 4);
    for (let i = 0; i < drawings; i++) {
      const row = first + <usize>i * DRAWING_WORDS * 4;
      const shape = load<i32>(row);
      if (shape < 0 || shape >= shapes) return BAD_SHAPE;
      const answer = draw(input + <usize>shape * SHAPE_WORDS * 4, row);
      if (answer != OK) return answer;
    }
    finish();
  }
  return isLacking ? BAD_TEXTURE : <i32>out;
}

function draw(shape: usize, row: usize): i32 {
  const corners = input + load<u32>(shape);
  const triangles = input + load<u32>(shape, 4);
  const count = load<i32>(shape, 8);
  const indexes = load<i32>(shape, 12);
  const sheet = load<i32>(shape, 16);
  if (count < 0 || indexes < 0 || corners + <usize>count * CORNER_BYTES > inputEnd || triangles + (<usize>indexes << 1) > inputEnd) return BAD_SHAPE;
  if (sheet < 0 || sheet >= sheets) return BAD_TEXTURE;
  const a = <f64>load<f32>(row, 8);
  const b = <f64>load<f32>(row, 12);
  const c = <f64>load<f32>(row, 16);
  const d = <f64>load<f32>(row, 20);
  const e = <f64>load<f32>(row, 24);
  const f = <f64>load<f32>(row, 28);
  const turned = a * d - b * c;
  if (Math.abs(turned) < 1e-9 || !box(corners, count, a, b, c, d, e, f)) return OK;
  openSheet(sheet);
  const su = <f64>load<f32>(row, 32);
  const sv = <f64>load<f32>(row, 40);
  ux = (d / turned) * su;
  uy = (-b / turned) * su;
  u0 = <f64>load<f32>(row, 36) - ux * e - uy * f;
  vx = (-c / turned) * sv;
  vy = (a / turned) * sv;
  v0 = <f64>load<f32>(row, 44) - vx * e - vy * f;
  /* how many of its own pixels go to one of the canvas's, and as many looks as that needs */
  const own = Math.sqrt(Math.abs(su * sv / turned));
  samples = <i32>min(4.0, max(1.0, Math.ceil(own / 1.5)));
  isSoft = own < 1;
  for (let i = 0; i + 2 < indexes; i += 3) {
    for (let k = 0; k < 3; k++) {
      const n = <i32>load<u16>(triangles + (<usize>(i + k) << 1));
      if (n >= count) return BAD_SHAPE;
      const at = corners + <usize>n * CORNER_BYTES;
      const x = <f64>load<f32>(at);
      const y = <f64>load<f32>(at, 4);
      store<f64>(CORNERS + (k << 4), a * x + b * y + e);
      store<f64>(CORNERS + (k << 4), c * x + d * y + f, 8);
    }
    triangle();
  }
  lay(row);
  return OK;
}

/* the part of the band it can touch; false for none */
function box(corners: usize, count: i32, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64): bool {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const at = corners + <usize>i * CORNER_BYTES;
    const px = <f64>load<f32>(at);
    const py = <f64>load<f32>(at, 4);
    const x = a * px + b * py + e;
    const y = c * px + d * py + f;
    x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y);
  }
  left = <i32>max(0.0, min(<f64>width, Math.floor(x0)));
  right = <i32>max(0.0, min(<f64>width, Math.ceil(x1)));
  top = <i32>max(<f64>bandTop, min(<f64>bandBottom, Math.floor(y0)));
  bottom = <i32>max(<f64>bandTop, min(<f64>bandBottom, Math.ceil(y1)));
  return right > left && bottom > top;
}

function openSheet(sheet: i32): void {
  const row = SHEETS + <usize>sheet * SHEET_BYTES;
  places = placeOf(row, 0);
  format = load<i32>(row);
  sheetWidth = load<i32>(row, 4);
  sheetHeight = load<i32>(row, 8);
}

/* where a side crosses a height, worked out from its lower end whichever way round it is given: two
 * triangles that share it leave no gap between them, and paint nothing twice */
@inline
function crossing(i: i32, j: i32, y: f64): f64 {
  let ax = load<f64>(CORNERS + (i << 4)); let ay = load<f64>(CORNERS + (i << 4), 8);
  let bx = load<f64>(CORNERS + (j << 4)); let by = load<f64>(CORNERS + (j << 4), 8);
  if (ay > by || (ay == by && ax > bx)) {
    const x = ax;
    ax = bx;
    bx = x;
    const up = ay;
    ay = by;
    by = up;
  }
  if (!(ay <= y && y < by)) return NaN;
  return ax + ((y - ay) * (bx - ax)) / (by - ay);
}

/* adds the colours of the triangle's looks to the layer */
function triangle(): void {
  const y1 = load<f64>(CORNERS, 8);
  const y2 = load<f64>(CORNERS, 24);
  const y3 = load<f64>(CORNERS, 40);
  const n = <f64>samples;
  const from = <i32>max(<f64>top * n, Math.ceil(min(y1, min(y2, y3)) * n - 0.5));
  const to = <i32>min(<f64>bottom * n, Math.ceil(max(y1, max(y2, y3)) * n - 0.5));
  for (let line = from; line < to; line++) {
    const y = (<f64>line + 0.5) / n;
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let side = 0; side < 3; side++) {
      const x = crossing(side, side == 2 ? 0 : side + 1, y);
      if (isNaN(x)) continue;
      x0 = min(x0, x);
      x1 = max(x1, x);
    }
    if (!(x1 > x0)) continue;
    const first = <i32>max(<f64>left * n, Math.ceil(x0 * n - 0.5));
    const last = <i32>min(<f64>right * n, Math.ceil(x1 * n - 0.5));
    if (last > first) looks(line, first, last, y);
  }
}

/* one line of looks at the texture */
function looks(line: i32, first: i32, last: i32, y: f64): void {
  const n = <f64>samples;
  const row = layer + ((<usize>(line / samples - bandTop) * width) << 4);
  const share = <f32>(1.0 / (255.0 * 255.0 * n * n));
  const du = ux / n;
  const dv = vx / n;
  let u = ux * ((<f64>first + 0.5) / n) + uy * y + u0;
  let v = vx * ((<f64>first + 0.5) / n) + vy * y + v0;
  for (let i = first; i < last; i++, u += du, v += dv) {
    const at = row + (<usize>(i / samples) << 4);
    if (isSoft) {
      soften(at, u - 0.5, v - 0.5, share);
      continue;
    }
    const x = <i32>Math.floor(u);
    const up = <i32>Math.floor(v);
    if (x < 0 || up < 0 || x >= sheetWidth || up >= sheetHeight) continue;
    add(at, pixelAt(x, up), share);
  }
}

@inline
function add(at: usize, pixel: u32, share: f32): void {
  const alpha = <f32>(pixel >>> 24);
  if (alpha == 0) return;
  const colour = f32x4(<f32>(pixel & 255), <f32>((pixel >> 8) & 255), <f32>((pixel >> 16) & 255), 255);
  v128.store(at, f32x4.add(v128.load(at), f32x4.mul(f32x4.splat(alpha * share), colour)));
}

/* the four pixels around a place, each by how near it is */
function soften(at: usize, u: f64, v: f64, share: f32): void {
  const x = Math.floor(u);
  const y = Math.floor(v);
  const a = <f32>(u - x);
  const b = <f32>(v - y);
  const x0 = max(0, min(sheetWidth - 1, <i32>x));
  const x1 = max(0, min(sheetWidth - 1, <i32>x + 1));
  const y0 = max(0, min(sheetHeight - 1, <i32>y));
  const y1 = max(0, min(sheetHeight - 1, <i32>y + 1));
  add(at, pixelAt(x0, y0), share * (1 - a) * (1 - b));
  add(at, pixelAt(x1, y0), share * a * (1 - b));
  add(at, pixelAt(x0, y1), share * (1 - a) * b);
  add(at, pixelAt(x1, y1), share * a * b);
}

/* lays the sprite over the canvas in its colour, and clears the layer for the next */
function lay(row: usize): void {
  const how = load<i32>(row, 4);
  const alpha = load<f32>(row, 60);
  const tint = f32x4(load<f32>(row, 48) * alpha, load<f32>(row, 52) * alpha, load<f32>(row, 56) * alpha, alpha);
  const one = f32x4.splat(1);
  const zero = f32x4.splat(0);
  for (let y = top; y < bottom; y++) {
    let from = layer + ((<usize>(y - bandTop) * width + left) << 4);
    let at = canvas + ((<usize>(y - bandTop) * width + left) << 4);
    for (let x = left; x < right; x++, from += 16, at += 16) {
      const own = f32x4.mul(v128.load(from), tint);
      const a = f32x4.extract_lane(own, 3);
      if (a == 0) { v128.store(from, zero); continue; }
      v128.store(from, zero);
      const under = v128.load(at);
      let mixed: v128;
      if (how == SCREEN) mixed = f32x4.add(under, f32x4.mul(own, f32x4.sub(one, under)));
      else if (how == LINEAR_LIGHT) mixed = f32x4.min(one, f32x4.max(zero, f32x4.add(under, f32x4.sub(f32x4.add(own, own), f32x4.splat(a)))));
      else { v128.store(at, f32x4.add(own, f32x4.mul(under, f32x4.splat(1 - a)))); continue; }
      /* light is laid on what is there, and makes nothing solid */
      v128.store(at, f32x4.replace_lane(mixed, 3, f32x4.extract_lane(under, 3)));
    }
  }
}

// ---- the room's own look, and where the player can go ----

/* the squares of the room's ground, four to a unit: what a square is (GROUND_IS in room-paint.ts) */
const REACHED = 1;
const HIDDEN = 2;
/* open, and another picture's: this one ends where that one starts, with no line between */
const NEXT = 3;
const PER_UNIT: f32 = 4;
/* its picture goes this far past the open ground, in the game's units, and fades over this much */
const RIM: f32 = 1;
const FADE: f32 = 0.4;
/* how near a hidden place it stops */
const CLEAR: f32 = 0.13;
/* how far it goes over the next picture's part, so that no gap shows between the two: a pixel */
const OVERLAP: f32 = 0.0625;
const EDGE: f32 = 0.22;
/* the look, as floats: three curves of 256, the saturation, the floor it is lifted from (3), the line
 * along the ground (3) and what each of 1024 steps of brightness is lifted to */
const CURVE = 256;
const LIFTS = 1024;
const COLOURS_AT = (3 * CURVE + 1) * 4;
const LIFTED_AT = COLOURS_AT + 6 * 4;
const LOOK_FLOATS = 3 * CURVE + 7 + LIFTS;

/* the look, how far each square is from the open ground, from the rest, from a hidden place, from
 * this picture's own ground and from the next one's */
let look: usize = 0;
let outside: usize = 0;
let inside: usize = 0;
let hidden: usize = 0;
let mine: usize = 0;
let next: usize = 0;
let squaresWide: i32 = 0;
let squaresHigh: i32 = 0;

function readLook(at: i32, squaresAcross: i32, squaresUp: i32): i32 {
  look = input + at;
  const squares = look + LOOK_FLOATS * 4;
  const count = <usize>squaresAcross * squaresUp;
  if (at < 0 || squaresAcross < 2 || squaresUp < 2 || squares + count > inputEnd) return BAD_SIZE;
  outside = end;
  inside = outside + (count << 2);
  hidden = inside + (count << 2);
  mine = hidden + (count << 2);
  next = mine + (count << 2);
  if (!fits(next + (count << 2))) return NO_MEMORY;
  squaresWide = squaresAcross;
  squaresHigh = squaresUp;
  const open = 1 << REACHED | 1 << NEXT;
  distances(squares, squaresAcross, squaresUp, outside, open);
  distances(squares, squaresAcross, squaresUp, inside, ~open);
  distances(squares, squaresAcross, squaresUp, hidden, 1 << HIDDEN);
  distances(squares, squaresAcross, squaresUp, mine, 1 << REACHED);
  distances(squares, squaresAcross, squaresUp, next, 1 << NEXT);
  return OK;
}

/* grades the band and cuts it to the ground */
function finish(): void {
  const saturation = load<f32>(look, 3 * CURVE * 4);
  const colours = look + COLOURS_AT;
  const acrossEach = <f32>squaresWide / <f32>width;
  const upEach = <f32>squaresHigh / <f32>height;
  for (let y = bandTop; y < bandBottom; y++)
    for (let x = 0; x < width; x++) {
      const to = out + ((<usize>y * width + x) << 2);
      const sx = min(<f32>squaresWide - 1.001, max(<f32>0, (<f32>x + 0.5) * acrossEach - 0.5));
      const sy = min(<f32>squaresHigh - 1.001, max(<f32>0, (<f32>(height - y) - 0.5) * upEach - 0.5));
      const far = near(outside, squaresWide, sx, sy) - near(inside, squaresWide, sx, sy);
      const isOwn = near(mine, squaresWide, sx, sy) <= near(next, squaresWide, sx, sy) + OVERLAP;
      const alpha = !isOwn || near(hidden, squaresWide, sx, sy) < CLEAR ? <f32>0 : clamp((RIM - far) / FADE);
      if (alpha <= 0) { store<u32>(to, 0); continue; }
      const from = canvas + ((<usize>(y - bandTop) * width + x) << 4);
      const r = graded(look, from, 0);
      const g = graded(look, from, 1);
      const b = graded(look, from, 2);
      const light: f32 = 0.22 * r + 0.707 * g + 0.071 * b;
      const base: f32 = far < 0 ? 1 : max(<f32>0, 1 - far / RIM * 0.5);
      const line: f32 = min(<f32>1, max(<f32>0, 1 - abs(far) / EDGE) * 1.4);
      store<u8>(to, final(colours, 0, light + (r - light) * saturation, base, line));
      store<u8>(to, final(colours, 1, light + (g - light) * saturation, base, line), 1);
      store<u8>(to, final(colours, 2, light + (b - light) * saturation, base, line), 2);
      store<u8>(to, <u8>nearest(alpha * 255), 3);
    }
}

/** The finished picture at half its size, whose sides are even: where its pixels are, or why not. */
export function halve(): i32 {
  if ((width | height) & 1) return BAD_SIZE;
  const row = <usize>width << 2;
  const small = out + row * height;
  let to = small;
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2, to += 4) {
      const at = out + row * y + (x << 2);
      const a = <u32>load<u8>(at, 3);
      const b = <u32>load<u8>(at, 7);
      const c = <u32>load<u8>(at + row, 3);
      const d = <u32>load<u8>(at + row, 7);
      const alpha = a + b + c + d;
      store<u32>(to, 0);
      if (!alpha) continue;
      /* a clear pixel's colour says nothing */
      for (let k = 0; k < 3; k++)
        store<u8>(to + k, <u8>((a * load<u8>(at + k) + b * load<u8>(at + k, 4) + c * load<u8>(at + row + k) + d * load<u8>(at + row + k, 4) + (alpha >> 1)) / alpha));
      store<u8>(to, <u8>((alpha + 2) >> 2), 3);
    }
  return <i32>small;
}

@inline
function clamp(v: f32): f32 { return min(<f32>1, max(<f32>0, v)); }

@inline
function graded(look: usize, from: usize, k: usize): f32 {
  const at = <usize>nearest(clamp(load<f32>(from + (k << 2))) * <f32>(CURVE - 1));
  return load<f32>(look + ((k * CURVE + at) << 2));
}

@inline
function final(colours: usize, k: usize, v: f32, base: f32, line: f32): u8 {
  const lifted = load<f32>(look + LIFTED_AT + (<usize>nearest(clamp(v) * <f32>(LIFTS - 1)) << 2));
  const floor = load<f32>(colours + (k << 2)) * base;
  const shown = floor + lifted * (1 - floor);
  return <u8>nearest(clamp(shown + (load<f32>(colours + (k << 2), 12) - shown) * line) * 255);
}

@inline
function near(field: usize, across: i32, x: f32, y: f32): f32 {
  const i = <i32>x;
  const j = <i32>y;
  const a = x - <f32>i;
  const b = y - <f32>j;
  const at = field + ((<usize>j * across + i) << 2);
  const over = at + (<usize>across << 2);
  return (load<f32>(at) * (1 - a) + load<f32>(at, 4) * a) * (1 - b) + (load<f32>(over) * (1 - a) + load<f32>(over, 4) * a) * b;
}

/* how far each square is, in units, from the nearest of these kinds, a bit each: about */
function distances(squares: usize, w: i32, h: i32, out: usize, kinds: i32): void {
  const n = <usize>w * h;
  const diagonal: f32 = 1.4142135;
  for (let i: usize = 0; i < n; i++) store<f32>(out + (i << 2), (kinds >> (load<u8>(squares + i) & 3)) & 1 ? <f32>0 : <f32>1e9);
  for (let pass = 0; pass < 2; pass++) {
    const step = pass == 0 ? -1 : 1;
    const back = step * w;
    for (let i = 0; i < h; i++)
      for (let j = 0; j < w; j++) {
        const y = pass == 0 ? i : h - 1 - i;
        const x = pass == 0 ? j : w - 1 - j;
        const at = out + ((<usize>y * w + x) << 2);
        let best = load<f32>(at);
        if (best == 0) continue;
        const hasSide = j > 0;
        const hasRow = i > 0;
        if (hasSide) best = min(best, load<f32>(at + (step << 2)) + 1);
        if (hasRow) {
          best = min(best, load<f32>(at + (back << 2)) + 1);
          if (hasSide) best = min(best, load<f32>(at + ((back + step) << 2)) + diagonal);
          if (j < w - 1) best = min(best, load<f32>(at + ((back - step) << 2)) + diagonal);
        }
        store<f32>(at, best);
      }
  }
  for (let i: usize = 0; i < n; i++) store<f32>(out + (i << 2), load<f32>(out + (i << 2)) / PER_UNIT);
}

// ---- a floor: its rooms' pictures, each averaged down to where it lies on the map ----

const FLOOR_PIXELS: usize = HEAP;
let floorWidth: i32 = 0;
let floorHeight: i32 = 0;
/* which cell each of its pixels is of, two bytes each: 0 for none */
let owners: usize = 0;

/** Clears the way for a floor this size, none of it painted; no size at all lets the last one go. The
 * textures held move along. */
export function floor(w: i32, h: i32): i32 {
  if (w < 0 || h < 0 || w > MAX_SIDE || h > MAX_SIDE) return BAD_SIZE;
  const count = <usize>w * h;
  const start = even(FLOOR_PIXELS + count * 6);
  const bytes = texturesEnd - texturesStart;
  if (!fits(start + bytes)) return NO_MEMORY;
  memory.copy(start, texturesStart, bytes);
  for (let i = 0; i < tiles; i++) {
    const place = <usize>load<u32>(HELD + (<usize>i << 3));
    const at = load<u32>(place);
    if (at) store<u32>(place, at - <u32>texturesStart + <u32>start);
  }
  texturesStart = start;
  texturesEnd = start + bytes;
  forgetBlocks();
  floorWidth = w;
  floorHeight = h;
  owners = FLOOR_PIXELS + (count << 2);
  memory.fill(FLOOR_PIXELS, 0, count * 6);
  return OK;
}

/* two cells whose pictures run into each other, with nothing hidden between them */
@inline
function meet(a: i32, b: i32): bool {
  const one = CELLS + (<usize>a << 3);
  const other = CELLS + (<usize>b << 3);
  return load<i32>(one) == load<i32>(other) && (load<i32>(one, 4) | load<i32>(other, 4)) != 0;
}

const MIXED = memory.data(16);

/* the painted picture's colour over a part of it, times its alpha, and that alpha: 0 to 255 */
function average(x0: f64, x1: f64, y0: f64, y1: f64): void {
  let r: f64 = 0; let g: f64 = 0; let b: f64 = 0; let a: f64 = 0;
  const top = max(0.0, y0); const low = min(<f64>height, y1);
  const first = max(0.0, x0); const last = min(<f64>width, x1);
  for (let y = <i32>top; <f64>y < low; y++) {
    const tall = min(low, <f64>(y + 1)) - max(top, <f64>y);
    for (let x = <i32>first; <f64>x < last; x++) {
      const at = out + ((<usize>y * width + x) << 2);
      const alpha = <f64>load<u8>(at, 3);
      if (alpha == 0) continue;
      const share = alpha * tall * (min(last, <f64>(x + 1)) - max(first, <f64>x));
      r += share * load<u8>(at);
      g += share * load<u8>(at, 1);
      b += share * load<u8>(at, 2);
      a += share;
    }
  }
  const whole = (x1 - x0) * (y1 - y0);
  store<f32>(MIXED, a == 0 ? 0 : <f32>(r / a));
  store<f32>(MIXED, a == 0 ? 0 : <f32>(g / a), 4);
  store<f32>(MIXED, a == 0 ? 0 : <f32>(b / a), 8);
  store<f32>(MIXED, <f32>(a / whole), 12);
}

const HALF: f32 = 127.5;

/** Lays the picture just painted on the floor, between these sides of it, as the cell of this number.
 * A pixel is one cell's only, so that a room shown brings nothing of another with it: where two lie
 * over each other it is the later one's. Those that meet are mixed. */
export function settle(cell: i32, group: i32, isPlace: i32, x0: f64, y0: f64, x1: f64, y1: f64): i32 {
  if (cell < 1 || cell >= MOST_CELLS || !(x1 > x0) || !(y1 > y0)) return BAD_SIZE;
  store<i32>(CELLS + (<usize>cell << 3), group);
  store<i32>(CELLS + (<usize>cell << 3), isPlace, 4);
  const across = <f64>width / (x1 - x0);
  const down = <f64>height / (y1 - y0);
  const right = <i32>min(<f64>floorWidth, Math.ceil(x1));
  const bottom = <i32>min(<f64>floorHeight, Math.ceil(y1));
  for (let y = <i32>max(0.0, Math.floor(y0)); y < bottom; y++)
    for (let x = <i32>max(0.0, Math.floor(x0)); x < right; x++) {
      average((<f64>x - x0) * across, (<f64>x + 1 - x0) * across, (<f64>y - y0) * down, (<f64>y + 1 - y0) * down);
      const alpha = load<f32>(MIXED, 12);
      if (alpha < 0.5) continue;
      const n = <usize>y * floorWidth + x;
      const to = FLOOR_PIXELS + (n << 2);
      const owner = <i32>load<u16>(owners + (n << 1));
      const there = <f32>load<u8>(to, 3);
      let own: f32 = 1;
      if (owner && owner != cell) {
        if (meet(owner, cell)) own = alpha / (alpha + there);
        else if (alpha < HALF && alpha <= there) continue;
      }
      for (let k: usize = 0; k < 3; k++)
        store<u8>(to + k, <u8>nearest(load<f32>(MIXED + (k << 2)) * own + <f32>load<u8>(to + k) * (1 - own)));
      store<u8>(to, <u8>nearest(min(<f32>255, own < 1 ? alpha + there : alpha)), 3);
      if (own >= 0.5) store<u16>(owners + (n << 1), <u16>cell);
    }
  return OK;
}

/** Leaves a pixel bare between two cells that don't meet: a line round one is only so true, and the
 * other may not be known yet. */
export function part(): i32 {
  for (let y = 0; y < floorHeight; y++)
    for (let x = 0; x < floorWidth; x++) {
      if (x + 1 < floorWidth) split(x, y, x + 1, y);
      if (y + 1 == floorHeight) continue;
      split(x, y, x, y + 1);
      if (x + 1 < floorWidth) split(x, y, x + 1, y + 1);
      if (x > 0) split(x, y, x - 1, y + 1);
    }
  return OK;
}

@inline
function split(x: i32, y: i32, u: i32, v: i32): void {
  const a = <usize>y * floorWidth + x;
  const b = <usize>v * floorWidth + u;
  const one = <i32>load<u16>(owners + (a << 1));
  const other = <i32>load<u16>(owners + (b << 1));
  if (!one || !other || one == other || meet(one, other)) return;
  const bare = load<u8>(FLOOR_PIXELS + (a << 2), 3) < load<u8>(FLOOR_PIXELS + (b << 2), 3) ? a : b;
  store<u32>(FLOOR_PIXELS + (bare << 2), 0);
  store<u16>(owners + (bare << 1), 0);
}

/** Where the floor's pixels are. */
export function floorAt(): i32 { return <i32>FLOOR_PIXELS; }

/** Which pixels of a part of the floor are a cell's, a byte each, the bottom row first: where they are,
 * or why not. The last room's picture is gone. */
export function mask(cell: i32, x: i32, y: i32, w: i32, h: i32): i32 {
  if (x < 0 || y < 0 || w < 1 || h < 1 || x + w > floorWidth || y + h > floorHeight) return BAD_SIZE;
  if (!fits(texturesEnd + <usize>w * h)) return NO_MEMORY;
  for (let row = 0; row < h; row++)
    for (let i = 0; i < w; i++) {
      const at = owners + ((<usize>(y + h - 1 - row) * floorWidth + x + i) << 1);
      store<u8>(texturesEnd + <usize>row * w + i, load<u16>(at) == cell ? 1 : 0);
    }
  return <i32>texturesEnd;
}
