import type { PDFPageProxy } from "pdfjs-dist";

// 「営業先名 | 画像 | 入り方の説明」の3列の表で作られた資料(PDF)を読み取る。
// PDF はこの端末の中だけで処理し、登録ボタンを押すまでどこにも送らない。
export interface AccessEntry {
  name: string;
  text: string;
  page: number; // 最初に出てくるページ
  images: Blob[];
}

const SCALE = 2.5; // 描画倍率(1pt = 2.5px)
type Pdfjs = typeof import("pdfjs-dist");
type Matrix = [number, number, number, number, number, number];

interface PlacedText {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
}
interface PlacedImage {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Row {
  top: number;
  bottom: number;
  cols: number[]; // 縦線4本の位置
}

async function loadPdfjs(): Promise<Pdfjs> {
  // 大きい部品なので、取り込み画面で使うときだけ読み込む(legacy = 少し古いスマホでも動く版)
  const [lib, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<unknown> as Promise<Pdfjs>,
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
}

const groupRuns = (values: number[]): number[] => {
  const out: number[][] = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1] <= 2) last.push(v);
    else out.push([v]);
  }
  return out.map((g) => (g[0] + g[g.length - 1]) / 2);
};

// 罫線を画素から探して、表の行と列を割り出す
function findRows(img: ImageData, fallbackCols: number[] | null): Row[] {
  const { width: W, height: H, data } = img;
  const dark = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return data[i] + data[i + 1] + data[i + 2] < 330;
  };
  const longRun = (x: number) => {
    let run = 0;
    for (let y = 0; y < H; y++) {
      run = dark(x, y) ? run + 1 : 0;
      if (run >= 18 * SCALE) return true;
    }
    return false;
  };
  let left = 0;
  while (left < W && !longRun(left)) left++;
  const probe = Math.round(100 * SCALE);
  if (left + probe >= W) return [];
  const ys: number[] = [];
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = left; x < left + probe; x++) if (dark(x, y)) n++;
    if (n >= probe * 0.97) ys.push(y);
  }
  const lines = groupRuns(ys);
  const rows: Row[] = [];
  let cols = fallbackCols;
  for (let i = 0; i + 1 < lines.length; i++) {
    const [top, bottom] = [lines[i], lines[i + 1]];
    if (bottom - top < 10 * SCALE) continue;
    // 行の上端の余白(画像や文字がまだ無い所)で縦線を探す
    const from = Math.round(top + 1.8 * SCALE);
    const to = Math.round(top + 3.6 * SCALE);
    const xs: number[] = [];
    for (let x = Math.max(0, left - 2); x < W; x++) {
      let all = true;
      for (let y = from; y <= to && all; y++) all = dark(x, y);
      if (all) xs.push(x);
    }
    const found = groupRuns(xs);
    if (found.length === 4) cols = found;
    if (cols) rows.push({ top, bottom, cols });
  }
  return rows;
}

// 文字の断片を行にまとめる。セルの右端まで詰まった行は折り返しとみなしてつなげる
function joinText(items: PlacedText[], right: number): string {
  const lines: PlacedText[][] = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].y - it.y) < it.size * 0.5) line.push(it);
    else lines.push([it]);
  }
  let out = "";
  lines.forEach((line, i) => {
    line.sort((a, b) => a.x - b.x);
    out += line.map((t) => t.str).join("").trim();
    const next = lines[i + 1];
    if (!next) return;
    const size = line[0].size;
    const end = Math.max(...line.map((t) => t.x + t.w));
    if (next[0].y - line[0].y > size * 1.9) out += "\n\n";
    else if (right - end > size * 2.6) out += "\n";
  });
  return out.trim();
}

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

// ページに貼られた画像の位置(回転していないものだけ)
async function placedImages(lib: Pdfjs, page: PDFPageProxy, base: Matrix): Promise<PlacedImage[]> {
  const { fnArray, argsArray } = await page.getOperatorList();
  const out: PlacedImage[] = [];
  const stack: Matrix[] = [];
  let m = base;
  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (fn === lib.OPS.save) stack.push(m);
    else if (fn === lib.OPS.restore) m = stack.pop() ?? base;
    else if (fn === lib.OPS.transform) m = multiply(m, args as Matrix);
    else if (fn === lib.OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m = multiply(m, args[0] as Matrix);
    } else if (fn === lib.OPS.paintFormXObjectEnd) m = stack.pop() ?? base;
    else if (fn === lib.OPS.paintImageXObject) {
      const [a, b, c, d, e, f] = m;
      if (Math.abs(b) < 0.5 && Math.abs(c) < 0.5 && a > 0 && d < 0) out.push({ id: args[0], x: e, y: f + d, w: a, h: -d });
    }
  });
  return out;
}

const newCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
const context = (c: HTMLCanvasElement) => {
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("この端末では画像を処理できませんでした");
  return ctx;
};
const toJpeg = (c: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error("画像を変換できませんでした"))), "image/jpeg", 0.85),
  );

// 表の枠で右側が切れて見える画像は、PDF の中に残っている元の画像を使う。
// ただし上から別に描き込みがある(見た目と元画像が違う)場合は、見た目どおりのほうを使うため null を返す
function originalImage(page: PDFPageProxy, img: PlacedImage, canvas: HTMLCanvasElement, clip: { x: number; y: number; w: number; h: number }): HTMLCanvasElement | null {
  const objs = img.id.startsWith("g_") ? page.commonObjs : page.objs;
  if (!objs.has(img.id)) return null;
  const obj = objs.get(img.id) as { bitmap?: ImageBitmap; width: number; height: number } | null;
  if (!obj?.bitmap) return null;
  const scale = Math.min(1, 1600 / Math.max(obj.width, obj.height));
  const full = newCanvas(obj.width * scale, obj.height * scale);
  const fctx = context(full);
  fctx.fillStyle = "#fff";
  fctx.fillRect(0, 0, full.width, full.height);
  fctx.drawImage(obj.bitmap, 0, 0, full.width, full.height);

  const x0 = Math.max(clip.x, img.x);
  const y0 = Math.max(clip.y, img.y);
  const w = Math.min(clip.x + clip.w, img.x + img.w) - x0;
  const h = Math.min(clip.y + clip.h, img.y + img.h) - y0;
  if (w <= 0 || h <= 0) return null;
  const N = 96;
  const sample = (src: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number) => {
    const ctx = context(newCanvas(N, N));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, N, N);
    return ctx.getImageData(0, 0, N, N).data;
  };
  const kx = full.width / img.w;
  const ky = full.height / img.h;
  const seen = sample(canvas, x0, y0, w, h);
  const orig = sample(full, (x0 - img.x) * kx, (y0 - img.y) * ky, w * kx, h * ky);
  let differ = 0;
  for (let i = 0; i < seen.length; i += 4) {
    if (Math.max(Math.abs(seen[i] - orig[i]), Math.abs(seen[i + 1] - orig[i + 1]), Math.abs(seen[i + 2] - orig[i + 2])) > 100) differ++;
  }
  return differ > N * N * 0.01 ? null : full;
}

// セルの中の、余白を除いた部分を切り出す(何も無ければ null)
function cropCell(canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement | null {
  const [X, Y, W, H] = [Math.ceil(x), Math.ceil(y), Math.floor(w), Math.floor(h)];
  if (W < 1 || H < 1) return null;
  const { data } = context(canvas).getImageData(X, Y, W, H);
  let [x0, y0, x1, y1] = [W, H, -1, -1];
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 4;
      if (data[k] + data[k + 1] + data[k + 2] >= 735) continue;
      if (i < x0) x0 = i;
      if (i > x1) x1 = i;
      if (j < y0) y0 = j;
      if (j > y1) y1 = j;
    }
  }
  if (x1 - x0 < 20 * SCALE || y1 - y0 < 20 * SCALE) return null;
  const out = newCanvas(x1 - x0 + 1, y1 - y0 + 1);
  context(out).drawImage(canvas, X + x0, Y + y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

export async function readAccessPdf(file: File, onProgress?: (page: number, total: number) => void): Promise<AccessEntry[]> {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const entries: AccessEntry[] = [];
  let cols: number[] | null = null;
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: SCALE });
      const canvas = newCanvas(viewport.width, viewport.height);
      const ctx = context(canvas);
      await page.render({ canvasContext: ctx, viewport, background: "#fff" }).promise;
      const rows = findRows(ctx.getImageData(0, 0, canvas.width, canvas.height), cols);
      if (rows.length > 0) {
        cols = rows[rows.length - 1].cols;
        const texts: PlacedText[] = [];
        for (const it of (await page.getTextContent()).items) {
          if (!("str" in it) || !it.str.trim()) continue;
          const [x, y] = viewport.convertToViewportPoint(it.transform[4], it.transform[5]);
          texts.push({ str: it.str, x, y, w: it.width * SCALE, size: Math.hypot(it.transform[2], it.transform[3]) * SCALE });
        }
        const images = await placedImages(lib, page, viewport.transform as Matrix);
        for (const row of rows) {
          const cell = (c: number) =>
            joinText(
              texts.filter((t) => t.y > row.top && t.y < row.bottom && t.x >= row.cols[c] - 2 && t.x < row.cols[c + 1] - 2),
              row.cols[c + 1],
            );
          const name = cell(0).replace(/\s*\n\s*/g, " ");
          const text = cell(2);
          const clip = {
            x: row.cols[1] + 1.5 * SCALE,
            y: row.top + 1.5 * SCALE,
            w: row.cols[2] - row.cols[1] - 2.5 * SCALE,
            h: row.bottom - row.top - 3 * SCALE,
          };
          let picture = cropCell(canvas, clip.x, clip.y, clip.w, clip.h);
          const inCell = images.filter(
            (im) => im.x >= row.cols[1] - 2 && im.x < row.cols[2] && im.y + im.h / 2 > row.top && im.y + im.h / 2 < row.bottom,
          );
          if (picture && inCell.length === 1 && inCell[0].x + inCell[0].w > row.cols[2] + 2 * SCALE) {
            picture = originalImage(page, inCell[0], canvas, clip) ?? picture;
          }
          if (!name && !text && !picture) continue;
          // 営業先名が空の行は、前の営業先の続き(2枚目の画像など)
          let entry = entries[entries.length - 1];
          if (name || !entry) {
            entry = { name, text: "", page: p, images: [] };
            entries.push(entry);
          }
          if (text) entry.text = entry.text ? `${entry.text}\n${text}` : text;
          if (picture) entry.images.push(await toJpeg(picture));
        }
      }
      canvas.width = canvas.height = 0; // スマホのメモリを早めに空ける
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return entries;
}
