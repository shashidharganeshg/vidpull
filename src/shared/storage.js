import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants.js';

export async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(data[STORAGE_KEYS.SETTINGS] || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function getHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  return Array.isArray(data[STORAGE_KEYS.HISTORY]) ? data[STORAGE_KEYS.HISTORY] : [];
}

let historyQueue = Promise.resolve();

export function addHistoryItem(item) {
  historyQueue = historyQueue.then(async () => {
    const settings = await getSettings();
    const history = await getHistory();
    const filtered = history.filter((h) => h.id !== item.id);
    filtered.unshift({ ...item, savedAt: item.savedAt || Date.now() });
    const trimmed = filtered.slice(0, settings.maxHistoryItems || 200);
    await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: trimmed });
    return trimmed;
  }).catch(() => []);
  return historyQueue;
}

export async function deleteHistoryItem(id) {
  const history = await getHistory();
  const next = history.filter((h) => h.id !== id);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: next });
  return next;
}

export async function clearHistory() {
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [] });
  return [];
}
