// Shared bilingual dictionary (Chinese / English) for popup & YouTube Music content script.
// Exposed on globalThis.YtmPlexI18n so both classic content scripts and module popups share one source.
(() => {
  const MESSAGES = {
    zh: {
      appTitle: "YTM × Plex",
      appSubtitle: "实时音乐库查重助手",
      langToggleBtn: "EN",
      langToggleTitle: "Switch to English",

      // Connection pill
      connIdle: "未检测",
      connConfigured: "已配置",
      connNoToken: "未填 Token",
      netLan: "内网",
      netWan: "外网",

      // Tabs
      tabNow: "当前 & 查询",
      tabWishlist: "待下载",
      tabSettings: "设置",

      // Now playing & manual search
      secNowPlaying: "YouTube Music 当前播放",
      loadingYtm: "正在读取 YouTube Music 状态…",
      noYtmTab: "当前未打开 YouTube Music 标签页",
      openYtm: "打开 YouTube Music ↗",
      ytmWaitingPlay: "已找到 YouTube Music 标签页，开始播放任意歌曲后会自动检测。",
      secManualSearch: "手动查一首歌",
      phManualTitle: "歌名（必填，如：晴天）",
      phManualArtist: "歌手（可选，如：周杰伦）",
      btnSearchPlex: "查询 Plex",
      searchingPlex: "正在检索 Plex…",
      recheckingPlex: "正在重新检测 Plex…",

      // Status chips & labels
      chipFound: "✓ Plex 已有",
      chipPossible: "？ Plex 可能已有",
      chipMissing: "✕ Plex 未收录",
      chipUnconfigured: "尚未配置连接",
      chipError: "连接失败",

      // Player bar pill
      pillChecking: "Plex 检测中",
      pillFound: "Plex 已有",
      pillPossible: "Plex 可能已有",
      pillMissing: "Plex 未收录",
      pillUnconfigured: "配置 Plex",
      pillError: "Plex 连接失败",
      pillTooltip: "点击查看 Plex 匹配详情",

      // Row badges
      rowFound: "Plex 已有",
      rowPossible: "可能已有",
      rowMissing: "未收录",
      rowUnconfigured: "配置 Plex",
      rowError: "连接失败",
      rowTooltipFound: "Plex 已收录（{lib}），点击查看详情",
      rowTooltipPossible: "Plex 发现疑似匹配曲目，点击确认",
      rowTooltipMissing: "Plex 暂未收录，点击可加入待下载清单",
      rowTooltipUnconfigured: "点击配置 Plex 服务器与 Token",
      rowTooltipChecking: "正在查询 Plex…",

      // Popover & cards
      popChecking: "正在查询 Plex 音乐库…",
      popFound: "Plex 音乐库已收录",
      popPossible: "发现疑似匹配曲目",
      popMissing: "Plex 音乐库暂未收录",
      popUnconfigured: "尚未配置 Plex 连接",
      popError: "连接 Plex 服务器失败",
      popIdle: "等待歌曲",
      popUnknownSong: "未检测到曲目",
      popUnknownArtist: "未知歌手",
      popCheckingBody: "正在检索你的 Plex 音乐库…",
      popNeedConfigTitle: "需要配置 Plex 连接",
      popNeedConfigDesc: "点击下方「设置」填写你的 Plex 服务器地址和 X-Plex-Token，测试通过后即可自动查重。",
      popErrorTitle: "无法连接 Plex",
      popErrorFallback: "请检查网络或 Plex 服务器配置",
      popMissingTitle: "暂未在 Plex 中找到这首歌",
      popMissingDesc: "可以点击左下角加入「待下载清单」，之后在扩展弹窗中统一复制或导出。",
      popQueriesUsed: "已检索关键词：{queries}",
      popOpenInPlex: "在 Plex 中打开 ↗",
      popClose: "关闭",

      // Match reasons
      reasonHigh: "高度匹配",
      reasonCrossScript: "歌名与时长一致",
      reasonVariant: "版本差异",
      reasonScore: "匹配度 {score}%",

      // Actions
      btnAddWish: "+ 加入待下载清单",
      btnInWish: "✓ 已在待下载清单",
      btnRecheck: "重新检测",
      btnSettings: "设置",
      btnGoSettings: "去设置",
      btnConfigNow: "立即配置 Plex",
      fromCache: "来自缓存",
      liveSearch: "实时检索",
      notFoundInLib: "未在 Plex 音乐库中匹配到该歌曲。",
      needConfigHint: "请切到「设置」标签填写 Plex 地址与 Token 并保存。",

      // Wishlist
      btnCopyText: "复制文本",
      btnExportCsv: "导出 CSV",
      btnBatchRecheck: "批量重查",
      btnBatchRechecking: "重查中…",
      btnClear: "清空",
      btnDelete: "删除",
      wishEmptyTitle: "待下载清单为空",
      wishEmptyHint: "在 YouTube Music 遇到 Plex 未收录的歌曲时，点击「加入待下载清单」即可收藏到这里。",
      wishCopied: "已复制 {count} 首歌曲到剪贴板",
      wishRecheckFound: "重查完成：其中 {count} 首已在 Plex 中找到（已标绿）",
      wishRecheckNone: "重查完成：清单里的歌曲暂未在 Plex 找到",
      wishConfirmClear: "确定要清空全部 {count} 首待下载歌曲吗？",

      // Settings
      lblLanguage: "界面语言 / Language",
      langOptAuto: "跟随浏览器自动检测 (Auto)",
      langOptZh: "简体中文",
      langOptEn: "English",
      lblPrimaryUrl: "Plex 主地址（内网优先）",
      lblFallbackUrl: "Plex 备用地址（外网自动回退，可选）",
      lblToken: "Plex Token (X-Plex-Token)",
      phToken: "粘贴你的 X-Plex-Token",
      btnShow: "显示",
      btnHide: "隐藏",
      tokenHint: "在 Plex Web 中打开任意歌曲或影片，点击「更多 (…) → 获取信息 → 查看 XML」，从浏览器地址栏末尾复制 X-Plex-Token= 后面的值。",
      lblShowOverlay: "在 YouTube Music 底部播放栏显示 Plex 状态徽章",
      lblShowListBadges: "在歌单 / 排行榜 / 专辑 / 搜索列表中直接标注收录状态（无需播放）",
      lblLibraries: "检索的 Plex 音乐库",
      lblLibrariesSub: "不勾选则默认检索全部音乐库",
      libsEmpty: "点击「测试连接并加载音乐库」自动获取",
      btnTestConn: "测试连接并加载音乐库",
      btnTesting: "连接中…",
      btnSave: "保存设置",
      msgFillServerAndToken: "请先填写 Plex 服务器地址和 Token 再测试连接。",
      msgTesting: "正在测试内网/外网连接…",
      msgConnSuccess: "连接成功！服务器：{name}（{net}），发现 {count} 个音乐库。请别忘了点击「保存设置」。",
      msgNetPrimary: "内网主地址",
      msgNetFallback: "外网备用地址",
      msgSaved: "设置已保存，YouTube Music 页面会自动刷新检测。",
      msgSaveFail: "保存失败",
      msgConnFail: "连接失败",
      errReadFailed: "读取状态失败：",
      errReadException: "读取异常：",
      errSearchFailed: "查询失败：",
      errSearchException: "查询异常：",
      errReloadNeeded: "扩展已重载，请刷新当前页面",
      musicLibraryFallback: "音乐库",
    },
    en: {
      appTitle: "YTM × Plex",
      appSubtitle: "Live Plex Library Checker",
      langToggleBtn: "中文",
      langToggleTitle: "切换到简体中文",

      // Connection pill
      connIdle: "Not Checked",
      connConfigured: "Configured",
      connNoToken: "No Token",
      netLan: "LAN",
      netWan: "WAN",

      // Tabs
      tabNow: "Now & Search",
      tabWishlist: "Wishlist",
      tabSettings: "Settings",

      // Now playing & manual search
      secNowPlaying: "YouTube Music Now Playing",
      loadingYtm: "Reading YouTube Music status…",
      noYtmTab: "No open YouTube Music tab found",
      openYtm: "Open YouTube Music ↗",
      ytmWaitingPlay: "YouTube Music tab detected. Play any song to check Plex automatically.",
      secManualSearch: "Quick Manual Lookup",
      phManualTitle: "Track title (required, e.g. Blinding Lights)",
      phManualArtist: "Artist (optional, e.g. The Weeknd)",
      btnSearchPlex: "Search Plex",
      searchingPlex: "Searching Plex…",
      recheckingPlex: "Rechecking Plex…",

      // Status chips & labels
      chipFound: "✓ In Plex",
      chipPossible: "? Possible Match",
      chipMissing: "✕ Not in Plex",
      chipUnconfigured: "Not Configured",
      chipError: "Connection Error",

      // Player bar pill
      pillChecking: "Checking Plex…",
      pillFound: "In Plex",
      pillPossible: "Maybe in Plex",
      pillMissing: "Not in Plex",
      pillUnconfigured: "Setup Plex",
      pillError: "Plex Error",
      pillTooltip: "Click to inspect Plex match details",

      // Row badges
      rowFound: "In Plex",
      rowPossible: "Maybe",
      rowMissing: "Missing",
      rowUnconfigured: "Setup",
      rowError: "Error",
      rowTooltipFound: "In Plex ({lib}) — click for details",
      rowTooltipPossible: "Possible Plex match — click to verify",
      rowTooltipMissing: "Not in Plex — click to add to Wishlist",
      rowTooltipUnconfigured: "Click to configure Plex server & Token",
      rowTooltipChecking: "Checking Plex…",

      // Popover & cards
      popChecking: "Searching your Plex library…",
      popFound: "Found in Plex Library",
      popPossible: "Possible Match Found",
      popMissing: "Not Found in Plex Library",
      popUnconfigured: "Plex Not Configured",
      popError: "Could Not Reach Plex",
      popIdle: "Waiting for Track",
      popUnknownSong: "No track detected",
      popUnknownArtist: "Unknown Artist",
      popCheckingBody: "Searching your Plex music libraries…",
      popNeedConfigTitle: "Plex Setup Required",
      popNeedConfigDesc: "Click Settings below to enter your Plex server URL and X-Plex-Token.",
      popErrorTitle: "Connection Failed",
      popErrorFallback: "Please check your network and Plex server settings.",
      popMissingTitle: "Not found in your Plex library",
      popMissingDesc: "Click Add to Wishlist below to save it for later download or CSV export.",
      popQueriesUsed: "Queries tried: {queries}",
      popOpenInPlex: "Open in Plex ↗",
      popClose: "Close",

      // Match reasons
      reasonHigh: "Exact Match",
      reasonCrossScript: "Title & Duration",
      reasonVariant: "Variant",
      reasonScore: "{score}% Match",

      // Actions
      btnAddWish: "+ Add to Wishlist",
      btnInWish: "✓ In Wishlist",
      btnRecheck: "Recheck",
      btnSettings: "Settings",
      btnGoSettings: "Settings",
      btnConfigNow: "Configure Plex",
      fromCache: "Cached",
      liveSearch: "Live",
      notFoundInLib: "No matching track found in your Plex music libraries.",
      needConfigHint: "Open the Settings tab to enter your Plex URL and Token.",

      // Wishlist
      btnCopyText: "Copy Text",
      btnExportCsv: "Export CSV",
      btnBatchRecheck: "Recheck All",
      btnBatchRechecking: "Checking…",
      btnClear: "Clear",
      btnDelete: "Remove",
      wishEmptyTitle: "Your wishlist is empty",
      wishEmptyHint: "When a song on YouTube Music is missing from Plex, click Add to Wishlist to collect it here.",
      wishCopied: "Copied {count} tracks to clipboard",
      wishRecheckFound: "Done: {count} track(s) are now found in Plex (highlighted in green)",
      wishRecheckNone: "Done: none of the wishlist tracks were found in Plex yet",
      wishConfirmClear: "Clear all {count} tracks from your wishlist?",

      // Settings
      lblLanguage: "Language / 界面语言",
      langOptAuto: "Auto (Follow Browser)",
      langOptZh: "简体中文",
      langOptEn: "English",
      lblPrimaryUrl: "Primary Plex URL (LAN first)",
      lblFallbackUrl: "Fallback Plex URL (Remote/WAN, optional)",
      lblToken: "Plex Token (X-Plex-Token)",
      phToken: "Paste your X-Plex-Token",
      btnShow: "Show",
      btnHide: "Hide",
      tokenHint: "In Plex Web, open any track or movie, click More (…) → Get Info → View XML, then copy the value after X-Plex-Token= in the browser URL.",
      lblShowOverlay: "Show Plex status badge in YouTube Music player bar",
      lblShowListBadges: "Show inline Plex badges on playlists, charts, albums & search (no playback needed)",
      lblLibraries: "Plex Music Libraries to Search",
      lblLibrariesSub: "Leave unchecked to search all music libraries",
      libsEmpty: "Click \"Test Connection & Load Libraries\" first",
      btnTestConn: "Test Connection & Load Libraries",
      btnTesting: "Connecting…",
      btnSave: "Save Settings",
      msgFillServerAndToken: "Please enter both Plex Server URL and Token first.",
      msgTesting: "Testing LAN / WAN connection…",
      msgConnSuccess: "Connected! Server: {name} ({net}), found {count} music libraries. Remember to click Save Settings.",
      msgNetPrimary: "Primary URL",
      msgNetFallback: "Fallback URL",
      msgSaved: "Settings saved. Open YouTube Music tabs will refresh automatically.",
      msgSaveFail: "Failed to save settings",
      msgConnFail: "Connection failed",
      errReadFailed: "Failed to read status: ",
      errReadException: "Error reading status: ",
      errSearchFailed: "Search failed: ",
      errSearchException: "Search error: ",
      errReloadNeeded: "Extension reloaded. Please refresh this page.",
      musicLibraryFallback: "Music",
    },
  };

  function resolveLang(pref) {
    if (pref === "zh" || pref === "en") return pref;
    const navLang = (globalThis.navigator?.language || "en").toLowerCase();
    return navLang.startsWith("zh") ? "zh" : "en";
  }

  function t(lang, key, vars = null) {
    const resolved = resolveLang(lang);
    const dict = MESSAGES[resolved] || MESSAGES.en;
    let text = dict[key] ?? MESSAGES.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll(`{${k}}`, String(v ?? ""));
      }
    }
    return text;
  }

  globalThis.YtmPlexI18n = {
    MESSAGES,
    resolveLang,
    t,
  };
})();
