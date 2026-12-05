import { useState } from 'react';
import { ExternalLink, LocateFixed, MapPin, Trash2 } from 'lucide-react';
import {
  buildGoogleMapsUrl,
  extractCoordsFromMapsUrl,
  isValidGoogleMapsUrl,
  type AyacuchoDistrict,
} from '@anunciaedge/shared';

export interface LocationValue {
  locationReference: string;
  locationLat?: number;
  locationLng?: number;
  mapsUrl: string;
}

interface LocationPickerProps {
  district: AyacuchoDistrict;
  value: LocationValue;
  disabled?: boolean;
  onChange: (next: LocationValue) => void;
}

export function LocationPicker({ district, value, disabled, onChange }: LocationPickerProps) {
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const mapsInvalid = Boolean(value.mapsUrl.trim()) && !isValidGoogleMapsUrl(value.mapsUrl);
  const resolvedUrl = buildGoogleMapsUrl({
    mapsUrl: value.mapsUrl,
    locationLat: value.locationLat,
    locationLng: value.locationLng,
    locationReference: value.locationReference,
    district,
  });

  const searchMapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${value.locationReference.trim() || district}, Ayacucho, Perú`,
  )}`;

  function handleUseCurrentLocation() {
    setGeoError(null);
    if (!('geolocation' in navigator)) {
      setGeoError('Tu navegador no permite obtener ubicación GPS.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChange({
          ...value,
          locationLat: lat,
          locationLng: lng,
          mapsUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
        });
        setLocating(false);
      },
      () => {
        setGeoError('No se pudo obtener tu ubicación. Puedes pegar un enlace de Google Maps.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  function handleMapsUrlChange(raw: string) {
    setGeoError(null);
    const coords = extractCoordsFromMapsUrl(raw);
    onChange({
      ...value,
      mapsUrl: raw,
      locationLat: coords ? coords.lat : value.locationLat,
      locationLng: coords ? coords.lng : value.locationLng,
    });
  }

  return (
    <fieldset className="space-y-3 rounded-2xl border border-line bg-canvas p-4">
      <legend className="flex items-center gap-1.5 px-1 text-sm font-bold text-ink">
        <MapPin aria-hidden="true" className="size-4 text-accent-ink" />
        Ubicación y punto de referencia (Google Maps)
      </legend>

      <div>
        <label htmlFor="location-reference" className="mb-1 block text-xs font-semibold text-muted">
          Referencia exacta del lugar · opcional
        </label>
        <input
          id="location-reference"
          maxLength={200}
          disabled={disabled}
          value={value.locationReference}
          onChange={(e) => onChange({ ...value, locationReference: e.target.value })}
          placeholder={`Ej. Frente a la plaza o avenida principal de ${district}`}
          className="pg-field"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={disabled || locating}
          onClick={handleUseCurrentLocation}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-subtle disabled:opacity-50"
        >
          <LocateFixed aria-hidden="true" className="size-3.5 text-accent-ink" />
          {locating ? 'Obteniendo GPS…' : 'Usar mi ubicación actual'}
        </button>

        <a
          href={searchMapsHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-muted hover:bg-subtle hover:text-ink"
        >
          <ExternalLink aria-hidden="true" className="size-3.5" />
          Buscar punto en Google Maps
        </a>
      </div>

      <div>
        <label htmlFor="location-maps-url" className="mb-1 block text-xs font-semibold text-muted">
          Enlace de Google Maps · opcional
        </label>
        <input
          id="location-maps-url"
          type="url"
          maxLength={500}
          disabled={disabled}
          value={value.mapsUrl}
          onChange={(e) => handleMapsUrlChange(e.target.value)}
          placeholder="https://maps.app.goo.gl/... o https://www.google.com/maps/..."
          className="pg-field"
        />
        {mapsInvalid && (
          <p role="alert" className="mt-1 text-xs font-medium text-danger-ink">
            Solo se aceptan enlaces oficiales de Google Maps (google.com/maps o maps.app.goo.gl).
          </p>
        )}
      </div>

      {value.locationLat !== undefined && value.locationLng !== undefined && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-success-soft px-3 py-2 text-xs text-success-ink">
          <span className="font-semibold">
            Punto GPS fijado: {value.locationLat.toFixed(5)}, {value.locationLng.toFixed(5)}
          </span>
          <div className="flex items-center gap-2">
            {resolvedUrl && (
              <a
                href={resolvedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold underline"
              >
                Abrir mapa <ExternalLink aria-hidden="true" className="size-3" />
              </a>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({ ...value, locationLat: undefined, locationLng: undefined, mapsUrl: '' })
              }
              className="inline-flex items-center gap-1 font-semibold text-danger-ink hover:underline"
            >
              <Trash2 aria-hidden="true" className="size-3" /> Quitar
            </button>
          </div>
        </div>
      )}

      {geoError && (
        <p role="alert" className="text-xs font-medium text-danger-ink">
          {geoError}
        </p>
      )}
    </fieldset>
  );
}
