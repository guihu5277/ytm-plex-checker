(() => {
  const BADGE_WRAP_ID = "ytm-plex-badge-wrap";
  const POPOVER_ID = "ytm-plex-popover";
  const ROW_BADGE_CLASS = "ytm-plex-row-badge";
  const i18n = globalThis.YtmPlexI18n;

  let showOverlay = true;
  let showListBadges = true;
  let uiLang = i18n ? i18n.resolveLang("auto") : "zh";
  let debugMode = false;

  function t(key, vars) {
    return i18n ? i18n.t(uiLang, key, vars) : key;
  }

  // Player-bar state
  let lastTrackSignature = "";
  let currentTrack = null;
  let currentResult = null;
  let mediaSessionTrack = null;
  let debounceTimer = null;
  let playerObserver = null;
  let listMutationObserver = null;
  let listIntersectionObserver = null;
  let listScanDebounce = null;
  let heartbeatTimer = null;
  let requestCounter = 0;

  // Popover state (shared between player-bar pill and list-row badges)
  let isPopoverOpen = false;
  let popoverAnchorEl = null;
  let popoverTrack = null;
  let popoverResult = null;
  let popoverOnUpdate = null;

  // Per-row state cache (WeakMap<Element, { sig, track, result }>)
  const rowStates = new WeakMap();
  const observedRows = new WeakSet();

  function log(...args) {
    if (debugMode) {
      console.log("[YTM×Plex]", ...args);
    }
  }

  function isExtensionAlive() {
    try {
      return Boolean(chrome?.runtime?.id);
    } catch {
      return false;
    }
  }

  function sendMessage(payload) {
    return new Promise((resolve, reject) => {
      if (!isExtensionAlive()) {
        reject(new Error("扩展已重载，请刷新当前页面"));
        return;
      }
      chrome.runtime.sendMessage(payload, (response) => {
        const lastErr = chrome.runtime.lastError;
        if (lastErr) {
          reject(new Error(lastErr.message));
          return;
        }
        resolve(response);
      });
    });
  }

  function parseDurationStr(str) {
    if (!str) return null;
    const match = String(str).trim().match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    if (match[3] !== undefined) {
      return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    }
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function parseDurationFromTimeInfo(timeText) {
    if (!timeText) return null;
    const m = String(timeText).match(/\d+:\d+(?::\d+)?\s*\/\s*(\d+:\d+(?::\d+)?)/);
    if (!m) return null;
    return parseDurationStr(m[1]);
  }

  function formatSec(sec) {
    if (!sec || !Number.isFinite(sec)) return "";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function formatStars(ratingStars, { compact = false } = {}) {
    if (!ratingStars || !Number.isFinite(ratingStars) || ratingStars <= 0) return "";
    if (compact) {
      const num = Number.isInteger(ratingStars) ? String(ratingStars) : ratingStars.toFixed(1);
      return `★${num}`;
    }
    const full = Math.floor(ratingStars);
    const half = ratingStars - full >= 0.5 ? "½" : "";
    return `${"★".repeat(full)}${half}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function readFullText(el) {
    if (!el) return "";
    const titleAttr = el.getAttribute?.("title");
    if (titleAttr && titleAttr.trim()) return titleAttr.trim();
    const formatted = el.querySelector?.("a[title], yt-formatted-string[title]");
    if (formatted?.getAttribute("title")?.trim()) {
      return formatted.getAttribute("title").trim();
    }
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function isMetaNoiseSegment(text) {
    const s = String(text || "").trim();
    if (!s) return true;
    return (
      /^(?:\d{4}年?|[\d.,]+\s*[KkMmBb万億亿]?\s*(?:views|plays|likes|次观看|次觀看|次播放|人赞|人讚|次赞|首歌曲|songs|tracks|月度听众|位订阅者|subscribers))$/i.test(s) ||
      /(?:views|观看|觀看|次播放|likes|plays|subscribers|订阅者|月度听众)/i.test(s) ||
      /^(?:歌曲|视频|單曲|单曲|专辑|專輯|播放列表|音乐人|音樂人|播客|剧集|Song|Video|Single|Album|Playlist|Artist|Podcast|Episode|EP)$/i.test(s)
    );
  }

  function parseBylineText(rawByline) {
    let artist = "";
    let album = "";
    if (!rawByline) return { artist, album };
    const bulletParts = String(rawByline)
      .split(/\s*[•·]\s*/)
      .map((s) => s.trim())
      .filter((s) => s && !isMetaNoiseSegment(s));

    if (bulletParts.length >= 1) {
      artist = bulletParts[0];
    }
    if (bulletParts.length >= 2) {
      album = bulletParts[1];
    }
    return { artist, album };
  }

  /* =========================================================================
   * 1. CURRENTLY PLAYING TRACK (Player Bar + MAIN-world MediaSession)
   * ========================================================================= */

  function isAdPlaying() {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (!playerBar) return false;
    if (playerBar.hasAttribute("ad-playing")) return true;
    const adBadge = playerBar.querySelector(".advertisement-badge");
    if (adBadge && !adBadge.hidden && adBadge.offsetParent !== null) return true;
    return false;
  }

  function readVideoDuration() {
    const video = document.querySelector("video.html5-main-video, video");
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      return Math.round(video.duration);
    }
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (playerBar) {
      const timeEl = playerBar.querySelector(".time-info, [class*='time-info']");
      const parsed = parseDurationFromTimeInfo(timeEl?.textContent || playerBar.textContent || "");
      if (parsed) return parsed;
    }
    return null;
  }

  function extractFromPlayerBarDom() {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (playerBar) {
      const titleEl =
        playerBar.querySelector("yt-formatted-string.title") ||
        playerBar.querySelector(".content-info-wrapper .title") ||
        playerBar.querySelector("[class*='title'].ytmusic-player-bar") ||
        playerBar.querySelector(".song-title");

      const title = readFullText(titleEl);
      if (title) {
        const bylineEl =
          playerBar.querySelector("yt-formatted-string.byline") ||
          playerBar.querySelector(".subtitle yt-formatted-string") ||
          playerBar.querySelector(".subtitle") ||
          playerBar.querySelector(".byline");
        const { artist, album } = parseBylineText(readFullText(bylineEl));
        return {
          title,
          artist,
          album,
          durationSec: readVideoDuration(),
          ytmUrl: location.href,
        };
      }
    }

    const selectedQueueItem = document.querySelector(
      "ytmusic-player-queue-item[selected], ytmusic-player-queue-item[play-button-state='playing'], ytmusic-player-queue-item[play-button-state='paused']"
    );
    if (selectedQueueItem) {
      const qTitle = readFullText(selectedQueueItem.querySelector(".song-title, yt-formatted-string.song-title"));
      const qArtist = readFullText(selectedQueueItem.querySelector(".byline, yt-formatted-string.byline"));
      const qDur = parseDurationStr(
        selectedQueueItem.querySelector(".duration, yt-formatted-string.duration")?.textContent || ""
      );
      if (qTitle) {
        return {
          title: qTitle,
          artist: qArtist,
          album: "",
          durationSec: readVideoDuration() || qDur,
          ytmUrl: location.href,
        };
      }
    }

    return null;
  }

  function extractCurrentTrack() {
    if (isAdPlaying()) return null;

    const domTrack = extractFromPlayerBarDom();
    const videoDur = readVideoDuration();

    if (mediaSessionTrack && mediaSessionTrack.title) {
      return {
        title: mediaSessionTrack.title,
        artist: mediaSessionTrack.artist || domTrack?.artist || "",
        album: mediaSessionTrack.album || domTrack?.album || "",
        durationSec: mediaSessionTrack.durationSec || videoDur || domTrack?.durationSec || null,
        ytmUrl: location.href,
      };
    }

    return domTrack;
  }

  function findPlayerBarMountTarget() {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (!playerBar) return null;

    const middleControls = playerBar.querySelector(".middle-controls");
    const likeInMiddle = middleControls?.querySelector("#like-button-renderer, ytmusic-like-button-renderer");
    if (middleControls && likeInMiddle && likeInMiddle.parentElement === middleControls) {
      return { parent: middleControls, after: likeInMiddle };
    }

    const infoWrapper =
      playerBar.querySelector(".content-info-wrapper") ||
      playerBar.querySelector(".left-controls .content-info-wrapper");
    if (infoWrapper && infoWrapper.parentElement && playerBar.contains(infoWrapper.parentElement)) {
      const parentStyle = getComputedStyle(infoWrapper.parentElement);
      if (parentStyle.display.includes("flex") && !parentStyle.flexDirection.startsWith("column")) {
        return { parent: infoWrapper.parentElement, after: infoWrapper };
      }
    }

    const leftControls = playerBar.querySelector(".left-controls, #left-controls");
    if (leftControls && leftControls.offsetWidth > 0) {
      const st = getComputedStyle(leftControls);
      if (st.display.includes("flex") && !st.flexDirection.startsWith("column")) {
        return { parent: leftControls, after: null };
      }
    }

    const rightControls = playerBar.querySelector(".right-controls-buttons, .right-controls");
    if (rightControls && rightControls.offsetWidth > 0) {
      const st = getComputedStyle(rightControls);
      if (st.display.includes("flex") && !st.flexDirection.startsWith("column")) {
        return { parent: rightControls, before: rightControls.firstElementChild };
      }
    }

    return null;
  }

  function ensurePlayerBadgeElements() {
    if (!showOverlay) {
      const existing = document.getElementById(BADGE_WRAP_ID);
      if (existing) existing.remove();
      if (popoverAnchorEl?.closest?.(`#${BADGE_WRAP_ID}`)) closePopover();
      return null;
    }

    let wrap = document.getElementById(BADGE_WRAP_ID);
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = BADGE_WRAP_ID;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "ytm-plex-pill";
      pill.dataset.status = "idle";
      pill.style.display = "none";
      pill.innerHTML = `<span class="ytm-plex-dot"></span><span class="ytm-plex-label">Plex</span>`;
      pill.addEventListener("click", (e) => {
        e.stopPropagation();
        togglePopoverForAnchor(pill, currentTrack, currentResult, (updated) => {
          currentResult = updated;
          renderPlayerBadge(currentResult);
        });
      });
      wrap.appendChild(pill);
    }

    const mount = findPlayerBarMountTarget();
    if (mount && mount.parent) {
      wrap.classList.remove("ytm-plex-floating");
      if (wrap.parentElement !== mount.parent) {
        if (mount.after && mount.after.parentElement === mount.parent) {
          mount.after.insertAdjacentElement("afterend", wrap);
        } else if (mount.before && mount.before.parentElement === mount.parent) {
          mount.before.insertAdjacentElement("beforebegin", wrap);
        } else {
          mount.parent.appendChild(wrap);
        }
      }
    } else if (!wrap.isConnected) {
      wrap.classList.add("ytm-plex-floating");
      document.body.appendChild(wrap);
    }

    return wrap.querySelector(".ytm-plex-pill");
  }

  function renderPlayerBadge(state) {
    const pill = ensurePlayerBadgeElements();
    if (!pill) return;

    if (!currentTrack) {
      pill.style.display = "none";
      return;
    }
    pill.style.display = "inline-flex";

    const status = state?.status || "checking";
    pill.dataset.status = status;

    let label = t("pillChecking");
    let extraBadge = "";

    if (status === "found") {
      const top = state.matches?.[0];
      label = t("pillFound");
      if (top?.audioCodec) {
        extraBadge += `<span class="ytm-plex-codec">${escapeHtml(top.audioCodec)}</span>`;
      }
      if (top?.ratingStars) {
        extraBadge += `<span class="ytm-plex-stars" title="Plex ${escapeHtml(String(top.ratingStars))}★">${escapeHtml(formatStars(top.ratingStars))}</span>`;
      }
    } else if (status === "possible") {
      label = t("pillPossible");
    } else if (status === "missing") {
      label = t("pillMissing");
    } else if (status === "unconfigured") {
      label = t("pillUnconfigured");
    } else if (status === "error") {
      label = t("pillError");
    }

    pill.innerHTML = `<span class="ytm-plex-dot"></span><span class="ytm-plex-label">${escapeHtml(label)}</span>${extraBadge}`;
    pill.title = t("pillTooltip");
  }

  async function checkPlayingTrack(track, { forceRefresh = false } = {}) {
    const seq = ++requestCounter;
    currentResult = { status: "checking", parsed: null, matches: [] };
    renderPlayerBadge(currentResult);
    if (isPopoverOpen && popoverAnchorEl?.closest?.(`#${BADGE_WRAP_ID}`)) {
      popoverTrack = track;
      popoverResult = currentResult;
      renderPopover();
    }

    try {
      const resp = await sendMessage({
        type: "CHECK_TRACK",
        track,
        forceRefresh,
        lightweight: false,
      });
      if (seq !== requestCounter) return;
      currentResult =
        resp?.ok && resp.result
          ? resp.result
          : { status: "error", message: resp?.error || "未知错误", matches: [] };
    } catch (err) {
      if (seq !== requestCounter) return;
      currentResult = {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
        matches: [],
      };
    }

    renderPlayerBadge(currentResult);
    if (isPopoverOpen && popoverAnchorEl?.closest?.(`#${BADGE_WRAP_ID}`)) {
      popoverTrack = track;
      popoverResult = currentResult;
      renderPopover();
      positionPopover();
    }
  }

  function scanPlayerBar(force = false) {
    if (!isExtensionAlive()) {
      cleanup();
      return;
    }

    ensurePlayerBadgeElements();
    const track = extractCurrentTrack();
    if (!track) {
      if (currentTrack) {
        currentTrack = null;
        lastTrackSignature = "";
        renderPlayerBadge(null);
      }
      return;
    }

    const sig = `${track.title}||${track.artist}||${track.album}||${track.durationSec || ""}`;
    if (!force && sig === lastTrackSignature) return;

    currentTrack = track;
    lastTrackSignature = sig;
    log("Detected playing track:", track);

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      checkPlayingTrack(track, { forceRefresh: force });
    }, force ? 0 : 320);
  }

  /* =========================================================================
   * 2. LIST-VIEW SCANNER (Charts / Playlists / Albums / Search / Up Next)
   *    Shows Plex status WITHOUT playing the track!
   * ========================================================================= */

  function getPageFallbackArtist() {
    // On Album pages (ytmusic-responsive-header-renderer), strapline-text holds the album artist
    const strapline = document.querySelector(
      "ytmusic-responsive-header-renderer .strapline-text a, ytmusic-responsive-header-renderer .strapline-text, ytmusic-detail-header-renderer .subtitle a"
    );
    const strapText = readFullText(strapline);
    if (strapText && !isMetaNoiseSegment(strapText) && !/youtube charts|排行榜|精选/i.test(strapText)) {
      return strapText;
    }

    // On Artist pages (ytmusic-immersive-header-renderer), title is the artist name
    const artistHeader = document.querySelector("ytmusic-immersive-header-renderer yt-formatted-string.title");
    const artistName = readFullText(artistHeader);
    if (artistName) return artistName;

    return "";
  }

  function extractTrackFromResponsiveRow(row) {
    // Filter out non-playable rows (Artists, Albums, Playlists, Podcasts in search/explore)
    const watchLink = row.querySelector("a[href*='watch?v=']");
    const fixedDurEl = row.querySelector(
      ".fixed-columns yt-formatted-string.fixed-column, .fixed-columns yt-formatted-string"
    );
    const durationSec = parseDurationStr(fixedDurEl?.textContent || "");

    const titleEl =
      row.querySelector(".title-column yt-formatted-string.title") ||
      row.querySelector(".title-column yt-formatted-string") ||
      row.querySelector(".title-column a") ||
      row.querySelector("yt-formatted-string.title");
    const title = readFullText(titleEl);
    if (!title) return null;

    const secondaryEls = Array.from(
      row.querySelectorAll(
        ".secondary-flex-columns .flex-column yt-formatted-string, .secondary-flex-columns yt-formatted-string, .secondary-flex-columns .flex-column"
      )
    );
    const seenSec = new Set();
    const secondaryTexts = [];
    for (const el of secondaryEls) {
      if (el.classList.contains("flex-column") && el.querySelector("yt-formatted-string")) continue;
      const txt = readFullText(el);
      if (txt && !seenSec.has(txt)) {
        seenSec.add(txt);
        secondaryTexts.push(txt);
      }
    }

    // If there's no watch?v= link AND no track duration, it's likely an Album/Artist/Playlist item
    const combinedSecondary = secondaryTexts.join(" • ");
    if (!watchLink && !durationSec) {
      return null;
    }
    if (
      !watchLink &&
      /^(?:音乐人|音樂人|专辑|專輯|播放列表|播客|Artist|Album|Playlist|Podcast)\s*[•·]/i.test(
        combinedSecondary
      )
    ) {
      return null;
    }

    let artist = "";
    let album = "";

    const meaningfulParts = [];
    for (const seg of secondaryTexts) {
      const subParts = seg
        .split(/\s*[•·]\s*/)
        .map((s) => s.trim())
        .filter((s) => s && !isMetaNoiseSegment(s));
      meaningfulParts.push(...subParts);
    }

    if (meaningfulParts.length >= 1) {
      artist = meaningfulParts[0];
    }
    if (meaningfulParts.length >= 2) {
      album = meaningfulParts[1];
    }

    if (!artist) {
      artist = getPageFallbackArtist();
    }

    const hrefAttr = watchLink?.getAttribute("href") || "";
    const ytmUrl = hrefAttr
      ? new URL(hrefAttr, location.origin).toString()
      : location.href;

    return {
      title,
      artist,
      album,
      durationSec,
      ytmUrl,
    };
  }

  function extractTrackFromQueueRow(row) {
    const title = readFullText(row.querySelector(".song-title, yt-formatted-string.song-title"));
    if (!title) return null;
    const rawByline = readFullText(row.querySelector(".byline, yt-formatted-string.byline"));
    const { artist, album } = parseBylineText(rawByline);
    const durationSec = parseDurationStr(
      row.querySelector(".duration, yt-formatted-string.duration")?.textContent || ""
    );
    return {
      title,
      artist,
      album,
      durationSec,
      ytmUrl: location.href,
    };
  }

  function extractTrackFromListRow(row) {
    const tag = row.tagName?.toLowerCase();
    if (tag === "ytmusic-player-queue-item") {
      return extractTrackFromQueueRow(row);
    }
    return extractTrackFromResponsiveRow(row);
  }

  function ensureRowBadge(row) {
    let badge = row.querySelector(`:scope > .${ROW_BADGE_CLASS}, .${ROW_BADGE_CLASS}`);
    if (badge) return badge;

    badge = document.createElement("button");
    badge.type = "button";
    badge.className = ROW_BADGE_CLASS;
    badge.dataset.status = "checking";
    badge.innerHTML = `<span class="ytm-plex-dot"></span><span>…</span>`;
    badge.title = "点击查看 Plex 匹配详情";

    badge.addEventListener("click", async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const state = rowStates.get(row);
      if (!state?.track) return;

      togglePopoverForAnchor(badge, state.track, state.result, (updated) => {
        state.result = updated;
        renderRowBadge(badge, updated);
      });

      // Upgrade lightweight list result with full audio specs / NAS file path on click
      if (isPopoverOpen && state.result?.needsEnrich) {
        try {
          const resp = await sendMessage({
            type: "CHECK_TRACK",
            track: state.track,
            forceRefresh: false,
            lightweight: false,
          });
          if (resp?.ok && resp.result) {
            state.result = resp.result;
            renderRowBadge(badge, resp.result);
            if (isPopoverOpen && popoverAnchorEl === badge) {
              popoverResult = resp.result;
              renderPopover();
              positionPopover();
            }
          }
        } catch {
          // ignore
        }
      }
    });

    const tag = row.tagName?.toLowerCase();
    if (tag === "ytmusic-player-queue-item") {
      const durEl = row.querySelector(".duration, yt-formatted-string.duration");
      if (durEl && durEl.parentElement) {
        durEl.insertAdjacentElement("beforebegin", badge);
        return badge;
      }
      row.appendChild(badge);
      return badge;
    }

    // For ytmusic-responsive-list-item-renderer: insert right before .menu or .fixed-columns
    const menuEl = row.querySelector(":scope > ytmusic-menu-renderer.menu, :scope > .menu");
    if (menuEl && menuEl.parentElement) {
      menuEl.insertAdjacentElement("beforebegin", badge);
      return badge;
    }

    const fixedCols = row.querySelector(":scope > .fixed-columns, .fixed-columns");
    if (fixedCols && fixedCols.parentElement) {
      fixedCols.insertAdjacentElement("beforebegin", badge);
      return badge;
    }

    row.appendChild(badge);
    return badge;
  }

  function renderRowBadge(badge, result) {
    if (!badge) return;
    const status = result?.status || "checking";
    badge.dataset.status = status;
    const isQueueRow = Boolean(badge.closest("ytmusic-player-queue-item"));

    if (status === "found") {
      const top = result.matches?.[0];
      const codec = top?.audioCodec;
      const text = codec ? `Plex · ${codec}` : t("rowFound");
      const starsHtml = top?.ratingStars
        ? `<span class="ytm-plex-stars">${escapeHtml(formatStars(top.ratingStars, { compact: isQueueRow }))}</span>`
        : "";
      const starNote = top?.ratingStars ? ` · ${formatStars(top.ratingStars, { compact: true })}` : "";
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>${escapeHtml(text)}</span>${starsHtml}`;
      badge.title = `${t("rowTooltipFound", { lib: top?.library || t("musicLibraryFallback") })}${starNote}`;
    } else if (status === "possible") {
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>${escapeHtml(t("rowPossible"))}</span>`;
      badge.title = t("rowTooltipPossible");
    } else if (status === "missing") {
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>${escapeHtml(t("rowMissing"))}</span>`;
      badge.title = t("rowTooltipMissing");
    } else if (status === "unconfigured") {
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>${escapeHtml(t("rowUnconfigured"))}</span>`;
      badge.title = t("rowTooltipUnconfigured");
    } else if (status === "error") {
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>${escapeHtml(t("rowError"))}</span>`;
      badge.title = result?.message || t("popErrorTitle");
    } else {
      badge.innerHTML = `<span class="ytm-plex-dot"></span><span>…</span>`;
      badge.title = t("rowTooltipChecking");
    }
  }

  async function checkListRow(row, { forceRefresh = false } = {}) {
    if (!showListBadges || !isExtensionAlive()) return;

    const track = extractTrackFromListRow(row);
    if (!track) {
      const existingBadge = row.querySelector(`.${ROW_BADGE_CLASS}`);
      if (existingBadge) existingBadge.remove();
      rowStates.delete(row);
      return;
    }

    const sig = `${track.title}||${track.artist}||${track.album}||${track.durationSec || ""}`;
    const prev = rowStates.get(row);
    if (!forceRefresh && prev && prev.sig === sig && prev.result) {
      const badge = ensureRowBadge(row);
      renderRowBadge(badge, prev.result);
      return;
    }

    const badge = ensureRowBadge(row);
    const state = { sig, track, result: { status: "checking", matches: [] } };
    rowStates.set(row, state);
    renderRowBadge(badge, state.result);

    try {
      const resp = await sendMessage({
        type: "CHECK_TRACK",
        track,
        forceRefresh,
        lightweight: true,
      });

      // Row may have been recycled to another song while request was in flight
      const latest = rowStates.get(row);
      if (!latest || latest.sig !== sig) return;

      latest.result =
        resp?.ok && resp.result
          ? resp.result
          : { status: "error", message: resp?.error || "未知错误", matches: [] };
      renderRowBadge(badge, latest.result);

      if (isPopoverOpen && popoverAnchorEl === badge) {
        popoverResult = latest.result;
        renderPopover();
        positionPopover();
      }
    } catch (err) {
      const latest = rowStates.get(row);
      if (!latest || latest.sig !== sig) return;
      latest.result = {
        status: "error",
        message: err instanceof Error ? err.message : String(err),
        matches: [],
      };
      renderRowBadge(badge, latest.result);
    }
  }

  function removeAllListBadges() {
    document.querySelectorAll(`.${ROW_BADGE_CLASS}`).forEach((el) => el.remove());
  }

  function setupListIntersectionObserver() {
    if (listIntersectionObserver) return;
    listIntersectionObserver = new IntersectionObserver(
      (entries) => {
        if (!showListBadges) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            checkListRow(entry.target, { forceRefresh: false });
          }
        }
      },
      {
        root: null,
        rootMargin: "260px 0px",
        threshold: 0.01,
      }
    );
  }

  function scanVisibleListRows(forceAll = false) {
    if (!isExtensionAlive()) {
      cleanup();
      return;
    }
    if (!showListBadges) {
      removeAllListBadges();
      return;
    }

    setupListIntersectionObserver();

    const rows = document.querySelectorAll(
      "ytmusic-responsive-list-item-renderer, ytmusic-player-queue-item"
    );

    const vh = window.innerHeight || 900;
    for (const row of rows) {
      if (!observedRows.has(row)) {
        observedRows.add(row);
        listIntersectionObserver.observe(row);
      }

      // Check if row is currently near viewport (handles recycled rows whose content changed in-place)
      const rect = row.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom >= -260 && rect.top <= vh + 260) {
        checkListRow(row, { forceRefresh: forceAll });
      }
    }
  }

  function scheduleListScan() {
    if (!showListBadges) return;
    clearTimeout(listScanDebounce);
    listScanDebounce = setTimeout(() => {
      scanVisibleListRows(false);
    }, 280);
  }

  /* =========================================================================
   * 3. SHARED DETAIL POPOVER (Works for both Player Bar & List Row Badges)
   * ========================================================================= */

  function ensurePopover() {
    let pop = document.getElementById(POPOVER_ID);
    if (!pop) {
      pop = document.createElement("div");
      pop.id = POPOVER_ID;
      pop.addEventListener("click", (e) => e.stopPropagation());
      document.body.appendChild(pop);
    }
    return pop;
  }

  function positionPopover() {
    const pop = document.getElementById(POPOVER_ID);
    if (!pop || !popoverAnchorEl || !popoverAnchorEl.isConnected) return;

    const rect = popoverAnchorEl.getBoundingClientRect();
    const popWidth = Math.min(390, window.innerWidth - 24);
    let left = rect.left + rect.width / 2 - popWidth / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - popWidth - 12));

    pop.style.left = `${Math.round(left)}px`;

    // Open above anchor if it's in the lower half of the screen, otherwise below
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceAbove >= 280 || spaceAbove > spaceBelow) {
      const bottom = Math.max(12, window.innerHeight - rect.top + 10);
      pop.style.bottom = `${Math.round(bottom)}px`;
      pop.style.top = "auto";
    } else {
      const top = Math.max(12, rect.bottom + 10);
      pop.style.top = `${Math.round(top)}px`;
      pop.style.bottom = "auto";
    }
  }

  function openPopoverForAnchor(anchorEl, track, result, onUpdate) {
    popoverAnchorEl = anchorEl;
    popoverTrack = track;
    popoverResult = result;
    popoverOnUpdate = onUpdate || null;
    const pop = ensurePopover();
    renderPopover();
    positionPopover();
    pop.classList.add("open");
    isPopoverOpen = true;
  }

  function closePopover() {
    const pop = document.getElementById(POPOVER_ID);
    if (pop) pop.classList.remove("open");
    isPopoverOpen = false;
    popoverAnchorEl = null;
  }

  function togglePopoverForAnchor(anchorEl, track, result, onUpdate) {
    if (isPopoverOpen && popoverAnchorEl === anchorEl) {
      closePopover();
    } else {
      openPopoverForAnchor(anchorEl, track, result, onUpdate);
    }
  }

  function matchReasonLabel(match) {
    if (match.matchScore >= 85) return t("reasonHigh");
    if (match.titleQuality === "exact" && match.artistStatus === "cross_script") return t("reasonCrossScript");
    if (match.titleQuality === "base_exact") return t("reasonVariant");
    return t("reasonScore", { score: match.matchScore });
  }

  function renderPopover() {
    const pop = ensurePopover();
    const state = popoverResult;
    const track = popoverTrack;
    const status = state?.status || "checking";

    const statusTitleMap = {
      checking: t("popChecking"),
      found: t("popFound"),
      possible: t("popPossible"),
      missing: t("popMissing"),
      unconfigured: t("popUnconfigured"),
      error: t("popError"),
      idle: t("popIdle"),
    };

    const serverTag = state?.server?.friendlyName
      ? `<span class="ytm-plex-pop-server">${escapeHtml(state.server.friendlyName)} · ${escapeHtml(state.server.isFallback ? t("netWan") : t("netLan"))}</span>`
      : "";

    const songTitle = state?.parsed?.rawTitle || track?.title || t("popUnknownSong");
    const songSubParts = [];
    if (state?.parsed?.artist || track?.artist) {
      songSubParts.push(state?.parsed?.artist || track?.artist);
    }
    if (track?.album) songSubParts.push(track.album);
    if (track?.durationSec) songSubParts.push(formatSec(track.durationSec));

    let bodyHtml = "";
    if (status === "checking") {
      bodyHtml = `<div class="ytm-plex-empty">${escapeHtml(t("popCheckingBody"))}</div>`;
    } else if (status === "unconfigured") {
      bodyHtml = `
        <div class="ytm-plex-empty">
          <strong>${escapeHtml(t("popNeedConfigTitle"))}</strong>
          ${escapeHtml(t("popNeedConfigDesc"))}
        </div>`;
    } else if (status === "error") {
      bodyHtml = `
        <div class="ytm-plex-empty">
          <strong>${escapeHtml(t("popErrorTitle"))}</strong>
          ${escapeHtml(state?.message || t("popErrorFallback"))}
        </div>`;
    } else if (status === "found" || status === "possible") {
      const cards = (state.matches || []).map((m) => {
        const artistName = m.originalTitle && m.originalTitle !== m.artist
          ? `${m.originalTitle} (${m.artist})`
          : m.artist || t("popUnknownArtist");
        const subMeta = [artistName, m.album, m.year, formatSec(m.durationSec)]
          .filter(Boolean)
          .join(" · ");
        const scoreCls = m.matchScore >= 75 ? "" : "warn";

        return `
          <div class="ytm-plex-match-card">
            <div class="ytm-plex-match-top">
              <div class="ytm-plex-match-name">${escapeHtml(m.title)}</div>
              <span class="ytm-plex-match-score ${scoreCls}">${escapeHtml(matchReasonLabel(m))}</span>
            </div>
            <div class="ytm-plex-match-sub">${escapeHtml(subMeta)}</div>
            <div class="ytm-plex-match-tags">
              ${m.ratingStars ? `<span class="ytm-plex-tag stars">${escapeHtml(formatStars(m.ratingStars))} ${escapeHtml(String(m.ratingStars))}</span>` : ""}
              ${m.library ? `<span class="ytm-plex-tag lib">${escapeHtml(m.library)}</span>` : ""}
              ${m.displayAudio ? `<span class="ytm-plex-tag audio">${escapeHtml(m.displayAudio)}</span>` : ""}
            </div>
            ${m.filePath ? `<div class="ytm-plex-match-path" title="${escapeHtml(m.filePath)}">${escapeHtml(m.filePath)}</div>` : ""}
            ${
              m.plexUrl
                ? `<div class="ytm-plex-match-actions">
                    <a class="ytm-plex-open-link" href="${escapeHtml(m.plexUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("popOpenInPlex"))}</a>
                  </div>`
                : ""
            }
          </div>`;
      });
      bodyHtml = cards.join("");
    } else {
      const tried = (state?.queriesUsed || []).join(" / ");
      bodyHtml = `
        <div class="ytm-plex-empty">
          <strong>${escapeHtml(t("popMissingTitle"))}</strong>
          ${escapeHtml(t("popMissingDesc"))}
          ${tried ? `<div class="ytm-plex-empty-hint">${escapeHtml(t("popQueriesUsed", { queries: tried }))}</div>` : ""}
        </div>`;
    }

    const inWishlist = Boolean(state?.inWishlist);
    const wishBtnClass = inWishlist ? "ytm-plex-btn saved" : status === "missing" ? "ytm-plex-btn primary" : "ytm-plex-btn";
    const wishBtnText = inWishlist ? t("btnInWish") : t("btnAddWish");

    pop.innerHTML = `
      <div class="ytm-plex-pop-header">
        <div class="ytm-plex-pop-title-row">
          <span class="ytm-plex-pop-status">${escapeHtml(statusTitleMap[status] || "Plex")}</span>
          ${serverTag}
        </div>
        <button type="button" class="ytm-plex-pop-close" data-action="close" aria-label="${escapeHtml(t("popClose"))}">×</button>
      </div>
      <div class="ytm-plex-pop-query">
        <div class="ytm-plex-pop-song" title="${escapeHtml(songTitle)}">${escapeHtml(songTitle)}</div>
        <div class="ytm-plex-pop-artist">${escapeHtml(songSubParts.join(" · ") || "—")}</div>
      </div>
      <div class="ytm-plex-pop-body">${bodyHtml}</div>
      <div class="ytm-plex-pop-footer">
        <button type="button" class="${wishBtnClass}" data-action="wishlist">${escapeHtml(wishBtnText)}</button>
        <div class="ytm-plex-footer-right">
          <button type="button" class="ytm-plex-btn" data-action="recheck">${escapeHtml(t("btnRecheck"))}</button>
          <button type="button" class="ytm-plex-btn" data-action="settings">${escapeHtml(t("btnSettings"))}</button>
        </div>
      </div>
    `;

    pop.querySelector('[data-action="close"]')?.addEventListener("click", closePopover);
    pop.querySelector('[data-action="recheck"]')?.addEventListener("click", async () => {
      if (!popoverTrack) return;
      popoverResult = { status: "checking", matches: [] };
      renderPopover();
      try {
        const resp = await sendMessage({
          type: "CHECK_TRACK",
          track: popoverTrack,
          forceRefresh: true,
          lightweight: false,
        });
        const next =
          resp?.ok && resp.result
            ? resp.result
            : { status: "error", message: resp?.error || "未知错误", matches: [] };
        popoverResult = next;
        if (popoverOnUpdate) popoverOnUpdate(next);
        renderPopover();
        positionPopover();
      } catch (err) {
        popoverResult = { status: "error", message: err.message, matches: [] };
        renderPopover();
      }
    });
    pop.querySelector('[data-action="settings"]')?.addEventListener("click", () => {
      sendMessage({ type: "OPEN_SETTINGS" }).catch(() => {});
      closePopover();
    });
    pop.querySelector('[data-action="wishlist"]')?.addEventListener("click", async () => {
      if (!popoverTrack) return;
      try {
        if (popoverResult?.inWishlist && popoverResult?.wishlistId) {
          await sendMessage({ type: "REMOVE_WISHLIST", id: popoverResult.wishlistId });
          popoverResult = { ...popoverResult, inWishlist: false };
        } else {
          const resp = await sendMessage({
            type: "ADD_WISHLIST",
            track: {
              title: popoverResult?.parsed?.cleanedTitle || popoverTrack.title,
              artist: popoverResult?.parsed?.artist || popoverTrack.artist,
              album: popoverTrack.album,
              durationSec: popoverTrack.durationSec,
              ytmUrl: popoverTrack.ytmUrl || location.href,
            },
          });
          const addedId = resp?.wishlist?.[0]?.id || popoverResult?.wishlistId;
          popoverResult = { ...popoverResult, inWishlist: true, wishlistId: addedId };
        }
        if (popoverOnUpdate) popoverOnUpdate(popoverResult);
        renderPopover();
      } catch (err) {
        log("wishlist toggle failed", err);
      }
    });
  }

  /* =========================================================================
   * 4. LIFECYCLE & OBSERVERS
   * ========================================================================= */

  function attachObservers() {
    const playerBar = document.querySelector("ytmusic-player-bar");
    if (playerBar && !playerObserver) {
      playerObserver = new MutationObserver(() => scanPlayerBar(false));
      playerObserver.observe(playerBar, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }

    if (!listMutationObserver && document.body) {
      listMutationObserver = new MutationObserver((mutations) => {
        if (!showListBadges) return;
        for (const m of mutations) {
          if (m.target?.closest?.(`#${POPOVER_ID}, #${BADGE_WRAP_ID}`)) continue;
          if (m.addedNodes?.length) {
            scheduleListScan();
            return;
          }
        }
      });
      listMutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }
  }

  function cleanup() {
    if (playerObserver) {
      playerObserver.disconnect();
      playerObserver = null;
    }
    if (listMutationObserver) {
      listMutationObserver.disconnect();
      listMutationObserver = null;
    }
    if (listIntersectionObserver) {
      listIntersectionObserver.disconnect();
      listIntersectionObserver = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data?.source === "ytm-plex-bridge" && data?.type === "MEDIA_SNAPSHOT") {
      mediaSessionTrack = data.payload && data.payload.title ? data.payload : null;
      scanPlayerBar(false);
    }
  });

  document.addEventListener("click", () => {
    if (isPopoverOpen) closePopover();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isPopoverOpen) closePopover();
  });

  window.addEventListener("resize", () => {
    if (isPopoverOpen) positionPopover();
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "SETTINGS_UPDATED") {
      const prevLang = uiLang;
      showOverlay = message.settings?.showOverlay !== false;
      showListBadges = message.settings?.showListBadges !== false;
      uiLang = i18n ? i18n.resolveLang(message.settings?.language) : uiLang;
      debugMode = Boolean(message.settings?.debug);
      ensurePlayerBadgeElements();
      if (currentTrack) {
        if (currentResult && prevLang !== uiLang) {
          renderPlayerBadge(currentResult);
        }
        checkPlayingTrack(currentTrack, { forceRefresh: prevLang === uiLang });
      }
      if (showListBadges) {
        // Immediately re-render existing list badges in the new language
        document.querySelectorAll("ytmusic-responsive-list-item-renderer, ytmusic-player-queue-item").forEach((row) => {
          const st = rowStates.get(row);
          const badge = row.querySelector(`.${ROW_BADGE_CLASS}`);
          if (st?.result && badge) {
            renderRowBadge(badge, st.result);
          }
        });
        scanVisibleListRows(prevLang === uiLang);
      } else {
        removeAllListBadges();
      }
      if (isPopoverOpen) {
        renderPopover();
      }
      sendResponse({ ok: true });
      return;
    }
    if (message?.type === "REQUEST_CURRENT_TRACK") {
      sendResponse({ ok: true, track: extractCurrentTrack() });
      return;
    }
  });

  async function init() {
    try {
      const resp = await sendMessage({ type: "GET_SETTINGS" });
      if (resp?.ok && resp.settings) {
        showOverlay = resp.settings.showOverlay !== false;
        showListBadges = resp.settings.showListBadges !== false;
        uiLang = i18n ? i18n.resolveLang(resp.settings.language) : uiLang;
        debugMode = Boolean(resp.settings.debug);
      }
    } catch {
      // use defaults
    }

    window.postMessage({ source: "ytm-plex-content", type: "REQUEST_SNAPSHOT" }, "*");

    attachObservers();
    scanPlayerBar(false);
    scanVisibleListRows(false);

    heartbeatTimer = setInterval(() => {
      if (!isExtensionAlive()) {
        cleanup();
        return;
      }
      attachObservers();
      scanPlayerBar(false);
      if (showListBadges) {
        scanVisibleListRows(false);
      }
    }, 1500);
  }

  init();
})();
