// who's who on a page, and the start.gg account their name links to
import { ROOT } from '../shared/files.mjs';
import { loadPlayerIdentities } from '../stats/players.mjs';
import { esc, startggLink } from './page.mjs';

// reading every saved list takes a moment and a build runs a dozen views, so it happens once
let repoIdentities = null;

export const profileLink = (account, tag) => (account ? startggLink(account, tag) : esc(tag));

export function loadPeople(root) {
  const identities = root === ROOT ? (repoIdentities ??= loadPlayerIdentities()) : loadPlayerIdentities(root);
  const { folded, ghostsOf, profiles, mainProfiles } = identities;
  const foldId = (id) => folded.get(String(id)) ?? id;
  const accountsOf = (id) => ghostsOf.get(String(foldId(id))) ?? [];
  const ownProfile = (id) => [id, foldId(id), ...accountsOf(id)].map((each) => profiles[each]).find(Boolean);
  return {
    ...identities,
    foldId,
    accountsOf,
    // a person's name goes to the account they use most. the popup choosing between accounts links each one's own
    personLink: (id, tag) => profileLink(mainProfiles.get(String(foldId(id))) ?? ownProfile(id), tag),
    accountLink: (id, tag) => profileLink(ownProfile(id), tag),
  };
}
