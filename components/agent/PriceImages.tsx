"use client";

import { useEffect, useRef, useState } from "react";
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

function header(ctx: CanvasRenderingContext2D, W: number, logo: HTMLImageElement | null, title: string, promo: boolean) {
  const g = ctx.createLinearGradient(0, 0, W, 260);
  g.addColorStop(0, ORANGE); g.addColorStop(1, "#c2410c");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 260);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.beginPath(); ctx.arc(W - 90, 40, 160, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(80, 250, 110, 0, Math.PI * 2); ctx.fill();
  if (logo) { ctx.save(); roundRect(ctx, 60, 50, 96, 96, 22); ctx.clip(); ctx.drawImage(logo, 60, 50, 96, 96); ctx.restore(); }
  ctx.fillStyle = "#fff"; ctx.textBaseline = "alphabetic";
  ctx.font = "800 58px system-ui, -apple-system, Segoe UI, Roboto, sans-serif"; ctx.fillText("LaundryPoint", 180, 112);
  ctx.font = "500 28px system-ui, -apple-system, Segoe UI, Roboto, sans-serif"; ctx.fillText("Wash · Dry · Iron · Delivered in Awka", 182, 150);
  ctx.font = "800 46px system-ui, -apple-system, Segoe UI, Roboto, sans-serif"; ctx.fillText(title, 60, 225);
  if (promo) {
    ctx.save(); ctx.translate(W - 70, 225); ctx.font = "800 30px system-ui, sans-serif";
    const t = "PROMO PRICES"; const w = ctx.measureText(t).width + 44;
    ctx.fillStyle = "#facc15"; roundRect(ctx, -w, -44, w, 60, 30); ctx.fill();
    ctx.fillStyle = DARK; ctx.fillText(t, -w + 22, -3); ctx.restore();
  }
}

function footer(ctx: CanvasRenderingContext2D, W: number, H: number, agentName: string, agentPhone: string | null, note: string) {
  const fh = 170;
  ctx.fillStyle = DARK; ctx.fillRect(0, H - fh, W, fh);
  ctx.fillStyle = "#fed7aa"; ctx.font = "600 26px system-ui, sans-serif"; ctx.fillText("Book your pickup with", 60, H - fh + 52);
  ctx.fillStyle = "#fff"; ctx.font = "800 44px system-ui, sans-serif";
  ctx.fillText(fitText(ctx, `${agentName}${agentPhone ? ` · ${agentPhone}` : ""}`, W - 120), 60, H - fh + 106);
  ctx.fillStyle = "#fdba74"; ctx.font = "500 24px system-ui, sans-serif"; ctx.fillText(fitText(ctx, note, W - 120), 60, H - fh + 146);
}

function drawPopular(ctx: CanvasRenderingContext2D, items: PriceItem[], promo: boolean, logo: HTMLImageElement | null, agentName: string, agentPhone: string | null) {
  const W = 1080, H = 1350;
  ctx.canvas.width = W; ctx.canvas.height = H;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
  header(ctx, W, logo, "Our prices", promo);
  const list = items.slice(0, 12);
  const top = 300, rowH = (H - 170 - top - 60) / list.length;
  list.forEach((it, k) => {
    const y = top + k * rowH;
    if (k % 2 === 0) { ctx.fillStyle = TINT; roundRect(ctx, 40, y, W - 80, rowH - 8, 18); ctx.fill(); }
    const mid = y + (rowH - 8) / 2 + 12;
    ctx.fillStyle = INK; ctx.font = "700 38px system-ui, sans-serif";
    ctx.fillText(fitText(ctx, it.name, 560), 76, mid);
    ctx.textAlign = "right";
    ctx.fillStyle = ORANGE; ctx.font = "800 44px system-ui, sans-serif"; ctx.fillText(n(it.price_kobo), W - 76, mid);
    if (promo && it.normal_kobo && it.normal_kobo > it.price_kobo) {
      const pw = ctx.measureText(n(it.price_kobo)).width;
      ctx.fillStyle = SOFT; ctx.font = "500 30px system-ui, sans-serif";
      const old = n(it.normal_kobo); const ow = ctx.measureText(old).width; const ox = W - 76 - pw - 24;
      ctx.fillText(old, ox, mid); ctx.strokeStyle = SOFT; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ox - ow - 2, mid - 10); ctx.lineTo(ox + 2, mid - 10); ctx.stroke();
    }
    ctx.textAlign = "left";
  });
  ctx.fillStyle = SOFT; ctx.font = "500 24px system-ui, sans-serif";
  ctx.fillText("Price per piece. Full price list available on request.", 60, H - 170 - 22);
  footer(ctx, W, H, agentName, agentPhone, "Pickup and delivery available · laundrypoint.app");
}

function drawFull(ctx: CanvasRenderingContext2D, items: PriceItem[], promo: boolean, logo: HTMLImageElement | null, agentName: string, agentPhone: string | null) {
  const W = 1240;
  const groups = new Map<string, PriceItem[]>();
  for (const it of items) { const c = it.category ?? "Other"; groups.set(c, [...(groups.get(c) ?? []), it]); }
  // Lay categories out in two columns, balancing by height.
  const rowH = 44, headH = 70, gap = 26;
  const cols: { cat: string; rows: PriceItem[] }[][] = [[], []]; const colH = [0, 0];
  for (const [cat, rows] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const c = colH[0] <= colH[1] ? 0 : 1; cols[c].push({ cat, rows }); colH[c] += headH + rows.length * rowH + gap;
  }
  const top = 300; const H = top + Math.max(...colH) + 60 + 170;
  ctx.canvas.width = W; ctx.canvas.height = H;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
  header(ctx, W, logo, "Full price list", promo);
  const colW = (W - 120 - 40) / 2;
  cols.forEach((col, ci) => {
    const x = 60 + ci * (colW + 40); let y = top;
    for (const g of col) {
      ctx.fillStyle = ORANGE; roundRect(ctx, x, y, colW, 52, 14); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "800 28px system-ui, sans-serif"; ctx.fillText(fitText(ctx, g.cat.toUpperCase(), colW - 40), x + 20, y + 36);
      y += headH;
      g.rows.forEach((it, k) => {
        if (k % 2 === 1) { ctx.fillStyle = TINT; ctx.fillRect(x, y - 32, colW, rowH); }
        ctx.fillStyle = INK; ctx.font = "500 25px system-ui, sans-serif";
        ctx.fillText(fitText(ctx, it.name + (it.units > 1 ? " *" : ""), colW - 150), x + 14, y);
        ctx.textAlign = "right"; ctx.fillStyle = DARK; ctx.font = "800 26px system-ui, sans-serif"; ctx.fillText(n(it.price_kobo), x + colW - 14, y); ctx.textAlign = "left";
        y += rowH;
      });
      y += gap;
    }
  });
  ctx.fillStyle = SOFT; ctx.font = "500 22px system-ui, sans-serif";
  ctx.fillText("Prices per piece. * Big item.", 60, H - 170 - 24);
  footer(ctx, W, H, agentName, agentPhone, "Pickup and delivery available · laundrypoint.app");
}

function PriceCanvas({ kind, items, promo, agentName, agentPhone }: { kind: "popular" | "full"; items: PriceItem[]; promo: boolean; agentName: string; agentPhone: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const logo = await loadLogo();
      const c = ref.current; const ctx = c?.getContext("2d");
      if (!c || !ctx || cancelled) return;
      if (kind === "popular") drawPopular(ctx, items, promo, logo, agentName, agentPhone); else drawFull(ctx, items, promo, logo, agentName, agentPhone);
      setUrl(c.toDataURL("image/png"));
    })();
    return () => { cancelled = true; };
  }, [kind, items, promo, agentName, agentPhone]);
  const file = kind === "popular" ? "laundrypoint-prices.png" : "laundrypoint-full-price-list.png";
  return (
    <div className="space-y-3">
      <canvas ref={ref} className="h-auto w-full max-w-md rounded-lg border border-line shadow-sm" aria-label={kind === "popular" ? "Popular prices image" : "Full price list image"} />
      {url && <a href={url} download={file} className="btn-primary inline-flex items-center gap-2"><Download className="h-4 w-4" aria-hidden />Download image</a>}
    </div>
  );
}

export function PriceImages({ items, promo, agentName, agentPhone }: { items: PriceItem[]; promo: boolean; agentName: string; agentPhone: string | null }) {
  const popular = [...items].filter((i) => i.units === 1).sort((a, b) => a.popular - b.popular || a.price_kobo - b.price_kobo).slice(0, 12);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-2">
        <h3 className="font-semibold">Popular prices <span className="text-sm font-normal text-ink-soft">(for WhatsApp status)</span></h3>
        <PriceCanvas kind="popular" items={popular} promo={promo} agentName={agentName} agentPhone={agentPhone} />
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Full price list <span className="text-sm font-normal text-ink-soft">(to print or send)</span></h3>
        <PriceCanvas kind="full" items={items} promo={promo} agentName={agentName} agentPhone={agentPhone} />
      </div>
    </div>
  );
}
