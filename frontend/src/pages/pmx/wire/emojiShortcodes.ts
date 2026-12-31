// Slack-style emoji shortcodes for the Wire composer: ":rocket:" becomes 🚀
// on send, and typing ":roc" offers matches. Covers the codes people actually
// type; unknown codes are left as written.
export const EMOJI_SHORTCODES: Record<string, string> = {
  smile: "😄", smiley: "😃", grinning: "😀", grin: "😁", joy: "😂", rofl: "🤣", laughing: "😆", sweat_smile: "😅",
  wink: "😉", blush: "😊", innocent: "😇", heart_eyes: "😍", star_struck: "🤩", kissing_heart: "😘", yum: "😋",
  stuck_out_tongue: "😛", sunglasses: "😎", nerd: "🤓", nerd_face: "🤓", thinking: "🤔", thinking_face: "🤔",
  raised_eyebrow: "🤨", neutral_face: "😐", expressionless: "😑", no_mouth: "😶", smirk: "😏", unamused: "😒",
  roll_eyes: "🙄", grimacing: "😬", relieved: "😌", pensive: "😔", sleepy: "😪", sleeping: "😴", mask: "😷",
  nauseated_face: "🤢", exploding_head: "🤯", cowboy: "🤠", partying_face: "🥳",
  confused: "😕", worried: "😟", slightly_frowning_face: "🙁", open_mouth: "😮", hushed: "😯", astonished: "😲",
  flushed: "😳", pleading_face: "🥺", cry: "😢", sob: "😭", scream: "😱", angry: "😠", rage: "😡", skull: "💀",
  poop: "💩", clown: "🤡", ghost: "👻", alien: "👽", robot: "🤖", see_no_evil: "🙈", hear_no_evil: "🙉",
  speak_no_evil: "🙊", slightly_smiling_face: "🙂", upside_down_face: "🙃", hugs: "🤗", hugging_face: "🤗",
  shushing_face: "🤫", zipper_mouth_face: "🤐", money_mouth_face: "🤑", saluting_face: "🫡", melting_face: "🫠",
  "+1": "👍", thumbsup: "👍", thumbs_up: "👍", "-1": "👎", thumbsdown: "👎", thumbs_down: "👎", ok_hand: "👌",
  clap: "👏", wave: "👋", raised_hands: "🙌", pray: "🙏", handshake: "🤝", muscle: "💪", point_up: "☝️",
  point_down: "👇", point_left: "👈", point_right: "👉", v: "✌️", crossed_fingers: "🤞", metal: "🤘",
  call_me_hand: "🤙", writing_hand: "✍️", raised_hand: "✋", fist: "✊", punch: "👊", eyes: "👀", brain: "🧠",
  facepalm: "🤦", shrug: "🤷", raising_hand: "🙋", bow: "🙇",
  heart: "❤️", orange_heart: "🧡", yellow_heart: "💛", green_heart: "💚", blue_heart: "💙", purple_heart: "💜",
  black_heart: "🖤", white_heart: "🤍", broken_heart: "💔", sparkling_heart: "💖", two_hearts: "💕",
  fire: "🔥", sparkles: "✨", star: "⭐", star2: "🌟", zap: "⚡", lightning: "⚡", boom: "💥", tada: "🎉", party: "🎉",
  confetti_ball: "🎊", balloon: "🎈", gift: "🎁", trophy: "🏆", medal: "🏅", first_place_medal: "🥇", crown: "👑",
  gem: "💎", moneybag: "💰", dollar: "💵", chart_with_upwards_trend: "📈", chart_with_downwards_trend: "📉",
  bar_chart: "📊", rocket: "🚀", airplane: "✈️", car: "🚗", ship: "🚢", shipit: "🚢", ship_it: "🚢",
  alarm_clock: "⏰", hourglass: "⌛", hourglass_flowing_sand: "⏳", stopwatch: "⏱️", calendar: "📅", date: "📅",
  spiral_calendar: "🗓️", clipboard: "📋", pushpin: "📌", round_pushpin: "📍", paperclip: "📎", link: "🔗",
  lock: "🔒", unlock: "🔓", key: "🔑", hammer: "🔨", wrench: "🔧", gear: "⚙️", hammer_and_wrench: "🛠️", tools: "🛠️",
  mag: "🔍", bulb: "💡", memo: "📝", pencil: "📝", pencil2: "✏️", books: "📚", book: "📖", bookmark: "🔖",
  label: "🏷️", package: "📦", inbox_tray: "📥", outbox_tray: "📤", email: "📧", envelope: "✉️", phone: "📱",
  computer: "💻", desktop_computer: "🖥️", keyboard: "⌨️", camera: "📷", movie_camera: "🎥", tv: "📺",
  microphone: "🎤", headphones: "🎧", bell: "🔔", no_bell: "🔕", loudspeaker: "📢", mega: "📣",
  speech_balloon: "💬", thought_balloon: "💭", white_check_mark: "✅", done: "✅", heavy_check_mark: "✔️",
  ballot_box_with_check: "☑️", x: "❌", negative_squared_cross_mark: "❎", warning: "⚠️", no_entry: "⛔",
  no_entry_sign: "🚫", stop_sign: "🛑", construction: "🚧", wip: "🚧", rotating_light: "🚨", question: "❓",
  exclamation: "❗", bangbang: "‼️", "100": "💯", hundred: "💯", new: "🆕", free: "🆓", up: "🆙", cool: "🆒",
  ok: "🆗", sos: "🆘", arrow_up: "⬆️", arrow_down: "⬇️", arrow_left: "⬅️", arrow_right: "➡️",
  arrows_counterclockwise: "🔄", repeat: "🔁", soon: "🔜", top: "🔝", recycle: "♻️", infinity: "♾️",
  red_circle: "🔴", large_blue_circle: "🔵", green_circle: "🟢", yellow_circle: "🟡", orange_circle: "🟠",
  purple_circle: "🟣", white_circle: "⚪", black_circle: "⚫", coffee: "☕", tea: "🍵", beer: "🍺", beers: "🍻",
  champagne: "🍾", clinking_glasses: "🥂", wine_glass: "🍷", pizza: "🍕", hamburger: "🍔", fries: "🍟",
  taco: "🌮", cake: "🍰", birthday: "🎂", cookie: "🍪", doughnut: "🍩", apple: "🍎", avocado: "🥑", popcorn: "🍿",
  sunny: "☀️", sun: "☀️", cloud: "☁️", snowflake: "❄️", rainbow: "🌈", umbrella: "☂️", moon: "🌙",
  earth_americas: "🌎", earth_africa: "🌍", earth_asia: "🌏", globe_with_meridians: "🌐", seedling: "🌱",
  herb: "🌿", four_leaf_clover: "🍀", evergreen_tree: "🌲", palm_tree: "🌴", cactus: "🌵", rose: "🌹",
  sunflower: "🌻", tulip: "🌷", cherry_blossom: "🌸", dog: "🐶", cat: "🐱", unicorn: "🦄", bug: "🐛", bee: "🐝",
  butterfly: "🦋", turtle: "🐢", snail: "🐌", snake: "🐍", octopus: "🐙", whale: "🐳", dolphin: "🐬",
  penguin: "🐧", owl: "🦉", monkey: "🐒", panda_face: "🐼", fox_face: "🦊", lion: "🦁", tiger: "🐯",
  dart: "🎯", game_die: "🎲", video_game: "🎮", soccer: "⚽", basketball: "🏀", runner: "🏃", running: "🏃",
  man_dancing: "🕺", dancer: "💃", art: "🎨", musical_note: "🎵", notes: "🎶", guitar: "🎸",
  checkered_flag: "🏁", triangular_flag_on_post: "🚩", white_flag: "🏳️",
};

const CODE_RE = /:([a-z0-9_+-]{1,40}):/gi;

/** Replace every known :code: in `text` (code spans in backticks are left alone). */
export function replaceShortcodes(text: string): string {
  return text
    .split(/(`[^`]*`)/g)
    .map((part) =>
      part.startsWith("`")
        ? part
        : part.replace(CODE_RE, (m, code: string) => EMOJI_SHORTCODES[code.toLowerCase()] ?? m),
    )
    .join("");
}

const ALL_CODES = Object.keys(EMOJI_SHORTCODES);

/** Shortcodes starting with (then containing) `query`, best first, one row per emoji. */
export function searchShortcodes(query: string, limit = 8): Array<{ code: string; emoji: string }> {
  const q = query.toLowerCase();
  if (!q) return [];
  const starts = ALL_CODES.filter((c) => c.startsWith(q)).sort((a, b) => a.length - b.length);
  const contains = ALL_CODES.filter((c) => !c.startsWith(q) && c.includes(q));
  const seen = new Set<string>();
  const out: Array<{ code: string; emoji: string }> = [];
  for (const code of [...starts, ...contains]) {
    const emoji = EMOJI_SHORTCODES[code];
    if (seen.has(emoji)) continue;
    seen.add(emoji);
    out.push({ code, emoji });
    if (out.length >= limit) break;
  }
  return out;
}
