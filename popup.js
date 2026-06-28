// popup.js - Extension Popup Settings Logic

document.addEventListener('DOMContentLoaded', () => {
  const slider = document.getElementById('wpm-slider');
  const display = document.getElementById('wpm-display');

  // Load initial WPM setting
  if (chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['wpm'], (result) => {
      if (result && result.wpm) {
        slider.value = result.wpm;
        display.textContent = result.wpm;
      }
    });
  }

  // Save on slider movement
  slider.addEventListener('input', (e) => {
    const value = e.target.value;
    display.textContent = value;
    if (chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ wpm: parseInt(value, 10) });
    }
  });
});
