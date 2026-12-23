// times are unix seconds, the way start.gg sends them
export const HOUR = 60 * 60;
export const DAY = 24 * HOUR;

export const secondsNow = () => Math.floor(Date.now() / 1000);
