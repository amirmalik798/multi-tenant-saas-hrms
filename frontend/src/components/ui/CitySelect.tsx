"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { apiRequest } from "@/lib/api-client";

type CitySelectProps = {
  id: string;
  countryCode: string | null;
  countryName: string;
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
  countryName,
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
    const controller = new AbortController();

    setOpen(false);
    setActiveIndex(0);
    setLoadError("");

    if (!countryCode || !countryName) {
      setCities([]);
      setLoading(false);
      return () => {
        active = false;
        controller.abort();
      };
    }

    const cached = cityCache.get(countryCode);
    if (cached) {
      setCities(cached);
      setLoading(false);
      return () => {
        active = false;
        controller.abort();
      };
    }

    setCities([]);
    setLoading(true);

    void (async () => {
      try {
        // City-provider requests are proxied through the authenticated HRMS
        // backend, avoiding browser CORS and exposing no provider credentials.
        const result = await apiRequest<{ cities?: unknown[] }>(
          "/locations/cities?country=" + encodeURIComponent(countryName),
          { signal: controller.signal },
        );

        if (!active) return;

        const names = Array.isArray(result.cities)
          ? Array.from(
              new Map(
                result.cities
                  .filter((city): city is string => typeof city === "string")
                  .map((city) => city.trim())
                  .filter(Boolean)
                  .map((city) => [normalizeCityName(city), city] as const),
              ).values(),
            ).sort((left, right) =>
              left.localeCompare(right, undefined, { sensitivity: "base" }),
            )
          : [];

        cityCache.set(countryCode, names);
        setCities(names);

        if (names.length === 0) {
          setLoadError("No city suggestions were returned for this country. You can enter a city manually.");
        }
      } catch (error) {
        if (!active || (error instanceof Error && error.name === "AbortError")) return;
        console.warn("Unable to load country city suggestions:", error);
        setLoadError(
          error instanceof Error && error.message
            ? error.message
            : "City suggestions are temporarily unavailable. You can enter a city manually.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [countryCode, countryName]);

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
        {" City suggestions powered by CountriesNow. "}
        <a
          href="https://countriesnow.space/swagger-docs/"
          target="_blank"
          rel="noreferrer"
          style={{ textDecoration: "underline", textUnderlineOffset: 2 }}
          aria-label="Open CountriesNow city data API documentation"
        >
          Data source
        </a>
      </p>
    </div>
  );
}
