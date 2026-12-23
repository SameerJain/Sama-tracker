const $ = (id) => document.getElementById(id);
const RAILWAY_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.up\.railway\.app$/i;

// only the addresses the page's frame-src allows, with no path, query, port or login bolted on
const address = (text) => {
  try {
    const url = new URL((text ?? '').trim());
    if (
      url.protocol !== 'https:' ||
      !RAILWAY_HOST.test(url.hostname) ||
      url.port ||
      url.username ||
      url.password ||
      url.href !== `${url.origin}/`
    )
      return '';
    return url.origin;
  } catch {
    return '';
  }
};

function openPanel(bot) {
  const frame = document.createElement('iframe');
  frame.src = `${bot}/master`;
  frame.title = 'SamaTracker control panel';
  frame.allow = 'clipboard-write';
  frame.referrerPolicy = 'no-referrer';
  // the last one lets a start.gg or discord page opened from the panel work like any other tab
  frame.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox',
  );
  $('panel').append(frame);
}

function askForBot() {
  $('setup').hidden = false;
  $('save').onclick = () => {
    const bot = address($('bot').value);
    if (!bot) {
      $('err').textContent = 'That is not an https Railway address, like https://xxx.up.railway.app.';
      return;
    }
    localStorage.setItem('master_bot', bot);
    location.reload();
  };
}

const fromLink = address(new URLSearchParams(location.search).get('bot'));
if (fromLink) localStorage.setItem('master_bot', fromLink);
// the page's own bot wins, so a shared ?bot= link can't swap in a look-alike password page
const bot = address(document.body.dataset.bot) || address(localStorage.getItem('master_bot'));
if (bot) openPanel(bot);
else askForBot();
