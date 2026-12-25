import { REG_ROLE, withSetup } from '../message-settings.js';
import { t } from '../i18n/index.js';

// Each notification has its own saved preferences. Turning a server post off hides them until it returns.
export const PINGS = {
  calls: {
    line: (value) => t`**Match calls:** ${value}`,
    list: 'callPings',
    changed: (on) => (on ? t('match calls on') : t('match calls off')),
    on: (self) => (self ? t('You\'ll get pinged when your match is called.') : t('They\'ll get pinged when their match is called.')),
    off: () => t('No more match call pings.'),
    unlinked: (self) => (self
      ? t('Match call pings need your start.gg, so connect Discord on start.gg first.')
      : t('Match call pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  next: {
    line: (value) => t`**Next opponents:** ${value}`,
    list: 'nextPings',
    changed: (on) => (on ? t('next opponents on') : t('next opponents off')),
    on: (self) => (self ? t('You\'ll get pinged when your next opponent is set.') : t('They\'ll get pinged when their next opponent is set.')),
    off: () => t('No more next opponent pings.'),
    unlinked: (self) => (self
      ? t('Next opponent pings need your start.gg, so connect Discord on start.gg first.')
      : t('Next opponent pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  streams: {
    line: (value) => t`**Stream alerts:** ${value}`,
    list: 'streamPings',
    changed: (on) => (on ? t('stream alerts on') : t('stream alerts off')),
    on: (self) => (self ? t('You\'ll get pinged when your set is on stream.') : t('They\'ll get pinged when their set is on stream.')),
    off: () => t('No more stream alert pings.'),
    unlinked: (self) => (self
      ? t('Stream alert pings need your start.gg, so connect Discord on start.gg first.')
      : t('Stream alert pings need their start.gg. Ask them to connect Discord on start.gg.')),
  },
  registration: {
    line: (value) => t`**Reg reminders:** ${value}`,
    list: 'regPings',
    changed: (on) => (on ? t('reg reminders on') : t('reg reminders off')),
    on: (self, roleName = REG_ROLE) => (self
      ? t`You'll get the ${roleName} role and its pings for tracked tournaments.`
      : t`They'll get the ${roleName} role and its pings for tracked tournaments.`),
    off: () => t('No more reg reminder pings.'),
  },
  dm_registration: {
    line: (value) => t`**Registration DMs:** ${value}`,
    list: 'regDmPings',
    changed: (on) => (on ? t('registration DMs on') : t('registration DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once you\'re registered.')
      : t('They\'ll get a DM 1 hour before registration closes, with the link, location and tournament image. Skipped once they\'re registered.')),
    off: () => t('No more registration DMs.'),
  },
  dm_start: {
    line: (value) => t`**Start DMs:** ${value}`,
    list: 'startDmPings',
    changed: (on) => (on ? t('start DMs on') : t('start DMs off')),
    on: (self) => (self
      ? t('You\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')
      : t('They\'ll get a DM 1 hour before the tournament starts, with the link, location and tournament image.')),
    off: () => t('No more start DMs.'),
  },
};

// a DM reaches someone outside the server, so only they can turn theirs on. TOs can still turn it off. splits off what
// a TO can't change for someone else
export const dmsAreTheirs = () => t('DMs are theirs to turn on, with `/notification-settings`.');
export const isTheirs = (ping, on) => on && ping.startsWith('dm_');

export const pingsOff = () => withSetup(t('Those notifications are off in this server.'), t('A TO can enable them in `/t-o auto-posts`.'));
