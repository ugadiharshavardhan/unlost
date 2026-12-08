"use client";

import * as React from "react";
import { Crosshair, MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import "leaflet/dist/leaflet.css";

interface LocationPickerProps {
  latitude: number | null;
  longitude: number | null;
  onChange: (coords: { latitude: number | null; longitude: number | null }) => void;
}

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629];

export function LocationPicker({
  latitude,
  longitude,
  onChange,
}: LocationPickerProps) {
  const mapContainerRef = React.useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = React.useRef<import("leaflet").Map | null>(null);
  const markerRef = React.useRef<import("leaflet").Marker | null>(null);
  const leafletRef = React.useRef<typeof import("leaflet") | null>(null);
  const onChangeRef = React.useRef(onChange);

  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const [geoError, setGeoError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let mounted = true;

    async function initMap() {
      if (!mapContainerRef.current || mapInstanceRef.current) return;
      const L = await import("leaflet");
      if (!mounted || !mapContainerRef.current) return;

      leafletRef.current = L;

      const initialCenter: [number, number] =
        latitude !== null && longitude !== null
          ? [latitude, longitude]
          : DEFAULT_CENTER;
      const initialZoom = latitude !== null && longitude !== null ? 15 : 4;

      const map = L.map(mapContainerRef.current, {
        center: initialCenter,
        zoom: initialZoom,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);

      const pinIcon = L.divIcon({
        className: "reclaim-map-pin",
        html: `<div style="width:18px;height:18px;border-radius:9999px;background:#0D9488;border:3px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });

      if (latitude !== null && longitude !== null) {
        markerRef.current = L.marker([latitude, longitude], {
          icon: pinIcon,
        }).addTo(map);
      }

      map.on("click", (e: import("leaflet").LeafletMouseEvent) => {
        const lat = Number(e.latlng.lat.toFixed(6));
        const lng = Number(e.latlng.lng.toFixed(6));
        if (markerRef.current) {
          markerRef.current.setLatLng([lat, lng]);
        } else {
          markerRef.current = L.marker([lat, lng], { icon: pinIcon }).addTo(
            map
          );
        }
        onChangeRef.current({ latitude: lat, longitude: lng });
      });

      mapInstanceRef.current = map;
    }

    initMap();

    return () => {
      mounted = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const map = mapInstanceRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;

    if (latitude === null || longitude === null) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const pinIcon = L.divIcon({
      className: "reclaim-map-pin",
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#0D9488;border:3px solid #ffffff;box-shadow:0 2px 6px rgba(15,23,42,0.35);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    if (markerRef.current) {
      markerRef.current.setLatLng([latitude, longitude]);
    } else {
      markerRef.current = L.marker([latitude, longitude], {
        icon: pinIcon,
      }).addTo(map);
    }
  }, [latitude, longitude]);

  function handleUseCurrentLocation() {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError("Geolocation is not supported by your browser.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChange({ latitude: lat, longitude: lng });
        mapInstanceRef.current?.setView([lat, lng], 16);
      },
      () => {
        setGeoError("Location permission denied. Click on the map to drop a pin.");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
          <MapPin className="h-3.5 w-3.5 text-[#0D9488]" />
          Click the map to pin exact coordinates (optional)
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleUseCurrentLocation}
          >
            <Crosshair className="h-3.5 w-3.5" />
            Use My Location
          </Button>
          {(latitude !== null || longitude !== null) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange({ latitude: null, longitude: null })}
            >
              <X className="h-3.5 w-3.5" />
              Clear Pin
            </Button>
          )}
        </div>
      </div>

      {geoError && <p className="text-xs text-[#D97706]">{geoError}</p>}

      <div
        ref={mapContainerRef}
        className="h-56 w-full overflow-hidden rounded-md border border-[#E2E8F0] bg-[#F1F5F9] z-0"
      />

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[#64748B]">
            Latitude
          </label>
          <input
            type="number"
            step="any"
            value={latitude ?? ""}
            onChange={(e) =>
              onChange({
                latitude: e.target.value === "" ? null : Number(e.target.value),
                longitude,
              })
            }
            placeholder="Optional"
            className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D9488] focus:outline-none"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[#64748B]">
            Longitude
          </label>
          <input
            type="number"
            step="any"
            value={longitude ?? ""}
            onChange={(e) =>
              onChange({
                latitude,
                longitude: e.target.value === "" ? null : Number(e.target.value),
              })
            }
            placeholder="Optional"
            className="h-8 w-full rounded-md border border-[#E2E8F0] bg-white px-2.5 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0D9488] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}
