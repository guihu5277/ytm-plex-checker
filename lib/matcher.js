import { toSimplified } from "./t2s.js";

const NOISE_BRACKET_RE =
  /[\(\[\（\【\{]\s*(?:official(?:\s+music)?\s+video|official\s+audio|official\s+mv|official\s+lyric(?:\s+video)?|lyric(?:\s+video)?|lyrics|audio|mv|hd|4k|hq|hi-?res|remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|explicit|clean|radio\s+edit|album\s+version|single\s+version|original\s+mix|extended\s+mix|官方\s*mv|官方完整版|官方音檔|官方音频|完整版|高清|高音质|無損|无损|歌詞版|歌词版|動態歌詞|动态歌词|純享版|纯享版|現場版|现场版|live(?:\s+at\s+[^)\]\）\】\}]+)?|feat\.?[^)\]\）\】\}]*|ft\.?[^)\]\）\】\}]*|合作音乐人[:：][^)\]\）\】\}]*|合作音樂人[:：][^)\]\）\】\}]*)\s*[\)\]\）\】\}]/gi;

const TRAILING_FEAT_RE = /\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i;
const TRAILING_DASH_NOISE_RE =
  /\s+[-–—]\s+(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|from\s+.+|single\s+version|radio\s+edit|official\s+(?:video|audio|mv)|live.*|acoustic.*|instrumental.*)$/i;

const GENERIC_ARTISTS = new Set([
  "various artists",
  "various",
  "群星",
  "合辑",
  "合集",
  "unknown artist",
  "未知歌手",
  "soundtrack",
  "original soundtrack",
  "ost",
]);

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

/**
 * Clean YouTube Music title to remove video/MV/remaster/feat noise.
 */
export function cleanTitle(rawTitle) {
  if (!rawTitle) return "";
  let s = String(rawTitle).normalize("NFKC").trim();

  // Strip common Chinese/English brackets with noise tags
  s = s.replace(NOISE_BRACKET_RE, " ");
  // Strip trailing " - Remastered 2020", " - Official Video", etc.
  s = s.replace(TRAILING_DASH_NOISE_RE, "");
  // Strip trailing " feat. XXX"
  s = s.replace(TRAILING_FEAT_RE, "");
  // Strip leading/trailing decorative quotes or brackets around whole title like 《晴天》
  s = s.replace(/^[《「『"']+|[》」』"']+$/g, "");
  // Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

/**
 * Strip ALL parenthetical / bracketed qualifiers to obtain core base title.
 * e.g. "晴天 (Live at Taipei)" -> "晴天", "红豆 (Red Bean)" -> "红豆"
 */
export function stripAllParentheticals(title) {
  if (!title) return "";
  const stripped = String(title)
    .normalize("NFKC")
    .replace(/[\(\[\（\【\{][^)\]\）\】\}]*[\)\]\）\】\}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped || String(title).trim();
}

/**
 * Normalize string for comparison (NFKC, simplified Chinese, lowercase, no punctuation/space).
 */
export function normalizeKey(str) {
  if (!str) return "";
  return toSimplified(String(str).normalize("NFKC"))
    .toLowerCase()
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * Normalize keeping single spaces between tokens (good for word/substring checks).
 */
export function normalizeWords(str) {
  if (!str) return "";
  return toSimplified(String(str).normalize("NFKC"))
    .toLowerCase()
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Split multi-artist credit strings into normalized artist keys.
 */
export function splitArtists(artistStr) {
  if (!artistStr) return [];
  const raw = String(artistStr)
    .normalize("NFKC")
    .replace(/\s*[\(\[（【][^)\]）】]*[\)\]）】]\s*/g, " ")
    .replace(/\s+-\s+topic$/i, ""); // YouTube auto-generated "Artist - Topic" channels

  const parts = raw
    .replace(/([A-Za-z0-9])和([A-Za-z0-9])/g, "$1, $2")
    .split(/\s*(?:,|、|&|\/|;|×|x\s+|\band\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bvs\.?\b|\s+和\s+)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const keys = [];
  for (const part of parts) {
    const key = normalizeKey(part);
    if (key && !GENERIC_ARTISTS.has(normalizeWords(part))) {
      keys.push(key);
    }
  }
  return [...new Set(keys)];
}

/**
 * If a YTM video title is formatted like "周杰伦 - 晴天" or "Jay Chou - 晴天",
 * try extracting embedded artist and pure song title.
 */
export function parseYtmTrack(raw) {
  let title = String(raw?.title || "").trim();
  let artist = String(raw?.artist || "").trim();
  const album = String(raw?.album || "").trim();
  const durationSec =
    typeof raw?.durationSec === "number" && Number.isFinite(raw.durationSec) && raw.durationSec > 0
      ? Math.round(raw.durationSec)
      : null;

  // Clean "- Topic" suffix from YTM artist
  artist = artist.replace(/\s*-\s*Topic$/i, "").trim();

  let cleanedTitle = cleanTitle(title);

  // Detect "Artist - Song" inside title when artist matches left side or channel looks generic
  const dashMatch = cleanedTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    const [, left, right] = dashMatch;
    const leftKey = normalizeKey(left);
    const artistKey = normalizeKey(artist);
    const looksLikeArtistPrefix =
      (artistKey && (leftKey === artistKey || leftKey.includes(artistKey) || artistKey.includes(leftKey))) ||
      !artist ||
      /official|vevo|music|records|channel|studio|tv|音乐|唱片|官方/i.test(artist);

    if (looksLikeArtistPrefix && right.trim().length >= 1) {
      cleanedTitle = cleanTitle(right);
      if (!artist || /official|vevo|music|records|channel|studio|tv|音乐|唱片|官方/i.test(artist)) {
        artist = left.trim();
      }
    }
  }

  const baseTitle = stripAllParentheticals(cleanedTitle);

  return {
    rawTitle: title,
    rawArtist: String(raw?.artist || "").trim(),
    cleanedTitle,
    baseTitle,
    artist,
    album,
    durationSec,
  };
}

/**
 * Build prioritized Plex search queries for a parsed YTM track.
 * Returns { primary: string[], fallback: string[] }.
 */
export function buildSearchQueries(parsed) {
  const primary = [];
  const fallback = [];
  const seen = new Set();

  const pushUnique = (list, q) => {
    const trimmed = String(q || "").trim();
    if (!trimmed) return;
    const dedupKey = trimmed.toLowerCase();
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    list.push(trimmed);
  };

  // Primary queries: cleaned title + simplified version if different
  pushUnique(primary, parsed.cleanedTitle);
  const simpCleaned = toSimplified(parsed.cleanedTitle);
  if (simpCleaned !== parsed.cleanedTitle) {
    pushUnique(primary, simpCleaned);
  }

  // Fallback queries: base title without parentheses (and simplified)
  if (parsed.baseTitle && parsed.baseTitle !== parsed.cleanedTitle) {
    pushUnique(fallback, parsed.baseTitle);
    const simpBase = toSimplified(parsed.baseTitle);
    if (simpBase !== parsed.baseTitle) {
      pushUnique(fallback, simpBase);
    }
  }

  // Fallback for bilingual titles like "晴天 Sunny Day" or "红豆 Red Bean"
  const cjkOnly = (parsed.baseTitle.match(/[\u3400-\u9fff\uf900-\ufaff]+/g) || []).join(" ").trim();
  const latinOnly = (parsed.baseTitle.match(/[A-Za-z0-9']+/g) || []).join(" ").trim();
  if (cjkOnly && latinOnly) {
    if (cjkOnly.length >= 2) {
      pushUnique(fallback, toSimplified(cjkOnly));
      if (cjkOnly !== toSimplified(cjkOnly)) pushUnique(fallback, cjkOnly);
    }
    if (latinOnly.length >= 3) {
      pushUnique(fallback, latinOnly);
    }
  }

  return { primary, fallback };
}

/**
 * Character bigram Dice-Sørensen similarity (works well for both CJK and Latin).
 */
export function diceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) {
    return a === b ? 1 : 0;
  }
  const bigramsA = new Map();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }
  let intersection = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      intersection += 1;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

function compareArtists(ytmArtistStr, plexTrack) {
  const ytmKeys = splitArtists(ytmArtistStr);
  const plexArtistCandidates = [
    ...splitArtists(plexTrack.artist),
    ...splitArtists(plexTrack.originalTitle),
  ];
  const plexKeys = [...new Set(plexArtistCandidates)];

  if (!ytmKeys.length || !plexKeys.length) {
    return { status: "unknown", score: 0 };
  }

  for (const yk of ytmKeys) {
    for (const pk of plexKeys) {
      if (yk === pk) {
        return { status: "exact", score: 35 };
      }
    }
  }

  for (const yk of ytmKeys) {
    for (const pk of plexKeys) {
      if (yk.length >= 2 && pk.length >= 2 && (yk.includes(pk) || pk.includes(yk))) {
        return { status: "partial", score: 25 };
      }
      if (diceSimilarity(yk, pk) >= 0.72) {
        return { status: "fuzzy", score: 22 };
      }
    }
  }

  // Check script mismatch (e.g., "Jay Chou" vs "周杰伦")
  const ytmHasCjk = CJK_RE.test(ytmArtistStr || "");
  const plexHasCjk = CJK_RE.test(`${plexTrack.artist || ""} ${plexTrack.originalTitle || ""}`);
  if (ytmHasCjk !== plexHasCjk) {
    return { status: "cross_script", score: 0 };
  }

  return { status: "mismatch", score: -22 };
}

/**
 * Score a single Plex track candidate against parsed YTM track.
 */
export function scoreCandidate(parsed, plexTrack) {
  const ytmCleanKey = normalizeKey(parsed.cleanedTitle);
  const ytmBaseKey = normalizeKey(parsed.baseTitle);
  const plexCleanTitle = cleanTitle(plexTrack.title);
  const plexBaseTitle = stripAllParentheticals(plexCleanTitle);
  const plexCleanKey = normalizeKey(plexCleanTitle);
  const plexBaseKey = normalizeKey(plexBaseTitle);

  if (!ytmBaseKey || !plexBaseKey) {
    return { score: 0, titleQuality: "none", artistStatus: "unknown", durationDiff: null };
  }

  let titleScore = 0;
  let titleQuality = "none";

  if (ytmCleanKey === plexCleanKey) {
    titleScore = 60;
    titleQuality = "exact";
  } else if (ytmBaseKey === plexBaseKey) {
    titleScore = 52;
    titleQuality = "base_exact";
  } else {
    const simClean = diceSimilarity(ytmCleanKey, plexCleanKey);
    const simBase = diceSimilarity(ytmBaseKey, plexBaseKey);
    const bestSim = Math.max(simClean, simBase);

    const contains =
      Math.min(ytmBaseKey.length, plexBaseKey.length) >= 2 &&
      (ytmBaseKey.includes(plexBaseKey) || plexBaseKey.includes(ytmBaseKey));

    if (contains && bestSim >= 0.55) {
      titleScore = Math.round(38 + bestSim * 14);
      titleQuality = "contains";
    } else if (bestSim >= 0.72) {
      titleScore = Math.round(bestSim * 52);
      titleQuality = "fuzzy";
    } else {
      return { score: 0, titleQuality: "none", artistStatus: "unknown", durationDiff: null };
    }
  }

  const artistCmp = compareArtists(parsed.artist, plexTrack);

  // Album bonus
  let albumBonus = 0;
  if (parsed.album && plexTrack.album) {
    const ytmAlb = normalizeKey(stripAllParentheticals(parsed.album));
    const plexAlb = normalizeKey(stripAllParentheticals(plexTrack.album));
    if (ytmAlb && plexAlb && (ytmAlb === plexAlb || (Math.min(ytmAlb.length, plexAlb.length) >= 3 && (ytmAlb.includes(plexAlb) || plexAlb.includes(ytmAlb))))) {
      albumBonus = 10;
    }
  }

  // Duration comparison
  let durationBonus = 0;
  let durationDiff = null;
  if (parsed.durationSec && plexTrack.durationSec) {
    durationDiff = Math.abs(parsed.durationSec - plexTrack.durationSec);
    if (durationDiff <= 4) {
      durationBonus = 12;
    } else if (durationDiff <= 10) {
      durationBonus = 7;
    } else if (durationDiff <= 20) {
      durationBonus = 2;
    } else if (durationDiff >= 60) {
      durationBonus = -8;
    }
  }

  const totalScore = Math.max(0, Math.min(100, titleScore + artistCmp.score + albumBonus + durationBonus));

  return {
    score: totalScore,
    titleQuality,
    artistStatus: artistCmp.status,
    durationDiff,
  };
}

/**
 * Rank Plex track candidates and determine overall match status:
 * - "found": High confidence that this song is in Plex
 * - "possible": Likely match or variant (e.g., cross-language artist or title-only match)
 * - "missing": No credible match in Plex
 */
export function evaluateMatches(parsed, plexTracks) {
  const scored = [];
  for (const track of plexTracks) {
    const detail = scoreCandidate(parsed, track);
    if (detail.score >= 38) {
      scored.push({
        ...track,
        matchScore: detail.score,
        titleQuality: detail.titleQuality,
        artistStatus: detail.artistStatus,
        durationDiff: detail.durationDiff,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
    // Prefer user-rated copy if identical match score
    if ((b.ratingStars || 0) !== (a.ratingStars || 0)) return (b.ratingStars || 0) - (a.ratingStars || 0);
    // Prefer higher bitrate / lossless when tie
    return (b.bitrate || 0) - (a.bitrate || 0);
  });

  const top = scored[0];
  if (!top) {
    return { status: "missing", matches: [] };
  }

  const artistConfirmed =
    top.artistStatus === "exact" ||
    top.artistStatus === "partial" ||
    top.artistStatus === "fuzzy";

  const crossScriptDurationConfirmed =
    (top.artistStatus === "cross_script" || top.artistStatus === "unknown") &&
    (top.titleQuality === "exact" || top.titleQuality === "base_exact") &&
    top.durationDiff !== null &&
    top.durationDiff <= 10;

  let status = "missing";
  if (
    (artistConfirmed && top.matchScore >= 72) ||
    crossScriptDurationConfirmed
  ) {
    status = "found";
  } else if (
    top.matchScore >= 50 ||
    (top.titleQuality === "exact" && top.artistStatus !== "mismatch")
  ) {
    status = "possible";
  } else if (top.titleQuality === "exact" && top.durationDiff !== null && top.durationDiff <= 8) {
    status = "possible";
  }

  return {
    status,
    matches: scored.slice(0, 5),
  };
}
