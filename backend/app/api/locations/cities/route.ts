import { NextResponse } from "next/server";
import { getTenantPermissionActor } from "../../../../lib/permissions";
import { canManageScheduleDefinitions } from "../../../../lib/schedule-utils";

type CountriesNowResponse = {
  error?: boolean;
  msg?: string;
  data?: unknown;
};

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_COUNTRY_NAME_LENGTH = 100;
const cityCache = new Map<string, { cities: string[]; expiresAt: number }>();
const cityRequests = new Map<string, Promise<string[]>>();

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function normalizeCountry(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

async function fetchCountryCities(country: string): Promise<string[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(
      "https://countriesnow.space/api/v0.1/countries/cities",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ country }),
        signal: controller.signal,
        cache: "no-store",
      },
    );

    if (!response.ok) {
      throw new Error("City provider returned HTTP " + response.status + ".");
    }

    const payload = (await response.json()) as CountriesNowResponse;
    if (payload.error !== false || !Array.isArray(payload.data)) {
      throw new Error(
        typeof payload.msg === "string"
          ? payload.msg
          : "City provider returned an invalid response.",
      );
    }

    const unique = new Map<string, string>();
    for (const value of payload.data) {
      if (typeof value !== "string") continue;
      const city = value.replace(/\s+/g, " ").trim();
      const key = city.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
      if (city && key && !unique.has(key)) unique.set(key, city);
    }

    return Array.from(unique.values()).sort((left, right) =>
      left.localeCompare(right, undefined, { sensitivity: "base" }),
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(request: Request) {
  try {
    const actor = await getTenantPermissionActor();
    if (!actor) {
      return jsonResponse({ message: "Authentication required." }, 401);
    }
    if (!canManageScheduleDefinitions(actor)) {
      return jsonResponse(
        { message: "Only Organization Admins and HR Managers can load workforce location suggestions." },
        403,
      );
    }

    const country = normalizeCountry(
      new URL(request.url).searchParams.get("country") ?? "",
    );

    if (
      !country ||
      country.length > MAX_COUNTRY_NAME_LENGTH ||
      !/^[\p{L}\p{M}\s.'’(),-]+$/u.test(country)
    ) {
      return jsonResponse({ message: "Provide a valid country name." }, 400);
    }

    const cacheKey = country.toLocaleLowerCase();
    const cached = cityCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return jsonResponse({ cities: cached.cities });
    }
    if (cached) cityCache.delete(cacheKey);

    let requestPromise = cityRequests.get(cacheKey);
    if (!requestPromise) {
      requestPromise = fetchCountryCities(country);
      cityRequests.set(cacheKey, requestPromise);
    }

    try {
      const cities = await requestPromise;
      cityCache.set(cacheKey, {
        cities,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return jsonResponse({ cities });
    } finally {
      if (cityRequests.get(cacheKey) === requestPromise) {
        cityRequests.delete(cacheKey);
      }
    }
  } catch (error) {
    console.error("Failed to load workforce city suggestions:", error);
    return jsonResponse(
      { message: "City suggestions are temporarily unavailable. You can still enter the city manually." },
      502,
    );
  }
}
