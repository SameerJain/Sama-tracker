// how much someone can do on the website, each level with everything the ones before it have. to, manager and head go by
// discord: the server's TO role, its Manage Server permission and its owner. admin is picked by the bot's owner
const LEVELS = ['to', 'manager', 'head', 'admin', 'owner'];

// false for a level that isn't one, on either side
export function atLeast(level, needed) {
  const least = LEVELS.indexOf(needed);
  return least >= 0 && LEVELS.indexOf(level) >= least;
}

// the least level for everything a server's pages can do. actions.js turns down one that isn't in here
export const SERVER_ACTIONS = {
  // these go by the command's own rules, as whoever's logged in
  command: 'to',
  button: 'to',
  autocomplete: 'to',

  'help-replies': 'to',
  'back-online': 'to',
  'sports-channel': 'to',
  'archive-tournament': 'to',
  'restore-tournament': 'to',
  'archive-tournaments': 'to',
  'copy-summary': 'to',

  'web-only': 'manager',
  'mention-channel': 'manager',
  'undo-activity': 'manager',
  'reset-settings': 'manager',
  'apply-preset': 'manager',
  'preview-tracking': 'manager',
  'track-players': 'manager',
  force: 'manager',
  'force-progress': 'manager',

  'delete-server': 'head',

  'fun-limits': 'admin',
  'feedback-status': 'admin',

  'export-server': 'owner',
  perks: 'owner',
};

// the same for what's about the whole bot
export const BOT_ACTIONS = {
  check: 'admin',
  block: 'admin',
  unblock: 'admin',
  'end-sessions': 'admin',

  'make-admin': 'owner',
  'remove-admin': 'owner',
  emergency: 'owner',
  'fun-model': 'owner',
  'clear-fun-queue': 'owner',
  'ai-limits': 'owner',
  'download-everything': 'owner',
  retention: 'owner',
  'block-server': 'owner',
  'unblock-server': 'owner',
  'server-off': 'owner',
  'server-on': 'owner',
  'leave-server': 'owner',
  'erase-server': 'owner',
  'feature-off': 'owner',
  'feature-on': 'owner',
  'preview-announcement': 'owner',
  announce: 'owner',
};

// what can't be taken back also needs a login from the last few minutes, so a stolen cookie isn't enough. discord
// can't be told to ask for a password again, so it doesn't stop someone at the owner's own computer. stopping the bot isn't
// here, since that can't wait
export const needsRecentLogin = (action, { op } = {}) => (
  ['delete-server', 'erase-server', 'announce', 'export-server', 'download-everything', 'make-admin', 'remove-admin'].includes(action)
  || (action === 'emergency' && ['rollback', 'deploy'].includes(op)));
