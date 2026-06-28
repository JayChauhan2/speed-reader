// background.js - Service Worker for Speed Reader Extension

// Create context menu item on extension installation
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "speed-read-selection",
    title: "⚡ Start Speed Highlight From Here",
    contexts: ["selection", "page"]
  });
});

// Listen for context menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "speed-read-selection" && tab && tab.id) {
    chrome.tabs.sendMessage(tab.id, {
      action: "START_SPEED_READ",
      selectionText: info.selectionText
    }).catch(err => {
      // In case content script isn't loaded yet, inject it manually
      chrome.scripting.insertCSS({
        target: { tabId: tab.id },
        files: ["content.css"]
      }).then(() => {
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content.js"]
        }).then(() => {
          chrome.tabs.sendMessage(tab.id, {
            action: "START_SPEED_READ",
            selectionText: info.selectionText
          });
        });
      }).catch(console.error);
    });
  }
});
