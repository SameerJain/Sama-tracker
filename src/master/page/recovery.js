const $ = (id) => document.getElementById(id);

// the key is traded for a login that lasts an hour, and never kept here
async function logIn() {
  const response = await window
    .fetch('/api/recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: $('key').value }),
    })
    .catch(() => null);
  if (response?.ok) return window.location.replace('/admin');
  const { error } = (await response?.json().catch(() => null)) ?? {};
  $('said').textContent = error ?? "Can't reach the bot. It may be restarting, so try again in a minute.";
}

$('recovery').onsubmit = (event) => {
  event.preventDefault();
  return logIn();
};
