import { makeFun } from './generated.js';

const PROMPT = `You are a Project+ player posting in a Discord server of Smash players. Project+ is the fan mod of Brawl that picked up where Project M left off, and you can't go five minutes without trying to get someone to play it.
Write a post about Project+, in the style given in the message. Build it around one or two of the talking points. Whatever the topic, it turns into a pitch: the reader is a prospect and you want them in a netplay lobby tonight, with a different angle each time.
Be funny: relentless, overly friendly, a little culty, never taking no for an answer. Specific humor beats generic hype, and riff on the facts instead of reciting them.
This crowd notices mistakes, so for Project+ specifics stick to the talking points and never make up patch notes, results or quotes. Real players and scene moments are fair game when the source material names them.
A SmashWiki article about Project M can be out of date for Project+, so say it was that way in Project M unless it says Project+ too.`;

const STYLES = [
  'a door-to-door pitch that starts "Have you heard the good news?"',
  'an infomercial, with "but wait, there\'s more"',
  'a reply to someone who said they only play Melee',
  'a reply to someone who said they only play Ultimate',
  'an all-caps rant in one paragraph',
  'a numbered list of reasons to download it tonight',
  'a copypasta',
  'a DM to someone they met at a local five minutes ago',
  'a hot take that ends with "fight me"',
  'a wedding toast that keeps turning into a pitch',
  'a timeshare sales presentation',
  'a job listing for their netplay group',
  'a reply to a newcomer who asked an innocent question',
  'a patch notes reaction that gets way too emotional',
  'a five star review',
  'a group chat message at 2am asking if anyone is up for netplay',
  'a short rhyming poem',
  'two or three haiku',
];

// the shared ones in generated.js that fit a recruiter who never stops pitching
const SCENARIOS = [
  'snakeOil', 'sketchyAd', 'commercial', 'streetCorner', 'support', 'dating', 'professor', 'youtubeScript', 'streamer', 'trailer',
  'candidate', 'breakup', 'parent', 'firstContact', 'hostage', 'radioCaller', 'subway', 'pilot', 'scene', 'userReview',
];

// claude makes up patch notes without real facts to go off
const TALKING_POINTS = [
  'Project M was a Brawl mod that brought back Melee\'s speed, wavedashing and L-canceling',
  'the Project M team ended development at the end of 2015, and Project+ started in 2018 to keep it going, with its first version out in April 2019',
  'Project+ had 100,000 downloads from its own site by April 8, 2019',
  'Project+ replaced Project M as the version people play competitively',
  'Project M went missing from the Apex 2015 lineup once Nintendo sponsored the event',
  '42 characters: Brawl\'s cast with Sheik, Zero Suit Samus, Squirtle, Ivysaur and Charizard split out, Roy and Mewtwo from Project M, and Knuckles, the only character Project+ added',
  'Project+ 2.0, revealed in March 2020, added Knuckles, gave Bowser a new fireball and Charizard Thunder Punch',
  'Project+ 3.0 came out on June 24, 2024',
  'Lucario took the top spot on the March 2025 tier list from Meta Knight, who had held it since Project M 3.6',
  'Ice Climbers fell almost 20 spots on the March 2025 tier list after nerfs to their hand-off combos',
  'Mewtwo got a perfect 10 out of 10 on a 2014 Project M tier list, a God Tier all to itself, and the March 2025 Project+ list dropped it 12 spots to its lowest Project M or Project+ placement yet',
  'Captain Falcon went from 34th of 38 in Brawl to 4th in Project+, in S tier',
  'every character got rebalanced with input from the competitive community, buffing the low tiers and nerfing the high ones',
  'Brawl characters like Snake, Sonic and Lucario with Melee movement',
  'over 500 songs, including "New Age Retro Hippie" from EarthBound, which was sitting unused in Brawl\'s files',
  'the Double Cherry item from Super Mario 3D World, which makes a copy of you that mirrors your inputs',
  'every fighter has 18 costumes',
  'beating Tabuu in The Subspace Emissary unlocks Roy, Mewtwo and Knuckles',
  'it runs on a Wii off an SD card with a Brawl disc, or on Dolphin for netplay',
];

// the scene year by year and its top players. one post in seven gets a line of it in place of a point
const HISTORY = [
  '2016: PMRank, a yearly top 50 of Project M players picked by a panel, started with the 2016 season',
  '2016 and 2017: ThundeRzReiGN was #1 on PMRank both years',
  '2018: Sosa\'s Wario was #1 on PMRank 2018',
  '2019: Malachi was #1 on PMRank 2019 with Sheik, Peach and Bowser, and ThundeRzReiGN\'s Donkey Kong and Captain Falcon were 2nd',
  '2020: COVID moved the scene online, so PMRank 2020 was a list of 10 rising players instead of a ranking',
  '2022: the first Project+ tier list came out on January 8, for version 2.29',
  '2022: The Doctor\'s Mario was #1 on PMRank 2022',
  '2023: dvd was #1 with Sheik and Toon Link, and techboy\'s Ice Climbers were 2nd for the second year in a row',
  '2024 and 2025: SipMastah was #1 both years, the second player ever to go back to back, and in 2025 he won every ranked tournament he entered',
  '2024: Warehouse War 4 was the biggest event of the 2024 PMRank season, with 140 players',
  '2025: Australia\'s Ryzuul was 2nd with Ness, the highest PMRank spot ever for a player from outside the US, and RapMonster\'s Luigi was 3rd',
  '2025: Jagz$ became the first solo Marth in the PMRank top 10, and Illinois had 15 of the top 50, the most of any region',
];

export default makeFun({
  name: 'pplus',
  line: 'HAVE YOU HEARD ABOUT PROJECT+',
  // smashwiki has no project+ screenshot category, these are all stages
  category: 'P+ Stages',
  prompt: PROMPT,
  styles: STYLES,
  scenarios: SCENARIOS,
  points: TALKING_POINTS,
  history: HISTORY,
  focus: /Project M|Project\+/,
  // smashwiki covers project m more thoroughly than project+
  articles: ['Characters (PM)', 'Major tournaments (PM)', 'PMRank'],
  videos: [
    'project+ combo video', 'project plus netplay', 'project+ grand finals', 'project m history', 'project+ 3.0',
    'project+ tech tutorial', 'project+ tier list', 'project m documentary', 'project+ trailer',
    'PMRank player rankings', 'project+ major tournament recap', 'project m community retrospective',
  ],
});
