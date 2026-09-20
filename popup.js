const $ = (id) => document.getElementById(id);

async function loadSettings() {
  const data = await chrome.storage.local.get({
    autoGroupEnabled: true,
    autoCloseEnabled: false,
    inactivityHours: 24,
    excludedDomains: [],
    closedTodayCount: 0,
    closedTodayDate: new Date().toDateString()
  });

  $("autoGroupToggle").checked = data.autoGroupEnabled;
  $("autoCloseToggle").checked = data.autoCloseEnabled;
  $("inactivityHours").value = data.inactivityHours;
  $("excludedDomains").value = data.excludedDomains.join(", ");

  updateIndentState();

  const today = new Date().toDateString();
  $("closedToday").textContent = data.closedTodayDate === today ? data.closedTodayCount : 0;
}

async function loadStats() {
  const tabs = await chrome.tabs.query({});
  $("tabCount").textContent = tabs.length;

  try {
    const currentWindow = await chrome.windows.getCurrent();
    const groups = await chrome.tabGroups.query({ windowId: currentWindow.id });
    $("groupCount").textContent = groups.length;
  } catch {
    $("groupCount").textContent = "—";
  }
}

function updateIndentState() {
  const closeEnabled = $("autoCloseToggle").checked;
  $("inactivityRow").classList.toggle("disabled", !closeEnabled);
  $("excludedRow").classList.toggle("disabled", !closeEnabled);
}

async function saveSettings() {
  const excludedDomains = $("excludedDomains").value
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean);

  await chrome.storage.local.set({
    autoGroupEnabled: $("autoGroupToggle").checked,
    autoCloseEnabled: $("autoCloseToggle").checked,
    inactivityHours: Math.max(1, parseInt($("inactivityHours").value, 10) || 24),
    excludedDomains
  });

  const msg = $("savedMsg");
  msg.classList.add("show");
  setTimeout(() => msg.classList.remove("show"), 1400);
}

$("autoCloseToggle").addEventListener("change", updateIndentState);
$("saveBtn").addEventListener("click", saveSettings);

loadSettings();
loadStats();
