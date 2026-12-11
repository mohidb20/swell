import type { Source } from '../src/core/types.ts';

export const CATEGORIES = [
  { id: 'tech', label: 'Tech & AI' },
  { id: 'science', label: 'Science & space' },
  { id: 'culture', label: 'Culture & screen' },
  { id: 'sport', label: 'Sport' },
  { id: 'markets', label: 'Markets' },
  { id: 'world', label: 'World & seasons' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'music', label: 'Music' },
  { id: 'social', label: 'Social & apps' },
  { id: 'business', label: 'Business & work' },
  { id: 'health', label: 'Health & wellness' },
  { id: 'food', label: 'Food & drink' },
  { id: 'beauty', label: 'Style & beauty' },
  { id: 'travel', label: 'Travel' },
  { id: 'auto', label: 'Cars & mobility' },
  { id: 'home', label: 'Home & family' },
  { id: 'education', label: 'Education & careers' },
  { id: 'money', label: 'Money & fintech' },
  { id: 'detected', label: 'Just surfaced' },
] as const;

type Keys = Partial<Record<Source, string>>;

/** [display name, category, keys per source]. A missing source key means the source is not meaningful for it. */
export const SEED: [string, string, Keys][] = [
  ['ChatGPT', 'tech', { wiki: 'ChatGPT', hn: 'ChatGPT', trends: 'ChatGPT' }],
  ['Claude', 'tech', { wiki: 'Claude_(language_model)', hn: 'Claude', trends: 'Claude AI' }],
  ['Gemini', 'tech', { wiki: 'Gemini_(language_model)', hn: 'Gemini', trends: 'Gemini AI' }],
  ['DeepSeek', 'tech', { wiki: 'DeepSeek', hn: 'DeepSeek', trends: 'DeepSeek' }],
  ['OpenAI', 'tech', { wiki: 'OpenAI', hn: 'OpenAI', trends: 'OpenAI' }],
  ['Nvidia', 'tech', { wiki: 'Nvidia', hn: 'Nvidia', trends: 'Nvidia' }],
  ['Rust', 'tech', { wiki: 'Rust_(programming_language)', hn: 'Rust', trends: 'Rust programming' }],
  ['Quantum computing', 'tech', { wiki: 'Quantum_computing', hn: '"quantum computing"', trends: 'quantum computing' }],
  ['Raspberry Pi', 'tech', { wiki: 'Raspberry_Pi', hn: '"Raspberry Pi"', trends: 'Raspberry Pi' }],
  ['Tesla', 'tech', { wiki: 'Tesla,_Inc.', hn: 'Tesla', trends: 'Tesla' }],
  ['SpaceX Starship', 'science', { wiki: 'SpaceX_Starship', hn: 'Starship', trends: 'Starship' }],
  ['Artemis program', 'science', { wiki: 'Artemis_program', hn: 'Artemis', trends: 'Artemis NASA' }],
  ['Mars', 'science', { wiki: 'Mars', hn: 'Mars', trends: 'Mars' }],
  ['James Webb Space Telescope', 'science', { wiki: 'James_Webb_Space_Telescope', hn: '"James Webb"', trends: 'James Webb telescope' }],
  ['Nuclear fusion', 'science', { wiki: 'Fusion_power', hn: '"nuclear fusion"', trends: 'nuclear fusion' }],
  ['CRISPR', 'science', { wiki: 'CRISPR', hn: 'CRISPR', trends: 'CRISPR' }],
  ['Geminids', 'science', { wiki: 'Geminids', hn: 'Geminids', trends: 'Geminids' }],
  ['3I/ATLAS', 'science', { wiki: '3I/ATLAS', hn: 'ATLAS comet', trends: '3I/ATLAS' }],
  ['Avengers: Doomsday', 'culture', { wiki: 'Avengers:_Doomsday', hn: '"Avengers: Doomsday"', trends: 'Avengers Doomsday' }],
  ['Dune: Part Three', 'culture', { wiki: 'Dune:_Part_Three', trends: 'Dune Part Three' }],
  ['Grand Theft Auto VI', 'culture', { wiki: 'Grand_Theft_Auto_VI', hn: 'GTA', trends: 'GTA 6' }],
  ['Taylor Swift', 'culture', { wiki: 'Taylor_Swift', trends: 'Taylor Swift' }],
  ['Stranger Things', 'culture', { wiki: 'Stranger_Things', trends: 'Stranger Things' }],
  ['Spotify', 'culture', { wiki: 'Spotify', hn: 'Spotify', trends: 'Spotify Wrapped' }],
  ['Nintendo Switch 2', 'culture', { wiki: 'Nintendo_Switch_2', hn: '"Switch 2"', trends: 'Nintendo Switch 2' }],
  ['2026 FIFA World Cup', 'sport', { wiki: '2026_FIFA_World_Cup', trends: 'World Cup' }],
  ['Super Bowl LXI', 'sport', { wiki: 'Super_Bowl_LXI', trends: 'Super Bowl' }],
  ['Formula One', 'sport', { wiki: 'Formula_One', hn: '"Formula 1"', trends: 'Formula 1' }],
  ['Lionel Messi', 'sport', { wiki: 'Lionel_Messi', trends: 'Messi' }],
  ['LeBron James', 'sport', { wiki: 'LeBron_James', trends: 'LeBron James' }],
  ['Bitcoin', 'markets', { wiki: 'Bitcoin', hn: 'Bitcoin', trends: 'Bitcoin' }],
  ['Ethereum', 'markets', { wiki: 'Ethereum', hn: 'Ethereum', trends: 'Ethereum' }],
  ['Dogecoin', 'markets', { wiki: 'Dogecoin', hn: 'Dogecoin', trends: 'Dogecoin' }],
  ['Gold', 'markets', { wiki: 'Gold', hn: '"gold price"', trends: 'gold price' }],
  ['Inflation', 'markets', { wiki: 'Inflation', hn: 'inflation', trends: 'inflation' }],
  ['Federal Reserve', 'markets', { wiki: 'Federal_Reserve', hn: '"Federal Reserve"', trends: 'Federal Reserve' }],
  ['Black Friday', 'world', { wiki: 'Black_Friday_(shopping)', hn: '"Black Friday"', trends: 'Black Friday' }],
  ['Christmas', 'world', { wiki: 'Christmas', trends: 'Christmas' }],
  ['Hanukkah', 'world', { wiki: 'Hanukkah', trends: 'Hanukkah' }],
  ['Winter solstice', 'world', { wiki: 'Winter_solstice', hn: '"winter solstice"', trends: 'winter solstice' }],
  ['Climate change', 'world', { wiki: 'Climate_change', hn: '"climate change"', trends: 'climate change' }],
  ['Measles', 'world', { wiki: 'Measles', hn: 'measles', trends: 'measles' }],
  ['Ozempic', 'world', { wiki: 'Semaglutide', hn: 'Ozempic', trends: 'Ozempic' }],
];

/** Pages that top the views chart without being a topic anyone can act on. */
/** Explicit adult content: never auto-surfaced on a marketing tool, however much traffic it gets. */
export const ADULT = /(^|_)(sex|sexual|xxx+|porn\w*|pornhub|xvideos|xnxx|xhamster|onlyfans|erotic\w*|hentai|nude|nudity|naked|fetish|bdsm|escort|brazzers|redtube)(_|$|\()/i;

export const FILTER = /^(Main_Page|Special:|Wikipedia:|Portal:|Help:|File:|Category:|Template:|Talk:|User:|-$|\.|Deaths_in_|Lists?_of_|Index_of_|Outline_of_|\d{4}$|\d{4}_in_|(January|February|March|April|May|June|July|August|September|October|November|December)_\d+$|\d+_(January|February|March|April|May|June|July|August|September|October|November|December)$)/;
