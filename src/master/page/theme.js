// light or dark. the site follows the device until someone picks the other one with the button in the header. this runs
// before the page draws, so a saved pick never flashes the wrong one first
const root = document.documentElement;
const deviceIsDark = window.matchMedia('(prefers-color-scheme: dark)');
const colors = [...document.querySelectorAll('meta[name="theme-color"]')].map((meta) => ({ meta, own: meta.content }));

// some browsers block storage, and then a pick lasts until the page closes
function inStorage(use) {
  try {
    return use(window.localStorage);
  } catch {
    return null;
  }
}

const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : deviceIsDark.matches);

function show(picked) {
  if (picked) root.dataset.theme = picked;
  else delete root.dataset.theme;
  // the browser's own bar around the page. the two tags are the light color and the dark one
  for (const { meta, own } of colors) meta.content = picked ? colors[Number(picked === 'dark')].own : own;
}

const nameButton = () => {
  document.getElementById('theme-name').textContent = isDark() ? 'Light mode' : 'Dark mode';
};

function flip() {
  const wantsDark = !isDark();
  // the same as the device again, so it goes back to following it
  const picked = wantsDark === deviceIsDark.matches ? '' : wantsDark ? 'dark' : 'light';
  inStorage((storage) => (picked ? storage.setItem('theme', picked) : storage.removeItem('theme')));
  show(picked);
  nameButton();
}

const saved = inStorage((storage) => storage.getItem('theme'));
show(['light', 'dark'].includes(saved) ? saved : '');
document.addEventListener('DOMContentLoaded', () => {
  const button = document.getElementById('theme');
  button.hidden = false;
  button.addEventListener('click', flip);
  nameButton();
});
deviceIsDark.addEventListener('change', nameButton);
