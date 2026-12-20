// Runs in MAIN world on https://music.youtube.com/*
// Reads navigator.mediaSession.metadata and <video> duration reliably
// regardless of YouTube Music DOM/layout redesigns.
(() => {
  const SOURCE = "ytm-plex-bridge";
  let lastSig = "";

  function readSnapshot() {
    const ms = navigator.mediaSession;
    const meta = ms && ms.metadata ? ms.metadata : null;
    const video = document.querySelector("video.html5-main-video, video");
    const durationSec =
      video && Number.isFinite(video.duration) && video.duration > 0
        ? Math.round(video.duration)
        : null;

    if (!meta || !meta.title) {
      return {
        title: "",
        artist: "",
        album: "",
        durationSec,
        playbackState: ms?.playbackState || "none",
      };
    }

    return {
      title: String(meta.title || "").trim(),
      artist: String(meta.artist || "").trim(),
      album: String(meta.album || "").trim(),
      durationSec,
      playbackState: ms?.playbackState || "none",
    };
  }

  function emit(force = false) {
    const snap = readSnapshot();
    const sig = `${snap.title}||${snap.artist}||${snap.album}||${snap.durationSec || ""}`;
    if (!force && sig === lastSig) return;
    lastSig = sig;
    window.postMessage({ source: SOURCE, type: "MEDIA_SNAPSHOT", payload: snap }, "*");
  }

  // Intercept direct metadata assignments on navigator.mediaSession if possible
  try {
    const proto = Object.getPrototypeOf(navigator.mediaSession);
    const desc = proto && Object.getOwnPropertyDescriptor(proto, "metadata");
    if (desc && desc.set && desc.configurable) {
      Object.defineProperty(navigator.mediaSession, "metadata", {
        configurable: true,
        get() {
          return desc.get.call(this);
        },
        set(val) {
          desc.set.call(this, val);
          setTimeout(() => emit(false), 60);
        },
      });
    }
  } catch {
    // Fallback to polling below
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.source === "ytm-plex-content" && event.data?.type === "REQUEST_SNAPSHOT") {
      emit(true);
    }
  });

  setInterval(() => emit(false), 800);
})();
