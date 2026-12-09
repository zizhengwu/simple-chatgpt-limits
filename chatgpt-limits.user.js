// ==UserScript==
// @name         Simple ChatGPT Limits
// @namespace    https://github.com/zizhengwu/simple-chatgpt-limits
// @version      2.1.0
// @description  See your remaining ChatGPT limits at a glance, with no floating panel or setup needed.
// @author       zizhengwu
// @homepageURL  https://github.com/zizhengwu/simple-chatgpt-limits
// @supportURL   https://github.com/zizhengwu/simple-chatgpt-limits/issues
// @downloadURL  https://raw.githubusercontent.com/zizhengwu/simple-chatgpt-limits/main/chatgpt-limits.user.js
// @updateURL    https://raw.githubusercontent.com/zizhengwu/simple-chatgpt-limits/main/chatgpt-limits.user.js
// @match        https://chatgpt.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';
  if (document.getElementById('chatgpt-limits-style')) return;

  const style = document.createElement('style');
  style.id = 'chatgpt-limits-style';
  style.textContent = `
    #chatgpt-limits {
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      gap: 6px;
      margin-left: auto;
      padding-right: 2px;
      color: var(--color-text-secondary, inherit);
      text-align: center;
      font-variant-numeric: tabular-nums;
      text-decoration: none;
      white-space: nowrap;
    }
    #chatgpt-limits[data-layout="vertical"] {
      flex-direction: column;
      gap: 6px;
      width: 46px;
      margin-left: 0;
      padding-right: 0;
    }
    @container (max-width: 210px) {
      #chatgpt-limits {
        flex-direction: column;
        gap: 3px;
        padding-right: 0;
      }
    }
    #chatgpt-limits > .limits-window {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    #chatgpt-limits .limits-label {
      font-size: 8px;
      line-height: 9px;
      opacity: 0.58;
    }
    #chatgpt-limits .limits-percent {
      font-size: 11.5px;
      line-height: 13px;
      font-weight: 600;
    }
    #chatgpt-limits .limits-time {
      font-size: 8.5px;
      line-height: 10px;
      opacity: 0.62;
    }
  `;
  document.head.append(style);

  const badge = document.createElement('div');
  badge.id = 'chatgpt-limits';
  badge.setAttribute('role', 'img');
  badge.title = 'ChatGPT limits: loading…';

  const labels = ['5-hour', 'Weekly'];
  function resetCountdown(reset, now) {
    const remaining = reset.getTime() - now;
    if (remaining <= 0) return 'now';
    if (remaining < 60000) return '<1m';
    const minutes = Math.floor(remaining / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    if (days) return `${days}d${hours % 24 ? `${hours % 24}h` : ''}`;
    if (hours) return `${hours}h${minutes % 60 ? `${minutes % 60}m` : ''}`;
    return `${minutes}m`;
  }

  function render(windows = []) {
    const details = [];
    const now = Date.now();
    badge.replaceChildren();
    ['5h', 'w'].forEach((label, i) => {
      const window = windows[i];
      const used = window?.used_percent;
      const left = typeof used === 'number' && Number.isFinite(used)
        ? `${Math.round(Math.max(0, Math.min(100, 100 - used)))}%` : '—';
      const reset = typeof window?.reset_at === 'number' && window.reset_at > 0
        ? new Date(window.reset_at * 1000) : null;
      const validReset = reset && Number.isFinite(reset.getTime());
      const time = validReset ? resetCountdown(reset, now) : '—';
      const group = document.createElement('div');
      group.className = 'limits-window';
      for (const [name, text] of [['label', label], ['percent', left], ['time', time]]) {
        const cell = document.createElement('span');
        cell.className = `limits-${name}`;
        cell.textContent = text;
        group.append(cell);
      }
      badge.append(group);
      details.push(`${labels[i]}: ${left === '—' ? 'unavailable' : left + ' left'}; resets: ${validReset ? reset.toLocaleString() : 'unavailable'}`);
    });
    badge.setAttribute('aria-label', `ChatGPT remaining limits. ${details.join('. ')}.`);
    return details;
  }
  render();

  // Mount inline beside the built-in usage meter when wide, or vertically above it in the narrow rail.
  function findTarget() {
    const visible = el => el.getBoundingClientRect().width > 0;
    const usage = [...document.querySelectorAll('[aria-label="Usage"], button:has([stroke*="usage-meter"])')].find(visible);
    if (usage) {
      const rail = usage.closest('nav');
      if (rail && rail.getBoundingClientRect().width < 120) {
        const footer = rail.lastElementChild?.firstElementChild;
        if (footer?.contains(usage)) return { parent: footer, rail: true, prepend: true };
      }
      if (usage.parentElement) return { parent: usage.parentElement, rail: false, prepend: true };
    }
    const profile = [...document.querySelectorAll('[aria-label="Open profile menu"]')].find(visible);
    if (!profile) return null;
    const rail = profile.closest('nav');
    if (rail && rail.getBoundingClientRect().width < 120) {
      const footer = rail.lastElementChild?.firstElementChild;
      if (footer?.contains(profile)) return { parent: footer, rail: true, prepend: true };
    }
    const row = profile.nextElementSibling?.firstElementChild;
    return row ? { parent: row, rail: false, prepend: false } : null;
  }

  function mount() {
    const target = findTarget();
    if (!target) return;
    badge.dataset.layout = target.rail ? 'vertical' : 'horizontal';
    if (badge.parentElement !== target.parent) {
      target.parent[target.prepend ? 'prepend' : 'append'](badge);
    }
  }

  let busy = false;
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      // Keep the session token in memory; requests stay on chatgpt.com.
      const sessionResponse = await fetch('/api/auth/session', {
        signal: AbortSignal.timeout(15000)
      });
      if (!sessionResponse.ok) throw new Error(`Session: ${sessionResponse.status}`);
      const session = await sessionResponse.json();
      if (!session.accessToken) throw new Error('Sign in to ChatGPT');
      const response = await fetch('/backend-api/wham/usage', {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error(`Limits: ${response.status}`);
      const data = await response.json();
      const windows = [data.rate_limit?.primary_window, data.rate_limit?.secondary_window];
      badge.title = 'ChatGPT remaining limits\n' + render(windows).join('\n');
    } catch (error) {
      render();
      badge.title = `ChatGPT limits unavailable: ${error.message}. Retrying every minute.`;
    } finally {
      busy = false;
    }
  }

  mount();
  refresh();
  // Reattach after sidebar navigation or collapse/expand without observing every DOM change.
  setInterval(mount, 1000);
  setInterval(refresh, 60000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { mount(); refresh(); }
  });
})();
