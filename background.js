/**
 * background.js — Service Worker (Manifest V3)
 *
 * Responsibilities:
 *  - Listen for tab updates to notify content script when needed
 *  - Handle messages from popup and content scripts
 *  - Manage extension state
 */

"use strict";

const STORAGE_KEY = "arc_enabled";

// Set a default enabled state on install
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.storage.sync.set({ [STORAGE_KEY]: true });
    console.log("[ARC] Extension installed. Default: enabled.");
  }
});

// Listen for messages from popup or content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_STATE") {
    chrome.storage.sync.get([STORAGE_KEY], (result) => {
      sendResponse({ enabled: result[STORAGE_KEY] !== false });
    });
    return true; // keep channel open for async response
  }

  if (message.type === "SET_STATE") {
    chrome.storage.sync.set({ [STORAGE_KEY]: message.enabled }, () => {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === "OPEN_AMAZON") {
    chrome.tabs.create({ url: "https://www.amazon.com" });
    sendResponse({ ok: true });
  }
});

// Badge icon to indicate state
chrome.storage.sync.get([STORAGE_KEY], (result) => {
  const enabled = result[STORAGE_KEY] !== false;
  updateBadge(enabled);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes[STORAGE_KEY]) {
    updateBadge(changes[STORAGE_KEY].newValue !== false);
  }
});

function updateBadge(enabled) {
  chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
  chrome.action.setBadgeBackgroundColor({ color: enabled ? "#16a34a" : "#9ca3af" });
}
