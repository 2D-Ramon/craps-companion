export const RAIL_ETIQUETTE_RULES: { n: number; body: string }[] = [
  { n: 1, body: "Keep one hand on the dice." },
  { n: 2, body: "Keep the dice above the table and hit the back wall." },
  { n: 3, body: "Keep your hands out of the tub when the dice are out." },
  { n: 4, body: "Don't buy in or drop cash while the dice are in motion." },
  { n: 5, body: 'Never say "seven" when the point is on.' },
  { n: 6, body: "Step away from the rail to use your phone." },
  { n: 7, body: "Keep your bets clear and tip the crew." },
];

export const RULE_5_TABLE_HREF = "/table?strategy=track";
export const RULE_5_PRACTICE_HREF = "/practice";
export const RULE_5_TABLE_LABEL = "Table (track only)";
export const RULE_5_PRACTICE_LABEL = "Practice table";
export const RULE_5_BODY =
  "Any way you can, but we built the Table (track only) and Practice table that are perfect for testing strategies!";

export type RuleBodyPart =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string };

export const RULE_5_PARTS: RuleBodyPart[] = [
  { kind: "text", text: "Any way you can, but we built the " },
  { kind: "link", text: RULE_5_TABLE_LABEL, href: RULE_5_TABLE_HREF },
  { kind: "text", text: " and " },
  { kind: "link", text: RULE_5_PRACTICE_LABEL, href: RULE_5_PRACTICE_HREF },
  { kind: "text", text: " that are perfect for testing strategies!" },
];

export const CRAPS_RULES: {
  n: number;
  title: string;
  body: string;
  parts?: RuleBodyPart[];
}[] = [
  {
    n: 1,
    title: "Set your win goal",
    body: "Set it per session and per day before you buy in.",
  },
  {
    n: 2,
    title: "Be disciplined",
    body: "Once you hit your goal, you leave. No more ONE MORE....Roll, Hit, Shooter, etc. Hit your Goal and GO!",
  },
  {
    n: 3,
    title: "Study many strategies",
    body: "Look at a minimum of 10 and see which you actually like.",
  },
  {
    n: 4,
    title: "Build 2 - 4 strategies",
    body: "Build them from your preferences and your goals.",
  },
  {
    n: 5,
    title: "Test them first",
    body: RULE_5_BODY,
    parts: RULE_5_PARTS,
  },
  {
    n: 6,
    title: "Keep what works",
    body: "Find the strategy or strategies that are actually successful. Repeat rules 3-5 if you need to.",
  },
  {
    n: 7,
    title: "Know your table",
    body: "Payouts, mins, max, odds, vigs. Match the app to that table.",
  },
  {
    n: 8,
    title: "Bankroll for the worst night",
    body: "Size it so that strategy can still come back after the worst luck ever.....or know and set your stop loss amount!",
  },
  {
    n: 9,
    title: "Bet blind at your own risk",
    body: "Watch others roll before you bet a shooter who is not you. Do they set the dice the same every time? How are they betting? Do they roll repeaters?",
  },
  {
    n: 10,
    title: "Skip first-time shooters",
    body: "Wait for the next shooter. Their second turn is fine. There is nothing worse than beginner’s luck.",
  },
  {
    n: 11,
    title: "Do not drink",
    body: "If you are drinking, you are 100% gambling. Only gamble with profits.",
  },
  {
    n: 12,
    title: "Money management first",
    body: "Stay strict to your strategies. Use bankroll resets. Watch total money and money on the table. With proper money management, a good strategy, and the correct bankroll, you can win.",
  },
];
