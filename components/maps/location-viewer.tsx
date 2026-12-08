"use client";

import * as React from "react";
import { MapPin } from "lucide-react";
import "leaflet/dist/leaflet.css";

interface LocationViewerProps {
  latitude: number;
  longitude: number;
  locationName: string;
  label?: string;
}

export function LocationViewer({
  latitude,
  longitude,
  locationName,
  label = "Pinned Location",
}: LocationViewerProps) {
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = React.useRef<import("leaflet").Map | null>(null);

  React.useEffect(() => {
    let mounted = true;

    async function initMap() {
      if (!mapContainerRef.current) return;
      const L = await import("leaflet");
      if (!mounted || !mapContainerRef.current) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [latitude, longitude],
        zoom: 15,
        scrollWheelZoom: false,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      L.circleMarker([latitude, longitude], {
        radius: 8,
        color: "#FFFFFF",
        weight: 2.5,
        fillColor: "#2563EB",
        fillOpacity: 1,
      })
        .addTo(map)
        .bindPopup(locationName)
        .openPopup();

      mapInstanceRef.current = map;
      window.setTimeout(() => map.invalidateSize(), 120);
    }

    initMap();

    return () => {
      mounted = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [latitude, longitude, locationName]);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#0F172A]">
          <MapPin className="h-3.5 w-3.5 text-[#2563EB]" />
          {label}
        </span>
        <span className="font-mono text-[11px] text-[#64748B]">
          {latitude.toFixed(5)}, {longitude.toFixed(5)}
        </span>
      </div>
      <div
        ref={mapContainerRef}
        className="h-36 w-full overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]"
      />
    </div>
  );
}
