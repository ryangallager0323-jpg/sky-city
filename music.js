/**
 * 星河渐起 · background score controller for 空中之城
 *
 * The page attempts audible autoplay as soon as it loads. Browsers that require
 * a user gesture before audible playback (Safari, fresh Chrome profiles, etc.)
 * are handled by starting the score on the very first click / touch / key press.
 * The HUD pill mirrors the state and toggles playback at any time.
 */

const audio = document.getElementById('score');
const toggle = document.getElementById('music-toggle');
const label = document.getElementById('music-label');
const exportMode = new URLSearchParams(location.search).has('export');

if (audio && toggle && label) {
  const LABELS = {
    loading: '配乐加载中',
    waiting: '点一下听配乐',
    playing: '星河渐起',
    paused: '继续听配乐',
    error: '配乐未载入',
  };

  let userPaused = exportMode;
  let attempting = false;
  let unlocked = false;
  const unlockEvents = ['pointerdown', 'touchend', 'click', 'keydown'];

  audio.volume = 0.72;
  audio.loop = true;

  function setState(state) {
    const playing = state === 'playing';
    toggle.dataset.state = state;
    label.textContent = LABELS[state] || LABELS.waiting;
    toggle.setAttribute('aria-pressed', playing ? 'true' : 'false');
    const action = playing ? '暂停' : '播放';
    toggle.setAttribute('aria-label', `${action}背景音乐《星河渐起》`);
    toggle.title = playing ? '暂停背景音乐' : '播放背景音乐《星河渐起》';
  }

  function onFirstGesture(event) {
    if (unlocked || userPaused || attempting) return;
    if (event.target instanceof Element && event.target.closest('#music-toggle')) return;
    if (!audio.paused) {
      removeUnlock();
      return;
    }
    playNow();
  }

  function addUnlock() {
    if (unlocked) return;
    for (const type of unlockEvents) {
      document.addEventListener(type, onFirstGesture, { capture: true, passive: true });
    }
  }

  function removeUnlock() {
    if (unlocked) return;
    unlocked = true;
    for (const type of unlockEvents) {
      document.removeEventListener(type, onFirstGesture, { capture: true });
    }
  }

  async function playNow() {
    if (exportMode || userPaused) return false;
    if (!audio.paused) {
      setState('playing');
      removeUnlock();
      return true;
    }
    if (attempting) return false;
    attempting = true;
    setState('loading');
    try {
      await audio.play();
      if (!audio.paused) {
        setState('playing');
        removeUnlock();
        return true;
      }
      setState('waiting');
      return false;
    } catch (error) {
      // NotAllowedError simply means the browser wants a gesture first.
      setState(audio.error ? 'error' : 'waiting');
      addUnlock();
      return false;
    } finally {
      attempting = false;
    }
  }

  toggle.addEventListener('click', async () => {
    if (exportMode) return;
    if (audio.error) audio.load();
    if (!audio.paused) {
      userPaused = true;
      audio.pause();
      setState('paused');
      return;
    }
    userPaused = false;
    await playNow();
  });

  audio.addEventListener('playing', () => {
    if (!userPaused) setState('playing');
  });

  audio.addEventListener('pause', () => {
    if (exportMode) return;
    if (userPaused) {
      setState('paused');
    } else if (!audio.error) {
      // Paused by the OS / browser rather than by the player.
      setState('paused');
    }
  });

  audio.addEventListener('error', () => {
    if (!exportMode) setState('error');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !userPaused && audio.paused) playNow();
  });

  // WeChat / older WebKit sometimes unlocks audio through this bridge event.
  document.addEventListener('WeixinJSBridgeReady', () => {
    if (!userPaused) playNow();
  }, false);

  if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: '星河渐起',
      artist: '空中之城 · 原创配乐',
      album: 'Castle in the Sky',
    });
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        userPaused = false;
        playNow();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        userPaused = true;
        audio.pause();
        setState('paused');
      });
    } catch (error) { /* optional platform support */ }
  }

  if (exportMode) {
    audio.pause();
    toggle.hidden = true;
  } else {
    setState('loading');
    addUnlock();
    // 1) try immediately on page load (honours the HTML autoplay attribute)
    playNow();
  }
}
