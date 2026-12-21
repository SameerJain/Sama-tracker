// the master view's script, run in the owner's browser. master.js puts it in the page with toString, so it can't
// reach anything outside itself, and the test runs this same function against a fake document
export function masterScript(doc, win) {
  const $ = (id) => doc.getElementById(id);
  const esc = (text) => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // discord's option types the form handles
  const BOOLEAN = 5;
  const NUMBERS = [4, 10];
  // each /notification-settings list, the way its options describe it
  const PINGS = {
    calls: 'Their match gets called',
    next: 'Their next opponent is decided',
    streams: 'Their set goes on stream',
    registration: 'Registration reminders',
    dm_registration: 'A DM 1 hour before registration closes',
    dm_start: 'A DM 1 hour before the tournament starts',
  };
  // these only exist to ping people. run anywhere else they'd use up their cooldown with nobody pinged
  const DISCORD_ONLY = ['registration-warn', 'matchmaking search'];
  const CHECKS = {
    tournaments: 'Checked the tournaments.',
    reminders: 'Sent the registration reminders that were due, if any.',
    dms: 'Sent the 1-hour DMs that were due, if any.',
  };
  let pw = '';
  // some in-app browsers block storage, which only costs typing the password again
  try { pw = win.sessionStorage.getItem('master_pw') ?? ''; } catch { /* blocked */ }
  $('pw').value = pw;
  let snap = null;
  let loadId = 0;
  let people = new Map();
  let replies = 0;
  // the last command's answer. it goes under whatever ran it, a command's Run button or the overview section the button
  // is in. the overview is drawn again after each command, so spot remembers which section
  const out = $('out');
  let spot = 0;
  let confirming = '';
  const sections = () => [...$('view').querySelectorAll('section')];
  let typing = null;
  // the names each list offers and the ids they stand for, so a box can show a name
  let picks = {};
  // the command whose page is open, or '' for the overview
  let open = '';

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function say(text, bad) {
    $('msg').textContent = text;
    $('msg').className = bad ? 'err' : 'ok';
  }
  // the top line scrolls away, so a button's answer says it too
  function tell(text, bad) {
    say(text, bad);
    out.innerHTML = `<p class="${bad ? 'err' : 'mute'}">${esc(text)}</p>`;
  }

  async function api(path, body) {
    const headers = { Authorization: `Bearer ${pw}`, ...(body && { 'Content-Type': 'application/json' }) };
    const res = await win.fetch(path, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
    const data = await res.json().catch(() => ({}));
    if (res.status === 403) throw new Error('That password didn\'t work.');
    if (!res.ok) throw new Error(data.error || `Something went wrong on the bot's side (error ${res.status}).`);
    return data;
  }
  const act = (action, params, guildId = snap.current) => api('/api/master/action', { guildId, action, params });

  const nameOf = (list, id) => list.find((each) => each.id === id)?.name ?? id;
  const serverName = () => snap.servers.find((server) => server.id === snap.current)?.name ?? 'this server';
  const channelName = () => (snap.channelId ? nameOf(snap.channels, snap.channelId) : 'the bot channel');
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
      .replace(/^### (.*)$/gm, '<b>$1</b>')
      .replace(/^-# (.*)$/gm, '<small class="tiny">$1</small>');
  }

  // one reply: its text, cards and buttons. uploaded pictures come along as data, by the name the card uses
  function message(reply) {
    const picture = (url) => (url?.startsWith('attachment://') ? reply.files?.[url.slice(13)] : url);
    const img = (url, kind) => (picture(url) ? `<img class="${kind}" src="${esc(picture(url))}" alt="">` : '');
    // a number only, so nothing but a color can land in the style
    const color = (card) => ((Number(card.color) || 0x00338d) & 0xffffff).toString(16).padStart(6, '0');
    const cards = (reply.embeds ?? []).map((card) => `<div class="card" style="border-color:#${color(card)}">`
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

  // where an answer went: posted for everyone, or private the way discord would only show it to whoever ran it
  const where = (reply) => (reply.posted ? `<small class="where posted">Posted in #${esc(reply.posted)}</small>`
    : reply.private ? '<small class="where">Only you would see this in Discord</small>' : '');
  const answer = (title, reply) => `<div class="who"><b>${esc(title)}</b>${where(reply)}</div>${message(reply)}`;

  function show(title, messages) {
    const shown = messages.length ? messages : [{ content: 'Done.' }];
    const html = shown.map((reply) => `<div class="reply" data-reply="${replies++}">${answer(title, reply)}</div>`).join('');
    out.innerHTML = html + out.innerHTML;
    out.scrollIntoView({ block: 'nearest' });
  }

  // one box for an option, the way discord shows it: a list for choices, channels, roles and true or false
  function field(option) {
    const label = (inner) => `<label class="field"><span><code>${esc(option.name)}</code>${option.required ? ' <em>required</em>' : ''}</span>${inner}<small>${esc(option.description)}</small></label>`;
    const choose = (list) => label(`<select data-opt="${esc(option.name)}" data-type="${option.type}"><option value="">${option.required ? 'Pick one' : 'Optional'}</option>${
      list.map(([each, text]) => `<option value="${esc(each)}">${esc(text)}</option>`).join('')}</select>`);
    if (option.type === BOOLEAN) return choose([['true', 'True'], ['false', 'False']]);
    if (option.choices) return choose(option.choices.map((choice) => [choice.value, choice.name]));
    if (option.type === 7) return choose(snap.channels.filter((channel) => !option.channel_types || option.channel_types.includes(channel.type)).map((channel) => [channel.id, `#${channel.name}`]));
    if (option.type === 8) return choose(snap.roles.map((role) => [role.id, `@${role.name}`]));
    const number = NUMBERS.includes(option.type);
    const list = option.type === 6 ? 'people' : option.autocomplete && `ac-${option.name}`;
    const hint = option.type === 6 ? 'Discord name or start.gg tag'
      : option.type === 11 ? 'Link to a picture in Discord'
        : number && option.min_value !== undefined ? `${option.min_value} to ${option.max_value}` : '';
    return label(`<input data-opt="${esc(option.name)}" data-type="${option.type}" type="${number ? 'number' : 'text'}"${
      list ? ` list="${esc(list)}"` : ''}${hint ? ` placeholder="${esc(hint)}"` : ''}>${
      option.autocomplete ? `<datalist id="ac-${esc(option.name)}"></datalist>` : ''}`);
  }

  const commandOf = (name) => snap.commands.find((command) => command.name === name);
  // the page keeps every value as text, so each one goes back to its option's type before it's sent
  const typed = (name, values) => Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const type = commandOf(name).options.find((option) => option.name === key)?.type;
    return [key, type === BOOLEAN ? value === 'true' : NUMBERS.includes(type) ? Number(value) : value];
  }));

  // what the buttons on a command's page do, and which of them it gets
  function runNote() {
    const warn = (text) => `<p class="posts">${text}</p>`;
    if (snap.emergency?.killed) return warn('The bot is stopped. Only /sama-status works, and it answers only on this page.');
    if (snap.off.includes(open)) return warn('Turned off in this server, so it can\'t run in Discord. Turn it on under Features on the Overview page.');
    if (!snap.channelId) return warn('This server has no bot channel yet, so nothing can post in Discord. Pick one under Channels on the Overview page.');
    const who = `Runs as <b>${esc(snap.runsAs)}</b>, the bot's owner. Typed in Discord, it runs as whoever typed it.`;
    if (DISCORD_ONLY.includes(open)) return `<p class="about">${who} This one pings people, so it only runs in Discord.</p>`;
    const stats = snap.groups.stats.commands.includes(open) && snap.areaChannels?.stats;
    return `<p class="about">${who} <b>Run here</b> shows the answer only on this page. <b>Run in Discord</b> also posts it in #${
      esc(stats ? nameOf(snap.channels, stats) : channelName())}, unless the answer is private.</p>`;
  }

  // the sidebar: the overview, then every command in its group
  function nav() {
    const groups = new Map();
    for (const command of snap.commands) groups.set(command.area, [...(groups.get(command.area) ?? []), command]);
    const item = (name, text) => `<button class="item" data-open="${esc(name)}"${open === name ? ' aria-current="page"' : ''}>${text}</button>`;
    $('nav').innerHTML = item('', 'Overview')
      + [...groups].map(([area, list]) => `<h3>${esc(area)}</h3>${list.map((command) => item(command.name, `/${esc(command.name)}`)).join('')}`).join('');
  }

  // one command's page: what it does, its options and where to run it
  function openCommand(name) {
    const command = commandOf(name);
    open = name;
    picks = { people: picks.people };
    nav();
    const hide = (when) => (when ? ' hidden' : '');
    $('view').innerHTML = `<h2>/${esc(name)}</h2><p class="lead">${esc(command.description)}</p>${runNote()}<div id="opts"></div>`
      + `<div class="row"><button id="here"${hide(DISCORD_ONLY.includes(name))}>Run here</button>`
      + `<button id="run" class="primary"${hide(snap.off.includes(name))}>Run in Discord</button></div>`;
    out.innerHTML = '';
    $('view').append(out);
    const options = name === 'notification-settings' ? command.options.filter((option) => snap.notificationOptions.includes(option.name)) : command.options;
    $('opts').innerHTML = options.map(field).join('') || '<p class="mute">Nothing to fill in.</p>';
    $('here').onclick = () => once($('here'), () => run(name, readValues()));
    $('run').onclick = () => once($('run'), () => run(name, readValues(), tell, true));
    const boxes = [...$('opts').querySelectorAll('input')].filter((input) => input.getAttribute('list')?.startsWith('ac-'));
    boxes.forEach(suggest);
    $('opts').oninput = ({ target }) => {
      if (!boxes.includes(target)) return;
      win.clearTimeout(typing);
      // a picked name has nothing left to look up, and asking again would lose its id
      if (!picks[target.getAttribute('list')]?.has(target.value)) typing = win.setTimeout(() => suggest(target), 250);
    };
  }

  function readValues() {
    const values = {};
    for (const input of $('opts').querySelectorAll('[data-opt]')) {
      if (input.value !== '') values[input.dataset.opt] = picks[input.getAttribute('list')]?.get(input.value) ?? input.value;
    }
    return typed(open, values);
  }

  // a dropdown says what happened beside itself, so it runs with the top line only. nothing posts in discord unless
  // Run in Discord was pressed
  async function run(name, values, update = tell, discord = false) {
    update(`Running /${name}...`);
    try {
      const { messages } = await act('command', { name, values, discord });
      if (update === tell) {
        out.innerHTML = '';
        show(`/${name}`, messages);
      }
      const posted = messages.find((reply) => reply.posted)?.posted;
      say(posted ? `Posted /${name} in #${posted}.` : `Ran /${name}.`);
      await load(false);
      return messages;
    } catch (err) {
      return update(err.message, true);
    }
  }

  async function press(button) {
    say('Pressing the button...');
    try {
      const { messages } = await act('button', { customId: button.dataset.press });
      const home = button.closest('[data-reply]');
      // more and Are you sure change their own message, anything else answers with a new one
      const swapped = messages.find((reply) => reply.replaces);
      if (swapped && (swapped.content || swapped.embeds?.length)) home.innerHTML = answer(home.querySelector('b')?.textContent, swapped);
      const rest = messages.filter((reply) => !reply.replaces);
      if (rest.length) show('Button', rest);
      say('Done.');
    } catch (err) {
      show('Button', [{ content: err.message }]);
      return say(err.message, true);
    }
    await load(false);
  }

  // Post now: the latest automatic post of the picked kind, sent in its channel
  async function forcePost() {
    const type = $('force-type').value;
    const label = snap.switches[type];
    tell(`Posting ${label}...`);
    // the weekly ones look up every player, so this says how far along they are
    let busy = true;
    const timer = win.setInterval(async () => {
      const { sent, waiting } = await act('force-progress', { type }).catch(() => ({}));
      if (busy && sent) tell(`Posting ${label}... ${sent} of ${sent + waiting} start.gg lookups.`);
    }, 2000);
    try {
      const { sent } = await act('force', { type });
      busy = false;
      tell(sent ? `Posted ${label} in its channel.` : `Nothing to post for ${label} yet.`);
    } catch (err) {
      busy = false;
      tell(err.message, true);
    }
    win.clearInterval(timer);
    return load(false);
  }

  // fills a list with names. two people with the same name show their ids, so the wrong one can't go through
  function offer(list, choices) {
    const seen = new Set();
    const shared = new Set();
    for (const { name } of choices) (seen.has(name) ? shared : seen).add(name);
    picks[list] = new Map(choices.filter(({ name }) => !shared.has(name)).map(({ name, value }) => [name, value]));
    $(list).innerHTML = choices.map(({ name, value }) => (shared.has(name)
      ? `<option value="${esc(value)}">${esc(name)}</option>` : `<option value="${esc(name)}"></option>`)).join('');
  }

  // asks the bot's own autocomplete. each box starts with its first choices, and typing narrows them
  async function suggest(input) {
    const name = open;
    const { choices } = await act('autocomplete', { name, option: input.dataset.opt, value: input.value }).catch(() => ({ choices: [] }));
    if (open === name) offer(`ac-${input.dataset.opt}`, choices);
  }

  const section = (title, about, body) => `<section><h2>${esc(title)}</h2><p class="about">${about}</p>${body}</section>`;
  // each cell carries its column's name, which a phone shows above it once the rows stack
  const table = (heads, rows, empty) => (rows.length
    ? `<div class="scroll"><table><tr class="head">${heads.map((head) => `<th>${esc(head)}</th>`).join('')}</tr>${rows.map((row) => `<tr>${row.map((cell, i) => `<td${heads[i] ? ` data-label="${esc(heads[i])}"` : ''}>${cell}</td>`).join('')}</tr>`).join('')}</table></div>`
    : `<p class="mute">${empty}</p>`);
  const mute = (text) => `<span class="mute">${text}</span>`;
  const toggle = (type, key, label, on) => `<span class="switch"><label class="flip"><input type="checkbox" role="switch" aria-label="${esc(label)}" data-${type}-switch="${esc(key)}"${on ? ' checked' : ''}><span aria-hidden="true"></span></label><small role="status"></small></span>`;
  // a button that runs a command, with the rest of its data- attributes as the options, and one that opens its page
  const command = (name, label, options = {}) => `<button data-run="${esc(name)}"${
    Object.entries(options).map(([key, value]) => ` data-${key}="${esc(value)}"`).join('')}${/^(Remove|Stop)/.test(label) ? ' class="danger"' : ''}>${esc(label)}</button>`;
  const form = (name, label) => `<button data-open="${esc(name)}">${esc(label)}</button>`;
  const actions = (...buttons) => `<div class="row">${buttons.join('')}</div>`;
  const person = (id) => esc(people.get(id) ?? id);
  const profile = (player) => link(player.slug && `https://www.start.gg/${player.slug}`, esc(player.tag));

  // what's set up in this server, each part with what it means and the buttons that change it
  function overview() {
    const s = snap;
    const settings = s.settings;
    let html = `<h2>${esc(serverName())}</h2>`
      + `<dl><dt>Bot channel</dt><dd>${s.channelId ? `#${esc(channelName())}` : '<span class="warn">Not picked yet. Pick one under Channels.</span>'}</dd></dl>`;

    const railway = s.railwayProject ? `https://railway.com/project/${encodeURIComponent(s.railwayProject)}` : 'https://railway.com/dashboard';
    html += '<details><summary>Developer stats</summary><dl>'
      + `<dt>Server ID</dt><dd><code>${esc(s.current)}</code></dd>`
      + `<dt>Bot channel ID</dt><dd><code>${esc(s.channelId ?? 'Not set')}</code></dd>`
      + `<dt>Bot ID</dt><dd><code>${esc(s.botId ?? 'Offline')}</code></dd>`
      + `<dt>Members</dt><dd>${esc(s.memberCount ?? 'Unknown')}</dd>`
      + `<dt>Uptime</dt><dd>${Math.floor(s.uptime / 3600)}h ${Math.floor(s.uptime / 60) % 60}m</dd>`
      + `<dt>Deployment</dt><dd>${link(railway, 'Open Railway')}${s.deploy ? `<small>${esc(s.deploy.message ?? s.deploy.id)}</small>` : ''}</dd></dl></details>`;

    const emergency = s.emergency ?? { killed: false, awaiting: null };
    const [latest] = s.deployments ?? [];
    html += section('Emergency', `Kill the bot stops every command and automatic post on every server.${s.railwayReady ? ' Roll back returns to the version before this one.' : ''}`,
      `<dl><dt>Status</dt><dd>${emergency.killed ? '<b>Killed.</b> Nothing runs until you turn it back on.' : emergency.awaiting === 'rollback' ? 'Rolled back. Deploy latest returns to the newest version.' : 'Running'}</dd>`
      + (latest ? `<dt>Last deploy</dt><dd>${esc(new Date(latest.createdAt).toLocaleString())} (${esc(latest.status.toLowerCase())})</dd>` : '') + '</dl>'
      + (s.railwayReady ? '' : '<p class="mute">To roll back or restart from here, set <code>RAILWAY_TOKEN</code> in Railway.</p>')
      + (confirming ? `<div class="confirm" role="alert"><p>${confirming === 'kill'
        ? 'Kill the bot on every server? Commands and automatic posts stop until you turn it back on here.'
        : 'Roll back to the version before this one? Saved data stays. Deploy latest returns to the newest version.'}</p>
        <button data-emergency="${confirming}-confirm" class="danger">${confirming === 'kill' ? 'Confirm kill' : 'Confirm rollback'}</button>
        <button data-emergency="cancel">Cancel</button></div>` : '')
      + actions(`<button data-emergency="${emergency.killed ? 'restart' : 'kill-open'}" class="${emergency.killed ? 'primary' : 'danger'}">${emergency.killed ? 'Turn it back on' : 'Kill the bot'}</button>`,
        ...(s.railwayReady ? ['<button data-emergency="rollback-open">Roll back</button>',
          emergency.awaiting === 'rollback' ? '<button data-emergency="deploy" class="primary">Deploy latest</button>'
            : '<button data-emergency="restart-service">Restart the bot</button>'] : [])));

    // one row per feature: its commands with their /t-o feature-select switch, and its automatic posts with their
    // /t-o auto-posts and /t-o standings switches. a post's switch is also the default for every tracked tournament
    const features = s.features.map(({ label, group, posts = [] }) => {
      const names = group ? s.groups[group].commands : [];
      return [
        esc(label),
        group ? `${toggle('group', group, s.groups[group].label, !settings.commandsOff.includes(group))} ${
          names.map((name) => (/[A-Z]/.test(name) ? esc(name) : `<code>/${esc(name)}</code>`)).join(' ')}` : '',
        posts.length ? posts.map((key) => `${toggle('settings', key, s.switches[key], settings[key])} ${esc(s.switches[key])}<small>${esc(s.about[key])}</small>`).join('') : '',
      ];
    });
    const statReplyOptions = Object.entries(s.statReplyModes).map(([value, label]) => `<option value="${esc(value)}"${settings.statReplies === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
    html += section('Features', 'Switches save as soon as you flip them. Turning commands off hides them in Discord, and nothing you saved is lost.',
      '<h3>Server presets</h3><p class="about">Set many switches at once. You see what changes before it saves.</p>'
      + actions('<button data-preset="little">Little server</button>', '<button data-preset="big">Big server</button>')
      + '<div data-preset-details aria-live="polite"></div>'
      + table(['Feature', 'Commands', 'Automatic posts'], features, '')
      + `<dl><dt>Who sees stat answers</dt><dd><span class="switch"><select data-stat-replies aria-label="Who sees stat answers">${statReplyOptions}</select><small role="status"></small></span><small>/scout and /run are always private.</small></dd>`
      + `<dt>Who sees /help</dt><dd><span class="switch"><select data-help-replies aria-label="Who sees /help"><option value="public"${settings.privateHelp ? '' : ' selected'}>Everyone in the channel</option><option value="private"${settings.privateHelp ? ' selected' : ''}>Only the person who asked</option></select></span></dd>`
      + `<dt>Back online</dt><dd>${toggle('notice', 'backOnline', 'Back online', settings.backOnline !== false)}<small>Report downtime of 10 minutes or more, including on bot updates.</small></dd></dl>`);

    const textChannels = s.channels.filter((channel) => channel.type === 0 || channel.type === 5 || channel.type === undefined);
    const channelPicker = (attr, current, fallbackLabel) => `<span class="switch"><select ${attr}>${fallbackLabel ? `<option value=""${!current ? ' selected' : ''}>${esc(fallbackLabel)}</option>` : ''}${
      textChannels.map((channel) => `<option value="${esc(channel.id)}"${current === channel.id ? ' selected' : ''}>#${esc(channel.name)}</option>`).join('')}</select><small role="status"></small></span>`;
    const channelRows = [
      ['Main bot channel', 'Commands, plus anything below set to Same as main channel', channelPicker('data-main-channel aria-label="Main bot channel"', s.channelId, s.channelId ? '' : 'Not picked yet')],
      ['Bills and Sabres fan commands', '<code>/go-bills</code> and <code>/go-sabres</code>. Final scores still follow automatic posts.',
        `<span class="switch"><select data-sports-channel aria-label="Bills and Sabres fan commands"><option value="any"${settings.sportsMainOnly ? '' : ' selected'}>Any channel</option><option value="main"${settings.sportsMainOnly ? ' selected' : ''}>Main bot channel</option></select></span>`],
      ...Object.entries(s.channelAreas).map(([area, { label, about }]) => [
        esc(label), esc(about), channelPicker(`data-area-channel="${esc(area)}" aria-label="${esc(label)}"`, s.areaChannels?.[area] ?? '', 'Same as main channel'),
      ]),
    ];
    html += section('Channels', 'Choose where the bot posts and answers commands.',
      table(['Area', 'What goes there', 'Channel'], channelRows, '')
      + actions(command('t-o channels', 'Use the main channel for automatic posts and stats', { same: 'all' })));

    html += section('Auto-post settings', 'How automatic posts look and when they go out.',
      `<dl><dt>Threads</dt><dd>${esc(s.threadModes[settings.threads])}</dd>`
      + `<dt>Set result colors</dt><dd>${toggle('settings', 'set_colors', 'Set result colors', settings.setColors)}<small>Green for a win, red for a loss, gold when two tracked players meet.</small></dd>`
      + `<dt>Tournament starting</dt><dd>${esc(s.startingLists[settings.startingList])}<small>Who the post 1 hour before a tracked tournament lists. It doesn't go out if that's over ${esc(settings.startingMax)} people.</small></dd>`
      + `<dt>Discord events</dt><dd>${esc(settings.eventLength)} hours long when start.gg has no end time</dd>`
      + `<dt>Weekly recap and standings</dt><dd>${esc(DAYS[settings.recapDay])}s at ${esc(settings.recapTime)}, ${esc(settings.timezone)} time</dd>`
      + `<dt>Upcoming this week</dt><dd>${esc(DAYS[settings.upcomingDay])}s at ${esc(settings.upcomingTime)}, ${esc(settings.timezone)} time</dd>`
      + `<dt>Registration reminders</dt><dd>${esc(s.regReminderLabels[settings.regReminders] ?? '')}</dd>`
      + `<dt>Language</dt><dd>${settings.language === 'es' ? 'Spanish' : 'English'}</dd></dl>`
      + actions(form('t-o auto-posts', 'Change settings'), form('t-o schedule', 'Change schedule')));

    const players = Object.values(s.players);
    html += section(`Tracked players (${players.length})`, 'Their sets, streams and placements get posted from every tournament they enter.',
      table(['Player', 'Discord', ''], players.map((player) => [
        profile(player), player.discordId ? person(player.discordId) : mute('Not connected'),
        command('player-track remove', 'Stop tracking', { player: player.userId }),
      ]), 'Nobody yet.')
      + actions(form('player-track add', 'Track a player'), form('t-o cleanup', 'Untrack people who aren\'t in this server'))
      + '<details><summary>Track players in bulk</summary>'
      + '<p class="about">Find everyone at a tournament, or everyone in this server with Discord connected on start.gg. You see who before anyone is added.</p>'
      + actions('<input id="tournament-link" aria-label="Tournament link or slug" placeholder="start.gg/tournament/…">', '<button data-preview="tournament">Preview tournament</button>', '<button data-preview="server">Preview server members</button>')
      + '</details>');

    const tracked = s.tournaments.filter((tournament) => tournament.tracked);
    // how it got tracked: by a TO, or by an auto-track rule in /t-o auto-posts, which says which
    const how = ({ by, because }) => {
      if (by !== 'auto') return 'By a TO';
      return because?.name ? `Auto-tracked, its name has ${esc(because.name)}` : `Auto-tracked, ${plural(because?.players ?? 0, 'tracked player')} registered`;
    };
    html += section(`Tracked tournaments (${tracked.length})`, 'Every set at these gets posted, whoever is playing.',
      table(['Tournament', 'Starts', 'Tracked', 'Discord event', ''], tracked.map((tournament) => {
        const event = s.discordEvents[tournament.id];
        return [
          link(`https://www.start.gg/${tournament.slug}`, esc(tournament.name)),
          tournament.startAt ? esc(new Date(tournament.startAt * 1000).toLocaleString()) : mute('Not set'),
          how(tournament.tracked),
          event?.eventId && !event.gone ? 'Made' : mute('None'),
          command('t-o tournament remove', 'Stop tracking', { tournament: tournament.id }),
        ];
      }), 'None yet.')
      + `<dl><dt>Auto-track</dt><dd>${[
        settings.autoTrackNames.length ? `Names with ${esc(settings.autoTrackNames.join(', '))}` : '',
        settings.autoTrackPlayers ? `When ${plural(settings.autoTrackPlayers, 'tracked player')} register` : '',
      ].filter(Boolean).join(', or ') || mute('Off')}<small>Tracks tournaments your players enter by itself, unless one of its events has 128 or more people. To change it, fill in auto_track or auto_track_players.</small></dd></dl>`
      + actions(form('t-o tournament add', 'Track a tournament'), form('t-o auto-posts', 'Change auto-track'), form('t-o tournament event', 'Make a Discord event')));

    // the ones people miss: tracked players are in them, but only those players' sets post
    const now = Date.now() / 1000;
    const untracked = s.tournaments.filter((tournament) => !tournament.tracked && !tournament.resultsPosted
      && (tournament.userIds ?? []).length && now <= (tournament.endAt ?? tournament.startAt ?? 0));
    html += section(`Not tracked (${untracked.length})`, 'Tournaments your tracked players entered. Only their sets get posted. Track one to post every set.',
      table(['Tournament', 'Starts', 'Tracked players in it', ''], untracked.map((tournament) => [
        link(`https://www.start.gg/${tournament.slug}`, esc(tournament.name)),
        tournament.startAt ? esc(new Date(tournament.startAt * 1000).toLocaleString()) : mute('Not set'),
        (tournament.userIds ?? []).map((id) => s.players[id]?.tag).filter(Boolean).map(esc).join(', ') || mute('Nobody now'),
        command('t-o tournament add', 'Track it', { tournament: tournament.slug }),
      ]), 'None right now.'));

    html += section('Pings', 'Who gets pinged for what. People set their own with /notification-settings, and you can change anyone\'s.',
      table(['When', 'Who'], Object.entries(s.pings).filter(([kind]) => s.notificationOptions.includes(kind)).map(([kind, ids]) => [esc(PINGS[kind]), ids.map(person).join(', ') || mute('Nobody')]), '')
      + actions(form('notification-settings', 'Change someone\'s pings')));

    // its own thing, not a feature switch: the role picker and per-TO remove buttons run whatever the groups say
    html += section('TOs', 'TOs can change the bot\'s settings and who it tracks. Until there\'s a TO role, anyone with Manage Server can.',
      `<dl><dt>Role</dt><dd><span class="switch"><select data-to-role aria-label="TO role">${s.toRole.id ? '' : '<option value="">Not made yet</option>'}${
        s.roles.map((role) => `<option value="${esc(role.id)}"${s.toRole.id === role.id ? ' selected' : ''}>@${esc(role.name)}</option>`).join('')}</select><small role="status"></small></span>`
      + `<small>${s.toRole.id ? 'Picking a different role starts the list below over.' : 'Adding the first TO makes one, or pick a role here.'}</small></dd></dl>`
      + table(['TO', ''], s.toRole.members.map((id) => [person(id), command('t-o role remove', 'Remove', { user: id })]), 'None yet.')
      + actions(form('t-o role add', 'Add a TO'), command('t-o role list', 'Refresh this list')));

    const list = s.savedList;
    const listed = list.userIds.map((id) => s.players[id]).filter(Boolean).sort((a, b) => a.tag.localeCompare(b.tag));
    html += section(`${list.name ?? 'Saved list'} (${listed.length})`, 'A short list of tracked players. Turn on a switch and that post only covers them.',
      table(['Player', ''], listed.map((player) => [profile(player), command('t-o saved-list remove', 'Remove', { player: player.userId })]), 'Nobody on it yet.')
      + `<dl>${Object.entries(s.listPosts).map(([kind, label]) => `<dt>${esc(label)}</dt><dd>${toggle('list', kind, label + ' only cover the saved list', list.posts.includes(kind))}<small data-scope>${list.posts.includes(kind) ? 'Only the saved list' : 'Everyone tracked'}</small></dd>`).join('')}</dl>`
      + actions(form('t-o saved-list add', 'Add a player'), form('t-o saved-list settings', 'Rename it')));

    const watchlist = Object.values(s.slippi);
    html += section(`Slippi watchlist (${watchlist.length})`, 'Melee netplay players. Their rank changes and season wrap-ups get posted.',
      table(['Name', 'Code', 'Rank', 'Whose', ''], watchlist.map((entry) => [
        esc(entry.name), esc(entry.code), esc(entry.rank ?? ''), entry.discordId ? person(entry.discordId) : '',
        command('slippi remove', 'Remove', { player: entry.uid }),
      ]), 'Nobody yet.')
      + actions(form('slippi add', 'Add a connect code'), command('slippi leaderboard', 'Show the leaderboard')));

    html += section('Social links', 'What /socials shows.',
      table(['Name', 'Link', ''], s.socials.map((social) => [esc(social.name), link(social.url, esc(social.url)), command('t-o socials remove', 'Remove', { link: social.url })]), 'None yet.')
      + actions(form('t-o socials add', 'Add a link')));

    html += section('Matchmaking', 'Roles people give themselves to find games, and where their searches post.',
      table(['Game', 'Role', 'Searches post in'], [['ult', 'Ultimate'], ['melee', 'Melee']].map(([game, label]) => [
        label, s.matchmaking?.[game] ? `@${esc(nameOf(s.roles, s.matchmaking[game]))}` : mute('Made the first time someone asks for it'),
        s.matchmakingChannels?.[game] ? `#${esc(nameOf(s.channels, s.matchmakingChannels[game]))}` : mute('Wherever the search is run'),
      ]), '')
      + actions(form('matchmaking channel', 'Change where searches post')));

    const asked = [...(s.askHistory ?? [])].reverse();
    const asker = (entry) => esc(entry.name || people.get(entry.by) || entry.by || 'Someone');
    html += section(`Questions (${asked.length})`, 'What people asked the Smash helper here. Keeps the last 50, newest first.',
      `<details><summary>Show questions</summary>${table(['When', 'Who', 'Kind', 'Question', 'Answer'], asked.map((entry) => [
        esc(entry.at ? new Date(entry.at * 1000).toLocaleString() : ''),
        asker(entry),
        entry.kind === 'ask-me' ? '/ask-me' : '@mention',
        md(entry.question || ''),
        md(entry.answer || ''),
      ]), 'Nobody has asked anything yet.')}</details>`);

    html += section('Force a post', 'Posts the latest one of any kind right now, even if its switch is off. A weekly post counts as this week\'s.',
      actions(`<select id="force-type" aria-label="Which post">${Object.entries(s.switches).map(([type, label]) => `<option value="${esc(type)}">${esc(label)}</option>`).join('')}</select>`,
        '<button data-force>Post now</button>'));

    html += section('Run a check now', `The bot does these by itself every 5 minutes. Press one if you don't want to wait.${s.multi ? ' It covers every server.' : ''}`,
      actions('<button data-check="tournaments">Check tournaments</button>', '<button data-check="reminders">Send due registration reminders</button>', '<button data-check="dms">Send due 1-hour DMs</button>'));
    $('view').innerHTML = html;
    sections()[spot].append(out);
    applyStaged();
  }

  function openOverview() {
    open = '';
    out.innerHTML = '';
    nav();
    overview();
  }

  // a flip saves itself right away, in flip order. the staged map only holds each switch's place while its
  // save is in flight and across redraws, so navigating mid-save never flips it back from an old snapshot
  let staged = new Map();
  let stagedFor = null;
  let savingAll = false;
  let saveQueued = false;
  const switchOf = ({ type, key }) => type === 'settings' ? Boolean(snap.settings[key === 'set_colors' ? 'setColors' : key])
    : type === 'list' ? snap.savedList.posts.includes(key) : !snap.settings.commandsOff.includes(key);
  const stagedId = ({ type, key }) => `${type}:${key}`;
  const findSwitch = (type, key) => $('view').querySelector(`[data-${type}-switch="${key}"]`);
  const noteOf = (input, text) => { const small = input.closest('.switch')?.querySelector('small'); if (small) small.textContent = text; };
  const scopeOf = (input, on) => { const scope = input.closest('dd')?.querySelector('[data-scope]'); if (scope) scope.textContent = on ? 'Only the saved list' : 'Everyone tracked'; };

  function saveBar(note = '') {
    $('savebar').hidden = staged.size === 0;
    $('saveall').disabled = savingAll || staged.size === 0;
    $('savecount').textContent = note || (savingAll ? 'Saving…' : staged.size ? 'Not saved. Press Retry save.' : '');
  }

  function stage(input) {
    const { settingsSwitch: post, groupSwitch: group, listSwitch: list } = input.dataset;
    const entry = { type: group ? 'group' : list ? 'list' : 'settings', key: group || list || post, on: input.checked };
    // while a save is in flight the snapshot is stale, so a flip back to it still has to send after that save lands
    if (!savingAll && entry.on === switchOf(entry)) staged.delete(stagedId(entry));
    else { staged.set(stagedId(entry), entry); stagedFor = snap.current; }
    noteOf(input, staged.has(stagedId(entry)) ? 'Saving…' : '');
    if (entry.type === 'list') scopeOf(input, entry.on);
    saveBar();
    saveSoon();
  }

  // one save at a time, in flip order. flips made while one runs wait for the next pass
  function saveSoon() {
    if (savingAll) saveQueued = true;
    else saveAll();
  }

  function applyStaged() {
    for (const entry of staged.values()) {
      const input = findSwitch(entry.type, entry.key);
      if (!input) continue;
      input.checked = entry.on;
      noteOf(input, savingAll ? 'Saving…' : 'Not saved yet.');
      if (entry.type === 'list') scopeOf(input, entry.on);
    }
  }

  async function saveAll() {
    if (savingAll || !staged.size) return;
    savingAll = true;
    saveBar();
    const guildId = stagedFor ?? snap.current;
    const done = [];
    let failed = null;
    for (const entry of [...staged.values()]) {
      // flipped back (or again) while this batch runs: the newer flip sends its own pass instead
      if (staged.get(stagedId(entry)) !== entry) continue;
      if (entry.on === switchOf(entry)) { staged.delete(stagedId(entry)); continue; }
      const standings = entry.type === 'settings' && commandOf('t-o standings').options.some((option) => option.name === entry.key);
      const name = entry.type === 'group' ? 't-o feature-select' : entry.type === 'list' ? 't-o saved-list settings' : standings ? 't-o standings' : 't-o auto-posts';
      const values = entry.type === 'group' ? { group: entry.key, on: entry.on } : entry.type === 'list' ? { [entry.key]: entry.on ? 'list' : 'everyone' } : { [entry.key]: entry.on };
      // a 502/503/504 from the edge or a dropped connection can mean the save never arrived; setting
      // the same switch again is harmless, so one retry before it lands on the Retry button
      const send = async () => {
        for (let attempt = 0; ; attempt++) {
          try { return await act('command', { name, values, discord: false }, guildId); } catch (err) {
            const transient = /error 50[234]\b/.test(err.message) || err instanceof TypeError;
            if (!transient || attempt) throw err;
            await new Promise((resolve) => win.setTimeout(resolve, 500));
          }
        }
      };
      try {
        const { messages } = await send();
        done.push({ entry, messages });
        staged.delete(stagedId(entry));
      } catch (err) { failed = err; break; }
    }
    let refreshed = false;
    if (snap.current === guildId) {
      try {
        const data = await api(`/api/master/snapshot?guildId=${encodeURIComponent(guildId)}`);
        if (snap.current === guildId) { snap = data; refreshed = true; }
      } catch { /* keep the snapshot we have */ }
    }
    const notes = [];
    for (const { entry, messages } of done) {
      // without a fresh snapshot we can't tell a refusal from a save that landed, and retrying a blamed
      // switch would flip it back. the saved changes are already off the staged list either way
      if (!refreshed || snap.current !== guildId) break;
      if (switchOf(entry) !== entry.on) {
        staged.set(stagedId(entry), entry);
        notes.push({ ...entry, text: messages[0]?.content || 'The bot turned that back off.' });
      } else if (messages[1] && /command picker|lista de comandos/.test(messages[1].content)) notes.push({ ...entry, text: messages[1].content });
      // the background checks skip a server whose bot channel was never picked or got deleted
      else if (entry.type === 'settings' && entry.on && !snap.channels.some((channel) => channel.id === snap.channelId)) {
        notes.push({ ...entry, text: 'Saved, but nothing posts until you pick a main bot channel under Channels.' });
      }
    }
    savingAll = false;
    if (!open && snap.current === guildId) overview();
    for (const note of notes) { const input = findSwitch(note.type, note.key); if (input) noteOf(input, note.text); }
    saveBar(failed ? `Couldn't save everything. ${failed.message}` : '');
    const saidText = failed ? `Couldn't save everything. ${failed.message}` : notes[0]?.text || (done.length ? `Saved ${plural(done.length, 'change')}.` : '');
    if (saidText) say(saidText, Boolean(failed || notes.length));
    // flips that came in while this ran get their own pass, unless this one broke off
    if (saveQueued) { saveQueued = false; if (staged.size && !failed) return saveAll(); }
  }

  // the bot can turn a dropdown's change down, like a channel it can't post in. the dropdown then goes back to
  // what's saved with the reason beside it. one that saved can still say a permission is missing there
  async function pick(selector, name, values, saved) {
    const before = snap;
    const messages = await run(name, values, say);
    const answered = messages && snap !== before;
    if (snap.current !== before.current) return;
    const missing = messages?.flatMap(({ content }) => content.match(/^-# (Without|Sin) .+/gm) ?? []).map((line) => line.slice(3)).join(' ');
    if (answered && saved() && !missing) return;
    // a request that failed has already said why
    if (answered) say((saved() ? missing : messages[0].content).replace(/<#(\d+)>/g, (_, id) => `#${nameOf(snap.channels, id)}`), true);
    if (open !== '') return;
    overview();
    $('view').querySelector(selector).closest('.switch').querySelector('small').textContent = $('msg').textContent;
  }

  const statRepliesChanged = ({ value }) => pick('[data-stat-replies]', 't-o feature-select', { stat_replies: value }, () => snap.settings.statReplies === value);
  const toRoleChanged = ({ value }) => { if (value) pick('[data-to-role]', 't-o role set', { role: value }, () => snap.toRole.id === value); };

  async function savePicker(input, action, params, message) {
    const server = snap.current;
    input.disabled = true;
    try {
      await act(action, params);
      if (snap.current === server) say(message);
    } catch (err) {
      if (snap.current === server) say(err.message, true);
    }
    if (snap.current === server) await load(false);
  }

  function mainChannelChanged({ value }) {
    if (value) pick('[data-main-channel]', 't-o auto-posts', { channel: value }, () => snap.channelId === value);
  }

  function areaChannelChanged({ value, dataset: { areaChannel: area } }) {
    // picking the main channel saves as same as main, so this goes by where the area ends up
    pick(`[data-area-channel="${area}"]`, 't-o channels', value ? { [area]: value } : { same: area }, () => (snap.areaChannels?.[area] ?? snap.channelId) === (value || snap.channelId));
  }

  // on a phone the command list folds away behind the Commands button
  function showMenu(on) {
    $('layout').classList.toggle('menu-open', on);
    $('menu').setAttribute('aria-expanded', String(on));
  }

  // the emergency section's buttons. kill and rollback ask first; deploy latest only shows once a rollback is
  // under way, and sends the newest commit, so it undoes the rollback instead of restarting the old one
  async function emergencyOp(op) {
    const server = snap.current;
    if (op.endsWith('-open') || op === 'cancel') {
      confirming = op === 'cancel' ? '' : op.split('-')[0];
      return overview();
    }
    op = op.replace('-confirm', '');
    confirming = '';
    say('Working...');
    try {
      await act('emergency', { op, confirmed: true });
      if (snap.current !== server) return;
      say(op === 'kill' ? 'Bot killed. Nothing runs until you turn it back on.'
        : op === 'restart' ? 'The bot is back on.'
        : op === 'deploy' ? 'Deploying the latest version. This page can stop working for a minute.'
        : op === 'restart-service' ? 'Restarting the bot. This page can stop working for a minute.'
        : 'Rolling back. This page can stop working for a minute.');
    } catch (err) {
      say(err.message, true);
    }
    return load(false);
  }

  function previewPreset(key) {
    const preset = snap.presets[key];
    const lines = [];
    for (const [group, on] of Object.entries(preset.groups)) {
      if (on === snap.settings.commandsOff.includes(group)) lines.push([snap.groups[group].label, on ? 'On' : 'Off']);
    }
    for (const [post, on] of Object.entries(preset.posts)) {
      if (on !== snap.settings[post]) lines.push([snap.switches[post], on ? 'On' : 'Off']);
    }
    if (preset.statReplies !== snap.settings.statReplies) lines.push(['Who sees stat answers', snap.statReplyModes[preset.statReplies]]);
    if (preset.startingList !== snap.settings.startingList) lines.push(['Tournament starting list', snap.startingLists[preset.startingList]]);
    const summary = key === 'little'
      ? 'For following friends: their sets, placements and a weekly recap.'
      : 'For a big community: registration reminders and top 8s, without player tracking or a post for every set. Stat answers stay private.';
    out.innerHTML = `<p><b>Apply ${esc(preset.name)} to ${esc(serverName())}?</b></p><p>${summary}</p>`
      + (lines.length ? table(['What changes', 'New setting'], lines.map((row) => row.map(esc)), '') : '<p>Already using these settings.</p>')
      + actions(`<button class="primary" data-apply-preset="${key}">Confirm ${esc(preset.name)}</button>`, '<button data-preset="cancel">Cancel</button>');
  }

  // a button stays greyed out until what it started is done, so a double click can't run it twice
  async function once(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      return await work();
    } finally {
      button.disabled = false;
    }
  }

  function clicked(event) {
    const button = event.target.closest('[data-open],[data-run],[data-check],[data-force],[data-preview],[data-track],[data-emergency],[data-preset],[data-apply-preset]');
    if (!button) return;
    if (button.hasAttribute('data-open')) {
      showMenu(false);
      win.scrollTo?.(0, 0);
      return button.dataset.open ? openCommand(button.dataset.open) : openOverview();
    }
    return once(button, () => use(button));
  }

  async function use(button) {
    const { run: name, check, emergency, ...values } = button.dataset;
    const home = button.closest('section');
    spot = sections().indexOf(home);
    home.append(out);
    if (emergency) return emergencyOp(emergency);
    if (button.hasAttribute('data-force')) return forcePost();
    if (name) return run(name, typed(name, values));
    const { preview, track, preset, applyPreset } = button.dataset;
    if (preset || applyPreset) {
      $('view').querySelector('[data-preset-details]').append(out);
      if (preset === 'cancel') { out.innerHTML = ''; return; }
      if (savingAll || staged.size) return tell('Finish saving the switches before applying a preset.', true);
      if (preset) return previewPreset(preset);
    }
    const server = snap.current;
    tell('Checking...');
    try {
      if (applyPreset) {
        tell('Applying settings…');
        const { registered } = await act('apply-preset', { preset: applyPreset, confirmed: true }, server);
        if (snap.current !== server) return;
        await load(false);
        if (snap.current !== server || open) return;
        $('view').querySelector('[data-preset-details]').append(out);
        return tell(registered ? `Applied ${snap.presets[applyPreset].name} to ${serverName()}.` : 'Settings saved. Discord rejected the command list. Apply the preset again to retry.', !registered);
      }
      if (preview) {
        const batch = await act('preview-tracking', { source: preview, tournament: $('tournament-link').value });
        if (snap.current !== server) return;
        const { name, total, matched, adding, tags, token } = batch;
        tell(`${name} · ${matched} matched${total == null ? '' : ` out of ${total}`}. ${matched - adding} already tracked. ${adding} to add to ${serverName()}.`);
        if (adding) out.innerHTML += `<p>${esc(tags.join(', '))}${adding > tags.length ? '…' : ''}</p><button data-track="${esc(token)}">Track ${plural(adding, 'player')}</button>`;
        return;
      }
      if (track) {
        const { added } = await act('track-players', { token: track });
        if (snap.current !== server) return;
        tell(`Added ${plural(added, 'player')} to ${serverName()}.`);
        return load(false);
      }
      await act('check', { name: check });
      tell(CHECKS[check]);
    } catch (err) {
      tell(err.message, true);
    }
  }

  // fresh is a new server, or the first load: back to its overview, since its channels and roles differ
  async function load(fresh = true) {
    pw = $('pw').value;
    try { win.sessionStorage.setItem('master_pw', pw); } catch { /* blocked */ }
    const picked = $('guild').value;
    const id = ++loadId;
    if (fresh) say('Opening...');
    try {
      const data = await api(`/api/master/snapshot${picked ? `?guildId=${encodeURIComponent(picked)}` : ''}`);
      if (id !== loadId) return;
      snap = data;
    } catch (err) {
      if (id !== loadId) return;
      $('signin').hidden = false;
      return say(err.message, true);
    }
    // staged switches belong to the server they were flipped in
    if (stagedFor !== null && stagedFor !== snap.current) { staged.clear(); stagedFor = null; }
    confirming = '';
    saveBar();
    $('signin').hidden = true;
    $('intro').hidden = true;
    $('server').hidden = false;
    $('layout').hidden = false;
    $('menu').hidden = false;
    $('lock').hidden = false;
    $('guild').innerHTML = snap.servers.map((server) => `<option value="${esc(server.id)}"${server.id === snap.current ? ' selected' : ''}>${esc(server.name)}</option>`).join('') || '<option value="">This server</option>';
    $('guild').value = snap.current ?? '';
    people = new Map([
      ...(snap.members ?? []).map((member) => [member.id, member.name]),
      ...Object.entries(snap.links).map(([id, player]) => [id, player.tag]),
      ...Object.values(snap.players).filter((player) => player.discordId).map((player) => [player.discordId, player.tag]),
    ]);
    offer('people', [...people].map(([value, name]) => ({ name, value })));
    if (fresh) {
      openOverview();
      say(`Opened ${serverName()}.`);
    } else if (open === '') {
      overview();
    }
  }

  $('load').onclick = () => load();
  $('saveall').onclick = saveAll;
  $('menu').onclick = () => showMenu(!$('layout').classList.contains('menu-open'));
  // forgets the password in this tab, for a shared phone or computer
  $('lock').onclick = () => {
    try { win.sessionStorage.removeItem('master_pw'); } catch { /* blocked */ }
    win.location.reload();
  };
  $('guild').onchange = () => load();
  $('pw').onkeydown = (event) => { if (event.key === 'Enter') load(); };
  $('nav').onclick = clicked;
  $('view').onclick = clicked;
  $('view').onchange = (event) => {
    const input = event.target.closest('[role="switch"]');
    if (input?.dataset.noticeSwitch === 'backOnline') return savePicker(input, 'back-online', { on: input.checked }, 'Saved Back online notices.');
    if (input) stage(input);
    const statReplies = event.target.closest('[data-stat-replies]');
    if (statReplies) statRepliesChanged(statReplies);
    const helpReplies = event.target.closest('[data-help-replies]');
    if (helpReplies) savePicker(helpReplies, 'help-replies', { visibility: helpReplies.value }, 'Saved who sees /help.');
    const sportsChannel = event.target.closest('[data-sports-channel]');
    if (sportsChannel) savePicker(sportsChannel, 'sports-channel', { channel: sportsChannel.value }, 'Saved the channel for Bills and Sabres fan commands.');
    const mainChannel = event.target.closest('[data-main-channel]');
    if (mainChannel) mainChannelChanged(mainChannel);
    const areaChannel = event.target.closest('[data-area-channel]');
    if (areaChannel) areaChannelChanged(areaChannel);
    const toRole = event.target.closest('[data-to-role]');
    if (toRole) toRoleChanged(toRole);
  };
  out.onclick = (event) => {
    const button = event.target.closest('[data-press]');
    if (button) once(button, () => press(button));
  };
  if (pw) load();
}
