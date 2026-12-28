import { Logo } from "@/components/brand/Logo";
import Link from "next/link";
import { MapPin, MessageCircle, Phone } from "lucide-react";

export function Footer({ name, mapsUrl, whatsapp, phone }: { name: string; mapsUrl: string | null; whatsapp: string | null; phone: string | null }) {
  const wa = whatsapp ? `https://wa.me/${whatsapp.replace(/\D/g, "")}` : null;
  return (
    <footer className="border-t border-line bg-ink text-slate-300">
      <div className="container-page flex flex-col gap-6 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-lg font-bold text-white"><span className="inline-grid rounded-md bg-white p-1"><Logo size={28} /></span>{name}</p>
          <p className="mt-1 text-sm">Laundry pickup, cleaning and delivery.</p>
        </div>
        <div className="flex flex-wrap gap-5 text-sm">
          {phone && (
            <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-2 hover:text-white">
              <Phone className="h-4 w-4" aria-hidden />Call {phone}
            </a>
          )}
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-white">
              <MapPin className="h-4 w-4" aria-hidden />Visit us on Google Maps
            </a>
          )}
          {wa && (
            <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 hover:text-white">
              <MessageCircle className="h-4 w-4" aria-hidden />Chat on WhatsApp
            </a>
          )}
          <Link href="/areas" className="hover:text-white hover:underline">Areas we cover</Link>
          <Link href="/services" className="hover:text-white hover:underline">Services</Link>
          <Link href="/price-list" className="hover:text-white hover:underline">Download price list</Link>
          <Link href="/cleaning" className="hover:text-white hover:underline">House cleaning</Link>
          <Link href="/agent-signup" className="hover:text-white hover:underline">Partner with us</Link>
          <Link href="/guides" className="hover:text-white hover:underline">Guides</Link>
          <Link href="/privacy" className="hover:text-white hover:underline">Privacy Policy</Link>
        </div>
      </div>
      <div className="border-t border-slate-700 py-4 text-center text-xs text-slate-400">
        &copy; {new Date().getFullYear()} {name}. All rights reserved.
      </div>
    </footer>
  );
}
