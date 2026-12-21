# YTM × Plex Checker

> Know instantly whether songs on **YouTube Music** are already in your **Plex** music library — both while playing and while browsing charts, playlists, albums, or search results.

**Language / 语言:** [English](#english) · [简体中文](#简体中文)

![YTM × Plex Checker — Inline Plex Badges & Star Ratings on YouTube Music](./docs/screenshot-chart.png)

<details open>
<summary><strong>More Screenshots / 更多预览图 (Bilingual Popup &amp; Up Next Queue)</strong></summary>

<br/>

![YTM × Plex Checker — Bilingual EN/ZH Extension Popup](./docs/screenshot-popup.png)

![YTM × Plex Checker — Up Next Queue Badges](./docs/screenshot-queue.png)

</details>

---

<a id="english"></a>

## English

### Features
- **Inline List Badges + Plex Star Ratings (No Playback Required)**: Browse any chart, playlist, album, artist page, search result, or the "Up Next" queue on YouTube Music — every visible song row automatically shows **`In Plex`** (with codec like `Plex · FLAC` and your Plex star rating like `★★★★★`), **`Maybe`**, or **`Missing`**.
- **Player Bar Live Badge**: Displays the Plex status right inside YouTube Music's player bar using `navigator.mediaSession.metadata` + `<video>` duration, resilient to YouTube Music UI updates.
- **Rich Match Popover**: Click any badge (without starting playback) to inspect matched Plex tracks, library name, audio quality (`FLAC 24bit/96kHz`, `MP3 320 kbps`, etc.), file path, and a 1-click **Open in Plex ↗** link.
- **Smart Matching Engine**:
  - Automatically strips `(Official Music Video)`, `(Audio)`, `(Remastered)`, `feat.`, and Chinese `(合作音乐人：...)` noise tags.
  - Built-in Traditional ↔ Simplified Chinese conversion (`周杰倫` ↔ `周杰伦`) and cross-script artist verification via track duration (`Jay Chou` ↔ `周杰伦`).
  - Supports compilation albums (`Various Artists`) via Plex `originalTitle`.
- **LAN → WAN Automatic Fallback**: Probes your local LAN Plex address first with a fast timeout (2.2s) and automatically falls back to your remote WAN address when away from home.
- **NAS-Friendly Performance**: Uses `IntersectionObserver` to check only visible rows, capped at 4 concurrent requests with request deduplication and a 2,000-track local cache.
- **Missing Tracks Wishlist**: Save missing songs with one click, copy as plain text, export to CSV, or batch-recheck after adding new files to Plex.
- **Bilingual UI (English / 中文)**: Instant 1-click language switcher (`EN` / `中文`) in the popup top bar and Settings, synced live across all open YouTube Music tabs.
- **100% Local & Private**: Zero third-party servers, zero analytics. Your Plex URL and `X-Plex-Token` stay strictly inside `chrome.storage.local` in your browser.

---

### Installation Guide (Chrome / Edge / Brave / Arc)

#### Option A: Download Ready-to-Use ZIP (Recommended)
1. Go to the [**Releases**](https://github.com/guihu5277/ytm-plex-checker/releases) page and download the latest `ytm-plex-checker-v*.zip`.
2. Unzip it to a permanent folder on your computer (do not delete this folder after loading).
3. Open your browser's Extensions page:
   - Chrome: `chrome://extensions/`
   - Edge: `edge://extensions/`
   - Brave: `brave://extensions/`
4. Turn on **Developer mode** (top-right in Chrome, left sidebar in Edge).
5. Click **Load unpacked** and select the unzipped folder (the folder containing `manifest.json`).

#### Option B: Clone with Git
```bash
git clone https://github.com/guihu5277/ytm-plex-checker.git
```
Then open `chrome://extensions/` (or `edge://extensions/`), enable **Developer mode**, click **Load unpacked**, and select the cloned `ytm-plex-checker` folder.

---

### How to Get Your `X-Plex-Token`
1. Open your **Plex Web App** in the browser and sign in.
2. Open any song, album, or movie.
3. Click the **More (`...`)** menu → **Get Info** → **View XML**.
4. Look at the end of the browser URL bar and copy the string after `X-Plex-Token=`.

*(Official Plex guide: [Finding an authentication token / X-Plex-Token](https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/))*

---

### Setup & Usage
1. Click the **YTM × Plex Checker** icon in your browser toolbar (pin it for quick access).
2. Click the top-right **`EN` / `中文`** button anytime to switch the UI language.
3. Go to the **Settings** tab:
   - **Primary Plex URL**: e.g. `http://192.168.1.100:32400`
   - **Fallback Plex URL** *(optional)*: e.g. `https://plex.yourdomain.com:32400`
   - **Plex Token**: paste your `X-Plex-Token`
   - Click **Test Connection & Load Libraries**, optionally select specific music libraries (leave all unchecked to search every music library), then click **Save Settings**.
4. Open or refresh [**music.youtube.com**](https://music.youtube.com):
   - **While browsing**: Playlists, charts, albums, and search results show inline Plex status badges next to each track's duration.
   - **While playing**: The bottom player bar displays a live Plex status pill next to the track info.
   - **Inspect & Collect**: Click any badge to see Plex track details, open directly in Plex Web, or click **+ Add to Wishlist**.
   - **Wishlist & Quick Search**: Click the toolbar icon to manually look up any song, or export your Wishlist as plain text / CSV and run **Recheck All**.

---

<a id="简体中文"></a>

## 简体中文

### 功能特点
- **列表直接标注 + Plex 星级（无需播放）**：浏览 YouTube Music 的排行榜、歌单、专辑、歌手热门歌曲、搜索结果或右侧「接下来播放」时，每首可见歌曲右侧自动显示 **`Plex 已有`**（含音质如 `Plex · FLAC` 与你在 Plex 里的星级评分如 `★★★★★`）、**`可能已有`** 或 **`未收录`**。
- **底部播放栏实时徽章**：通过原生 `navigator.mediaSession.metadata` 与 `<video>` 时长实时读取当前播放歌曲，不受 YouTube Music 页面改版影响。
- **详情悬浮卡片**：点击任意徽章（不会触发播放）即可查看匹配到的 Plex 曲目、所属音乐库、音质规格（如 `FLAC · 24bit/96kHz`、`MP3 · 320 kbps`）、文件路径，并支持一键 **在 Plex 中打开 ↗**。
- **智能匹配引擎**：
  - 自动清理 `(Official Music Video)`、`(Audio)`、`(Remastered)`、`feat.` 以及中文 `(合作音乐人：...)` 等后缀，自动拆分 `A、B和C` 拼接歌手名。
  - 内置 1,200+ 常用繁简中文转换（如 `周杰倫 - 髮如雪` 自动匹配 `周杰伦 - 发如雪`），支持跨语言歌手名结合曲长验证（如 `Jay Chou` 匹配 `周杰伦`）。
  - 兼容合辑（`Various Artists`）的 `originalTitle` 歌手信息。
- **内网优先 + 外网自动回退**：优先探测局域网 Plex 地址（2.2 秒快速超时），出门在外自动切换到外网备用地址。
- **对 NAS 友好**：使用 `IntersectionObserver` 只检测当前屏幕可见歌曲，后台限制 4 路并发 + 请求去重 + 2,000 首本地缓存，逛百佳榜单也不会卡顿或拉高 NAS 负载。
- **待下载清单**：遇到未收录歌曲可一键加入待下载清单，在弹窗中支持**复制纯文本**、**导出 CSV** 以及**批量重查**。
- **中英文一键切换**：扩展弹窗右上角支持一键切换 **`中文` / `EN`**（设置中也可选择跟随浏览器自动检测），所有已打开的 YouTube Music 页面实时同步生效。
- **纯本地运行**：无任何第三方服务器、无统计追踪，你的 Plex 地址和 `X-Plex-Token` 仅保存在本地浏览器的 `chrome.storage.local` 中。

---

### 安装攻略（Chrome / Edge / Brave / Arc）

#### 方式一：直接下载压缩包（推荐，无需 Git）
1. 打开本项目的 [**Releases 发布页**](https://github.com/guihu5277/ytm-plex-checker/releases)，下载最新版的 `ytm-plex-checker-v*.zip`。
2. 解压到本地一个固定文件夹（安装后请勿删除该文件夹）。
3. 在浏览器地址栏打开扩展管理页：
   - Chrome：`chrome://extensions/`
   - Edge：`edge://extensions/`
   - Brave：`brave://extensions/`
4. 打开 **「开发者模式」**（Chrome 在右上角，Edge 在左侧栏）。
5. 点击 **「加载已解压的扩展程序」**，选择刚刚解压出来的文件夹（包含 `manifest.json` 的目录）。

#### 方式二：使用 Git 克隆
```bash
git clone https://github.com/guihu5277/ytm-plex-checker.git
```
然后在扩展管理页开启 **开发者模式** → **加载已解压的扩展程序** → 选择克隆下来的 `ytm-plex-checker` 文件夹即可。

---

### 如何获取 `X-Plex-Token`
1. 在浏览器打开你的 **Plex Web** 并登录。
2. 随便打开一首歌或一部电影的详情页。
3. 点击 **更多（`...`）→ 获取信息 → 查看 XML**。
4. 在新打开的页面地址栏末尾，复制 `X-Plex-Token=` 后面的那串字符即可。

---

### 配置与使用方法
1. 点击浏览器右上角工具栏中的 **YTM × Plex Checker** 图标（建议点击图钉固定到工具栏）。
2. 弹窗右上角可随时点击 **`EN` / `中文`** 切换界面语言。
3. 切换到 **「设置」** 标签：
   - **Plex 主地址（内网优先）**：例如 `http://192.168.1.100:32400`
   - **Plex 备用地址（外网回退，可选）**：例如 `https://plex.yourdomain.com:32400`
   - **Plex Token**：粘贴上面复制的 `X-Plex-Token`
   - 点击 **「测试连接并加载音乐库」**，可按需勾选要检索的音乐库（全部不勾选则默认检索全部音乐库），最后点击 **「保存设置」**。
4. 打开或刷新 [**music.youtube.com**](https://music.youtube.com)：
   - **不播放直接看**：打开任意排行榜、歌单、专辑或搜索结果，歌曲右侧自动显示 Plex 收录状态。
   - **播放时实时看**：底部播放栏歌名旁会显示当前曲目的 Plex 状态与音质。
   - **点击查看详情与收藏**：点击任意徽章可查看 Plex 中的匹配曲目、音质、文件路径，一键跳转 Plex 播放，或加入 **「待下载清单」**。
   - **待下载管理 & 手动搜歌**：点开浏览器右上角扩展图标，可随时手动搜索某首歌，或在「待下载」标签一键复制歌单、导出 CSV、批量重查是否已入库。

---

## License

[MIT License](./LICENSE)
