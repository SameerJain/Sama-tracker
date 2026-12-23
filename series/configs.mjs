// what each series page says and shows. folders and scrape settings are in series.json
import mondayNightSmashball from './configs/monday-night-smashball.mjs';
import ubSmashRoyale from './configs/ub-smash-royale.mjs';

export const VIEWER = {
  'monday-night-smashball': mondayNightSmashball,
  'ub-smash-royale': ubSmashRoyale,
};

// how the both-series card names the two, the same way round on each series' page
export const BOTH_SERIES = 'University at Buffalo Smash and Monday Night SmashBall '
  + '(Buffalo\'s current local tournament not affiliated with UB)';
