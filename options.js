/* Arena Personal Rank — ajustes */
import { getSettings, setSettings } from './lib/storage.js';

const $ = (s) => document.querySelector(s);

const FIELDS = {
  autoCapture: (el) => el.checked,
  autoRender: (el) => el.checked,
  onlyLive: (el) => el.checked,
  kFactor: (el) => clampInt(el.value, 4, 64, 24),
  minVotes: (el) => clampInt(el.value, 1, 20, 3)
};

function clampInt(v, min, max, dflt) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

async function load() {
  const s = await getSettings();
  $('#autoCapture').checked = s.autoCapture;
  $('#autoRender').checked = s.autoRender;
  $('#onlyLive').checked = s.onlyLive;
  $('#kFactor').value = s.kFactor;
  $('#minVotes').value = s.minVotes;
}

$('#save').addEventListener('click', async () => {
  const patch = {};
  for (const [key, read] of Object.entries(FIELDS)) {
    patch[key] = read($('#' + key));
  }
  await setSettings(patch);
  const pill = $('#saved');
  pill.classList.remove('hidden');
  setTimeout(() => pill.classList.add('hidden'), 1600);
});

$('#openPanel').addEventListener('click', () => browser.tabs.create({ url: browser.runtime.getURL('panel.html') }));

load();
