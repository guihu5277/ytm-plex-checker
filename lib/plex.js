const DEFAULT_TIMEOUT_MS = 9000;
const PRIMARY_PROBE_TIMEOUT_MS = 2200;

export const DEFAULT_SETTINGS = {
  primaryUrl: "",
  fallbackUrl: "",
  token: "",
  selectedSections: [], // empty = all music ("artist") libraries
  showOverlay: true,
  showListBadges: true,
  language: "auto", // "auto" | "zh" | "en"
  debug: false,
};

export function cleanBaseUrl(url) {
  return String(url || "").trim().replace(/\/+$/, "");
}

export class PlexClient {
  constructor({ primaryUrl, fallbackUrl, token, timeoutMs = DEFAULT_TIMEOUT_MS }) {
    this.primaryUrl = cleanBaseUrl(primaryUrl);
    this.fallbackUrl = cleanBaseUrl(fallbackUrl);
    this.activeBaseUrl = this.primaryUrl || this.fallbackUrl;
    this.token = String(token || "").trim();
    this.timeoutMs = timeoutMs;
  }

  buildHeaders() {
    return {
      Accept: "application/json",
      "X-Plex-Token": this.token,
      "X-Plex-Client-Identifier": "ytm-plex-checker-ext",
      "X-Plex-Product": "YTM Plex Checker",
      "X-Plex-Version": "1.0.0",
      "X-Plex-Platform": "Chrome",
    };
  }

  buildUrl(baseUrl, path, query = {}) {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${baseUrl}${cleanPath}`);
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  async fetchWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        method: "GET",
        headers: this.buildHeaders(),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async request(path, { query = {}, timeoutMs } = {}) {
    if (!this.activeBaseUrl) {
      throw new Error("未配置 Plex 服务器地址");
    }
    if (!this.token) {
      throw new Error("未配置 Plex Token");
    }

    const effectiveTimeout = timeoutMs ?? this.timeoutMs;
    const candidates = [];
    if (this.activeBaseUrl) candidates.push(this.activeBaseUrl);
    if (this.primaryUrl && !candidates.includes(this.primaryUrl)) candidates.push(this.primaryUrl);
    if (this.fallbackUrl && !candidates.includes(this.fallbackUrl)) candidates.push(this.fallbackUrl);

    let lastError = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const baseUrl = candidates[i];
      const isPrimaryProbe = i === 0 && candidates.length > 1 && baseUrl === this.primaryUrl;
      const attemptTimeout = isPrimaryProbe
        ? Math.min(effectiveTimeout, PRIMARY_PROBE_TIMEOUT_MS)
        : effectiveTimeout;

      const url = this.buildUrl(baseUrl, path, query);
      try {
        const res = await this.fetchWithTimeout(url, attemptTimeout);
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            throw new Error(`Plex Token 无效或无权限 (HTTP ${res.status})`);
          }
          throw new Error(`Plex API 错误 (HTTP ${res.status})`);
        }
        this.activeBaseUrl = baseUrl;
        return await res.json();
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isAuthOrHttp = msg.includes("HTTP 401") || msg.includes("HTTP 403");
        if (isAuthOrHttp || i === candidates.length - 1) {
          if (err?.name === "AbortError") {
            throw new Error(`连接 Plex 超时 (${baseUrl})`);
          }
          throw err;
        }
      }
    }
    throw lastError || new Error("无法连接到 Plex 服务器");
  }

  async getServerInfoAndMusicLibraries() {
    const [root, sections] = await Promise.all([
      this.request("/"),
      this.request("/library/sections"),
    ]);

    const mc = root?.MediaContainer || {};
    const dirs = sections?.MediaContainer?.Directory || [];
    const musicLibraries = dirs
      .filter((d) => d.type === "artist")
      .map((d) => ({
        sectionKey: String(d.key),
        title: d.title,
        language: d.language || "",
        locations: (d.Location || []).map((l) => l.path),
      }));

    return {
      activeBaseUrl: this.activeBaseUrl,
      isFallback: Boolean(this.fallbackUrl && this.activeBaseUrl === this.fallbackUrl && this.primaryUrl !== this.fallbackUrl),
      friendlyName: mc.friendlyName || "Plex Media Server",
      version: mc.version || "",
      machineIdentifier: mc.machineIdentifier || "",
      musicLibraries,
    };
  }

  async searchTracks(query, { sectionIds = [], limit = 40 } = {}) {
    const data = await this.request("/hubs/search", {
      query: {
        query,
        limit,
        includeCollections: 0,
      },
    });

    const hubs = data?.MediaContainer?.Hub || [];
    const tracks = [];
    const allowedSet = sectionIds.length ? new Set(sectionIds.map(String)) : null;

    for (const hub of hubs) {
      if (hub.type !== "track" || !Array.isArray(hub.Metadata)) continue;
      for (const item of hub.Metadata) {
        if (item.type !== "track") continue;
        const secKey = item.librarySectionID !== undefined ? String(item.librarySectionID) : "";
        if (allowedSet && secKey && !allowedSet.has(secKey)) continue;
        tracks.push(normalizePlexTrack(item));
      }
    }
    return tracks;
  }

  async getTrackDetail(ratingKey) {
    const data = await this.request(`/library/metadata/${encodeURIComponent(ratingKey)}`);
    const item = data?.MediaContainer?.Metadata?.[0];
    if (!item) return null;
    return normalizePlexTrack(item);
  }
}

export function normalizePlexTrack(item) {
  const media = Array.isArray(item.Media) ? item.Media[0] : null;
  const part = media && Array.isArray(media.Part) ? media.Part[0] : null;
  const audioStream =
    part && Array.isArray(part.Stream)
      ? part.Stream.find((s) => s.streamType === 2)
      : null;

  const bitDepth = audioStream?.bitDepth ? Number(audioStream.bitDepth) : null;
  const samplingRate = audioStream?.samplingRate ? Number(audioStream.samplingRate) : null;
  const rawUserRating =
    item.userRating !== undefined && item.userRating !== null && item.userRating !== ""
      ? Number(item.userRating)
      : null;
  const ratingStars =
    rawUserRating !== null && Number.isFinite(rawUserRating) && rawUserRating > 0
      ? Math.min(5, Math.round(rawUserRating) / 2)
      : null;

  return {
    ratingKey: String(item.ratingKey || ""),
    parentRatingKey: item.parentRatingKey ? String(item.parentRatingKey) : null,
    title: item.title || "",
    artist: item.grandparentTitle || "",
    originalTitle: item.originalTitle || "",
    album: item.parentTitle || "",
    year: item.parentYear || item.year || null,
    library: item.librarySectionTitle || "",
    sectionKey: item.librarySectionID !== undefined ? String(item.librarySectionID) : "",
    durationSec: item.duration ? Math.round(Number(item.duration) / 1000) : null,
    userRating: rawUserRating,
    ratingStars,
    audioCodec: (audioStream?.codec || media?.audioCodec || "").toUpperCase(),
    container: (media?.container || part?.container || "").toUpperCase(),
    bitrate: media?.bitrate ? Number(media.bitrate) : null,
    bitDepth,
    samplingRate,
    filePath: part?.file || "",
    fileSize: part?.size ? Number(part.size) : null,
    displayAudio: formatAudioSpec({
      codec: audioStream?.codec || media?.audioCodec,
      container: media?.container || part?.container,
      bitrate: media?.bitrate,
      bitDepth,
      samplingRate,
    }),
  };
}

export function formatAudioSpec({ codec, container, bitrate, bitDepth, samplingRate }) {
  const parts = [];
  const label = String(codec || container || "").toUpperCase();
  if (label) parts.push(label);
  if (bitDepth && samplingRate) {
    const khz = (Number(samplingRate) / 1000).toFixed(samplingRate % 1000 === 0 ? 0 : 1);
    parts.push(`${bitDepth}bit/${khz}kHz`);
  }
  if (bitrate) {
    parts.push(`${bitrate} kbps`);
  }
  return parts.join(" · ");
}

export function buildPlexWebUrl(baseUrl, machineIdentifier, track) {
  if (!baseUrl || !machineIdentifier || !track) return "";
  const targetKey = track.parentRatingKey || track.ratingKey;
  if (!targetKey) return "";
  const encodedKey = encodeURIComponent(`/library/metadata/${targetKey}`);
  return `${cleanBaseUrl(baseUrl)}/web/index.html#!/server/${encodeURIComponent(machineIdentifier)}/details?key=${encodedKey}`;
}
