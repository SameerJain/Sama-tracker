// the master view's script, run in the owner's browser. master.js puts it in the page with toString, so it can't
// reach anything outside itself, and the test runs this same function against a fake document
export function masterScript(doc, win) {
  const $ = (id) => doc.getElementById(id);
  const esc = (text) => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  // discord's option types the form handles
  const BOOLEAN = 5;
  const NUMBERS = [4, 10];
  // each /get-roles list, the way its options describe it
  const PINGS = {
    calls: 'Their match gets called',
    next: 'Their next opponent is decided',
    streams: 'Their set goes on stream',
    registration: 'Registration reminders',
    dm_registration: 'A DM 1 hour before registration closes',
    dm_start: 'A DM 1 hour before the tournament starts',
  };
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
  let people = new Map();
  let replies = 0;
  let typing = null;
  // the command whose page is open, or '' for the overview
  let open = '';

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function say(text, bad) {
    $('msg').textContent = text;
    $('msg').className = bad ? 'err' : 'ok';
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

  function show(title, messages, inline = false) {
    const shown = messages.length ? messages : [{ content: 'Done. The bot had nothing to say back.' }];
    const html = shown.map((reply) => `<div class="reply" data-reply="${replies++}">${answer(title, reply)}</div>`).join('');
    $('out').innerHTML = html + $('out').innerHTML;
    if (!inline) $('answers').scrollIntoView({ block: 'nearest' });
  }

  // one box for an option, the way discord shows it: a list for choices, channels, roles and true or false
  function field(option, value = '') {
    const label = (inner) => `<label class="field"><span><code>${esc(option.name)}</code>${option.required ? ' <em>required</em>' : ''}</span>${inner}<small>${esc(option.description)}</small></label>`;
    const choose = (list) => label(`<select data-opt="${esc(option.name)}" data-type="${option.type}"><option value="">${option.required ? 'Pick one' : 'Leave out'}</option>${
      list.map(([each, text]) => `<option value="${esc(each)}"${String(each) === String(value) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`);
    if (option.type === BOOLEAN) return choose([['true', 'True'], ['false', 'False']]);
    if (option.choices) return choose(option.choices.map((choice) => [choice.value, choice.name]));
    if (option.type === 7) return choose(snap.channels.filter((channel) => !option.channel_types || option.channel_types.includes(channel.type)).map((channel) => [channel.id, `#${channel.name}`]));
    if (option.type === 8) return choose(snap.roles.map((role) => [role.id, `@${role.name}`]));
    const number = NUMBERS.includes(option.type);
    const list = option.type === 6 ? 'people' : option.autocomplete && `ac-${option.name}`;
    const hint = option.type === 6 ? 'Their Discord name, tag, or id'
      : option.type === 11 ? 'Link to a picture in Discord'
        : option.autocomplete ? 'Start typing to see matches'
          : number && option.min_value !== undefined ? `${option.min_value} to ${option.max_value}` : '';
    return label(`<input data-opt="${esc(option.name)}" data-type="${option.type}" type="${number ? 'number' : 'text'}"${
      list ? ` list="${esc(list)}"` : ''}${hint ? ` placeholder="${esc(hint)}"` : ''} value="${esc(value)}">${
      option.autocomplete ? `<datalist id="ac-${esc(option.name)}"></datalist>` : ''}`);
  }

  const commandOf = (name) => snap.commands.find((command) => command.name === name);
  // the page keeps every value as text, so each one goes back to its option's type before it's sent
  const typed = (name, values) => Object.fromEntries(Object.entries(values).map(([key, value]) => {
    const type = commandOf(name).options.find((option) => option.name === key)?.type;
    return [key, type === BOOLEAN ? value === 'true' : NUMBERS.includes(type) ? Number(value) : value];
  }));

  // the sidebar: the overview, then every command in its group, so it's plain that nothing is missing
  function nav() {
    const groups = new Map();
    for (const command of snap.commands) groups.set(command.area, [...(groups.get(command.area) ?? []), command]);
    const item = (name, text) => `<button class="item" data-open="${esc(name)}"${open === name ? ' aria-current="page"' : ''}>${text}</button>`;
    $('nav').innerHTML = item('', 'Overview')
      + `<p class="covers">All ${snap.commands.length} commands and subcommands. The ones marked <span class="tag">posts</span> go out in #${esc(channelName())}.</p>`
      + [...groups].map(([area, list]) => `<h3>${esc(area)}</h3>${list.map((command) => item(command.name,
        `/${esc(command.name)}${command.posts ? ' <span class="tag">posts</span>' : ''}`)).join('')}`).join('');
  }

  // one command's page: what it does, what running it here does, and its options
  function openCommand(name, values = {}) {
    const command = commandOf(name);
    open = name;
    nav();
    $('view').innerHTML = `<h2>/${esc(name)}</h2><p class="lead">${esc(command.description)}</p>`
      + (command.posts ? `<p class="posts">Posts publicly in #${esc(channelName())}.</p>` : '')
      + '<div id="opts"></div><div class="row"><button id="run" class="primary"></button></div>';
    $('opts').innerHTML = command.options.map((option) => field(option, values[option.name])).join('') || '<p class="mute">Nothing to fill in.</p>';
    $('run').textContent = command.posts ? `Post in #${channelName()}` : `Run /${name}`;
    $('run').onclick = () => run(name, readValues());
    $('opts').oninput = (event) => { if (event.target.getAttribute('list')?.startsWith('ac-')) suggest(event.target); };
  }

  function readValues() {
    const values = {};
    for (const input of $('opts').querySelectorAll('[data-opt]')) if (input.value !== '') values[input.dataset.opt] = input.value;
    return typed(open, values);
  }

  async function run(name, values, inline = false) {
    say(`Running /${name}...`);
    try {
      const out = await act('command', { name, values });
      show(`/${name}`, out.messages, inline);
      const posted = out.messages.find((reply) => reply.posted)?.posted;
      say(posted ? `Posted /${name} in #${posted}.` : `Ran /${name}.`);
      await load(false);
      return out.messages;
    } catch (err) {
      return say(err.message, true);
    }
  }

  async function press(button) {
    say('Pressing the button...');
    try {
      const out = await act('button', { customId: button.dataset.press });
      const home = button.closest('[data-reply]');
      // more and Are you sure change their own message, anything else answers with a new one
      const swapped = out.messages.find((reply) => reply.replaces);
      if (swapped && (swapped.content || swapped.embeds?.length)) home.innerHTML = answer(home.querySelector('b')?.textContent, swapped);
      const rest = out.messages.filter((reply) => !reply.replaces);
      if (rest.length) show('Button', rest);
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
      const out = await act('autocomplete', { name: open, option: input.dataset.opt, value: input.value }).catch(() => ({ choices: [] }));
      $(`ac-${input.dataset.opt}`).innerHTML = out.choices.map((choice) => `<option value="${esc(choice.value)}">${esc(choice.name)}</option>`).join('');
    }, 250);
  }

  const section = (title, about, body) => `<section><h2>${esc(title)}</h2><p class="about">${about}</p>${body}</section>`;
  // each cell carries its column's name, which a phone shows above it once the rows stack
  const table = (heads, rows, empty) => (rows.length
    ? `<div class="scroll"><table><tr class="head">${heads.map((head) => `<th>${esc(head)}</th>`).join('')}</tr>${rows.map((row) => `<tr>${row.map((cell, i) => `<td${heads[i] ? ` data-label="${esc(heads[i])}"` : ''}>${cell}</td>`).join('')}</tr>`).join('')}</table></div>`
    : `<p class="mute">${empty}</p>`);
  const pill = (on) => `<span class="pill ${on ? 'on' : 'off'}">${on ? 'On' : 'Off'}</span>`;
  const mute = (text) => `<span class="mute">${text}</span>`;
  const toggle = (type, key, label, on) => `<span class="switch"><label class="flip"><input type="checkbox" role="switch" aria-label="${esc(label)}" data-${type}-switch="${esc(key)}"${on ? ' checked' : ''}><span aria-hidden="true"></span></label><small role="status"></small></span>`;
  // a button that runs a command, or with fill, opens its page filled in. the rest of its data- attributes are the options
  const command = (name, label, options = {}, fill = false) => `<button data-${fill ? 'fill' : 'run'}="${esc(name)}"${
    Object.entries(options).map(([key, value]) => ` data-${key}="${esc(value)}"`).join('')}${/^(Remove|Stop)/.test(label) ? ' class="danger"' : ''}>${esc(label)}</button>`;
  const fill = (name, label, options) => command(name, label, options, true);
  const actions = (...buttons) => `<div class="row">${buttons.join('')}</div>`;
  const person = (id) => esc(people.get(id) ?? id);
  const profile = (player) => link(player.slug && `https://www.start.gg/${player.slug}`, esc(player.tag));

  // what's set up in this server, each part with what it means and the buttons that change it
  function overview() {
    const s = snap;
    const settings = s.settings;
    const serverNames = s.servers.map((server) => esc(server.name)).join(', ');
    let html = `<h2>${esc(serverName())}</h2>`
      + `<dl><dt>Bot channel</dt><dd>${s.channelId ? `#${esc(channelName())}` : '<span class="warn">Not picked yet</span>'}</dd>`
      + (s.multi ? `<dt>Servers</dt><dd>${serverNames}</dd>` : '')
      + `<dt>Commands</dt><dd>${s.covers.slash} slash commands, ${s.commands.length} including subcommands. Member menu shortcuts include ${esc(s.covers.menus.join(' and '))}.</dd></dl>`;

    // one row per feature: its commands with their /t-o feature-select switch, and its automatic posts with their
    // /t-o auto-posts switches. a post's switch is also the default for every tracked tournament
    const features = s.features.map(({ label, group, posts = [] }) => {
      const names = group ? s.groups[group].commands : [];
      return [
        esc(label),
        names.length ? names.map((name) => (name.includes(' ') ? esc(name) : `<code>/${esc(name)}</code>`)).join(' ') : mute('No commands'),
        group ? toggle('group', group, s.groups[group].label, !settings.commandsOff.includes(group)) : '',
        posts.length ? posts.map((key) => `${toggle('settings', key, s.switches[key], settings[key])} ${esc(s.switches[key])}<small>${esc(s.about[key])}</small>`).join('') : mute('Nothing posted'),
      ];
    });
    const statReplyOptions = Object.entries(s.statReplyModes).map(([value, label]) => `<option value="${esc(value)}"${settings.statReplies === value ? ' selected' : ''}>${esc(label)}</option>`).join('');
    html += section('Features', 'Commands and automatic posts have separate switches. Turning off a command hides it from Discord and /help. Your data stays saved.',
      table(['Feature', 'Commands', 'Commands on', 'Automatic posts'], features, '')
      + `<dl><dt>Who sees stat answers</dt><dd><span class="switch"><select data-stat-replies aria-label="Who sees stat answers">${statReplyOptions}</select><small role="status"></small></span><small>/scout and /run always answer privately in every mode.</small></dd></dl>`
      + actions(fill('t-o feature-select', 'Change command groups'), fill('t-o auto-posts', 'Change posts')));

    const textChannels = s.channels.filter((channel) => channel.type === 0 || channel.type === 5 || channel.type === undefined);
    const channelPicker = (attr, current, fallbackLabel) => `<span class="switch"><select ${attr}>${fallbackLabel ? `<option value=""${!current ? ' selected' : ''}>${esc(fallbackLabel)}</option>` : ''}${
      textChannels.map((channel) => `<option value="${esc(channel.id)}"${current === channel.id ? ' selected' : ''}>#${esc(channel.name)}</option>`).join('')}</select><small role="status"></small></span>`;
    const channelRows = [
      ['Main bot channel', 'Default channel for commands and any area left on the main channel', channelPicker('data-main-channel aria-label="Main bot channel"', s.channelId, s.channelId ? '' : 'Not picked yet')],
      ...Object.entries(s.channelAreas).map(([area, { label, about }]) => [
        esc(label), esc(about), channelPicker(`data-area-channel="${esc(area)}" aria-label="${esc(label)}"`, s.areaChannels?.[area] ?? '', 'Same as main channel'),
      ]),
    ];
    html += section('Channels', 'Choose where the bot posts and answers commands.',
      table(['Area', 'What goes there', 'Channel'], channelRows, '')
      + actions(fill('t-o channels', 'Change channels'), command('t-o channels', 'Put all in same channel', { same: 'all' })));

    html += section('Auto-post settings', 'How the automatic posts look and where they go, from /t-o auto-posts.',
      `<dl><dt>Threads</dt><dd>${esc(s.threadModes[settings.threads])}</dd>`
      + `<dt>Set result colors</dt><dd>${toggle('settings', 'set_colors', 'Set result colors', settings.setColors)}<small>Green for a win, red for a loss, gold when two of the crew play.</small></dd>`
      + `<dt>Tournament starting</dt><dd>${esc(s.startingLists[settings.startingList])}, skipped past ${esc(settings.startingMax)} people<small>Who the post an hour before a tracked tournament lists. At other tournaments it lists tracked players.</small></dd>`
      + `<dt>Discord events</dt><dd>${esc(settings.eventLength)} hours long when start.gg has no end time</dd>`
      + `<dt>Weekly recap</dt><dd>${esc(DAYS[settings.recapDay])}s at ${esc(settings.recapTime)}, ${esc(settings.timezone)} time</dd>`
      + `<dt>Upcoming this week</dt><dd>${esc(DAYS[settings.upcomingDay])}s at ${esc(settings.upcomingTime)}, ${esc(settings.timezone)} time</dd>`
      + `<dt>Language</dt><dd>${settings.language === 'es' ? 'Spanish' : 'English'}</dd></dl>`
      + actions(fill('t-o auto-posts', 'Change settings'), fill('t-o schedule', 'Change schedule')));

    const players = Object.values(s.players);
    // opt-out off: the table had Set results and Stream alerts columns with flip(player, 'setResults', 'sets') and
    // flip(player, 'streamAlerts', 'stream') between Discord and the button
    html += section(`Tracked players (${players.length})`, 'The bot posts their placements, set results and stream alerts here, at any tournament.',
      table(['Player', 'Discord', ''], players.map((player) => [
        profile(player), player.discordId ? person(player.discordId) : mute('Not connected'),
        command('player-track remove', 'Stop tracking', { player: player.userId }),
      ]), 'Nobody yet. Track someone to start.')
      + actions(fill('player-track add', 'Track a player'), fill('t-o cleanup', 'Untrack people who left the server')));

    const tracked = Object.values(s.tournaments).filter((tournament) => tournament.tracked);
    // how it got tracked: by a TO, or by an auto-track rule in /t-o auto-posts, which says which
    const how = ({ by, because }) => {
      if (by !== 'auto') return 'By a TO';
      return because?.name ? `On its own, its name has ${esc(because.name)}` : `On its own, ${plural(because?.players ?? 0, 'tracked player')} registered`;
    };
    // opt-out off: a Posts column showed a tournament's own settings, with a Change its posts button for
    // /t-o tournament posts. every tournament follows the Features list for now
    html += section(`Tracked tournaments (${tracked.length})`, 'Every set at these posts, whoever plays, plus anything else the Features list has on.',
      table(['Tournament', 'Starts', 'Tracked', 'Discord event', ''], tracked.map((tournament) => {
        const event = s.discordEvents[tournament.id];
        return [
          link(`https://www.start.gg/${tournament.slug}`, esc(tournament.name)),
          tournament.startAt ? esc(new Date(tournament.startAt * 1000).toLocaleString()) : mute('Not set'),
          how(tournament.tracked),
          event?.eventId && !event.gone ? 'Made' : mute('None'),
          command('t-o tournament remove', 'Stop tracking', { tournament: tournament.id }),
        ];
      }), 'None yet. Track one to get every set at it posted.')
      + `<dl><dt>Auto-track</dt><dd>${[
        settings.autoTrackNames.length ? `Names with ${esc(settings.autoTrackNames.join(', '))}` : '',
        settings.autoTrackPlayers ? `When ${plural(settings.autoTrackPlayers, 'tracked player')} register` : '',
      ].filter(Boolean).join(', or ') || mute('Off')}<small>Tracks tournaments the crew enters on its own, never one with 128 or more entrants. Change it with /t-o auto-posts auto_track and auto_track_players.</small></dd></dl>`
      + actions(fill('t-o tournament add', 'Track a tournament'), fill('t-o auto-posts', 'Change auto-track'), fill('t-o tournament event', 'Only make a Discord event'), command('t-o tournament list', 'List them in full')));

    // the ones people miss: tracked players are in them, but only those players' sets post
    const now = Date.now() / 1000;
    const untracked = Object.values(s.tournaments).filter((tournament) => !tournament.tracked && !tournament.resultsPosted
      && (tournament.userIds ?? []).length && now <= (tournament.endAt ?? tournament.startAt ?? 0));
    html += section(`Not tracked (${untracked.length})`, 'Tournaments tracked players entered that nobody tracks. Only those players\' sets post from them. Track one to post every set.',
      table(['Tournament', 'Starts', 'Tracked players in it', ''], untracked.map((tournament) => [
        link(`https://www.start.gg/${tournament.slug}`, esc(tournament.name)),
        tournament.startAt ? esc(new Date(tournament.startAt * 1000).toLocaleString()) : mute('Not set'),
        (tournament.userIds ?? []).map((id) => s.players[id]?.tag).filter(Boolean).map(esc).join(', ') || mute('Nobody now'),
        command('t-o tournament add', 'Track it', { tournament: tournament.slug }),
      ]), 'None. Every tournament the crew entered is tracked.'));

    html += section('Pings', 'Who gets pinged or DMed for what. People turn these on for themselves with /get-roles, and you can change anyone\'s.',
      table(['When', 'Who'], Object.entries(s.pings).map(([kind, ids]) => [esc(PINGS[kind]), ids.map(person).join(', ') || mute('Nobody')]), '')
      + actions(fill('get-roles', 'Change someone\'s pings')));

    html += section('TOs', 'TOs can change settings, track or untrack anyone, set anyone\'s pings and use the TO-only commands. The bot checks for this role, and until it exists, anyone with Manage Server counts as a TO.',
      `<dl><dt>Role</dt><dd>${s.toRole.id ? `@${esc(nameOf(s.roles, s.toRole.id))}` : mute('Not made yet. Adding the first TO makes it.')}</dd>`
      + `<dt>TOs seen so far</dt><dd>${s.toRole.members.map(person).join(', ') || mute('None yet')}</dd></dl>`
      + actions(fill('t-o role add', 'Add a TO'), fill('t-o role remove', 'Remove a TO'), fill('t-o role set', 'Use a different role'), command('t-o role list', 'Check who has it')));

    const list = s.savedList;
    const listed = list.userIds.map((id) => s.players[id]).filter(Boolean).sort((a, b) => a.tag.localeCompare(b.tag));
    html += section(`${list.name ?? 'Saved list'} (${listed.length})`, 'Turn on a switch to limit that post to the players below.',
      table(['Player', ''], listed.map((player) => [profile(player), command('t-o saved-list remove', 'Remove', { player: player.userId })]), 'Nobody on it yet.')
      + `<dl>${Object.entries(s.listPosts).map(([kind, label]) => `<dt>${esc(label)}</dt><dd>${toggle('list', kind, label + ' only cover the saved list', list.posts.includes(kind))}<small data-scope>${list.posts.includes(kind) ? 'Only the saved list' : 'Everyone tracked'}</small></dd>`).join('')}</dl>`
      + actions(fill('t-o saved-list add', 'Add a player'), fill('t-o saved-list settings', 'Rename it')));

    const watchlist = Object.values(s.slippi);
    html += section(`Slippi watchlist (${watchlist.length})`, 'Melee netplay players. Their rank changes and season wrap-ups get posted.',
      table(['Name', 'Code', 'Rank', 'Whose', ''], watchlist.map((entry) => [
        esc(entry.name), esc(entry.code), esc(entry.rank ?? ''), entry.discordId ? person(entry.discordId) : '',
        command('slippi remove', 'Remove', { player: entry.uid }),
      ]), 'Nobody yet.')
      + actions(fill('slippi add', 'Add a connect code'), command('slippi leaderboard', 'Show the leaderboard')));

    const links = Object.entries(s.links);
    html += section(`Linked accounts (${links.length})`, 'People who linked their start.gg so commands know who they are. Nothing gets posted about them unless they\'re tracked too.',
      table(['Discord', 'start.gg'], links.map(([id, player]) => [person(id), profile(player)]), 'Nobody yet.'));

    html += section('Social links', 'What /socials shows.',
      table(['Name', 'Link'], s.socials.map((social) => [esc(social.name), link(social.url, esc(social.url))]), 'None yet.')
      + actions(fill('t-o socials add', 'Add a link'), fill('t-o socials remove', 'Remove a link')));

    html += section('Matchmaking', 'Roles people give themselves to find games, and where their searches post.',
      table(['Game', 'Role', 'Searches post in'], [['ult', 'Ultimate'], ['melee', 'Melee']].map(([game, label]) => [
        label, s.matchmaking?.[game] ? `@${esc(nameOf(s.roles, s.matchmaking[game]))}` : mute('Made the first time someone asks for it'),
        s.matchmakingChannels?.[game] ? `#${esc(nameOf(s.channels, s.matchmakingChannels[game]))}` : mute('Wherever the search is run'),
      ]), '')
      + actions(fill('matchmaking channel', 'Change where searches post')));

    const asked = [...(s.askHistory ?? [])].reverse();
    const asker = (entry) => esc(entry.name || people.get(entry.by) || entry.by || 'Someone');
    html += section(`Questions (${asked.length})`, 'The last 50 Smash helper replies in this server, newest first.',
      table(['When', 'Who', 'Kind', 'Question', 'Answer'], asked.map((entry) => [
        esc(entry.at ? new Date(entry.at * 1000).toLocaleString() : ''),
        asker(entry),
        entry.kind === 'ask-me' ? '/ask-me' : '@mention',
        md(entry.question || ''),
        md(entry.answer || ''),
      ]), 'No /ask-me questions or direct mentions yet.'));

    const watching = s.buttons.length + s.nextPosts.length + s.resultPosts.length + s.callPosts.length;
    html += section('Run a check now', `The bot runs these on its own every 5 minutes${s.multi ? ', for every server' : ''}. Run one now if you just changed something and don't want to wait.`,
      actions('<button data-check="tournaments">Check tournaments</button>', '<button data-check="reminders">Send due registration reminders</button>', '<button data-check="dms">Send due 1-hour DMs</button>')
      + `<p class="mute">Right now the bot has ${plural(Object.keys(s.threads).length, 'thread')} and ${plural(Object.keys(s.discordEvents).length, 'Discord event')}, and is watching ${plural(watching, 'post')} in case a TO changes something.</p>`);
    $('view').innerHTML = html;
  }

  function openOverview() {
    open = '';
    nav();
    overview();
  }

  // Save in click order so rapid changes don't fill the owner's command queue.
  let saving = Promise.resolve();
  function flip(input) {
    const { settingsSwitch: post, groupSwitch: group, listSwitch: list } = input.dataset;
    const on = input.checked;
    const guildId = snap.current;
    const status = input.closest('.switch').querySelector('small');
    const name = group ? 't-o feature-select' : list ? 't-o saved-list settings' : 't-o auto-posts';
    const values = group ? { group, on } : list ? { [list]: on ? 'list' : 'everyone' } : { [post]: on };
    status.textContent = '';
    input.disabled = true;
    saving = saving.then(async () => {
      try {
        const { messages } = await act('command', { name, values }, guildId);
        const saved = await api(`/api/master/snapshot?guildId=${encodeURIComponent(guildId)}`);
        if (snap.current !== guildId) return;
        snap = saved;
        if (!open && input.isConnected === false) overview();
        const checked = group ? !saved.settings.commandsOff.includes(group)
          : list ? saved.savedList.posts.includes(list) : Boolean(saved.settings[post === 'set_colors' ? 'setColors' : post]);
        if (checked !== on) throw new Error(messages[0].content);
        if (list) input.closest('dd').querySelector('[data-scope]').textContent = on ? 'Only the saved list' : 'Everyone tracked';
        // Discord can reject the command list even after the switch saves.
        if (group && messages[1]) status.textContent = messages[1].content;
        // the background checks skip a server whose bot channel was never picked or got deleted
        if (post && on && !snap.channels.some((channel) => channel.id === snap.channelId)) {
          status.textContent = 'Saved, but nothing posts until you pick a main bot channel under Channels.';
        }
        say(status.textContent || `Ran /${name}.`, Boolean(status.textContent));
      } catch (err) {
        input.checked = !on;
        status.textContent = err.message;
        if (snap.current === guildId) say(err.message, true);
      } finally {
        input.disabled = false;
      }
    });
  }

  // the bot can turn a dropdown's change down, like a channel it can't post in. the dropdown then goes back to
  // what's saved with the reason beside it, since the answer itself is far down the page
  async function pick(selector, name, values, saved) {
    const before = snap;
    const messages = await run(name, values, true);
    const answered = messages && snap !== before;
    if (snap.current !== before.current || (answered && saved())) return;
    // a request that failed has already said why
    if (answered) say(messages[0].content.replace(/<#(\d+)>/g, (_, id) => `#${nameOf(snap.channels, id)}`), true);
    if (open !== '') return;
    overview();
    $('view').querySelector(selector).closest('.switch').querySelector('small').textContent = $('msg').textContent;
  }

  const statRepliesChanged = ({ value }) => pick('[data-stat-replies]', 't-o feature-select', { stat_replies: value }, () => snap.settings.statReplies === value);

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

  async function clicked(event) {
    const button = event.target.closest('[data-open],[data-run],[data-fill],[data-check]');
    if (!button) return;
    const { open: page, run: name, fill: form, check, ...values } = button.dataset;
    if (button.hasAttribute('data-open') || form) {
      showMenu(false);
      win.scrollTo?.(0, 0);
      if (form) return openCommand(form, values);
      return page ? openCommand(page) : openOverview();
    }
    if (name) return run(name, typed(name, values));
    say('Checking...');
    try {
      await act('check', { name: check });
      say(CHECKS[check]);
    } catch (err) {
      say(err.message, true);
    }
  }

  // fresh is a new server, or the first load: back to its overview, since its channels and roles differ
  async function load(fresh = true) {
    pw = $('pw').value;
    try { win.sessionStorage.setItem('master_pw', pw); } catch { /* blocked */ }
    const picked = $('guild').value;
    if (fresh) say('Opening...');
    try {
      snap = await api(`/api/master/snapshot${picked ? `?guildId=${encodeURIComponent(picked)}` : ''}`);
    } catch (err) {
      $('signin').hidden = false;
      return say(err.message, true);
    }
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
    $('people').innerHTML = [...people].map(([id, tag]) => `<option value="${esc(id)}">${esc(tag)}</option>`).join('');
    if (fresh) {
      // answers from another server would read as this one's
      $('out').innerHTML = '';
      openOverview();
      say(`Opened ${serverName()}.`);
    } else if (open === '') {
      overview();
    }
  }

  $('load').onclick = () => load();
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
    if (input) flip(input);
    const statReplies = event.target.closest('[data-stat-replies]');
    if (statReplies) statRepliesChanged(statReplies);
    const mainChannel = event.target.closest('[data-main-channel]');
    if (mainChannel) mainChannelChanged(mainChannel);
    const areaChannel = event.target.closest('[data-area-channel]');
    if (areaChannel) areaChannelChanged(areaChannel);
  };
  $('out').onclick = (event) => {
    const button = event.target.closest('[data-press]');
    if (button) press(button);
  };
  if (pw) load();
}
