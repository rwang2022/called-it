export type CategoryId =
  | "fitness"
  | "markets"
  | "politics"
  | "sports"
  | "tech"
  | "culture"
  | "science"
  | "life"
  | "other";

export type Category = {
  id: CategoryId;
  label: string;
  /** Public-knowledge categories default to letting Claude play. */
  publicByDefault: boolean;
  /** OKLCH hue for the category accent. */
  hue: number;
  icon: "dumbbell" | "trending-up" | "landmark" | "trophy" | "cpu" | "clapperboard" | "flask-conical" | "heart" | "sparkles";
  examples: string[];
};

export const CATEGORIES: Category[] = [
  { id: "fitness", label: "Fitness", publicByDefault: false, hue: 150, icon: "dumbbell", examples: ["Will Sam do a pull-up by Dec 31?", "Who runs a sub-25 5K first?"] },
  { id: "markets", label: "Markets", publicByDefault: true, hue: 85, icon: "trending-up", examples: ["Will NVDA close above $200 on Mar 1?", "Will BTC be above $150k at year end?"] },
  { id: "politics", label: "Politics", publicByDefault: true, hue: 25, icon: "landmark", examples: ["Who wins the next mayoral race?", "Will the bill pass the Senate by June?"] },
  { id: "sports", label: "Sports", publicByDefault: true, hue: 55, icon: "trophy", examples: ["Who wins the Super Bowl?", "Will the Knicks make the conference finals?"] },
  { id: "tech", label: "Tech", publicByDefault: true, hue: 265, icon: "cpu", examples: ["Will Apple ship a foldable this year?", "Will the IPO price above range?"] },
  { id: "culture", label: "Pop culture", publicByDefault: true, hue: 330, icon: "clapperboard", examples: ["Best Picture winner?", "Will the album debut at #1?"] },
  { id: "science", label: "Science & weather", publicByDefault: true, hue: 210, icon: "flask-conical", examples: ["Will it snow in NYC on Christmas?", "Will Starship reach orbit by Q2?"] },
  { id: "life", label: "Life", publicByDefault: false, hue: 0, icon: "heart", examples: ["Will Jo actually move to Lisbon?", "Will Ben finish the book by Friday?"] },
  { id: "other", label: "Other", publicByDefault: false, hue: 290, icon: "sparkles", examples: ["Anything goes"] },
];

const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
export const categoryOf = (id: string): Category => BY_ID.get(id as CategoryId) ?? BY_ID.get("other")!;
export const isCategory = (id: string): id is CategoryId => BY_ID.has(id as CategoryId);

/** Words that give a question's category away. First match with the most hits wins. */
const CLUES: [CategoryId, RegExp][] = [
  ["fitness", /\b(pull-?ups?|push-?ups?|sit-?ups?|plank|5k|10k|half[- ]marathon|marathon|gym|bench|squat|deadlift|workout|leg day|steps|lbs|kg|pounds|run(s|ning)?|miles?|km|swim|lift|abs|diet|lose \d+|weigh)\b/i],
  ["markets", /(\$[A-Z]{1,5}\b|\b(hit|above|below|over|under|reach) \$\d|\b(stocks?|shares|nasdaq|s&p|dow|btc|bitcoin|eth(ereum)?|crypto|close (above|below)|price target|earnings|fed|interest rates?|inflation|recession|market cap|ipo)\b)/i],
  ["politics", /\b(elections?|vote|votes|senate|congress|president|mayor\w*|governor|bills?|polls?|primary|democrats?|republicans?|parliament|prime minister|supreme court|impeach\w*|campaign)\b/i],
  ["sports", /\b(super bowl|nba|nfl|mlb|nhl|mls|world cup|champions league|premier league|playoffs?|finals|world series|stanley cup|f1|formula 1|grand prix|wimbledon|tennis|golf|match|season|mvp|touchdowns?|goals?|knicks|lakers|celtics|warriors|yankees|dodgers|chiefs|eagles)\b/i],
  ["tech", /\b(apple|google|openai|anthropic|microsoft|meta|iphone|android|ai|gpt|claude|app|startup|launch(es)?|ship(s)?|release[sd]?|foldable|vision pro|chip|nvidia|tesla|software)\b/i],
  ["culture", /\b(oscars?|best picture|grammys?|emmys?|album|movie|film|box office|netflix|tv show|series finale|song|billboard|number one|celebrity|taylor swift|tour|concert|eurovision)\b/i],
  ["science", /\b(snow|rain|weather|temperature|degrees|hurricane|storm|heat ?wave|starship|spacex|nasa|orbit|moon|mars|earthquake|eclipse|climate)\b/i],
  ["life", /\b(move|moving|moved|job|date|dating|married|engaged|wedding|girlfriend|boyfriend|book|read|promotion|quit|wake up|late|cook|trip|visit|apartment|house|baby|dog|cat|text back|call|sober)\b/i],
];

/** A best guess at a question's category from its wording, or null when nothing gives it away. */
export function guessCategory(text: string): CategoryId | null {
  let best: CategoryId | null = null;
  let hits = 0;
  for (const [id, re] of CLUES) {
    const n = (text.match(new RegExp(re.source, "gi")) ?? []).length;
    if (n > hits) {
      best = id;
      hits = n;
    }
  }
  return best;
}
