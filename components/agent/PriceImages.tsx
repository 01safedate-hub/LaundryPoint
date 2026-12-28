"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";

export type PriceItem = { id: string; name: string; category: string | null; price_kobo: number; normal_kobo: number | null; units: number; popular: number };

const ORANGE = "#ea580c";
const DARK = "#7c2d12";
const INK = "#1f2937";
const SOFT = "#6b7280";
const TINT = "#fff7ed";

const n = (kobo: number) => "₦" + Math.round(kobo / 100).toLocaleString("en-NG");

function loadLogo(): Promise<HTMLImageElement | null> {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = "/brand/icon/192.png"; });
}

function fitText(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const F = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
export type PriceExtras = { packaging_kobo: number; stain: { single: number; multiple: number; extreme: number } | null };
type Info = { promo: boolean; extras: PriceExtras; name: string; phone: string | null; date: string };

function bubble(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,0.09)"; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,0.28)"; ctx.stroke();
  ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.18, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,0.45)"; ctx.fill();
}

function background(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = "#fffaf5"; ctx.fillRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, W, 360);
  g.addColorStop(0, "#f97316"); g.addColorStop(0.55, ORANGE); g.addColorStop(1, "#9a3412");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 300);
  ctx.bezierCurveTo(W * 0.72, 380, W * 0.32, 250, 0, 340); ctx.closePath(); ctx.fill();
  bubble(ctx, W - 130, 90, 74); bubble(ctx, W - 290, 46, 30); bubble(ctx, W - 60, 230, 44); bubble(ctx, W - 240, 190, 18); bubble(ctx, 40, 30, 52);
}

function header(ctx: CanvasRenderingContext2D, W: number, logo: HTMLImageElement | null, title: string, info: Info) {
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  if (logo) { ctx.save(); roundRect(ctx, 56, 46, 100, 100, 28); ctx.clip(); ctx.drawImage(logo, 56, 46, 100, 100); ctx.restore(); }
  ctx.fillStyle = "#fff"; ctx.font = `800 56px ${F}`; ctx.fillText("LaundryPoint", 178, 100);
  ctx.fillStyle = "#ffedd5"; ctx.font = `500 27px ${F}`; ctx.fillText("Wash · Dry · Iron · Delivered in Awka", 180, 138);
  ctx.fillStyle = "#fff"; ctx.font = `800 66px ${F}`; ctx.fillText(title, 56, 232);
  ctx.font = `600 24px ${F}`;
  const chip = `${info.promo ? "PROMO PRICES · " : ""}Prices as of ${info.date}`;
  const w = ctx.measureText(chip).width + 36;
  ctx.fillStyle = info.promo ? "#facc15" : "rgba(255,255,255,0.2)"; roundRect(ctx, 56, 252, w, 44, 22); ctx.fill();
  ctx.fillStyle = info.promo ? DARK : "#fff"; ctx.fillText(chip, 74, 282);
}

/** Packaging and stain removal are part of the price a customer pays, so they are on every picture. */
function extrasBox(ctx: CanvasRenderingContext2D, W: number, y: number, info: Info) {
  ctx.fillStyle = "#ffedd5"; roundRect(ctx, 44, y, W - 88, 112, 22); ctx.fill();
  ctx.fillStyle = DARK; ctx.font = `800 25px ${F}`;
  ctx.fillText(info.extras.packaging_kobo > 0 ? `Packaging: ${n(info.extras.packaging_kobo)} per order` : "Good to know", 70, y + 46);
  ctx.font = `500 23px ${F}`; ctx.fillStyle = INK;
  const s = info.extras.stain;
  if (s) ctx.fillText(fitText(ctx, `Stain removal per item: one spot ${n(s.single)} · several ${n(s.multiple)} · extreme ${n(s.extreme)}`, W - 140), 70, y + 86);
}

function footer(ctx: CanvasRenderingContext2D, W: number, H: number, info: Info) {
  const fh = 176;
  const g = ctx.createLinearGradient(0, H - fh, W, H);
  g.addColorStop(0, DARK); g.addColorStop(1, "#431407");
  ctx.fillStyle = g; ctx.fillRect(0, H - fh, W, fh);
  bubble(ctx, W - 80, H - 60, 56); bubble(ctx, W - 180, H - 130, 20);
  ctx.fillStyle = "#fed7aa"; ctx.font = `600 26px ${F}`; ctx.fillText(info.name === "LaundryPoint" ? "Book your pickup today" : "Book your pickup with", 56, H - fh + 52);
  ctx.fillStyle = "#fff"; ctx.font = `800 46px ${F}`;
  ctx.fillText(fitText(ctx, `${info.name === "LaundryPoint" ? "Call or WhatsApp" : info.name}${info.phone ? ` · ${info.phone}` : ""}`, W - 240), 56, H - fh + 108);
  ctx.fillStyle = "#fdba74"; ctx.font = `500 24px ${F}`; ctx.fillText("Pickup and delivery available · laundrypoint.app", 56, H - fh + 148);
}

function pricePill(ctx: CanvasRenderingContext2D, right: number, mid: number, it: PriceItem, promo: boolean, size: number) {
  ctx.textAlign = "right"; ctx.font = `800 ${size}px ${F}`;
  const price = n(it.price_kobo); const w = ctx.measureText(price).width + size;
  ctx.fillStyle = ORANGE; roundRect(ctx, right - w, mid - size * 0.82, w, size * 1.6, size * 0.8); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.fillText(price, right - size / 2, mid + size * 0.34);
  if (promo && it.normal_kobo && it.normal_kobo > it.price_kobo) {
    ctx.fillStyle = SOFT; ctx.font = `500 ${Math.round(size * 0.65)}px ${F}`;
    const old = n(it.normal_kobo); const ow = ctx.measureText(old).width; const ox = right - w - 14;
    ctx.fillText(old, ox, mid + size * 0.25); ctx.strokeStyle = SOFT; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(ox - ow - 2, mid + 2); ctx.lineTo(ox + 2, mid + 2); ctx.stroke();
  }
  ctx.textAlign = "left";
}

function drawPopular(ctx: CanvasRenderingContext2D, items: PriceItem[], logo: HTMLImageElement | null, info: Info) {
  const W = 1080, rows = Math.ceil(items.length / 2), cardH = 150, gap = 20, top = 390;
  const H = top + rows * (cardH + gap) + 16 + 112 + 40 + 176;
  ctx.canvas.width = W; ctx.canvas.height = H;
  background(ctx, W, H);
  header(ctx, W, logo, "Popular prices", info);
  const colW = (W - 88 - gap) / 2;
  items.forEach((it, k) => {
    const x = 44 + (k % 2) * (colW + gap), y = top + Math.floor(k / 2) * (cardH + gap);
    ctx.save(); ctx.shadowColor = "rgba(124,45,18,0.14)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    ctx.fillStyle = "#fff"; roundRect(ctx, x, y, colW, cardH, 26); ctx.fill(); ctx.restore();
    ctx.fillStyle = "#fdba74"; roundRect(ctx, x, y + 34, 10, cardH - 68, 5); ctx.fill();
    ctx.fillStyle = INK; ctx.font = `800 36px ${F}`; ctx.fillText(fitText(ctx, it.name, colW - 60), x + 32, y + 56);
    ctx.fillStyle = SOFT; ctx.font = `500 22px ${F}`; ctx.fillText("per piece", x + 32, y + 118);
    pricePill(ctx, x + colW - 22, y + 108, it, info.promo, 34);
  });
  const after = top + rows * (cardH + gap) + 16;
  extrasBox(ctx, W, after, info);
  footer(ctx, W, H, info);
}

function drawFull(ctx: CanvasRenderingContext2D, items: PriceItem[], logo: HTMLImageElement | null, info: Info) {
  const W = 1240;
  const groups = new Map<string, PriceItem[]>();
  for (const it of items) { const c = it.category ?? "Other"; groups.set(c, [...(groups.get(c) ?? []), it]); }
  // Three columns would be too small to read on a phone, so two, balanced by height.
  const rowH = 46, headH = 66, pad = 14, gap = 24, top = 380;
  const cols: { cat: string; rows: PriceItem[] }[][] = [[], []]; const colH = [0, 0];
  for (const [cat, rows] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const c = colH[0] <= colH[1] ? 0 : 1; cols[c].push({ cat, rows }); colH[c] += headH + rows.length * rowH + pad + gap;
  }
  const after = top + Math.max(...colH) + 6;
  const H = after + 112 + 40 + 176;
  ctx.canvas.width = W; ctx.canvas.height = H;
  background(ctx, W, H);
  header(ctx, W, logo, "Full price list", info);
  const colW = (W - 88 - gap) / 2;
  cols.forEach((col, ci) => {
    const x = 44 + ci * (colW + gap); let y = top;
    for (const g of col) {
      const boxH = headH + g.rows.length * rowH + pad;
      ctx.save(); ctx.shadowColor = "rgba(124,45,18,0.12)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 6;
      ctx.fillStyle = "#fff"; roundRect(ctx, x, y, colW, boxH, 22); ctx.fill(); ctx.restore();
      ctx.fillStyle = DARK; roundRect(ctx, x + 12, y + 12, colW - 24, 44, 14); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `800 25px ${F}`; ctx.fillText(fitText(ctx, g.cat.toUpperCase(), colW - 64), x + 30, y + 43);
      g.rows.forEach((it, k) => {
        const ry = y + headH + k * rowH;
        if (k % 2 === 1) { ctx.fillStyle = TINT; ctx.fillRect(x + 12, ry, colW - 24, rowH); }
        ctx.fillStyle = INK; ctx.font = `500 25px ${F}`; ctx.fillText(fitText(ctx, it.name, colW - (info.promo && it.normal_kobo && it.normal_kobo > it.price_kobo ? 240 : 160)), x + 28, ry + 31);
        ctx.textAlign = "right"; ctx.fillStyle = "#c2410c"; ctx.font = `800 27px ${F}`; ctx.fillText(n(it.price_kobo), x + colW - 28, ry + 31);
        if (info.promo && it.normal_kobo && it.normal_kobo > it.price_kobo) {
          const pw = ctx.measureText(n(it.price_kobo)).width; const old = n(it.normal_kobo);
          ctx.fillStyle = SOFT; ctx.font = `500 20px ${F}`; const ow = ctx.measureText(old).width; const ox = x + colW - 28 - pw - 12;
          ctx.fillText(old, ox, ry + 31); ctx.strokeStyle = SOFT; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ox - ow - 2, ry + 24); ctx.lineTo(ox + 2, ry + 24); ctx.stroke();
        }
        ctx.textAlign = "left";
      });
      y += boxH + gap;
    }
  });
  extrasBox(ctx, W, after, info);
  footer(ctx, W, H, info);
}

function PriceCanvas({ kind, items, info }: { kind: "popular" | "full"; items: PriceItem[]; info: Info }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const key = JSON.stringify(info);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const logo = await loadLogo();
      const c = ref.current; const ctx = c?.getContext("2d");
      if (!c || !ctx || cancelled) return;
      const i = JSON.parse(key) as Info;
      if (kind === "popular") drawPopular(ctx, items, logo, i); else drawFull(ctx, items, logo, i);
      setUrl(c.toDataURL("image/png"));
    })();
    return () => { cancelled = true; };
  }, [kind, items, key]);
  const file = kind === "popular" ? "laundrypoint-popular-prices.png" : "laundrypoint-full-price-list.png";
  return (
    <div className="space-y-3">
      <canvas ref={ref} className="h-auto w-full max-w-md rounded-lg border border-line shadow-sm" aria-label={kind === "popular" ? "Popular prices picture" : "Full price list picture"} />
      {url && <a href={url} download={file} className="btn-primary inline-flex items-center gap-2"><Download className="h-4 w-4" aria-hidden />Download picture</a>}
    </div>
  );
}

export function PriceImages({ items, promo, extras, agentName = "LaundryPoint", agentPhone }: { items: PriceItem[]; promo: boolean; extras: PriceExtras; agentName?: string; agentPhone: string | null }) {
  // Popular means what customers order most; items nobody has ordered are left out.
  const popular = useMemo(() => [...items].filter((i) => i.popular < 999).sort((a, b) => a.popular - b.popular).slice(0, 14), [items]);
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" }).format(new Date());
  const info: Info = { promo, extras, name: agentName, phone: agentPhone, date };
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-2">
        <h3 className="font-semibold">Popular prices <span className="text-sm font-normal text-ink-soft">(short, for WhatsApp)</span></h3>
        <PriceCanvas kind="popular" items={popular} info={info} />
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Full price list <span className="text-sm font-normal text-ink-soft">(every item)</span></h3>
        <PriceCanvas kind="full" items={items} info={info} />
      </div>
    </div>
  );
}
