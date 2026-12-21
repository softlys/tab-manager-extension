// ===== Настройки по умолчанию =====
const DEFAULT_SETTINGS = {
  autoGroupEnabled: true,
  autoCloseEnabled: false,
  inactivityHours: 24,
  excludedDomains: [],
  closedTodayCount: 0,
  closedTodayDate: new Date().toDateString()
};

const GROUP_COLORS = [
  "grey", "blue", "red", "yellow", "green",
  "pink", "purple", "cyan", "orange"
];

const IGNORED_PROTOCOLS = ["chrome:", "chrome-extension:", "opera:", "about:", "edge:"];

// ===== Утилиты =====
function getHostname(url) {
  try {
    const u = new URL(url);
    if (IGNORED_PROTOCOLS.some(p => u.protocol === p)) return null;
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function hashColor(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return GROUP_COLORS[Math.abs(hash) % GROUP_COLORS.length];
}

async function getSettings() {
  const data = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return data;
}

async function setSettings(patch) {
  await chrome.storage.local.set(patch);
}

async function touchLastAccessed(tabId) {
  const key = `lastAccessed_${tabId}`;
  await chrome.storage.local.set({ [key]: Date.now() });
}

async function clearLastAccessed(tabId) {
  const key = `lastAccessed_${tabId}`;
  await chrome.storage.local.remove(key);
}

// ===== Группировка по домену =====
async function groupTab(tab) {
  const settings = await getSettings();
  if (!settings.autoGroupEnabled) return;
  if (!tab.url || tab.pinned) return;

  const hostname = getHostname(tab.url);
  if (!hostname) return;

  try {
    const groups = await chrome.tabGroups.query({ windowId: tab.windowId });
    let targetGroup = groups.find(g => g.title === hostname);

    if (targetGroup) {
      if (tab.groupId !== targetGroup.id) {
        await chrome.tabs.group({ tabIds: [tab.id], groupId: targetGroup.id });
      }
    } else {
      // Проверяем, нет ли уже другой вкладки с этим доменом без группы —
      // если группа будет состоять из одной вкладки, группировать не будем (нет смысла)
      const sameHostTabs = (await chrome.tabs.query({ windowId: tab.windowId }))
        .filter(t => getHostname(t.url) === hostname && t.id !== tab.id);

      if (sameHostTabs.length === 0) return; // пока только одна вкладка этого домена — не группируем

      const idsToGroup = [tab.id, ...sameHostTabs.map(t => t.id)];
      const groupId = await chrome.tabs.group({ tabIds: idsToGroup });
      await chrome.tabGroups.update(groupId, {
        title: hostname,
        color: hashColor(hostname)
      });
    }
  } catch (e) {
    // Вкладка могла закрыться / окно измениться — игнорируем
    console.warn("groupTab error", e);
  }
}

// ===== Автозакрытие неактивных вкладок =====
async function checkInactiveTabs() {
  const settings = await getSettings();
  if (!settings.autoCloseEnabled) return;

  const thresholdMs = settings.inactivityHours * 60 * 60 * 1000;
  const now = Date.now();
  const tabs = await chrome.tabs.query({});
  const data = await chrome.storage.local.get(null);

  // Сброс дневного счётчика
  const today = new Date().toDateString();
  if (settings.closedTodayDate !== today) {
    await setSettings({ closedTodayCount: 0, closedTodayDate: today });
  }

  let closedCount = 0;

  for (const tab of tabs) {
    if (tab.active || tab.pinned || tab.audible) continue;
    const hostname = getHostname(tab.url);
    if (!hostname) continue;
    if (settings.excludedDomains.includes(hostname)) continue;

    const lastAccessed = Math.max(data[`lastAccessed_${tab.id}`] || 0, tab.lastAccessed || 0) || now;
    if (now - lastAccessed > thresholdMs) {
      try {
        // The user may switch tabs while this batch is being processed.
        const current = await chrome.tabs.get(tab.id);
        if (current.active || current.pinned || current.audible || current.url !== tab.url) continue;
        if (current.lastAccessed && now - current.lastAccessed <= thresholdMs) continue;
        await chrome.tabs.remove(tab.id);
        closedCount++;
      } catch (e) {
        console.warn("close error", e);
      }
    }
  }

  if (closedCount > 0) {
    const s = await getSettings();
    await setSettings({ closedTodayCount: (s.closedTodayCount || 0) + closedCount });
  }
}

// ===== Слушатели событий =====
chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get(null);
  const patch = {};
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(k in current)) patch[k] = v;
  }
  if (Object.keys(patch).length) await setSettings(patch);

  chrome.alarms.create("checkInactive", { periodInMinutes: 30 });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "complete") {
    groupTab(tab);
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  touchLastAccessed(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    touchLastAccessed(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  clearLastAccessed(tabId);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "checkInactive") {
    checkInactiveTabs();
  }
});
