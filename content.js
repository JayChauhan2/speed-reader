// content.js - Continuous Speed Reading Engine starting from selection / clicked point

(function () {
  if (window.speedReaderInitialized) return;
  window.speedReaderInitialized = true;

  let state = {
    wordRanges: [],
    currentIndex: 0,
    wpm: 300,
    isPlaying: false,
    timer: null,
    hudElement: null,
    spotlightElement: null
  };

  let lastRightClickPosition = null;

  // Track exact click location for right-clicks
  document.addEventListener('contextmenu', (e) => {
    lastRightClickPosition = { x: e.clientX, y: e.clientY, target: e.target };
  }, true);

  // Load saved WPM preference
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['wpm'], (result) => {
      if (result && result.wpm) {
        state.wpm = parseInt(result.wpm, 10);
      }
    });
  }

  // Listen for messages from background service worker
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'START_SPEED_READ') {
      startSpeedReading();
      sendResponse({ status: 'started' });
    }
  });

  function startSpeedReading() {
    // Clean up any existing active session first
    stopSpeedReading();

    let startContainer = null;
    let startOffset = 0;

    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
      const range = selection.getRangeAt(0);
      startContainer = range.startContainer;
      startOffset = range.startOffset;
    } else if (lastRightClickPosition) {
      // Fallback to clicked point if selection is collapsed
      if (document.caretRangeFromPoint) {
        const caretRange = document.caretRangeFromPoint(lastRightClickPosition.x, lastRightClickPosition.y);
        if (caretRange) {
          startContainer = caretRange.startContainer;
          startOffset = caretRange.startOffset;
        }
      }
      if (!startContainer && lastRightClickPosition.target) {
        startContainer = lastRightClickPosition.target;
        startOffset = 0;
      }
    }

    if (!startContainer) {
      alert("Please click or select text to indicate where to start speed reading.");
      return;
    }

    // Extract continuous word ranges starting from startContainer onwards through the entire document
    const ranges = extractContinuousWordRanges(startContainer, startOffset);
    
    if (!ranges || ranges.length === 0) {
      alert("No readable text found from this point onwards.");
      return;
    }

    state.wordRanges = ranges;
    state.currentIndex = 0;
    state.isPlaying = true;

    // Clear active text selection so visual highlights are clean
    if (selection) selection.removeAllRanges();

    // Create Spotlight Box and HUD UI
    createSpotlightBox();
    createHUD();

    // Start playback loop
    scheduleNextTick();

    // Attach keydown listener for hotkeys (Left/Right arrows, Space, Esc)
    window.addEventListener('keydown', handleKeyDown, true);
  }

  function extractContinuousWordRanges(startNode, startOffset) {
    const wordRanges = [];
    const textNodes = [];

    // Ensure startNode is resolved to a valid text node if possible
    let targetTextNode = startNode;
    if (targetTextNode.nodeType !== Node.TEXT_NODE) {
      const walker = document.createTreeWalker(targetTextNode, NodeFilter.SHOW_TEXT);
      if (walker.nextNode()) {
        targetTextNode = walker.currentNode;
        startOffset = 0;
      }
    }

    // Collect all text nodes from document.body that appear at or after targetTextNode
    const treeWalker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: function (node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          const tag = parent.tagName.toLowerCase();
          if (['script', 'style', 'textarea', 'input', 'noscript', 'button'].includes(tag)) {
            return NodeFilter.FILTER_REJECT;
          }
          if (parent.closest('#sr-hud-container') || parent.closest('#sr-spotlight-box')) {
            return NodeFilter.FILTER_REJECT;
          }
          if (!node.textContent.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          if (node === targetTextNode) return NodeFilter.FILTER_ACCEPT;
          
          const pos = targetTextNode.compareDocumentPosition(node);
          if (pos & Node.DOCUMENT_POSITION_FOLLOWING) {
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_REJECT;
        }
      }
    );

    while (treeWalker.nextNode()) {
      textNodes.push(treeWalker.currentNode);
    }

    // Extract all words starting from the initial offset in targetTextNode continuously through all subsequent text nodes
    textNodes.forEach(node => {
      const text = node.textContent;
      const initialCutoff = (node === targetTextNode) ? startOffset : 0;

      const regex = /\S+/g;
      let match;
      while ((match = regex.exec(text)) !== null) {
        const wordStart = match.index;
        const wordEnd = match.index + match[0].length;

        if (wordEnd > initialCutoff) {
          const actualStart = Math.max(wordStart, initialCutoff);
          try {
            const r = document.createRange();
            r.setStart(node, actualStart);
            r.setEnd(node, wordEnd);
            wordRanges.push(r);
          } catch (e) {
            console.error("Error creating word range:", e);
          }
        }
      }
    });

    return wordRanges;
  }

  function scheduleNextTick() {
    if (!state.isPlaying) return;

    if (state.currentIndex >= state.wordRanges.length) {
      // Reached end of document!
      stopSpeedReading();
      return;
    }

    const currentRange = state.wordRanges[state.currentIndex];
    if (currentRange) {
      highlightRange(currentRange);
    }

    state.currentIndex++;

    const delay = Math.round(60000 / state.wpm);
    state.timer = setTimeout(scheduleNextTick, delay);
  }

  function highlightRange(range) {
    // 1. Native CSS Custom Highlight API
    if (typeof CSS !== 'undefined' && CSS.highlights) {
      try {
        const highlight = new Highlight(range);
        CSS.highlights.set('sr-active-highlight', highlight);
      } catch (e) {
        console.warn("CSS Highlights API error:", e);
      }
    }

    // 2. Position Spotlight Box
    const rect = range.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0 && state.spotlightElement) {
      const scrollX = window.scrollX || window.pageXOffset;
      const scrollY = window.scrollY || window.pageYOffset;

      state.spotlightElement.style.left = `${rect.left + scrollX - 2}px`;
      state.spotlightElement.style.top = `${rect.top + scrollY - 2}px`;
      state.spotlightElement.style.width = `${rect.width + 4}px`;
      state.spotlightElement.style.height = `${rect.height + 4}px`;
      state.spotlightElement.style.display = 'block';

      // Smooth scroll into view when reading moves down the page
      if (rect.top < 100 || rect.bottom > window.innerHeight - 100) {
        window.scrollTo({
          top: rect.top + scrollY - window.innerHeight / 2,
          behavior: 'smooth'
        });
      }
    }
  }

  function handleKeyDown(e) {
    if (!state.isPlaying && !state.hudElement) return;

    // Right Arrow: Faster
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      changeSpeed(25);
    }
    // Left Arrow: Slower
    else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      changeSpeed(-25);
    }
    // Spacebar: Pause / Resume
    else if (e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      togglePause();
    }
    // Escape: Exit
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopSpeedReading();
    }
  }

  function changeSpeed(delta) {
    state.wpm = Math.max(60, Math.min(1200, state.wpm + delta));
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ wpm: state.wpm });
    }
    updateHUD();
  }

  function togglePause() {
    state.isPlaying = !state.isPlaying;
    if (state.isPlaying) {
      scheduleNextTick();
    } else {
      if (state.timer) clearTimeout(state.timer);
    }
    updateHUD();
  }

  function createSpotlightBox() {
    if (state.spotlightElement) state.spotlightElement.remove();

    const box = document.createElement('div');
    box.id = 'sr-spotlight-box';
    document.body.appendChild(box);
    state.spotlightElement = box;
  }

  function createHUD() {
    if (state.hudElement) state.hudElement.remove();

    const hudContainer = document.createElement('div');
    hudContainer.id = 'sr-hud-container';

    hudContainer.innerHTML = `
      <div class="sr-hud-card">
        <div class="sr-hud-speed">
          <span>⚡</span>
          <span id="sr-wpm-val" class="sr-hud-badge">${state.wpm} WPM</span>
        </div>
        <div class="sr-hud-controls">
          <button id="sr-btn-slower" class="sr-hud-btn" title="Decrease Speed (Left Arrow)">🐢 -25</button>
          <button id="sr-btn-toggle" class="sr-hud-btn" title="Pause / Resume (Space)">${state.isPlaying ? '⏸️ Pause' : '▶️ Resume'}</button>
          <button id="sr-btn-faster" class="sr-hud-btn" title="Increase Speed (Right Arrow)">🚀 +25</button>
          <button id="sr-btn-stop" class="sr-hud-btn sr-btn-danger" title="Stop Reading (Esc)">❌ Exit</button>
        </div>
        <div class="sr-hud-hints">
          <span><span class="sr-kbd">←</span> Slower</span>
          <span><span class="sr-kbd">→</span> Faster</span>
          <span><span class="sr-kbd">Space</span> Pause</span>
          <span><span class="sr-kbd">Esc</span> Exit</span>
        </div>
      </div>
    `;

    document.body.appendChild(hudContainer);
    state.hudElement = hudContainer;

    document.getElementById('sr-btn-slower').addEventListener('click', () => changeSpeed(-25));
    document.getElementById('sr-btn-faster').addEventListener('click', () => changeSpeed(25));
    document.getElementById('sr-btn-toggle').addEventListener('click', togglePause);
    document.getElementById('sr-btn-stop').addEventListener('click', stopSpeedReading);
  }

  function updateHUD() {
    if (!state.hudElement) return;
    const wpmBadge = document.getElementById('sr-wpm-val');
    const toggleBtn = document.getElementById('sr-btn-toggle');

    if (wpmBadge) wpmBadge.textContent = `${state.wpm} WPM`;
    if (toggleBtn) toggleBtn.textContent = state.isPlaying ? '⏸️ Pause' : '▶️ Resume';
  }

  function stopSpeedReading() {
    state.isPlaying = false;
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }

    window.removeEventListener('keydown', handleKeyDown, true);

    if (typeof CSS !== 'undefined' && CSS.highlights) {
      try {
        CSS.highlights.delete('sr-active-highlight');
      } catch (e) {}
    }

    if (state.spotlightElement) {
      state.spotlightElement.remove();
      state.spotlightElement = null;
    }

    if (state.hudElement) {
      state.hudElement.remove();
      state.hudElement = null;
    }

    state.wordRanges = [];
    state.currentIndex = 0;
  }

})();
