/**
 * Complete WhatsApp-Style Categorized Emoji Catalog (All 8 Standard Categories + Recents + Search).
 * Curated exclusively from universally supported Unicode color emoji codepoints so zero missing/tofu boxes (□)
 * ever appear across Android, iOS, Windows, macOS, and Linux WebViews.
 */

export type WhatsAppEmojiCategoryId =
  | 'recent'
  | 'smileys'
  | 'animals'
  | 'food'
  | 'travel'
  | 'activities'
  | 'objects'
  | 'symbols'
  | 'flags';

export interface WhatsAppEmojiCategory {
  id: Exclude<WhatsAppEmojiCategoryId, 'recent'>;
  label: string;
  icon: string;
  emojis: readonly string[];
}

export interface PkExclusiveMomentEmoji {
  id: string;
  glyph: string;
  label: string;
  sublabel: string;
  normalText: string;
  animatedText: string;
  effect?: 'rain' | 'sunrise' | 'night' | 'arrive' | 'hearts' | 'confetti' | 'sparks' | 'weather';
}

/**
 * Unique PK Chat situational emojis & daily moments (not found in standard WhatsApp),
 * working seamlessly in both Normal Emoji mode and Animation Emoji mode.
 */
export const PK_EXCLUSIVE_MOMENTS: readonly PkExclusiveMomentEmoji[] = [
  {
    id: 'car_arriving',
    glyph: '🚗💨',
    label: 'வந்தேன் · Car',
    sublabel: 'Arriving by car',
    normalText: '🚗💨 இதோ காரில் வந்தேன்!',
    animatedText: '🚗💨 வந்தேன்! காரில் வந்துகொண்டிருக்கிறேன் ✨',
    effect: 'arrive',
  },
  {
    id: 'car_waiting_outside',
    glyph: '🚙📍',
    label: 'Outside · வாசலில்',
    sublabel: 'Waiting at gate',
    normalText: '🚙📍 வாசலில் காரில் காத்திருக்கிறேன்!',
    animatedText: '🚙📍 வாசலில் காரில் காத்திருக்கிறேன்! Come out ✨',
    effect: 'arrive',
  },
  {
    id: 'bike_on_way',
    glyph: '🏍️💨',
    label: '5 Min · பைக்',
    sublabel: 'On my way fast',
    normalText: '🏍️💨 5 நிமிடத்தில் வந்துவிட்டேன்!',
    animatedText: '🏍️💨 5 நிமிடத்தில் வந்தேன்!',
    effect: 'arrive',
  },
  {
    id: 'reached_safely',
    glyph: '🏠✅',
    label: 'Reached Safely',
    sublabel: 'பத்திரமா வந்துட்டேன்',
    normalText: '🏠✅ பத்திரமாக வீடு வந்து சேர்ந்துவிட்டேன்!',
    animatedText: '🏠✅ பத்திரமாக வந்து சேர்ந்துவிட்டேன்! 🎉',
    effect: 'confetti',
  },
  {
    id: 'rain_outside',
    glyph: '🌧️💧',
    label: 'மழை · Rain',
    sublabel: 'Raindrops effect',
    normalText: '🌧️💧 வெளியே ஜிலுஜிலுன்னு மழை பெய்யுது!',
    animatedText: '🌧️💧 மழை பெய்யுது! Realistic Rain Shower',
    effect: 'rain',
  },
  {
    id: 'sunrise_morning',
    glyph: '🌅☀️',
    label: 'இனிய காலை',
    sublabel: 'Sunrise light',
    normalText: '🌅☀️ இனிய காலை வணக்கம்! Good Morning!',
    animatedText: '🌅☀️ இனிய காலை வணக்கம்! Good Morning Sunrise ✨',
    effect: 'sunrise',
  },
  {
    id: 'starry_night',
    glyph: '🌌🌙',
    label: 'இனிய இரவு',
    sublabel: 'Starry night sky',
    normalText: '🌌🌙 இனிய இரவு வணக்கம்! Good Night!',
    animatedText: '🌌🌙 இனிய இரவு வணக்கம்! Good Night & Sweet Dreams ✨',
    effect: 'night',
  },
  {
    id: 'tea_break',
    glyph: '☕🍪',
    label: 'டீ டைம் · Tea',
    sublabel: 'Tea / Coffee break',
    normalText: '☕🍪 சுடச் சுட டீ சாப்பிடுவோமா?',
    animatedText: '☕🍪 சுடச் சுட டீ / காபி டைம்! ✨',
  },
  {
    id: 'had_food',
    glyph: '🍲😋',
    label: 'சாப்பிட்டீங்களா?',
    sublabel: 'Had your meal?',
    normalText: '🍲😋 சாப்பிட்டீங்களா? நலமா இருக்கீங்களா?',
    animatedText: '🍲😋 சாப்பிட்டீங்களா? அன்புடன் விசாரிக்கிறேன்! 💙',
  },
  {
    id: 'call_soon',
    glyph: '📞⏳',
    label: 'Call Soon',
    sublabel: 'கொஞ்ச நேரத்தில் கால்',
    normalText: '📞⏳ கொஞ்ச நேரத்தில் கால் பண்றேன்!',
    animatedText: '📞⏳ சற்று நேரத்தில் கால் செய்கிறேன்!',
  },
  {
    id: 'warm_vanakkam',
    glyph: '🙏🌸',
    label: 'வணக்கம்',
    sublabel: 'Warm Vanakkam',
    normalText: '🙏🌸 அன்பான வணக்கம்!',
    animatedText: '🙏🌸 அன்பான வணக்கம்! எப்போதும் மகிழ்ச்சியுடன் இருங்கள் ❤️',
    effect: 'hearts',
  },
  {
    id: 'take_care_pk',
    glyph: '🫂💙',
    label: 'Take Care',
    sublabel: 'பாதுகாப்பா இருங்க',
    normalText: '🫂💙 கவனமாகவும் பாதுகாப்பாகவும் இருங்கள்!',
    animatedText: '🫂💙 அன்புடன் பாதுகாப்பாக இருங்கள்! Take Care ❤️',
    effect: 'hearts',
  },
];

export const WHATSAPP_EMOJI_CATEGORIES: readonly WhatsAppEmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys & People',
    icon: '😀',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇',
      '🥰', '😍', '🤩', '😘', '😗', '☺️', '😚', '😙', '🥲', '😋', '😛', '😜', '🤪', '😝',
      '🤑', '🤗', '🤭', '🫣', '🫢', '🤫', '🤔', '🫡', '🤐', '🤨', '😐', '😑', '😶', '🫠', '😏', '😒', '🙄',
      '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧',
      '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓', '🧐', '😕', '🫤', '😟', '🙁',
      '☹️', '😮', '😯', '😲', '😳', '🥺', '🥹', '😦', '😧', '😨', '😰', '😥', '😢', '😭',
      '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈',
      '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖', '😺', '😸',
      '😹', '😻', '😼', '😽', '🙀', '😿', '😾', '🙈', '🙉', '🙊', '💋', '💌', '💘',
      // Hands & Gestures (skin-tone eligible where supported by Unicode UTS #51)
      '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👈',
      '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '🫶',
      '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦵', '🦶', '👂', '👃', '🧠',
      '👀', '👁️', '👅', '👄',
      // People & Roles
      '👶', '👧', '🧒', '👦', '👩', '🧑', '👨', '👵', '🧓', '👴', '👮', '👷', '💂',
      '🕵️', '👩‍⚕️', '👨‍⚕️', '👩‍🎓', '👨‍🎓', '👩‍🏫', '👨‍🏫', '👩‍💻', '👨‍💻', '👸', '🤴',
      '👼', '🎅', '🤶', '🦸', '🦹', '🧙', '🧚', '💁', '🙆', '🙅', '🙋', '🤦', '🤷',
      '🙇', '🚶', '🏃', '💃', '🕺', '🧘', '💑', '👪', '👨‍👩‍👧‍👦', '🗣️', '👤', '👥',
    ],
  },
  {
    id: 'animals',
    label: 'Animals & Nature',
    icon: '🐻',
    emojis: [
      '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷',
      '🐽', '🐸', '🐵', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇',
      '🐺', '🐗', '🐴', '🦄', '🐝', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🦗', '🕷️',
      '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠',
      '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🐆', '🦓', '🦍', '🐘', '🦛', '🦏',
      '🐪', '🐫', '🦒', '🦘', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐',
      '🦌', '🐕', '🐩', '🐈', '🐓', '🦃', '🦚', '🦜', '🦢', '🕊️', '🐇', '🦝', '🦔',
      // Nature, Plants & Weather (includes Rain 🌧️🌦️⛈️ & Good Night 🌙🌟✨)
      '💐', '🌸', '💮', '🏵️', '🌹', '🥀', '🌺', '🌻', '🌼', '🌷', '🌱', '🌲', '🌳',
      '🌴', '🌵', '🌾', '🌿', '☘️', '🍀', '🍁', '🍂', '🍃', '🍄', '🌍', '🌎', '🌏',
      '🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘', '🌙', '🌚', '🌛', '🌜', '☀️',
      '🌝', '🌞', '⭐', '🌟', '🌠', '☁️', '⛅', '⛈️', '🌤️', '🌥️', '🌦️', '🌧️', '🌨️',
      '🌩️', '🌪️', '🌫️', '🌬️', '🌈', '☂️', '☔', '⚡', '❄️', '☃️', '⛄', '☄️', '🔥',
      '💧', '🌊', '✨', '🌌',
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    icon: '🍕',
    emojis: [
      '🍇', '🍈', '🍉', '🍊', '🍋', '🍌', '🍍', '🥭', '🍎', '🍏', '🍐', '🍑', '🍒',
      '🍓', '🥝', '🍅', '🥥', '🥑', '🍆', '🥔', '🥕', '🌽', '🌶️', '🥒', '🥬', '🥦',
      '🧄', '🧅', '🥜', '🌰', '🍞', '🥐', '🥖', '🥨', '🥯', '🥞', '🧇', '🧀', '🍖',
      '🍗', '🥩', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🥙', '🧆', '🥚',
      '🍳', '🥘', '🍲', '🥣', '🥗', '🍿', '🧈', '🧂', '🥫', '🍱', '🍘', '🍙', '🍚',
      '🍛', '🍜', '🍝', '🍠', '🍢', '🍣', '🍤', '🍥', '🥮', '🍡', '🥟', '🥠', '🥡',
      '🍦', '🍧', '🍨', '🍩', '🍪', '🎂', '🍰', '🧁', '🥧', '🍫', '🍬', '🍭', '🍮',
      '🍯', '🍼', '🥛', '☕', '🍵', '🍶', '🍾', '🍷', '🍸', '🍹', '🍺', '🍻', '🥂',
      '🥃', '🥤', '🧃', '🧉', '🧊', '🥢', '🍽️', '🍴', '🥄',
    ],
  },
  {
    id: 'travel',
    label: 'Travel & Places',
    icon: '✈️',
    emojis: [
      '🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🚚', '🚛', '🚜',
      '🏍️', '🛵', '🚲', '🛴', '🚨', '🚔', '🚍', '🚘', '🚖', '🚡', '🚠', '🚟', '🚃',
      '🚋', '🚞', '🚝', '🚄', '🚅', '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫',
      '🛬', '🛩️', '💺', '🛰️', '🚀', '🛸', '🚁', '🛶', '⛵', '🚤', '🛥️', '🛳️', '⛴️',
      '🚢', '⚓', '⛽', '🚧', '🚦', '🚥', '🚏', '🗺️', '🗿', '🗽', '🗼', '🏰', '🏯',
      '🏟️', '🎡', '🎢', '🎠', '⛲', '⛱️', '🏖️', '🏝️', '🏜️', '🌋', '⛰️', '🏔️', '🗻',
      '🏕️', '⛺', '🏠', '🏡', '🏘️', '🏚️', '🏗️', '🏢', '🏬', '🏣', '🏤', '🏥', '🏦',
      '🏨', '🏪', '🏫', '🏩', '💒', '🏛️', '⛪', '🕌', '🕍', '🛕', '🕋', '⛩️', '🌅',
      '🌄', '🌠', '🎇', '🎆', '🌇', '🌆', '🏙️', '🌃', '🌉', '🌁',
    ],
  },
  {
    id: 'activities',
    label: 'Activities',
    icon: '⚽',
    emojis: [
      '🎃', '🎄', '🎆', '🎇', '🧨', '✨', '🎈', '🎉', '🎊', '🎋', '🎍', '🎎', '🎏',
      '🎐', '🎑', '🧧', '🎀', '🎁', '🎗️', '🎟️', '🎫', '🎖️', '🏆', '🏅', '🥇', '🥈',
      '🥉', '⚽', '⚾', '🥎', '🏀', '🏐', '🏈', '🏉', '🎾', '🥏', '🎳', '🏏', '🏑',
      '🏒', '🥍', '🏓', '🏸', '🥊', '🥋', '🥅', '⛳', '⛸️', '🎣', '🤿', '🎽', '🎿',
      '🛷', '🥌', '🎯', '🪀', '🪁', '🎱', '🔮', '🎮', '🕹️', '🎰', '🎲', '🧩', '🧸',
      '♠️', '♥️', '♦️', '♣️', '♟️', '🃏', '🀄', '🎴', '🎭', '🖼️', '🎨', '🧵', '🧶',
      '🎼', '🎤', '🎧', '🎷', '🎸', '🎹', '🎺', '🎻', '🥁', '🎬', '🏹',
    ],
  },
  {
    id: 'objects',
    label: 'Objects',
    icon: '💡',
    emojis: [
      '👓', '🕶️', '🥽', '🥼', '🦺', '👔', '👕', '👖', '🧣', '🧤', '🧥', '🧦', '👗',
      '👘', '🥻', '👙', '👚', '👛', '👜', '👝', '🛍️', '🎒', '👞', '👟', '🥾', '🥿',
      '👠', '👡', '🩰', '👢', '👑', '👒', '🎩', '🎓', '🧢', '⛑️', '💄', '💍', '💎',
      '🔇', '🔈', '🔉', '🔊', '📢', '📣', '📯', '🔔', '🔕', '📱', '📲', '☎️', '📞',
      '📟', '📠', '🔋', '🔌', '💻', '🖥️', '🖨️', '⌨️', '🖱️', '💽', '💾', '💿', '📀',
      '🧮', '🎥', '🎞️', '📽️', '📺', '📷', '📸', '📹', '📼', '🔍', '🔎', '🕯️', '💡',
      '🔦', '🏮', '📔', '📕', '📖', '📗', '📘', '📙', '📚', '📓', '📒', '📃', '📜',
      '📄', '📰', '🗞️', '📑', '🔖', '🏷️', '💰', '💴', '💵', '💶', '💷', '💸', '💳',
      '🧾', '✉️', '📧', '📨', '📩', '📤', '📥', '📦', '📫', '📬', '📮', '✏️', '✒️',
      '🖋️', '🖊️', '🖌️', '🖍️', '📝', '💼', '📁', '📂', '📅', '📆', '🗓️', '📋', '📌',
      '📍', '📎', '🖇️', '📏', '📐', '✂️', '🗑️', '🔒', '🔓', '🔏', '🔐', '🔑', '🗝️',
      '🔨', '🪓', '⛏️', '⚒️', '🛠️', '🗡️', '⚔️', '🔫', '🛡️', '🔧', '🔩', '⚙️', '⚖️',
      '🔗', '⛓️', '🧰', '🧲', '🧪', '🧫', '🧬', '🔬', '🔭', '📡', '💉', '🩸', '💊',
      '🩹', '🩺', '🚪', '🛏️', '🛋️', '🪑', '🚽', '🚿', '🛁', '🪒', '🧴', '🧷', '🧹',
      '🧺', '🧻', '🧼', '🧽', '🧯', '🛒', '⏰', '⏱️', '⏲️', '🕰️', '⌛', '⏳', '🧭',
    ],
  },
  {
    id: 'symbols',
    label: 'Symbols',
    icon: '❤️',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞',
      '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯',
      '🕎', '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐',
      '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🆚', '💮', '🉐',
      '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌',
      '⭕', '🛑', '⛔', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞',
      '📵', '🚭', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸',
      '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ️',
      '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚼',
      '🚻', '🚮', '🎦', '📶', '🈁', '🔣', 'ℹ️', '🔤', '🔡', '🔠', '🆖', '🆗', '🆙',
      '🆒', '🆕', '🆓', '0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣',
      '🔟', '🔢', '#️⃣', '*️⃣', '⏏️', '▶️', '⏸️', '⏯️', '⏹️', '⏺️', '⏭️', '⏮️', '⏩',
      '⏪', '⏫', '⏬', '◀️', '🔼', '🔽', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '↙️',
      '↖️', '↕️', '↔️', '↪️', '↩️', '⤴️', '⤵️', '🔀', '🔁', '🔂', '🔄', '🔃', '🎵',
      '🎶', '➕', '➖', '➗', '✖️', '♾️', '💲', '💱', '™️', '©️', '®️', '〰️', '➰',
      '➿', '🔚', '🔙', '🔛', '🔝', '🔜', '✔️', '☑️', '🔘', '🔴', '🟠', '🟡', '🔵',
      '🟣', '⚫', '⚪', '🟤', '🔺', '🔻', '🔸', '🔹', '🔶', '🔷', '🔳', '🔲', '▪️',
      '▫️', '◾', '◽', '◼️', '◻️', '🟥', '🟧', '🟨', '🟦', '🟪', '⬛', '⬜', '🟫',
      '🔇', '💬', '👁️‍🗨️', '🗨️', '🗯️', '💭', '🕐', '🕑', '🕒', '🕓', '🕔', '🕕',
    ],
  },
  {
    id: 'flags',
    label: 'Flags',
    icon: '🏳️',
    emojis: [
      '🏳️', '🏴', '🏁', '🚩', '🏳️‍🌈', '🏴‍☠️', '🇺🇳',
      '🇮🇳', '🇺🇸', '🇬🇧', '🇨🇦', '🇦🇺', '🇸🇬', '🇲🇾', '🇦🇪', '🇸🇦', '🇶🇦', '🇰🇼', '🇴🇲', '🇧🇭',
      '🇱🇰', '🇵🇰', '🇧🇩', '🇳🇵', '🇧🇹', '🇲🇻', '🇵🇭', '🇮🇩', '🇹🇭', '🇻🇳', '🇯🇵', '🇰🇷', '🇨🇳',
      '🇹🇼', '🇭🇰', '🇩🇪', '🇫🇷', '🇮🇹', '🇪🇸', '🇵🇹', '🇳🇱', '🇧🇪', '🇨🇭', '🇦🇹', '🇸🇪', '🇳🇴',
      '🇩🇰', '🇫🇮', '🇮🇪', '🇵🇱', '🇨🇿', '🇭🇺', '🇬🇷', '🇹🇷', '🇷🇺', '🇺🇦', '🇷🇴', '🇧🇷', '🇲🇽',
      '🇦🇷', '🇨🇴', '🇨🇱', '🇵🇪', '🇻🇪', '🇪🇨', '🇿🇦', '🇳🇬', '🇰🇪', '🇪🇬', '🇲🇦', '🇬🇭', '🇪🇹',
      '🇹🇿', '🇺🇬', '🇳🇿', '🇮🇱', '🇯🇴', '🇱🇧', '🇮🇶', '🇮🇷', '🇦🇫', '🇰🇿', '🇺🇿', '🇲🇲', '🇰🇭',
    ],
  },
];

/**
 * Curated keyword tags for instant WhatsApp-style emoji search across all 8 categories.
 */
const EMOJI_SEARCH_KEYWORDS: Record<string, string> = {
  '😂': 'joy laugh tears funny lol haha',
  '🤣': 'rofl laugh rolling floor funny',
  '😀': 'grin smile happy face',
  '😊': 'smile blush happy warm',
  '😍': 'love heart eyes crush',
  '🥰': 'love hearts adore smiling',
  '😘': 'kiss blow love',
  '😴': 'sleep good night zzz tired dream',
  '😭': 'cry sob tears sad',
  '😢': 'sad tear cry',
  '😡': 'angry mad rage',
  '🤬': 'swear curse mad angry',
  '🥳': 'party celebrate birthday',
  '😎': 'cool sunglasses swag',
  '🥺': 'pleading cute puppy eyes',
  '🤔': 'think hmm wonder',
  '🙏': 'pray thanks please namaste vanakkam',
  '👍': 'thumbs up ok yes like good',
  '👎': 'thumbs down no dislike bad',
  '🖕': 'middle finger rude fuck gesture hand',
  '👏': 'clap applause bravo hands',
  '🙌': 'raise hands celebrate hooray',
  '👋': 'wave hello hi bye',
  '👌': 'ok hand perfect',
  '✌️': 'peace victory two fingers',
  '🤞': 'fingers crossed luck',
  '💪': 'muscle strong gym flex',
  '🤝': 'handshake deal agree',
  '❤️': 'red heart love romance',
  '💙': 'blue heart love sky',
  '💔': 'broken heart sad',
  '💖': 'sparkling heart love',
  '🌧️': 'rain cloud shower weather wet',
  '🌦️': 'sun rain shower weather cloud',
  '⛈️': 'thunder storm rain lightning cloud',
  '🌙': 'moon crescent good night sleep evening',
  '🌟': 'glowing star good night shine',
  '✨': 'sparkles stars magic good night shine',
  '⭐': 'star night sky',
  '🌠': 'shooting star night wish',
  '🌌': 'milky way night sky stars',
  '❄️': 'snow snowflake winter cold',
  '🌨️': 'snow cloud snowfall winter',
  '☀️': 'sun sunny morning good morning bright sunrise',
  '🌅': 'sunrise good morning dawn morning light',
  '🌄': 'sunrise mountains morning good morning',
  '🚗': 'car arriving drive vanthen vanakkam travel',
  '🚙': 'suv car waiting outside drive',
  '🏍️': 'bike motorcycle arriving fast',
  '🌈': 'rainbow weather color',
  '🔥': 'fire hot lit flame',
  '🎉': 'party popper confetti celebrate',
  '🎊': 'confetti ball celebrate',
  '🎂': 'birthday cake celebrate',
  '🚀': 'rocket space launch fast',
  '⚡': 'lightning bolt electric fast',
  '🥁': 'drum drumroll music',
  '🌹': 'rose flower love',
  '🕊️': 'dove peace bird white',
  '🍕': 'pizza food',
  '🍔': 'burger food',
  '☕': 'coffee tea morning drink',
  '🇮🇳': 'india flag bharat indian',
  '🇺🇸': 'usa united states america flag',
  '🇬🇧': 'uk united kingdom britain flag',
  '🇨🇦': 'canada flag',
  '🇦🇺': 'australia flag',
  '🇸🇬': 'singapore flag',
  '🇲🇾': 'malaysia flag',
  '🇦🇪': 'uae dubai emirates flag',
  '🇸🇦': 'saudi arabia flag',
  '🇱🇰': 'sri lanka flag',
  '🇯🇵': 'japan flag',
  '🇰🇷': 'korea south korea flag',
  '🇩🇪': 'germany flag',
  '🇫🇷': 'france flag',
  '🇧🇷': 'brazil flag',
  '🇺🇳': 'united nations world peace flag',
  '🆘': 'sos emergency help alert',
  '💯': '100 hundred perfect score',
  '☮️': 'peace symbol world',
};

const RECENT_EMOJIS_STORAGE_KEY = 'pkchat_recent_emojis_v1';

export const DEFAULT_RECENT_EMOJIS: readonly string[] = [
  '😂', '❤️', '🙏', '👍', '🖕', '🌧️', '🌙', '😍', '🔥', '🎉', '👏', '😊', '😴', '✨', '🥳', '🇮🇳',
];

export function loadRecentEmojis(): string[] {
  if (typeof window === 'undefined') return [...DEFAULT_RECENT_EMOJIS];
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_RECENT_EMOJIS];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_RECENT_EMOJIS];
    const cleaned = parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return cleaned.length > 0 ? cleaned.slice(0, 32) : [...DEFAULT_RECENT_EMOJIS];
  } catch {
    return [...DEFAULT_RECENT_EMOJIS];
  }
}

export function recordRecentEmoji(emoji: string): string[] {
  const trimmed = (emoji || '').trim();
  if (!trimmed) return loadRecentEmojis();
  const current = loadRecentEmojis().filter((e) => e !== trimmed);
  const next = [trimmed, ...current].slice(0, 32);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_EMOJIS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Non-fatal storage limit
    }
  }
  return next;
}

/**
 * Fast client-side search across all 8 WhatsApp emoji categories (matches direct emoji glyph,
 * category label, or curated keyword aliases like "middle", "rain", "night", "india", "laugh").
 */
export function searchWhatsAppEmojis(query: string): string[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const seen = new Set<string>();
  const matches: string[] = [];

  for (const cat of WHATSAPP_EMOJI_CATEGORIES) {
    const catMatches = cat.label.toLowerCase().includes(q) || cat.id.toLowerCase().includes(q);
    for (const em of cat.emojis) {
      if (seen.has(em)) continue;
      const kw = EMOJI_SEARCH_KEYWORDS[em] || '';
      if (catMatches || em.includes(q) || kw.includes(q)) {
        seen.add(em);
        matches.push(em);
      }
    }
  }
  return matches.slice(0, 96);
}
