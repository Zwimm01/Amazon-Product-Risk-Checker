/**
 * Smart Amazon Product Risk Checker
 * content.js — injected on every Amazon product page
 *
 * Flow:
 *  1. Detect if we're on a product page
 *  2. Extract product data from the DOM
 *  3. Run risk analysis
 *  4. Inject & render the overlay panel
 */

(function () {
  "use strict";

  // ─── Constants ────────────────────────────────────────────────────────────

  const PANEL_ID = "arc-panel";
  const TOGGLE_ID = "arc-toggle";
  const STORAGE_KEY = "arc_enabled";

  // Known trusted / suspicious seller patterns
  const TRUSTED_SELLERS = ["amazon", "apple", "samsung", "sony", "lg electronics",
    "logitech", "anker", "bose", "microsoft", "google"];
  const SUSPICIOUS_SELLER_KEYWORDS = ["trading", "international", "global", "direct",
    "wholesale", "shop", "store", "outlet", "deals"];

  // ─── Entry Point ──────────────────────────────────────────────────────────

  function init() {
    if (!isProductPage()) return;

    // Check if user has disabled the extension
    chrome.storage.sync.get([STORAGE_KEY], (result) => {
      const enabled = result[STORAGE_KEY] !== false; // default ON
      injectToggleButton(enabled);
      if (enabled) {
        runAnalysis();
      }
    });
  }

  // ─── Page Detection ───────────────────────────────────────────────────────

  function isProductPage() {
    // ASIN in URL or dp/ path are reliable signals
    return (
      /\/dp\/[A-Z0-9]{10}/i.test(location.pathname) ||
      /\/gp\/product\/[A-Z0-9]{10}/i.test(location.pathname) ||
      !!document.getElementById("productTitle")
    );
  }

  // ─── Data Extraction ──────────────────────────────────────────────────────

  function extractProductData() {
    return {
      title: extractTitle(),
      price: extractPrice(),
      seller: extractSeller(),
      rating: extractRating(),
      reviewCount: extractReviewCount(),
      availability: extractAvailability(),
      asin: extractASIN(),
      brand: extractBrand(),
    };
  }

  function extractTitle() {
    const el = document.getElementById("productTitle") ||
      document.querySelector(".product-title-word-break");
    return el ? el.textContent.trim() : "Unknown Product";
  }

  function extractPrice() {
    // Try multiple price selectors Amazon uses
    const selectors = [
      "#priceblock_ourprice",
      "#priceblock_dealprice",
      "#priceblock_saleprice",
      ".a-price .a-offscreen",
      "#apex_offerDisplay_mobile .a-price .a-offscreen",
      "[data-feature-name='apex_desktop'] .a-price .a-offscreen",
      ".priceToPay .a-offscreen",
      "#corePrice_desktop .a-offscreen",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        const raw = el.textContent.trim();
        const num = parseFloat(raw.replace(/[^0-9.]/g, ""));
        if (!isNaN(num)) return { raw, value: num };
      }
    }
    return { raw: "N/A", value: null };
  }

  function extractSeller() {
    // Sold by / ships from
    const selectors = [
      "#sellerProfileTriggerId",
      "#merchant-info a",
      "#tabular-buybox-truncate-0 .tabular-buybox-text a",
      ".offer-display-feature-text",
      "#soldByThirdParty",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) return el.textContent.trim();
    }

    // Try looking in the tabular buybox
    const rows = document.querySelectorAll(".tabular-buybox-text");
    for (const row of rows) {
      const text = row.textContent.trim();
      if (text && text.length < 80) return text;
    }

    return "Amazon / Unknown";
  }

  function extractRating() {
    const el = document.querySelector(
      "#acrPopover .a-icon-alt, #averageCustomerReviews .a-icon-alt, [data-hook='rating-out-of-text']"
    );
    if (el) {
      const match = el.textContent.match(/(\d+(\.\d+)?)/);
      if (match) return parseFloat(match[1]);
    }
    // Fallback: check aria-label on star element
    const star = document.querySelector(".a-icon-star .a-icon-alt, .reviewCountTextLinkedHistogram .a-icon-alt");
    if (star) {
      const match = star.textContent.match(/(\d+(\.\d+)?)/);
      if (match) return parseFloat(match[1]);
    }
    return null;
  }

  function extractReviewCount() {
    const selectors = [
      "#acrCustomerReviewText",
      "[data-hook='total-review-count']",
      "#acrCustomerReviewLink",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) {
        const match = el.textContent.replace(/,/g, "").match(/(\d+)/);
        if (match) return parseInt(match[1], 10);
      }
    }
    return null;
  }

  function extractAvailability() {
    const el = document.getElementById("availability") ||
      document.querySelector(".a-size-medium.a-color-success, #outOfStock");
    return el ? el.textContent.trim() : "Unknown";
  }

  function extractASIN() {
    const match = location.pathname.match(/\/dp\/([A-Z0-9]{10})/i) ||
      location.pathname.match(/\/gp\/product\/([A-Z0-9]{10})/i);
    return match ? match[1] : null;
  }

  function extractBrand() {
    const el = document.querySelector(
      "#bylineInfo, #brand, .po-brand .po-break-word"
    );
    return el ? el.textContent.trim().replace(/^(Brand:|Visit the|Store)?\s*/i, "") : null;
  }

  // ─── Risk Analysis Engine ─────────────────────────────────────────────────

  function analyzeRisk(data) {
    const flags = [];
    let score = 0; // 0 = perfect, higher = riskier

    // 1. Seller Analysis
    const sellerLower = (data.seller || "").toLowerCase();
    const isAmazonSeller = sellerLower.includes("amazon");
    const isTrustedBrand = TRUSTED_SELLERS.some((s) => sellerLower.includes(s));
    const hasSuspiciousKeyword = SUSPICIOUS_SELLER_KEYWORDS.some((k) =>
      sellerLower.includes(k)
    );

    if (!isAmazonSeller && !isTrustedBrand) {
      score += 20;
      flags.push({ icon: "🏪", text: "Third-party seller — verify their reputation", severity: "warn" });
    }
    if (hasSuspiciousKeyword && !isTrustedBrand) {
      score += 15;
      flags.push({ icon: "⚠️", text: "Seller name contains generic/reseller keywords", severity: "warn" });
    }

    // 2. Rating Analysis
    if (data.rating === null) {
      score += 15;
      flags.push({ icon: "⭐", text: "No rating available — new or unreviewed product", severity: "warn" });
    } else if (data.rating < 3.5) {
      score += 35;
      flags.push({ icon: "⭐", text: `Low rating: ${data.rating}/5 — many buyers disappointed`, severity: "high" });
    } else if (data.rating < 4.0) {
      score += 20;
      flags.push({ icon: "⭐", text: `Below-average rating: ${data.rating}/5`, severity: "warn" });
    } else if (data.rating >= 4.5) {
      score -= 10;
      flags.push({ icon: "✅", text: `Excellent rating: ${data.rating}/5`, severity: "good" });
    } else {
      flags.push({ icon: "✅", text: `Good rating: ${data.rating}/5`, severity: "good" });
    }

    // 3. Review Count Analysis
    if (data.reviewCount === null || data.reviewCount === 0) {
      score += 20;
      flags.push({ icon: "💬", text: "No reviews yet — buy with caution", severity: "warn" });
    } else if (data.reviewCount < 50) {
      score += 20;
      flags.push({ icon: "💬", text: `Very few reviews: ${data.reviewCount.toLocaleString()} — limited feedback`, severity: "warn" });
    } else if (data.reviewCount < 200) {
      score += 5;
      flags.push({ icon: "💬", text: `Limited reviews: ${data.reviewCount.toLocaleString()}`, severity: "info" });
    } else if (data.reviewCount >= 1000) {
      score -= 10;
      flags.push({ icon: "✅", text: `Well-reviewed: ${data.reviewCount.toLocaleString()} reviews`, severity: "good" });
    } else {
      flags.push({ icon: "💬", text: `${data.reviewCount.toLocaleString()} reviews`, severity: "info" });
    }

    // 4. Price Analysis
    if (data.price.value !== null) {
      if (data.price.value < 3) {
        score += 25;
        flags.push({ icon: "💰", text: "Extremely low price — possible quality issue or scam", severity: "high" });
      } else if (data.price.value < 10) {
        score += 10;
        flags.push({ icon: "💰", text: "Very low price — double check product specs", severity: "warn" });
      } else if (data.price.value > 500) {
        score += 5;
        flags.push({ icon: "💰", text: "High-value item — ensure seller is verified", severity: "info" });
      }
    } else {
      score += 10;
      flags.push({ icon: "💰", text: "Price unavailable — may be out of stock", severity: "warn" });
    }

    // 5. Availability
    const avail = (data.availability || "").toLowerCase();
    if (avail.includes("unavailable") || avail.includes("out of stock")) {
      score += 10;
      flags.push({ icon: "📦", text: "Currently out of stock", severity: "warn" });
    } else if (avail.includes("only") && /\d/.test(avail)) {
      score += 10;
      flags.push({ icon: "📦", text: "Limited stock — could be urgency tactic", severity: "warn" });
    } else if (avail.includes("in stock")) {
      flags.push({ icon: "📦", text: "In stock and ready to ship", severity: "good" });
    }

    // Clamp score
    score = Math.max(0, Math.min(100, score));

    // Determine risk level
    let level, color, emoji, summary;
    if (score <= 20) {
      level = "Low Risk";
      color = "low";
      emoji = "🟢";
      summary = "This product looks trustworthy. Good rating, solid reviews, and a reliable seller.";
    } else if (score <= 45) {
      level = "Medium Risk";
      color = "medium";
      emoji = "🟡";
      summary = "Proceed with some caution. Review the flags below before purchasing.";
    } else {
      level = "High Risk";
      color = "high";
      emoji = "🔴";
      summary = "Multiple risk signals detected. Research carefully before buying.";
    }

    return { level, color, emoji, score, flags, summary };
  }

  // ─── UI Rendering ─────────────────────────────────────────────────────────

  function runAnalysis() {
  chrome.storage.sync.get([STORAGE_KEY], (result) => {
    const enabled = result[STORAGE_KEY] !== false;
    if (!enabled) return;

    const existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();

    const data = extractProductData();
    const risk = analyzeRisk(data);

    injectPanel(data, risk);
  });
}

  function injectPanel(data, risk) {
    const panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.setAttribute("role", "complementary");
    panel.setAttribute("aria-label", "Product Risk Analysis");

    // Filter flags by category
    const goodFlags = risk.flags.filter((f) => f.severity === "good");
    const warnFlags = risk.flags.filter((f) => f.severity !== "good");

    // Build alternative placeholder HTML
    const alternativeHTML = `
      <div class="arc-section arc-alt-section">
        <div class="arc-section-title">🔍 Alternatives</div>
        <div class="arc-alt-note">
          Search "<span class="arc-alt-query">${escapeHTML(buildAlternativeQuery(data))}</span>" for similar products with better reviews.
        </div>
      </div>
    `;

    panel.innerHTML = `
      <div class="arc-header arc-header--${risk.color}">
        <div class="arc-header-top">
          <span class="arc-logo">🛡️ Risk Checker</span>
          <button class="arc-close" aria-label="Close panel" title="Close">✕</button>
        </div>
        <div class="arc-risk-badge arc-badge--${risk.color}">
          <span class="arc-badge-icon">${risk.emoji}</span>
          <span class="arc-badge-label">${risk.level}</span>
          <span class="arc-badge-score">${risk.score}/100</span>
        </div>
        <p class="arc-summary">${escapeHTML(risk.summary)}</p>
      </div>

      <div class="arc-body">
        <div class="arc-product-meta">
          <div class="arc-meta-item">
            <span class="arc-meta-label">Price</span>
            <span class="arc-meta-value">${escapeHTML(data.price.raw)}</span>
          </div>
          <div class="arc-meta-item">
            <span class="arc-meta-label">Rating</span>
            <span class="arc-meta-value">${data.rating ? data.rating + " ★" : "N/A"}</span>
          </div>
          <div class="arc-meta-item">
            <span class="arc-meta-label">Reviews</span>
            <span class="arc-meta-value">${data.reviewCount ? data.reviewCount.toLocaleString() : "N/A"}</span>
          </div>
          <div class="arc-meta-item arc-meta-full">
            <span class="arc-meta-label">Seller</span>
            <span class="arc-meta-value">${escapeHTML(truncate(data.seller, 36))}</span>
          </div>
        </div>

        <div class="arc-section">
          <div class="arc-section-title">Risk Signals</div>
          <ul class="arc-flags">
            ${warnFlags.map((f) => `
              <li class="arc-flag arc-flag--${f.severity}">
                <span class="arc-flag-icon">${f.icon}</span>
                <span class="arc-flag-text">${escapeHTML(f.text)}</span>
              </li>
            `).join("")}
            ${goodFlags.map((f) => `
              <li class="arc-flag arc-flag--good">
                <span class="arc-flag-icon">${f.icon}</span>
                <span class="arc-flag-text">${escapeHTML(f.text)}</span>
              </li>
            `).join("")}
          </ul>
        </div>

        ${alternativeHTML}

        <div class="arc-score-bar-wrap">
          <div class="arc-score-bar-label">
            <span>Safe</span><span>Risky</span>
          </div>
          <div class="arc-score-track">
            <div class="arc-score-fill arc-score-fill--${risk.color}" style="width:${risk.score}%"></div>
            <div class="arc-score-marker" style="left:${risk.score}%"></div>
          </div>
        </div>
      </div>

      <div class="arc-footer">
        <span class="arc-disclaimer">Analysis based on listing data only</span>
        <button class="arc-refresh" title="Re-analyze">↻ Refresh</button>
      </div>
    `;

    document.body.appendChild(panel);

    // Wire up buttons
    panel.querySelector(".arc-close").addEventListener("click", () => {
      panel.classList.add("arc-hide");
      setTimeout(() => panel.remove(), 300);
    });

    panel.querySelector(".arc-refresh").addEventListener("click", () => {
      panel.classList.add("arc-hide");
      setTimeout(() => {
        panel.remove();
        runAnalysis();
      }, 250);
    });

    // Animate in
    requestAnimationFrame(() => {
      requestAnimationFrame(() => panel.classList.add("arc-visible"));
    });
  }

  function injectToggleButton(enabled) {
    if (document.getElementById(TOGGLE_ID)) return;
    const btn = document.createElement("button");
    btn.id = TOGGLE_ID;
    btn.title = enabled ? "Disable Risk Checker" : "Enable Risk Checker";
    btn.setAttribute("aria-label", btn.title);
    btn.innerHTML = enabled ? "🛡️" : "🛡️<span class='arc-off'>OFF</span>";
    btn.classList.toggle("arc-toggle--off", !enabled);

    btn.addEventListener("click", () => {
      chrome.storage.sync.get([STORAGE_KEY], (res) => {
        const current = res[STORAGE_KEY] !== false;
        const next = !current;
        chrome.storage.sync.set({ [STORAGE_KEY]: next }, () => {
          btn.title = next ? "Disable Risk Checker" : "Enable Risk Checker";
          btn.classList.toggle("arc-toggle--off", !next);
          btn.innerHTML = next ? "🛡️" : "🛡️<span class='arc-off'>OFF</span>";
          if (next) {
            runAnalysis();
          } else {
            const p = document.getElementById(PANEL_ID);
            if (p) { p.classList.add("arc-hide"); setTimeout(() => p.remove(), 300); }
          }
        });
      });
    });

    document.body.appendChild(btn);
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  function escapeHTML(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function truncate(str, len) {
    if (!str) return "";
    return str.length > len ? str.slice(0, len) + "…" : str;
  }

  function buildAlternativeQuery(data) {
    // Build a simplified search query from the product title
    const stop = ["with", "for", "and", "the", "a", "an", "in", "of", "to", "-", "&"];
    const words = (data.title || "").split(/\s+/)
      .filter((w) => w.length > 2 && !stop.includes(w.toLowerCase()))
      .slice(0, 5);
    return words.join(" ");
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────

  // Wait a moment for dynamic pages to settle
  if (document.readyState === "complete") {
    setTimeout(init, 800);
  } else {
    window.addEventListener("load", () => setTimeout(init, 800));
  }

  // Handle Amazon's SPA-style navigation (some pages update without full reload)
  let lastUrl = location.href;
  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.remove();
      setTimeout(init, 1200);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SET_ENABLED") {
    const panel = document.getElementById("arc-panel");

    if (message.enabled) {
      runAnalysis();
    } else {
      if (panel) panel.remove();
    }

    sendResponse({ ok: true });
  }
});

})();
