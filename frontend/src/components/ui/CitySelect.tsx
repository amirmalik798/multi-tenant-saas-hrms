"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

type CitySelectProps = {
  id: string;
  countryCode: string | null;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
};

const cityCache = new Map<string, string[]>();
const MAX_CITY_SUGGESTIONS = 30;

function normalizeCityName(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim();
}

export function CitySelect({
  id,
  countryCode,
  value,
  onChange,
  required = false,
  disabled = false,
}: CitySelectProps) {
  const [cities, setCities] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listboxId = useId().replace(/:/g, "");

  useEffect(() => {
    let active = true;

    setOpen(false);
    setActiveIndex(0);
    setLoadError("");

    if (!countryCode) {
      setCities([]);
      setLoading(false);
      return () => { active = false; };
    }

    const cached = cityCache.get(countryCode);
    if (cached) {
      setCities(cached);
      setLoading(false);
      return () => { active = false; };
    }

    setCities([]);
    setLoading(true);

    void (async () => {
      try {
        // GeoNames returns populated places for an ISO country code.
        // Keep the request bounded and cache successful results per country.
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        let payload: unknown;

        try {
          const response = await fetch(
            "https://secure.geonames.org/searchJSON?country=" +
              encodeURIComponent(countryCode) +
              "&featureClass=P&orderby=population&maxRows=1000&username=demo",
            {
              signal: controller.signal,
              headers: { Accept: "application/json" },
              cache: "no-store",
            },
          );

          if (!response.ok) {
            throw new Error("City service returned HTTP " + response.status + ".");
          }
          payload = await response.json();
        } finally {
          window.clearTimeout(timeout);
        }

        const data = payload as {
          geonames?: Array<{ name?: unknown; fcode?: unknown; population?: unknown }>;
          status?: { message?: string };
        };

        if (data.status?.message) {
          throw new Error(data.status.message);
        }

        const uniqueCities = new Map<string, string>();
        for (const record of data.geonames ?? []) {
          const name = typeof record.name === "string" ? record.name.trim() : "";
          const normalized = normalizeCityName(name);
          if (name && normalized && !uniqueCities.has(normalized)) {
            uniqueCities.set(normalized, name);
          }
        }

        const names = Array.from(uniqueCities.values()).sort((left, right) =>
          left.localeCompare(right, undefined, { sensitivity: "base" }),
        );

        cityCache.set(countryCode, names);
        if (!active) return;
        setCities(names);
        if (names.length === 0) {
          setLoadError("No city suggestions were returned for this country. You can enter a city manually.");
        }
      } catch (error) {
        if (!active) return;
        console.warn("Unable to load country city suggestions:", error);
        setLoadError("City suggestions are temporarily unavailable. You can enter a city manually.");
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [countryCode]);

  useEffect(() => {
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    return () => document.removeEventListener("mousedown", closeOnOutsideClick);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [value, countryCode]);

  const filteredCities = useMemo(() => {
    const query = normalizeCityName(value);
    if (!query) return cities.slice(0, MAX_CITY_SUGGESTIONS);

    return cities
      .filter((city) => normalizeCityName(city).includes(query))
      .slice(0, MAX_CITY_SUGGESTIONS);
  }, [cities, value]);

  const selectCity = (city: string) => {
    onChange(city);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      if (!open) {
        setOpen(true);
        return;
      }
      if (filteredCities.length > 0) {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, filteredCities.length - 1));
      }
      return;
    }

    if (event.key === "ArrowUp" && open && filteredCities.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
      return;
    }

    if (event.key === "Enter" && open && filteredCities[activeIndex]) {
      event.preventDefault();
      selectCity(filteredCities[activeIndex]);
    }
  };

  const inputPlaceholder = !countryCode
    ? "Select a country first"
    : loading
      ? "Loading country cities…"
      : "Search or enter a city…";

  return (
    <div ref={rootRef} style={{ position: "relative", minWidth: 0 }}>
      <input
        id={id}
        name="city"
        type="text"
        required={required}
        maxLength={100}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled || !countryCode}
        value={value}
        placeholder={inputPlaceholder}
        role="combobox"
        aria-label="City"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-busy={loading}
        aria-activedescendant={open && filteredCities[activeIndex] ? listboxId + "-option-" + activeIndex : undefined}
        className="text-input"
        onFocus={() => setOpen(Boolean(countryCode) && !disabled)}
        onClick={() => setOpen(Boolean(countryCode) && !disabled)}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(Boolean(countryCode) && !disabled);
        }}
        onKeyDown={handleKeyDown}
      />

      {open && countryCode ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Cities in selected country"
          style={{
            position: "absolute",
            zIndex: 80,
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            maxHeight: 240,
            overflowY: "auto",
            border: "1px solid var(--border)",
            borderRadius: 10,
            background: "var(--surface, #fff)",
            boxShadow: "var(--shadow, 0 12px 28px rgba(0,0,0,.18))",
            padding: 4,
          }}
        >
          {loading ? (
            <p style={{ padding: "10px 12px", margin: 0, color: "var(--muted)", fontSize: 12 }}>Loading cities for this country…</p>
          ) : filteredCities.length > 0 ? (
            <>
              {filteredCities.map((city, index) => (
                <button
                  key={city}
                  id={listboxId + "-option-" + index}
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectCity(city)}
                  style={{
                    display: "block",
                    width: "100%",
                    padding: "9px 10px",
                    border: 0,
                    borderRadius: 7,
                    background: index === activeIndex ? "var(--surface-soft, rgba(120,120,120,.12))" : "transparent",
                    color: "var(--text, inherit)",
                    textAlign: "left",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {city}
                </button>
              ))}
              {cities.length > MAX_CITY_SUGGESTIONS || normalizeCityName(value) ? (
                <p style={{ padding: "7px 10px", margin: 0, color: "var(--muted)", fontSize: 10 }}>
                  Showing {filteredCities.length} matches{cities.length ? " from " + cities.length.toLocaleString() + " cities" : ""}. Keep typing to narrow the list.
                </p>
              ) : null}
            </>
          ) : (
            <p style={{ padding: "10px 12px", margin: 0, color: "var(--muted)", fontSize: 12 }}>
              No matching cities. You can keep your own city name.
            </p>
          )}
        </div>
      ) : null}

      <p className="field-hint" style={{ marginTop: 5 }}>
        {loadError
          ? loadError
          : loading
            ? "Loading the country's city list."
            : cities.length
              ? "Search " + cities.length.toLocaleString() + " populated places or enter a local place manually."
              : "Choose a country to load city suggestions. Manual entry is supported."}
        {" City suggestions powered by GeoNames. "}
        <a
          href="https://www.geonames.org/"
          target="_blank"
          rel="noreferrer"
          style={{ textDecoration: "underline", textUnderlineOffset: 2 }}
          aria-label="Open GeoNames city data source"
        >
          Data source
        </a>
      </p>
    </div>
  );
}
