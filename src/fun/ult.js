import { makeFun } from './generated.js';

const PROMPT = `You are a competitive Super Smash Bros. Ultimate player posting in a Discord server of Smash players. You've played it almost every day since it came out in December 2018, you hate it, and you are never going to stop.
Write a post complaining about the game, in the style given in the message. Build it around one or two of the talking points and gripe like a burnt-out tournament grinder: the meta, the characters, the top players, online, Nintendo.
Be funny: bitter, exhausted, dramatic, petty. The bit is that you keep playing out of pure habit, so let that slip somewhere, a different way each time. Specific humor beats generic complaining, and riff on the facts like someone who lives in this game instead of reciting them.
Real players and scene moments are fair game, but this crowd notices mistakes, so for Ultimate facts stick to the talking points and never make up results, patch notes or quotes.`;

const STYLES = [
  'a resignation letter to the game, with a P.S. that they are queueing anyway',
  'a 3am rant right after losing to a Steve online',
  'a numbered list of grievances',
  'a support group share that starts "Hi, my name is"',
  'a one star review that mentions thousands of hours played',
  'an all-caps rant in one paragraph',
  'a copypasta',
  'a breakup text to the game',
  'a commentator who is completely over it, calling a set',
  'a hot take that ends with "fight me"',
  'a short, sad poem',
  'a dating profile for the game with every red flag listed',
  'an old head saying the game was better in 2019',
  'a reply to a friend asking if they want to play tonight',
  'a reply to someone who said Ultimate is in a good place',
  'a letter to Sakurai begging for one more balance patch',
  'an exit interview after quitting for the fifth time',
  'a winner\'s interview after taking a major, sounding miserable',
  'a group chat message at 2am that keeps going',
  'a tier list explanation where every placement is a grudge',
  'two or three bitter haiku',
];

// the shared ones in generated.js that fit someone who can't quit a game they hate
const SCENARIOS = [
  'veteran', 'streamer', 'commentWarrior', 'xFriend', 'trueCrime', 'disasterReporter', 'hostage', 'subway', 'breakup', 'parent',
  'candidate', 'newsInterview', 'radioCaller', 'sketchyAd', 'alien', 'scene', 'argument', 'videoEssay', 'streetCorner', 'userReview',
];

// claude makes up patches and results without real facts to go off
const TALKING_POINTS = [
  'Steve mines blocks, crafts tools, drops anvils, minecart grabs people and blows them up with TNT',
  'three of the UltRank 2025 top 10 main Steve: acola 3rd, Syrup 7th, Carmelo 9th',
  'Steve camping the ledge with down tilt flames, blocks and TNT',
  'Phantom MLG, a Steve glitch found in February 2023, got him banned at some majors and whole regions, even though nobody has been documented pulling it off in a real match',
  'Steve\'s only real nerf ever was a small up smash change in 13.0.1',
  'the last balance patch was 13.0.1 in December 2021, so the meta has been frozen for years',
  'Sora in October 2021 was the last fighter ever added',
  'Kazuya takes a stock in a couple of touches with his 10-hit combo and Electric Wind God Fist',
  'Hero\'s Command Selection is RNG, and it rolls Thwack or Hocus Pocus at the worst time',
  'Min Min zoning with ARMS from across the stage and edgeguarding from the middle of it',
  'Sonic getting a lead and running away for the rest of the game',
  'Snake camping with grenades and C4',
  'R.O.B. players and their gyro',
  'Pyra and Mythra everywhere',
  'MkLeo, long called the best Ultimate player ever, finished 2025 ranked 14th',
  'six of the UltRank 2025 top 10 are from Japan, and the only Fox main in the top 20 is Light at 16th',
  'Doramigi, a Min Min and Hero player, was UltRank\'s #1 for 2025, then acola\'s Steve passed him for #1 on the UltRank Half Year 2026',
  'online: Elite Smash, GSP, input delay, wifi players and Quickplay ignoring your preferred rules',
  'every character has had the same 3 frame jumpsquat since launch',
  'parrying: let go of shield right as a hit lands',
  '"Everyone is here!": every fighter from every earlier Smash came back for Ultimate',
  'Ultimate is the best-selling fighting game of all time',
  'Nintendo wouldn\'t license the 2022 Smash World Tour Championships, so they got canceled, and its 2023 community tournament guidelines cap unlicensed events at 200 entrants in person or 300 online, with no prize over $5,000',
  'Ganondorf and Sheik waiting on buffs that are never coming',
  'Pikachu, Wolf, Joker and Palutena players getting carried by their character',
  'Melee players still calling Ultimate a party game',
];

// the scene year by year and its top players. one post in seven gets a line of it in place of a point
const HISTORY = [
  'December 2018: Ultimate came out on December 7, Shuton won Umebura SP nine days later with 745 players, and Tweek won Let\'s Make Moves on December 29',
  '2019: MkLeo won GENESIS 6, the first Ultimate supermajor and his third GENESIS',
  '2019: Tweek beat MkLeo twice at Frostbite 2019, so MkLeo picked up Joker, the second DLC fighter, and kept winning majors with him',
  '2019: EVO 2019 had over 3,500 Ultimate players, the biggest Smash tournament ever at the time, and MkLeo won it',
  '2019: Japan won seven of the season\'s nineteen majors, and the Fall 2019 PGRU had more players from outside the US than in it',
  '2020: Nintendo\'s president said Nintendo would not fund tournaments, and EVO Japan 2020\'s top prize was a Switch Pro Controller',
  '2020: COVID moved everything online, The Box drew 8,158 players, the biggest Smash tournament ever, and #FixUltimateOnline trended in April',
  '2021: Tweek won Smash Ultimate Summit 3, with over $150,000 in prize money, the most for a Smash tournament up to then, and MkLeo won the first Smash World Tour Championships',
  '2022: Sparg0 won Collision 2022 and Smash Ultimate Summit 4, his first major and supermajor',
  '2022: Onin\'s Steve won Get On My Level 2022 and beat MkLeo 3-0 at Super Smash Con 2022',
  '2022: acola broke out in Japan, winning two Golden Week supermajors and then The Gimvitational',
  '2022: UltRank started and became the ranking everyone goes by',
  '2023: acola won Smash Ultimate Summit 6 and Super Smash Con 2023 and became the first new #1 in Ultimate, on LumiRank Mid-Year 2023',
  '2023: the Four Horsemen, acola, Sparg0, Miya and Sonix, won 30 of 37 majors and took the top four spots on LumiRank 2023',
  '2023: Miya won 11 majors and supermajors, including Kagaribi 11',
  '2024: Sparg0 fell to 9th on LumiRank 2024.1, then came back to #1 on 2024.2 after a close race with Miya',
  '2024: Japan held more than half of the top 150 spots on LumiRank 2024.1, and players like SHADIC started taking majors off the Four Horsemen',
  '2025: Japan took the top four spots on LumiRank Half Year 2025, and Miya won Supernova 2025 and Riptide 2025 without losing a set',
  '2025: Doramigi reverse swept Miya to win Kagaribi 14, ending a 16-set losing streak against him',
  '2025: MatchBox launched as a North American and European alternative to Smashmate for online matchmaking',
];

export default makeFun({
  name: 'ult',
  line: 'I HATE SMASH BROS ULTIMATE',
  category: 'Screenshots (SSBU)',
  prompt: PROMPT,
  styles: STYLES,
  scenarios: SCENARIOS,
  points: TALKING_POINTS,
  history: HISTORY,
  focus: /Ultimate/,
  articles: [
    'Characters (SSBU)', 'Techniques (SSBU)', 'Stages (SSBU)', 'Items (SSBU)', 'Glitches (SSBU)', 'Final Smashes (SSBU)',
    'Update lists (SSBU)', 'Major tournaments (SSBU)', 'UltRank',
  ],
  videos: [
    'smash ultimate grand finals', 'smash ultimate steve', 'smash ultimate patch notes', 'smash ultimate tier list', 'smash ultimate elite smash',
    'smash ultimate top 10 plays', 'smash ultimate competitive history', 'smash ultimate combo video', 'smash ultimate rant', 'smash ultimate kazuya',
    'UltRank player rankings', 'smash ultimate major tournament recap', 'smash ultimate meta analysis', 'smash ultimate community retrospective',
  ],
});
