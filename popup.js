/**
 * popup.js — Handles popup UI interactions
 */

"use strict";

const STORAGE_KEY = "arc_enabled";

const toggleEl    = document.getElementById("toggle");
const statusCard  = document.getElementById("status-card");
const gotoAmazon  = document.getElementById("goto-amazon");

// ── Load current state ────────────────────────────────────────

chrome.storage.sync.get([STORAGE_KEY], (result) => {
  const enabled = result[STORAGE_KEY] !== false;
  toggleEl.checked = enabled;
});

// Check if active tab is an Amazon product page
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const url = tabs[0]?.url || "";
  const isAmazon = /amazon\.(com|co\.uk|ca|com\.au|de|fr|it|es|co\.jp|in)/i.test(url);
  const isProduct = /\/dp\/[A-Z0-9]{10}|\/gp\/product\/[A-Z0-9]{10}/i.test(url);

  if (isProduct) {
    statusCard.className = "status-card on-product";
    statusCard.innerHTML = `
      <span class="status-icon">✅</span>
      You're on a product page. The risk panel should be visible on the right side of the page.
    `;
  } else if (isAmazon) {
    statusCard.className = "status-card off-product";
    statusCard.innerHTML = `
      <span class="status-icon">🛒</span>
      You're on Amazon but not on a product page. Navigate to a product listing to see the analysis.
    `;
  }
});

// ── Toggle handler ────────────────────────────────────────────

toggleEl.addEventListener("change", () => {
  const enabled = toggleEl.checked;
  chrome.storage.sync.set({ [STORAGE_KEY]: enabled });

  // Inform the active tab's content script
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.id) {
      chrome.tabs.sendMessage(tabs[0].id, { type: "SET_ENABLED", enabled }).catch(() => {
        // Content script not loaded on this page — that's fine
      });
    }
  });
});

// ── Open Amazon ───────────────────────────────────────────────

gotoAmazon.addEventListener("click", () => {
  chrome.tabs.create({ url: "https://www.amazon.com" });
});
