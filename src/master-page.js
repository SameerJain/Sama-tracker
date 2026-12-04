// the master view's script, run in the owner's browser. master.js puts it in the page with toString, so it can't
// reach anything outside itself, and the test runs this same function against a fake document
export function masterScript(doc, win) {
  const $ = (id) => doc.getElementById(id);
  const esc = (text) => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // discord's option types the form handles
  const BOOLEAN = 5;
  const NUMBERS = [4, 10];
  let pw = '';
  // some in-app browsers block storage, which only costs typing the password again
  try { pw = win.sessionStorage.getItem('master_pw') ?? ''; } catch { /* blocked */ }
  $('pw').value = pw;
  let snap = null;
  let people = new Map();
  let replies = 0;
  let typing = null;

  function say(text, bad) {
    $('msg').textContent = text;
    $('msg').className = bad ? 'err' : 'ok';
  }

  async function api(path, body) {
    const headers = { Authorization: `Bearer ${pw}`, ...(body && { 'Content-Type': 'application/json' }) };
    const res = await win.fetch(path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `http ${res.status}`);
    return data;
  }
  const act = (action, params) => api('/api/master/action', { guildId: $('guild').value || undefined, action, params });

  const nameOf = (list, id) => list.find((each) => each.id === id)?.name ?? id;
  const href = (url) => (/^https?:\/\//.test(url ?? '') ? url : null);
  const link = (url, text) => (href(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);

  // discord's markdown, mentions and timestamps, enough to read a reply. escaped first, so nothing in it is markup
  function md(text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/&lt;t:(\d+)(?::\w)?&gt;/g, (_, at) => new Date(at * 1000).toLocaleString())
      .replace(/&lt;#(\d+)&gt;/g, (_, id) => `#${esc(nameOf(snap.channels, id))}`)
      .replace(/&lt;@&amp;(\d+)&gt;/g, (_, id) => `@${esc(nameOf(snap.roles, id))}`)
      .replace(/&lt;@!?(\d+)&gt;/g, (_, id) => `@${esc(people.get(id) ?? id)}`)
      .replace(/^-# (.*)$/gm, '<small class="tiny">$1</small>');
  }

  // one reply: its text, cards and buttons. uploaded pictures come along as data, by the name the card uses
  function message(reply) {
    const picture = (url) => (url?.startsWith('attachment://') ? reply.files?.[url.slice(13)] : url);
    const img = (url, kind) => (picture(url) ? `<img class="${kind}" src="${esc(picture(url))}" alt="">` : '');
    const cards = (reply.embeds ?? []).map((card) => `<div class="card" style="border-left-color:#${(card.color ?? 0x00338d).toString(16).padStart(6, '0')}">`
      + img(card.thumbnail?.url, 'thumb')
      + (card.author?.name ? `<div class="mute">${esc(card.author.name)}</div>` : '')
      + (card.title ? `<b>${link(card.url, md(card.title))}</b>` : '')
      + (card.description ? `<div>${md(card.description)}</div>` : '')
      + (card.fields ?? []).map((field) => `<div class="field"><b>${md(field.name)}</b>\n${md(field.value)}</div>`).join('')
      + img(card.image?.url, 'big')
      + (card.footer?.text ? `<small class="tiny">${esc(card.footer.text)}</small>` : '')
      + '</div>').join('');
    const buttons = (reply.buttons ?? []).map((button) => (button.url
      ? `<a class="button" href="${esc(href(button.url))}" target="_blank" rel="noopener noreferrer">${esc(button.label)}</a>`
      : `<button data-press="${esc(button.customId)}"${button.disabled ? ' disabled' : ''}>${esc(button.label)}</button>`)).join(' ');
    return (reply.content ? `<div>${md(reply.content)}</div>` : '') + cards + (buttons ? `<div class="row">${buttons}</div>` : '');
  }

  function show(title, messages) {
    const shown = messages.length ? messages : [{ content: 'Done, with no reply.' }];
    const html = shown.map((reply) => `<div class="reply" data-reply="${replies++}"><div class="who">${esc(title)}</div>${message(reply)}</div>`).join('');
    $('out').innerHTML = html + $('out').innerHTML;
    // a dashboard button's answer lands up here, out of sight
    $('app').scrollIntoView();
  }

  // one input for an option, the way discord shows it: a list for choices, channels, roles and on or off
  function field(option, value = '') {
    const label = (inner) => `<label>${esc(option.name)}${option.required ? ' *' : ''}${inner}<small>${esc(option.description)}</small></label>`;
    const choose = (list) => label(`<select data-opt="${esc(option.name)}" data-type="${option.type}"><option value=""></option>${
      list.map(([each, text]) => `<option value="${esc(each)}"${String(each) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`);
    if (option.type === BOOLEAN) return choose([['true', 'True'], ['false', 'False']]);
    if (option.choices) return choose(option.choices.map((choice) => [choice.value, choice.name]));
    if (option.type === 7) return choose(snap.channels.filter((channel) => !option.channel_types || option.channel_types.includes(channel.type)).map((channel) => [channel.id, `#${channel.name}`]));
    if (option.type === 8) return choose(snap.roles.map((role) => [role.id, `@${role.name}`]));
    if (option.type === 11) return label('<input disabled placeholder="only in Discord">');
    const list = option.type === 6 ? 'people' : option.autocomplete && `ac-${option.name}`;
    return label(`<input data-opt="${esc(option.name)}" data-type="${option.type}" type="${NUMBERS.includes(option.type) ? 'number' : 'text'}"${
      list ? ` list="${esc(list)}"` : ''}${option.type === 6 ? ' placeholder="Discord id"' : ''} value="${esc(value)}">${
      option.autocomplete ? `<datalist id="ac-${esc(option.name)}"></datalist>` : ''}`);
  }

  const commandOf = (name) => snap.commands.find((command) => command.name === name);

  function showForm(name, values = {}) {
    const command = commandOf(name);
    $('cmd').value = name;
    $('about').textContent = command.description;
    $('opts').innerHTML = command.options.map((option) => field(option, values[option.name])).join('') || '<span class="mute">No options.</span>';
  }

  function readValues() {
    const values = {};
    for (const input of $('opts').querySelectorAll('[data-opt]')) {
      if (input.value === '') continue;
      const type = Number(input.dataset.type);
      values[input.dataset.opt] = type === BOOLEAN ? input.value === 'true' : NUMBERS.includes(type) ? Number(input.value) : input.value;
    }
    return values;
  }

  async function run(name, values) {
    say(`Running /${name}...`);
    try {
      const out = await act('command', { name, values });
      show(`/${name}`, out.messages);
      say(`Ran /${name}.`);
    } catch (err) {
      return say(err.message, true);
    }
    await load(false);
  }

  async function press(button) {
    say('Pressing...');
    try {
      const out = await act('button', { customId: button.dataset.press });
      const home = button.closest('[data-reply]');
      // more and Are you sure change their own message, anything else answers with a new one
      const swapped = out.messages.find((reply) => reply.replaces);
      if (swapped && (swapped.content || swapped.embeds?.length)) home.innerHTML = `<div class="who">${esc(home.querySelector('.who')?.textContent)}</div>${message(swapped)}`;
      const rest = out.messages.filter((reply) => !reply.replaces);
      if (rest.length) show('button', rest);
      say('Done.');
    } catch (err) {
      return say(err.message, true);
    }
    await load(false);
  }

  // asks the bot's own autocomplete, a moment after the typing stops
  function suggest(input) {
    win.clearTimeout(typing);
    typing = win.setTimeout(async () => {
      const out = await act('autocomplete', { name: $('cmd').value, option: input.dataset.opt, value: input.value }).catch(() => ({ choices: [] }));
      $(`ac-${input.dataset.opt}`).innerHTML = out.choices.map((choice) => `<option value="${esc(choice.value)}">${esc(choice.name)}</option>`).join('');
    }, 250);
  }

  function buildRun() {
    $('app').innerHTML = `<section class="wide"><h2>run a command</h2><div class="row"><select id="cmd" aria-label="command">${
      snap.commands.map((command) => `<option value="${esc(command.name)}">/${esc(command.name)}</option>`).join('')}</select></div>`
      + '<p id="about" class="mute"></p><div id="opts"></div><div class="row"><button id="run" class="primary">run</button>'
      + '<small class="tiny">Runs as the bot\'s owner with the same checks as Discord. The reply shows here, not in Discord, but what it changes, like tracking, roles and events, is real.</small></div><div id="out"></div></section>';
    $('cmd').onchange = () => showForm($('cmd').value);
    $('run').onclick = () => run($('cmd').value, readValues());
    $('opts').oninput = (event) => { if (event.target.getAttribute('list')?.startsWith('ac-')) suggest(event.target); };
    $('out').onclick = (event) => {
      const button = event.target.closest('[data-press]');
      if (button) press(button);
    };
    showForm(snap.commands[0].name);
  }

  const section = (title, body, wide) => `<section${wide ? ' class="wide"' : ''}><h2>${esc(title)}</h2>${body}</section>`;
  const table = (heads, rows) => (rows.length
    ? `<div class="scroll"><table><tr>${heads.map((head) => `<th>${esc(head)}</th>`).join('')}</tr>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table></div>`
    : '<p class="mute">None yet.</p>');
  const pill = (on) => `<span class="pill ${on ? 'on' : 'off'}">${on ? 'on' : 'off'}</span>`;
  // a button that runs a command, or with fill, opens its form. the rest of its data- attributes are the options
  const command = (name, label, options = {}, fill = false) => `<button data-${fill ? 'fill' : 'run'}="${esc(name)}"${
    Object.entries(options).map(([key, value]) => ` data-${key}="${esc(value)}"`).join('')}${/remove|stop/.test(label) ? ' class="danger"' : ''}>${esc(label)}</button>`;
  const fill = (name, label, options) => command(name, label, options, true);
  const person = (id) => esc(people.get(id) ?? id);
  // where one of a player's posts is at, and the /track posts button that flips it. saved without the field counts as on
  const flip = (player, field, option) => {
    const next = player[field] === false ? 'on' : 'off';
    return `${pill(next === 'off')} ${command('track posts', `turn ${next}`, { player: player.userId, [option]: next })}`;
  };
  const profile = (player) => link(player.slug && `https://www.start.gg/${player.slug}`, esc(player.tag));

  function dash() {
    const s = snap;
    const settings = s.settings;
    const switches = Object.entries(settings).filter(([key, on]) => typeof on === 'boolean' && key !== 'setColors');
    let html = section('settings', `<div class="row">${switches.map(([key, on]) => `${esc(key)} ${pill(on)}`).join(' ')}</div>`
      + `<p class="mute">posts channel ${s.channelId ? `#${esc(nameOf(s.channels, s.channelId))}` : 'not set'} · threads ${esc(settings.threads)} · set colors ${pill(settings.setColors)} · event hours ${esc(settings.eventLength)} · language ${esc(settings.language ?? 'en')} · recap ${esc(DAYS[settings.recapDay])} ${esc(settings.recapTime)} ${esc(settings.timezone)}</p>`
      + `<div class="row">${fill('t-o settings', 'change settings')}</div>`, true);

    const players = Object.values(s.players);
    html += section(`tracked players (${players.length})`, `<div class="row">${fill('track add', 'track someone')}${fill('t-o cleanup', 'clean up the list')}</div>`
      + table(['tag', 'discord', 'set results', 'stream alerts', ''], players.map((player) => [
        profile(player), player.discordId ? person(player.discordId) : '<span class="mute">none</span>',
        flip(player, 'setResults', 'sets'),
        flip(player, 'streamAlerts', 'stream'),
        command('track remove', 'remove', { player: player.userId }),
      ])), true);

    const tracked = Object.values(s.tournaments).filter((tournament) => tournament.tracked);
    html += section(`tracked tournaments (${tracked.length})`, `<div class="row">${fill('t-o tournament add', 'track a tournament')}${fill('t-o tournament event', 'make a Discord event')}${command('t-o tournament list', 'list them')}</div>`
      + table(['name', 'starts', 'its own settings', 'discord event', ''], tracked.map((tournament) => {
        const own = Object.entries(tournament.tracked.posts ?? {}).map(([kind, on]) => `${esc(kind)} ${pill(on)}`).join(' ');
        const event = s.discordEvents[tournament.id];
        return [
          link(`https://www.start.gg/${tournament.slug}`, esc(tournament.name)),
          tournament.startAt ? esc(new Date(tournament.startAt * 1000).toLocaleString()) : '?',
          (own || '<span class="mute">follows settings</span>') + (tournament.tracked.schedule ? ` · reminders ${esc(tournament.tracked.schedule.join('h, '))}h` : ''),
          event?.eventId && !event.gone ? 'yes' : '<span class="mute">no</span>',
          `${fill('t-o tournament posts', 'posts', { tournament: tournament.id })} ${command('t-o tournament remove', 'stop', { tournament: tournament.id })}`,
        ];
      })), true);

    const pings = Object.entries(s.pings);
    html += section('pings', table(['ping', 'who'], pings.map(([kind, ids]) => [esc(kind), ids.map(person).join(', ') || '<span class="mute">nobody</span>']))
      + `<div class="row">${fill('notify', 'change someone\'s pings')}</div>`);

    html += section('TOs', `<p>role ${s.toRole.id ? `@${esc(nameOf(s.roles, s.toRole.id))}` : '<span class="mute">not made yet</span>'}</p><p>${s.toRole.members.map(person).join(', ') || '<span class="mute">none seen yet</span>'}</p>`
      + `<div class="row">${fill('t-o role add', 'add a TO')}${fill('t-o role remove', 'remove a TO')}${fill('t-o role set', 'use another role')}</div>`);

    const watchlist = Object.values(s.slippi);
    html += section(`Slippi watchlist (${watchlist.length})`, table(['name', 'code', 'rank', 'whose', ''], watchlist.map((entry) => [
      esc(entry.name), esc(entry.code), esc(entry.rank ?? ''), entry.discordId ? person(entry.discordId) : '',
      command('slippi remove', 'remove', { player: entry.uid }),
    ])) + `<div class="row">${fill('slippi add', 'add a code')}${command('slippi leaderboard', 'leaderboard')}</div>`);

    const links = Object.entries(s.links);
    html += section(`linked (${links.length})`, table(['discord', 'start.gg'], links.map(([id, player]) => [person(id), profile(player)])));

    html += section('socials', table(['name', 'link'], s.socials.map((social) => [esc(social.name), link(social.url, esc(social.url))]))
      + `<div class="row">${fill('socials_edit add', 'add a link')}${fill('socials_edit remove', 'remove a link')}</div>`);

    html += section('matchmaking', table(['game', 'role', 'searches post in'], ['ult', 'melee'].map((game) => [
      esc(game), s.matchmaking?.[game] ? `@${esc(nameOf(s.roles, s.matchmaking[game]))}` : '<span class="mute">not made yet</span>',
      s.matchmakingChannels?.[game] ? `#${esc(nameOf(s.channels, s.matchmakingChannels[game]))}` : '<span class="mute">where the command runs</span>',
    ])) + `<div class="row">${fill('matchmaking channel', 'change a channel')}</div>`);

    html += section('checks', `<div class="row"><button data-check="tournaments">run the tournament check</button><button data-check="reminders">send due reg reminders</button><button data-check="dms">send due 1-hour DMs</button></div>`
      + `<p class="mute">The same checks the bot runs on its own every 15 minutes. ${Object.keys(s.threads).length} threads, ${Object.keys(s.discordEvents).length} Discord events, ${s.buttons.length + s.nextPosts.length + s.resultPosts.length + s.callPosts.length} posts still watched.</p>`);
    $('dash').innerHTML = html;
  }

  async function clicked(event) {
    const button = event.target.closest('[data-run],[data-fill],[data-check]');
    if (!button) return;
    const { run: name, fill: form, check, ...values } = button.dataset;
    if (form) {
      showForm(form, values);
      return $('app').scrollIntoView();
    }
    if (name) return run(name, values);
    try {
      await act('check', { name: check });
      say(`Ran the ${check} check.`);
    } catch (err) {
      say(err.message, true);
    }
  }

  // rebuild makes the command form again, for a new server whose channels and roles differ
  async function load(rebuild = true) {
    pw = $('pw').value;
    try { win.sessionStorage.setItem('master_pw', pw); } catch { /* blocked */ }
    const picked = $('guild').value;
    try {
      snap = await api(`/api/master/snapshot${picked ? `?guildId=${encodeURIComponent(picked)}` : ''}`);
    } catch (err) {
      return say(err.message, true);
    }
    $('guild').innerHTML = snap.servers.map((server) => `<option value="${esc(server.id)}"${server.id === snap.current ? ' selected' : ''}>${esc(server.name)}</option>`).join('') || '<option value="">single server</option>';
    $('guild').value = snap.current ?? '';
    people = new Map([
      ...Object.entries(snap.links).map(([id, player]) => [id, player.tag]),
      ...Object.values(snap.players).filter((player) => player.discordId).map((player) => [player.discordId, player.tag]),
    ]);
    $('people').innerHTML = [...people].map(([id, tag]) => `<option value="${esc(id)}">${esc(tag)}</option>`).join('');
    if (rebuild) buildRun();
    dash();
    if (rebuild) say(`Loaded ${snap.servers.find((server) => server.id === snap.current)?.name ?? 'the server'}.`);
  }

  $('load').onclick = () => load();
  $('guild').onchange = () => load();
  $('pw').onkeydown = (event) => { if (event.key === 'Enter') load(); };
  $('dash').onclick = clicked;
  if (pw) load();
}
