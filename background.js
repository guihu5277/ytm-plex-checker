import {
  DEFAULT_SETTINGS,
  PlexClient,
  buildPlexWebUrl,
  cleanBaseUrl,
} from "./lib/plex.js";
import {
  buildSearchQueries,
  evaluateMatches,
  normalizeKey,
  parseYtmTrack,
} from "./lib/matcher.js";

const STORAGE_KEYS = {
  SETTINGS: "ytmPlexSettings",
  SERVER_META: "ytmPlexServerMeta",
  WISHLIST: "ytmPlexWishlist",
};

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_SIZE = 2000;
const MAX_CONCURRENT_PLEX_CHECKS = 4;

let activeClient = null;
let clientConfigSignature = "";
const checkCache = new Map();
const inflightChecks = new Map();
const tabLatestState = new Map();

// Simple concurrency semaphore so browsing 100-song charts never floods Synology Plex
let runningJobs = 0;
const jobQueue = [];

function runWithLimit(fn) {
  return new Promise((resolve, reject) => {
    const task = async () => {
      runningJobs += 1;
      try {
        resolve(await fn());
      } catch (err) {
        reject(err);
      } finally {
        runningJobs -= 1;
        if (jobQueue.length > 0) {
          const next = jobQueue.shift();
          next();
        }
      }
    };

    if (runningJobs < MAX_CONCURRENT_PLEX_CHECKS) {
      task();
    } else {
      jobQueue.push(task);
    }
  });
}

async function getSettings() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...(stored[STORAGE_KEYS.SETTINGS] || {}),
  };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = {
    ...current,
    ...partial,
    primaryUrl: cleanBaseUrl(partial.primaryUrl ?? current.primaryUrl),
    fallbackUrl: cleanBaseUrl(partial.fallbackUrl ?? current.fallbackUrl),
    token: String(partial.token ?? current.token).trim(),
    selectedSections: Array.isArray(partial.selectedSections)
      ? partial.selectedSections.map(String)
      : current.selectedSections,
  };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  const connectionChanged =
    next.primaryUrl !== current.primaryUrl ||
    next.fallbackUrl !== current.fallbackUrl ||
    next.token !== current.token ||
    JSON.stringify(next.selectedSections) !== JSON.stringify(current.selectedSections);
  if (connectionChanged) {
    resetClientAndCache();
  }
  return next;
}

async function getServerMeta() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.SERVER_META);
  return stored[STORAGE_KEYS.SERVER_META] || null;
}

async function saveServerMeta(meta) {
  await chrome.storage.local.set({ [STORAGE_KEYS.SERVER_META]: meta });
  return meta;
}

function resetClientAndCache() {
  activeClient = null;
  clientConfigSignature = "";
  checkCache.clear();
  inflightChecks.clear();
}

function getClientForSettings(settings) {
  const sig = `${settings.primaryUrl}|${settings.fallbackUrl}|${settings.token}`;
  if (!activeClient || clientConfigSignature !== sig) {
    activeClient = new PlexClient({
      primaryUrl: settings.primaryUrl,
      fallbackUrl: settings.fallbackUrl,
      token: settings.token,
    });
    clientConfigSignature = sig;
  }
  return activeClient;
}

function makeCacheKey(parsed, selectedSections) {
  const durBucket = parsed.durationSec ? Math.round(parsed.durationSec / 5) : 0;
  const secKey = (selectedSections || []).slice().sort().join(",");
  return `${normalizeKey(parsed.rawTitle)}|${normalizeKey(parsed.rawArtist)}|${durBucket}|${secKey}`;
}

function getCached(key) {
  const entry = checkCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    checkCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value) {
  if (checkCache.size >= CACHE_MAX_SIZE) {
    const oldestKey = checkCache.keys().next().value;
    if (oldestKey) checkCache.delete(oldestKey);
  }
  checkCache.set(key, { ts: Date.now(), value });
}

let serverMetaPromise = null;
async function ensureServerMeta(client, forceRefresh = false) {
  let meta = forceRefresh ? null : await getServerMeta();
  const isStale = !meta || !meta.machineIdentifier || Date.now() - (meta.fetchedAt || 0) > 6 * 60 * 60 * 1000;
  if (!isStale) return meta;
  if (serverMetaPromise) return serverMetaPromise;

  serverMetaPromise = (async () => {
    try {
      const fresh = await client.getServerInfoAndMusicLibraries();
      const next = { ...fresh, fetchedAt: Date.now() };
      await saveServerMeta(next);
      return next;
    } finally {
      serverMetaPromise = null;
    }
  })();

  return serverMetaPromise;
}

async function enrichMatches(client, meta, matches, maxEnrich = 3) {
  return Promise.all(
    matches.slice(0, 5).map(async (match, idx) => {
      let finalTrack = match;
      if (idx < maxEnrich && (!match.displayAudio || !match.filePath)) {
        try {
          const detail = await client.getTrackDetail(match.ratingKey);
          if (detail) {
            finalTrack = {
              ...match,
              audioCodec: detail.audioCodec || match.audioCodec,
              container: detail.container || match.container,
              bitrate: detail.bitrate || match.bitrate,
              bitDepth: detail.bitDepth || match.bitDepth,
              samplingRate: detail.samplingRate || match.samplingRate,
              filePath: detail.filePath || match.filePath,
              fileSize: detail.fileSize || match.fileSize,
              displayAudio: detail.displayAudio || match.displayAudio,
              parentRatingKey: detail.parentRatingKey || match.parentRatingKey,
              year: detail.year || match.year,
              userRating: detail.userRating ?? match.userRating ?? null,
              ratingStars: detail.ratingStars ?? match.ratingStars ?? null,
            };
          }
        } catch {
          // Keep basic metadata if detail fetch fails
        }
      }
      return {
        ...finalTrack,
        plexUrl: buildPlexWebUrl(client.activeBaseUrl, meta.machineIdentifier, finalTrack),
      };
    })
  );
}

async function runTrackCheck(
  rawTrack,
  { forceRefresh = false, tabId = null, lightweight = false, updateTabState = true } = {}
) {
  const settings = await getSettings();

  if (!settings.token || (!settings.primaryUrl && !settings.fallbackUrl)) {
    const unconfigured = {
      status: "unconfigured",
      parsed: parseYtmTrack(rawTrack),
      matches: [],
      message: "请先在扩展设置中填写 Plex Token",
      checkedAt: Date.now(),
    };
    if (updateTabState && tabId !== null) tabLatestState.set(tabId, unconfigured);
    return unconfigured;
  }

  const parsed = parseYtmTrack(rawTrack);
  if (!parsed.cleanedTitle) {
    return {
      status: "idle",
      parsed,
      matches: [],
      checkedAt: Date.now(),
    };
  }

  const cacheKey = makeCacheKey(parsed, settings.selectedSections);
  if (!forceRefresh) {
    const cached = getCached(cacheKey);
    if (cached) {
      // If cached from lightweight list scan and now full details are requested (e.g. popover click / playing), enrich top match
      if (!lightweight && cached.needsEnrich && cached.matches?.length) {
        const client = getClientForSettings(settings);
        try {
          const meta = await ensureServerMeta(client, false);
          const enriched = await enrichMatches(client, meta, cached.matches, 3);
          const upgraded = { ...cached, matches: enriched, needsEnrich: false, fromCache: true };
          setCached(cacheKey, upgraded);
          if (updateTabState && tabId !== null) tabLatestState.set(tabId, upgraded);
          return upgraded;
        } catch {
          // Fall back to cached basic result
        }
      }
      const result = { ...cached, fromCache: true };
      if (updateTabState && tabId !== null) tabLatestState.set(tabId, result);
      return result;
    }

    // Deduplicate concurrent identical requests
    if (inflightChecks.has(cacheKey)) {
      const shared = await inflightChecks.get(cacheKey);
      if (updateTabState && tabId !== null) tabLatestState.set(tabId, shared);
      return shared;
    }
  }

  const client = getClientForSettings(settings);

  const workPromise = runWithLimit(async () => {
    try {
      const meta = await ensureServerMeta(client, false);
      const { primary, fallback } = buildSearchQueries(parsed);

      const searchOpts = {
        sectionIds: settings.selectedSections || [],
        limit: lightweight ? 25 : 40,
      };

      const candidateMap = new Map();
      const runBatch = async (queries) => {
        const lists = await Promise.all(
          queries.map((q) => client.searchTracks(q, searchOpts).catch(() => []))
        );
        for (const list of lists) {
          for (const item of list) {
            if (item.ratingKey && !candidateMap.has(item.ratingKey)) {
              candidateMap.set(item.ratingKey, item);
            }
          }
        }
      };

      await runBatch(primary);
      let evaluated = evaluateMatches(parsed, Array.from(candidateMap.values()));

      if (evaluated.status !== "found" && fallback.length > 0) {
        await runBatch(fallback);
        evaluated = evaluateMatches(parsed, Array.from(candidateMap.values()));
      }

      const finalMatches = lightweight
        ? evaluated.matches.slice(0, 5).map((m) => ({
            ...m,
            plexUrl: buildPlexWebUrl(client.activeBaseUrl, meta.machineIdentifier, m),
          }))
        : await enrichMatches(client, meta, evaluated.matches, 3);

      const result = {
        status: evaluated.status,
        parsed,
        queriesUsed: [...primary, ...(evaluated.status !== "found" ? fallback : [])],
        matches: finalMatches,
        needsEnrich: lightweight && finalMatches.some((m) => !m.displayAudio || !m.filePath),
        server: {
          friendlyName: meta.friendlyName,
          activeBaseUrl: client.activeBaseUrl,
          isFallback: Boolean(
            settings.fallbackUrl &&
              client.activeBaseUrl === settings.fallbackUrl &&
              settings.primaryUrl !== settings.fallbackUrl
          ),
        },
        fromCache: false,
        checkedAt: Date.now(),
      };

      setCached(cacheKey, result);
      return result;
    } catch (err) {
      return {
        status: "error",
        parsed,
        matches: [],
        message: err instanceof Error ? err.message : String(err),
        checkedAt: Date.now(),
      };
    }
  });

  inflightChecks.set(cacheKey, workPromise);
  try {
    const result = await workPromise;
    if (updateTabState && tabId !== null) tabLatestState.set(tabId, result);
    return result;
  } finally {
    inflightChecks.delete(cacheKey);
  }
}

async function getWishlist() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.WISHLIST);
  return Array.isArray(stored[STORAGE_KEYS.WISHLIST]) ? stored[STORAGE_KEYS.WISHLIST] : [];
}

async function saveWishlist(items) {
  await chrome.storage.local.set({ [STORAGE_KEYS.WISHLIST]: items });
  return items;
}

function wishlistId(track) {
  return `${normalizeKey(track.title)}|${normalizeKey(track.artist)}`;
}

async function addWishlistItem(track) {
  const list = await getWishlist();
  const id = wishlistId(track);
  if (!id || id === "|") return list;
  const existingIdx = list.findIndex((item) => item.id === id);
  const entry = {
    id,
    title: String(track.title || "").trim(),
    artist: String(track.artist || "").trim(),
    album: String(track.album || "").trim(),
    durationSec: track.durationSec || null,
    ytmUrl: String(track.ytmUrl || ""),
    addedAt: Date.now(),
  };
  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], ...entry };
  } else {
    list.unshift(entry);
  }
  return saveWishlist(list);
}

async function removeWishlistItem(id) {
  const list = await getWishlist();
  const next = list.filter((item) => item.id !== id);
  return saveWishlist(next);
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabLatestState.delete(tabId);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "CHECK_TRACK": {
        const tabId = sender?.tab?.id ?? message.tabId ?? null;
        const isListItem = Boolean(message.lightweight);
        const result = await runTrackCheck(message.track, {
          forceRefresh: Boolean(message.forceRefresh),
          tabId,
          lightweight: isListItem,
          updateTabState: !isListItem,
        });
        const list = await getWishlist();
        const wid = wishlistId({
          title: result.parsed?.cleanedTitle || message.track?.title,
          artist: result.parsed?.artist || message.track?.artist,
        });
        const inWishlist = list.some((item) => item.id === wid);
        sendResponse({ ok: true, result: { ...result, inWishlist, wishlistId: wid } });
        return;
      }

      case "GET_SETTINGS": {
        const [settings, serverMeta] = await Promise.all([getSettings(), getServerMeta()]);
        sendResponse({ ok: true, settings, serverMeta });
        return;
      }

      case "SAVE_SETTINGS": {
        const settings = await saveSettings(message.settings || {});
        const tabs = await chrome.tabs.query({ url: "https://music.youtube.com/*" });
        for (const tab of tabs) {
          if (tab.id) {
            chrome.tabs.sendMessage(tab.id, { type: "SETTINGS_UPDATED", settings }).catch(() => {});
          }
        }
        sendResponse({ ok: true, settings });
        return;
      }

      case "TEST_CONNECTION": {
        const cfg = message.settings || (await getSettings());
        const client = new PlexClient({
          primaryUrl: cfg.primaryUrl,
          fallbackUrl: cfg.fallbackUrl,
          token: cfg.token,
        });
        const info = await client.getServerInfoAndMusicLibraries();
        const meta = { ...info, fetchedAt: Date.now() };
        await saveServerMeta(meta);
        resetClientAndCache();
        sendResponse({ ok: true, serverMeta: meta });
        return;
      }

      case "GET_WISHLIST": {
        const wishlist = await getWishlist();
        sendResponse({ ok: true, wishlist });
        return;
      }

      case "ADD_WISHLIST": {
        const wishlist = await addWishlistItem(message.track || {});
        sendResponse({ ok: true, wishlist });
        return;
      }

      case "REMOVE_WISHLIST": {
        const wishlist = await removeWishlistItem(message.id);
        sendResponse({ ok: true, wishlist });
        return;
      }

      case "CLEAR_WISHLIST": {
        await saveWishlist([]);
        sendResponse({ ok: true, wishlist: [] });
        return;
      }

      case "GET_ACTIVE_YTM_STATE": {
        const tabs = await chrome.tabs.query({ url: "https://music.youtube.com/*" });
        const target =
          tabs.find((t) => t.audible) ||
          tabs.find((t) => t.active) ||
          tabs[0] ||
          null;
        if (!target) {
          sendResponse({ ok: true, hasYtmTab: false, state: null });
          return;
        }
        let state = tabLatestState.get(target.id) || null;
        if (!state) {
          try {
            const resp = await chrome.tabs.sendMessage(target.id, { type: "REQUEST_CURRENT_TRACK" });
            if (resp?.track?.title) {
              state = await runTrackCheck(resp.track, { tabId: target.id });
            }
          } catch {
            // Content script may not be loaded yet
          }
        }
        if (state) {
          const list = await getWishlist();
          const wid = wishlistId({
            title: state.parsed?.cleanedTitle || state.parsed?.rawTitle,
            artist: state.parsed?.artist,
          });
          state = { ...state, inWishlist: list.some((i) => i.id === wid), wishlistId: wid };
        }
        sendResponse({
          ok: true,
          hasYtmTab: true,
          tabTitle: target.title || "",
          tabId: target.id,
          state,
        });
        return;
      }

      case "OPEN_SETTINGS": {
        chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
        return;
      }

      default:
        sendResponse({ ok: false, error: `Unknown message type: ${message?.type}` });
    }
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  });
  return true;
});
