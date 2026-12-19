import type { SearchResult, VideoDetails, VideoSummary } from "../types";

const BASE_URL = "https://www.googleapis.com/youtube/v3";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export class YoutubeConfigError extends Error { }
export class YoutubeApiError extends Error { }

interface CacheEntry<T> {
  timestamp: number;
  result: T;
}

const pendingSearches = new Map<string, Promise<SearchResult>>();
const pendingVideoDetails = new Map<string, Promise<VideoDetails>>();

function readCache<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;

    const cached = JSON.parse(raw) as CacheEntry<T>;
    if (
      !Number.isFinite(cached.timestamp) ||
      Date.now() - cached.timestamp >= CACHE_TTL_MS ||
      cached.result == null
    ) {
      localStorage.removeItem(key);
      return undefined;
    }

    return cached.result;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Storage is optional; the API request can still proceed.
    }
    return undefined;
  }
}

function writeCache<T>(key: string, result: T): void {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({ timestamp: Date.now(), result } satisfies CacheEntry<T>)
    );
  } catch {
    // Storage is optional; the API response is still returned to the caller.
  }
}

/**
 * Läser API-nyckeln vid varje anrop (inte vid modul-load) så att den kan
 * stubbas i tester och alltid speglar senaste miljövariabeln.
 */
function getApiKey(): string {
  const key = import.meta.env.VITE_YOUTUBE_API_KEY;
  if (!key) {
    throw new YoutubeConfigError(
      "Ingen YouTube API-nyckel hittades. Lägg till VITE_YOUTUBE_API_KEY i din .env-fil (se .env.example)."
    );
  }
  return key;
}

interface RawThumbnails {
  medium?: { url: string };
  high?: { url: string };
  default?: { url: string };
}

interface RawSearchItem {
  id: { videoId: string };
  snippet: {
    title: string;
    channelTitle: string;
    publishedAt: string;
    thumbnails: RawThumbnails;
  };
}

interface RawVideoItem {
  id: string;
  snippet: RawSearchItem["snippet"] & { description: string };
}

function pickThumbnail(thumbnails: RawThumbnails): string {
  return (
    thumbnails.medium?.url ?? thumbnails.high?.url ?? thumbnails.default?.url ?? ""
  );
}

function mapSearchItem(item: RawSearchItem): VideoSummary {
  return {
    id: item.id.videoId,
    title: item.snippet.title,
    channelTitle: item.snippet.channelTitle,
    publishedAt: item.snippet.publishedAt,
    thumbnailUrl: pickThumbnail(item.snippet.thumbnails),
  };
}

function durationInSeconds(duration: string): number {
  const match = duration.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 0;

  return (
    Number(match[1] ?? 0) * 3600 +
    Number(match[2] ?? 0) * 60 +
    Number(match[3] ?? 0)
  );
}

async function callYoutube<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${BASE_URL}/${path}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));

  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new YoutubeApiError(
      `YouTube-anropet misslyckades (status ${response.status}). Kontrollera din API-nyckel och kvot.`
    );
  }
  return (await response.json()) as T;
}

/**
 * Söker efter videor på svenska med SafeSearch satt till "strict".
 *
 * Resultat cachelagras lokalt i 24 timmar för att minska antalet API-anrop
 * och spara YouTube API quota.
 *
 * OBS för föräldrar: relevanceLanguage/regionCode är hint till YouTube, inte
 * en absolut garanti att varje video är på svenska – kombinera med
 * medveten vägledning tillsammans med barnet.
 */
export async function searchVideos(
  query: string,
  pageToken?: string
): Promise<SearchResult> {
  const maxResults = import.meta.env.VITE_MAX_RESULTS ?? "20";
  const normalizedQuery = query.trim().toLowerCase();
  const cacheKey = `youtube:v4:${maxResults}:${normalizedQuery}:${pageToken ?? ""}`;
  const cached = readCache<SearchResult>(cacheKey);
  if (cached) return cached;

  const pending = pendingSearches.get(cacheKey);
  if (pending) return pending;

  const request = fetchSearchResults(query, pageToken, cacheKey, maxResults).finally(
    () => {
      pendingSearches.delete(cacheKey);
    }
  );
  pendingSearches.set(cacheKey, request);
  return request;
}

async function fetchSearchResults(
  query: string,
  pageToken: string | undefined,
  cacheKey: string,
  maxResults: string
): Promise<SearchResult> {
  const params: Record<string, string> = {
    part: "snippet",
    type: "video",
    maxResults,
    safeSearch: "strict",
    relevanceLanguage: "sv",
    regionCode: "SE",
    q: query,
    key: getApiKey(),
  };

  if (pageToken) params.pageToken = pageToken;

  const data = await callYoutube<{
    items: RawSearchItem[];
    nextPageToken?: string;
  }>("search", params);

  const ids = data.items.map((video) => video.id.videoId).join(",");

  const details = ids
    ? await callYoutube<{
      items: {
        id: string;
        contentDetails: {
          duration: string;
        };
      }[];
    }>("videos", {
      part: "contentDetails",
      id: ids,
      key: getApiKey(),
    })
    : { items: [] };

  const result: SearchResult = {
    items: data.items.map((item) => ({
      ...mapSearchItem(item),
      duration:
        details.items.find((video) => video.id === item.id.videoId)
          ?.contentDetails.duration ?? "",
    })),
    nextPageToken: data.nextPageToken,
  };

  result.items.sort(
    (left, right) =>
      durationInSeconds(right.duration ?? "") -
      durationInSeconds(left.duration ?? "")
  );
  writeCache(cacheKey, result);

  return result;
}

export async function getVideoDetails(videoId: string): Promise<VideoDetails> {
  const cacheKey = `youtube:video:v1:${videoId}`;
  const cached = readCache<VideoDetails>(cacheKey);
  if (cached) return cached;

  const pending = pendingVideoDetails.get(videoId);
  if (pending) return pending;

  const request = fetchVideoDetails(videoId, cacheKey).finally(() => {
    pendingVideoDetails.delete(videoId);
  });
  pendingVideoDetails.set(videoId, request);
  return request;
}

async function fetchVideoDetails(
  videoId: string,
  cacheKey: string
): Promise<VideoDetails> {
  const data = await callYoutube<{ items: RawVideoItem[] }>("videos", {
    part: "snippet",
    id: videoId,
    key: getApiKey(),
  });

  const item = data.items[0];
  if (!item) {
    throw new YoutubeApiError("Videon kunde inte hittas.");
  }

  const result: VideoDetails = {
    id: item.id,
    title: item.snippet.title,
    channelTitle: item.snippet.channelTitle,
    publishedAt: item.snippet.publishedAt,
    thumbnailUrl: pickThumbnail(item.snippet.thumbnails),
    description: item.snippet.description,
  };
  writeCache(cacheKey, result);
  return result;
}
