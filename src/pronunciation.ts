/**
 * 专有名词读法覆盖表。
 *
 * 一个词有两处需要兜底：
 * 1. 音标：CMU 词典收录的是通用英语读法，专有名词（尤其游戏/技术名）常与圈内通行读法不同。
 *    例如 godot 按《等待戈多》剧名读 ɡəˈdoʊ（guh-DOH），而引擎圈读 GOD-oh。
 * 2. 朗读：Web Speech 只认拼写，遇到专有名词会按拼读规则念（godot → GO-dot）。
 *    say 是交给 TTS 的替代文本，用真实英文单词拼出目标读音；留空则按原拼写朗读。
 *
 * 命中规则：按完整单词、忽略大小写；标点、空格原样保留。
 * 不是全量词典——只收「CMU 读法不对」或「TTS 必读错」的词，其余不要加。
 * say 尽量由词典里已有的词拼成（coo / jason / cute / nome / kroh），
 * 词典没有的短音节（guh）会让 TTS 走字素规则，实际听感需试听确认。
 */

interface PronunciationOverride {
  /** IPA，不含斜杠 */
  ipa: string;
  /** 供 TTS 使用的替代朗读文本（真实英文单词拼写） */
  say?: string;
}

const OVERRIDES: Record<string, PronunciationOverride> = {
  // 词典已有，但读法是通用语/普通名词读法，不是圈内读法
  godot: { ipa: "ˈɡoʊdoʊ", say: "go doh" }, // 剧名读 guh-DOH，引擎读 GOD-oh
  gnome: { ipa: "ɡəˈnoʊm", say: "guh nome" }, // 词典按「侏儒」读 noʊm，桌面环境 g 要出声
  cocos: { ipa: "ˈkoʊkɔs", say: "ko koss" }, // 词典按可可豆复数读 ˈkoʊkoʊz
  gnu: { ipa: "ˈɡnu", say: "guh new" }, // 官方定义为单音节 g-noo；朗读取 Stallman 常用的两音节读法

  // 词典未收录，TTS 只能按拼写猜
  nginx: { ipa: "ˌɛndʒɪnˈɛks", say: "engine x" },
  kubernetes: { ipa: "ˌkjubɚˈnɛtiz", say: "coo ber net ease" }, // 词尾读 -eez（ease），读成 -iss 是常见错误
  yaml: { ipa: "ˈjæməl", say: "yamul" }, // "ul" 会读成字母 U-L，合并成一个词
  json: { ipa: "ˈdʒeɪsən", say: "jason" },
  qt: { ipa: "ˈkjut", say: "cute" },
  khronos: { ipa: "ˈkroʊnɑs", say: "kroh nos" },
  krita: { ipa: "ˈkritɑ", say: "kree ta" }, // 开发团队读 Kree-ta
  aseprite: { ipa: "ˈeɪspraɪt", say: "ace prite" }, // 官网：ace-prite

  // 词典重音记法不规范：CMU 标了两个主重音（ˈpriˈfæb），读音本身没错，只修显示
  prefab: { ipa: "ˌpriˈfæb" },
};

/** 允许所有格命中：godot's → godot */
const POSSESSIVE = /['’]s$/i;

/** 以咝音结尾的音标，所有格读 /ɪz/ 而不是 /z/ */
const SIBILANT = /(?:s|z|ʃ|ʒ|tʃ|dʒ)$/;

function lookup(word: string): PronunciationOverride | undefined {
  const lower = word.toLowerCase();
  return OVERRIDES[lower] ?? OVERRIDES[lower.replace(POSSESSIVE, "")];
}

export function ipaOverride(word: string): string | undefined {
  const override = lookup(word);
  if (!override) return undefined;
  // 所有格：一般直接接 z（godot's → ˈɡoʊdoʊz）；以咝音结尾时读 ɪz（cocos's → ˈkoʊkɔsɪz）
  if (!POSSESSIVE.test(word)) return override.ipa;
  return `${override.ipa}${SIBILANT.test(override.ipa) ? "ɪz" : "z"}`;
}

/** 播放前把命中的专有名词换成交给 TTS 的朗读文本 */
export function applySpeakOverrides(text: string): string {
  return text.replace(/[A-Za-z][A-Za-z'’]*/g, (word) => {
    const override = lookup(word);
    if (!override?.say) return word;
    return POSSESSIVE.test(word) ? `${override.say}'s` : override.say;
  });
}
