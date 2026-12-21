const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const i18n = globalThis.YtmPlexI18n;

let currentSettings = null;
let currentServerMeta = null;
let currentWishlist = [];
let activeYtmTabId = null;
let latestNowPlayingState = null;
let latestManualResult = null;
let uiLang = i18n.resolveLang("auto");

function t(key, vars) {
  return i18n.t(uiLang, key, vars);
}

function sendMessage(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      const err = chrome.runtime.lastError;
      if (err) {
        reject(new Error(err.message));
        return;
      }
      resolve(resp);
    });
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSec(sec) {
  if (!sec || !Number.isFinite(sec)) return "";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatStars(ratingStars) {
  if (!ratingStars || !Number.isFinite(ratingStars) || ratingStars <= 0) return "";
  const full = Math.floor(ratingStars);
  const half = ratingStars - full >= 0.5 ? "½" : "";
  return `${"★".repeat(full)}${half}`;
}

function showNotice(el, type, text) {
  el.className = `inline-notice ${type}`;
  el.textContent = text;
  el.classList.remove("hidden");
}

function applyStaticI18n() {
  document.documentElement.lang = uiLang === "zh" ? "zh-CN" : "en";

  $$("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });

  $$("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (key) el.setAttribute("placeholder", t(key));
  });

  const langBtn = $("#btn-lang-toggle");
  if (langBtn) {
    langBtn.textContent = t("langToggleBtn");
    langBtn.title = t("langToggleTitle");
  }

  const tokenInput = $("#cfg-token");
  const toggleBtn = $("#btn-toggle-token");
  if (tokenInput && toggleBtn) {
    toggleBtn.textContent = tokenInput.type === "password" ? t("btnShow") : t("btnHide");
  }

  updateConnPill();
  renderLibrariesCheckboxes(currentServerMeta?.musicLibraries || [], currentSettings?.selectedSections || []);
  renderWishlist();

  if (latestNowPlayingState) {
    renderCheckResultCard($("#now-playing-box"), latestNowPlayingState, { showRecheck: true });
  }
  if (latestManualResult && !$("#manual-result-box").classList.contains("hidden")) {
    renderCheckResultCard($("#manual-result-box"), latestManualResult, { showRecheck: false });
  }
}

function switchTab(tabName) {
  $$(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  $$(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });
}

function updateConnPill() {
  const pill = $("#conn-pill");
  if (!pill) return;
  if (!currentSettings?.token) {
    pill.dataset.state = "warn";
    pill.textContent = t("connNoToken");
    return;
  }
  if (currentServerMeta?.friendlyName) {
    pill.dataset.state = "ok";
    const netLabel = currentServerMeta.isFallback ? t("netWan") : t("netLan");
    pill.textContent = `${currentServerMeta.friendlyName} · ${netLabel}`;
    return;
  }
  pill.dataset.state = "idle";
  pill.textContent = t("connConfigured");
}

function renderMatchCards(matches) {
  if (!matches?.length) return "";
  return `
    <div class="match-list">
      ${matches
        .slice(0, 4)
        .map((m) => {
          const artist =
            m.originalTitle && m.originalTitle !== m.artist
              ? `${m.originalTitle} (${m.artist})`
              : m.artist || t("popUnknownArtist");
          const sub = [artist, m.album, m.year, formatSec(m.durationSec)].filter(Boolean).join(" · ");
          return `
            <div class="match-item">
              <div class="match-item-head">
                <div class="match-item-title">${escapeHtml(m.title)}</div>
                <span class="tag ok">${m.matchScore}%</span>
              </div>
              <div class="match-item-sub">${escapeHtml(sub)}</div>
              <div class="tag-row">
                ${m.ratingStars ? `<span class="tag stars">${escapeHtml(formatStars(m.ratingStars))} ${escapeHtml(String(m.ratingStars))}</span>` : ""}
                ${m.library ? `<span class="tag lib">${escapeHtml(m.library)}</span>` : ""}
                ${m.displayAudio ? `<span class="tag audio">${escapeHtml(m.displayAudio)}</span>` : ""}
              </div>
              ${m.filePath ? `<div class="match-path" title="${escapeHtml(m.filePath)}">${escapeHtml(m.filePath)}</div>` : ""}
              ${
                m.plexUrl
                  ? `<div style="margin-top:6px;text-align:right;"><a class="link-btn" href="${escapeHtml(m.plexUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t("popOpenInPlex"))}</a></div>`
                  : ""
              }
            </div>`;
        })
        .join("")}
    </div>`;
}

function renderCheckResultCard(container, result, { showRecheck = false } = {}) {
  if (!result) {
    container.innerHTML = `<div class="muted-center">${escapeHtml(t("ytmWaitingPlay"))}</div>`;
    return;
  }

  const labelMap = {
    found: t("chipFound"),
    possible: t("chipPossible"),
    missing: t("chipMissing"),
    unconfigured: t("chipUnconfigured"),
    error: t("chipError"),
  };

  const status = result.status || "missing";
  const songTitle = result.parsed?.rawTitle || result.parsed?.cleanedTitle || "—";
  const songSub = [result.parsed?.artist, result.parsed?.album, formatSec(result.parsed?.durationSec)]
    .filter(Boolean)
    .join(" · ");

  const inWish = Boolean(result.inWishlist);

  let detailHtml = "";
  if (status === "unconfigured") {
    detailHtml = `<div class="muted-small" style="margin-top:8px;">${escapeHtml(t("needConfigHint"))}</div>`;
  } else if (status === "error") {
    detailHtml = `<div class="muted-small" style="margin-top:8px;color:#fecaca;">${escapeHtml(result.message || t("popErrorFallback"))}</div>`;
  } else if (status === "found" || status === "possible") {
    detailHtml = renderMatchCards(result.matches);
  } else {
    detailHtml = `<div class="muted-small" style="margin-top:8px;">${escapeHtml(t("notFoundInLib"))}</div>`;
  }

  container.innerHTML = `
    <div class="status-banner">
      <span class="status-chip ${escapeHtml(status)}">${escapeHtml(labelMap[status] || status)}</span>
      ${showRecheck ? `<button type="button" class="btn small" data-action="recheck">${escapeHtml(t("btnRecheck"))}</button>` : ""}
    </div>
    <div class="now-song-title">${escapeHtml(songTitle)}</div>
    <div class="now-song-sub">${escapeHtml(songSub || "—")}</div>
    ${detailHtml}
    ${
      status !== "unconfigured"
        ? `<div class="card-footer">
            <button type="button" class="btn small ${inWish ? "" : status === "missing" ? "primary" : ""}" data-action="toggle-wish">
              ${escapeHtml(inWish ? t("btnInWish") : t("btnAddWish"))}
            </button>
            ${
              status === "error"
                ? `<button type="button" class="btn small" data-action="go-settings">${escapeHtml(t("btnGoSettings"))}</button>`
                : `<span class="muted-small">${escapeHtml(result.fromCache ? t("fromCache") : t("liveSearch"))}</span>`
            }
          </div>`
        : `<div class="card-footer">
            <button type="button" class="btn small primary" data-action="go-settings">${escapeHtml(t("btnConfigNow"))}</button>
          </div>`
    }
  `;

  container.querySelector('[data-action="go-settings"]')?.addEventListener("click", () => {
    switchTab("settings");
  });

  container.querySelector('[data-action="recheck"]')?.addEventListener("click", async () => {
    if (!result.parsed?.rawTitle) return;
    container.innerHTML = `<div class="muted-center">${escapeHtml(t("recheckingPlex"))}</div>`;
    const resp = await sendMessage({
      type: "CHECK_TRACK",
      tabId: activeYtmTabId,
      forceRefresh: true,
      track: {
        title: result.parsed.rawTitle,
        artist: result.parsed.rawArtist || result.parsed.artist,
        album: result.parsed.album,
        durationSec: result.parsed.durationSec,
      },
    });
    if (resp?.ok) {
      if (showRecheck) latestNowPlayingState = resp.result;
      renderCheckResultCard(container, resp.result, { showRecheck });
    }
  });

  container.querySelector('[data-action="toggle-wish"]')?.addEventListener("click", async () => {
    if (result.inWishlist && result.wishlistId) {
      const resp = await sendMessage({ type: "REMOVE_WISHLIST", id: result.wishlistId });
      if (resp?.ok) {
        currentWishlist = resp.wishlist;
        renderWishlist();
        const updated = { ...result, inWishlist: false };
        if (showRecheck) latestNowPlayingState = updated;
        else latestManualResult = updated;
        renderCheckResultCard(container, updated, { showRecheck });
      }
    } else {
      const resp = await sendMessage({
        type: "ADD_WISHLIST",
        track: {
          title: result.parsed?.cleanedTitle || result.parsed?.rawTitle || "",
          artist: result.parsed?.artist || "",
          album: result.parsed?.album || "",
          durationSec: result.parsed?.durationSec || null,
        },
      });
      if (resp?.ok) {
        currentWishlist = resp.wishlist;
        renderWishlist();
        const updated = { ...result, inWishlist: true, wishlistId: resp.wishlist?.[0]?.id || result.wishlistId };
        if (showRecheck) latestNowPlayingState = updated;
        else latestManualResult = updated;
        renderCheckResultCard(container, updated, { showRecheck });
      }
    }
  });
}

async function loadNowPlaying() {
  const box = $("#now-playing-box");
  try {
    const resp = await sendMessage({ type: "GET_ACTIVE_YTM_STATE" });
    if (!resp?.ok) {
      box.innerHTML = `<div class="muted-center">${escapeHtml(t("errReadFailed"))}${escapeHtml(resp?.error || "")}</div>`;
      return;
    }
    if (!resp.hasYtmTab) {
      latestNowPlayingState = null;
      box.innerHTML = `
        <div class="muted-center">
          ${escapeHtml(t("noYtmTab"))}
          <div style="margin-top:10px;">
            <a class="link-btn" href="https://music.youtube.com" target="_blank" rel="noopener noreferrer">${escapeHtml(t("openYtm"))}</a>
          </div>
        </div>`;
      return;
    }
    activeYtmTabId = resp.tabId;
    if (!resp.state) {
      latestNowPlayingState = null;
      box.innerHTML = `<div class="muted-center">${escapeHtml(t("ytmWaitingPlay"))}</div>`;
      return;
    }
    latestNowPlayingState = resp.state;
    renderCheckResultCard(box, resp.state, { showRecheck: true });
  } catch (err) {
    box.innerHTML = `<div class="muted-center">${escapeHtml(t("errReadException"))}${escapeHtml(err.message)}</div>`;
  }
}

function renderLibrariesCheckboxes(libraries, selectedSections) {
  const box = $("#libraries-list");
  if (!box) return;
  if (!libraries?.length) {
    box.innerHTML = `<div class="muted-small">${escapeHtml(t("libsEmpty"))}</div>`;
    return;
  }
  const selectedSet = new Set((selectedSections || []).map(String));
  box.innerHTML = libraries
    .map(
      (lib) => `
      <label class="lib-option checkbox-row">
        <span style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" name="plex-lib" value="${escapeHtml(lib.sectionKey)}" ${
        selectedSet.has(String(lib.sectionKey)) ? "checked" : ""
      } />
          <span>${escapeHtml(lib.title)}</span>
        </span>
        <span class="muted-small">#${escapeHtml(lib.sectionKey)}</span>
      </label>`
    )
    .join("");
}

function getSelectedLibraryIds() {
  return $$('input[name="plex-lib"]:checked').map((el) => el.value);
}

async function loadSettings() {
  const resp = await sendMessage({ type: "GET_SETTINGS" });
  if (!resp?.ok) return;
  currentSettings = resp.settings;
  currentServerMeta = resp.serverMeta;
  uiLang = i18n.resolveLang(currentSettings.language);

  $("#cfg-language").value = currentSettings.language || "auto";
  $("#cfg-primary-url").value = currentSettings.primaryUrl || "";
  $("#cfg-fallback-url").value = currentSettings.fallbackUrl || "";
  $("#cfg-token").value = currentSettings.token || "";
  $("#cfg-show-overlay").checked = currentSettings.showOverlay !== false;
  $("#cfg-show-list-badges").checked = currentSettings.showListBadges !== false;

  applyStaticI18n();

  if (!currentSettings.token && location.hash !== "#now") {
    switchTab("settings");
  }
}

function renderWishlist() {
  $("#wishlist-count").textContent = String(currentWishlist.length);
  const listEl = $("#wishlist-list");
  if (!listEl) return;
  if (!currentWishlist.length) {
    listEl.innerHTML = `
      <div class="card muted-center">
        ${escapeHtml(t("wishEmptyTitle"))}<br/>
        <span class="muted-small">${escapeHtml(t("wishEmptyHint"))}</span>
      </div>`;
    return;
  }

  listEl.innerHTML = currentWishlist
    .map((item) => {
      const sub = [item.artist, item.album, formatSec(item.durationSec)].filter(Boolean).join(" · ");
      const statusBadge =
        item._recheckStatus === "found"
          ? `<span class="tag ok">${escapeHtml(t("rowFound"))}</span>`
          : item._recheckStatus === "possible"
          ? `<span class="tag lib">${escapeHtml(t("rowPossible"))}</span>`
          : "";
      return `
        <div class="wish-row" data-id="${escapeHtml(item.id)}">
          <div class="wish-info">
            <div class="wish-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)} ${statusBadge}</div>
            <div class="wish-sub" title="${escapeHtml(sub)}">${escapeHtml(sub || t("popUnknownArtist"))}</div>
          </div>
          <div class="wish-actions">
            <button type="button" class="btn small danger" data-remove="${escapeHtml(item.id)}">${escapeHtml(t("btnDelete"))}</button>
          </div>
        </div>`;
    })
    .join("");

  listEl.querySelectorAll("[data-remove]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-remove");
      const resp = await sendMessage({ type: "REMOVE_WISHLIST", id });
      if (resp?.ok) {
        currentWishlist = resp.wishlist;
        renderWishlist();
      }
    });
  });
}

async function loadWishlist() {
  const resp = await sendMessage({ type: "GET_WISHLIST" });
  if (resp?.ok) {
    currentWishlist = resp.wishlist || [];
    renderWishlist();
  }
}

async function setLanguageQuick(newLangPref) {
  uiLang = i18n.resolveLang(newLangPref);
  $("#cfg-language").value = newLangPref;
  applyStaticI18n();
  if (!latestNowPlayingState) {
    loadNowPlaying();
  }
  const resp = await sendMessage({
    type: "SAVE_SETTINGS",
    settings: { language: newLangPref },
  });
  if (resp?.ok) {
    currentSettings = resp.settings;
  }
}

// Event Listeners
$$(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    switchTab(btn.dataset.tab);
  });
});

$("#btn-lang-toggle").addEventListener("click", () => {
  const next = uiLang === "zh" ? "en" : "zh";
  setLanguageQuick(next);
});

$("#cfg-language").addEventListener("change", (e) => {
  setLanguageQuick(e.target.value);
});

$("#btn-toggle-token").addEventListener("click", () => {
  const input = $("#cfg-token");
  const isPwd = input.type === "password";
  input.type = isPwd ? "text" : "password";
  $("#btn-toggle-token").textContent = isPwd ? t("btnHide") : t("btnShow");
});

$("#btn-test-conn").addEventListener("click", async () => {
  const statusEl = $("#settings-status");
  const btn = $("#btn-test-conn");
  const draft = {
    primaryUrl: $("#cfg-primary-url").value.trim(),
    fallbackUrl: $("#cfg-fallback-url").value.trim(),
    token: $("#cfg-token").value.trim(),
  };

  if (!draft.token || (!draft.primaryUrl && !draft.fallbackUrl)) {
    showNotice(statusEl, "warn", t("msgFillServerAndToken"));
    return;
  }

  btn.disabled = true;
  btn.textContent = t("btnTesting");
  showNotice(statusEl, "warn", t("msgTesting"));

  try {
    const resp = await sendMessage({ type: "TEST_CONNECTION", settings: draft });
    if (!resp?.ok) {
      showNotice(statusEl, "error", resp?.error || t("msgConnFail"));
    } else {
      currentServerMeta = resp.serverMeta;
      const libCount = currentServerMeta.musicLibraries?.length || 0;
      const net = currentServerMeta.isFallback ? t("msgNetFallback") : t("msgNetPrimary");
      showNotice(
        statusEl,
        "ok",
        t("msgConnSuccess", {
          name: currentServerMeta.friendlyName,
          net,
          count: libCount,
        })
      );
      renderLibrariesCheckboxes(currentServerMeta.musicLibraries || [], getSelectedLibraryIds());
      updateConnPill();
    }
  } catch (err) {
    showNotice(statusEl, "error", err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = t("btnTestConn");
  }
});

$("#settings-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = $("#settings-status");
  const langPref = $("#cfg-language").value || "auto";
  const payload = {
    language: langPref,
    primaryUrl: $("#cfg-primary-url").value.trim(),
    fallbackUrl: $("#cfg-fallback-url").value.trim(),
    token: $("#cfg-token").value.trim(),
    showOverlay: $("#cfg-show-overlay").checked,
    showListBadges: $("#cfg-show-list-badges").checked,
    selectedSections: getSelectedLibraryIds(),
  };

  try {
    const resp = await sendMessage({ type: "SAVE_SETTINGS", settings: payload });
    if (resp?.ok) {
      currentSettings = resp.settings;
      uiLang = i18n.resolveLang(currentSettings.language);
      applyStaticI18n();
      showNotice(statusEl, "ok", t("msgSaved"));
      loadNowPlaying();
    } else {
      showNotice(statusEl, "error", resp?.error || t("msgSaveFail"));
    }
  } catch (err) {
    showNotice(statusEl, "error", err.message);
  }
});

$("#manual-search-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("#manual-title").value.trim();
  const artist = $("#manual-artist").value.trim();
  if (!title) return;

  const box = $("#manual-result-box");
  box.classList.remove("hidden");
  box.className = "card manual-result";
  box.innerHTML = `<div class="muted-center">${escapeHtml(t("searchingPlex"))}</div>`;

  try {
    const resp = await sendMessage({
      type: "CHECK_TRACK",
      forceRefresh: true,
      track: { title, artist },
    });
    if (resp?.ok) {
      latestManualResult = resp.result;
      renderCheckResultCard(box, resp.result, { showRecheck: false });
    } else {
      box.innerHTML = `<div class="muted-center">${escapeHtml(t("errSearchFailed"))}${escapeHtml(resp?.error || "")}</div>`;
    }
  } catch (err) {
    box.innerHTML = `<div class="muted-center">${escapeHtml(t("errSearchException"))}${escapeHtml(err.message)}</div>`;
  }
});

$("#btn-copy-wishlist").addEventListener("click", async () => {
  const toast = $("#wishlist-toast");
  if (!currentWishlist.length) return;
  const text = currentWishlist
    .map((item) => (item.artist ? `${item.artist} - ${item.title}` : item.title))
    .join("\n");
  await navigator.clipboard.writeText(text);
  showNotice(toast, "ok", t("wishCopied", { count: currentWishlist.length }));
});

$("#btn-export-csv").addEventListener("click", () => {
  if (!currentWishlist.length) return;
  const csvEsc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["Title", "Artist", "Album", "Duration", "AddedAt", "YTM_URL"],
    ...currentWishlist.map((item) => [
      item.title,
      item.artist,
      item.album,
      formatSec(item.durationSec),
      new Date(item.addedAt || Date.now()).toISOString(),
      item.ytmUrl || "",
    ]),
  ];
  const csv = "\uFEFF" + rows.map((r) => r.map(csvEsc).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ytm-plex-wishlist-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

$("#btn-recheck-wishlist").addEventListener("click", async () => {
  const toast = $("#wishlist-toast");
  const btn = $("#btn-recheck-wishlist");
  if (!currentWishlist.length) return;

  btn.disabled = true;
  btn.textContent = t("btnBatchRechecking");
  let foundCount = 0;

  try {
    for (const item of currentWishlist) {
      const resp = await sendMessage({
        type: "CHECK_TRACK",
        forceRefresh: true,
        track: {
          title: item.title,
          artist: item.artist,
          album: item.album,
          durationSec: item.durationSec,
        },
      });
      if (resp?.ok && resp.result) {
        item._recheckStatus = resp.result.status;
        if (resp.result.status === "found") foundCount += 1;
      }
    }
    renderWishlist();
    showNotice(
      toast,
      foundCount > 0 ? "ok" : "warn",
      foundCount > 0
        ? t("wishRecheckFound", { count: foundCount })
        : t("wishRecheckNone")
    );
  } finally {
    btn.disabled = false;
    btn.textContent = t("btnBatchRecheck");
  }
});

$("#btn-clear-wishlist").addEventListener("click", async () => {
  if (!currentWishlist.length) return;
  if (!confirm(t("wishConfirmClear", { count: currentWishlist.length }))) return;
  const resp = await sendMessage({ type: "CLEAR_WISHLIST" });
  if (resp?.ok) {
    currentWishlist = [];
    renderWishlist();
  }
});

// Init
(async function init() {
  if (location.hash === "#settings") {
    switchTab("settings");
  }
  await Promise.all([loadSettings(), loadWishlist()]);
  await loadNowPlaying();
})();
