/**
 * 朗读文本 → IPA 音标。
 * 数据来自 CMU 发音词典（scripts/build-ipa.mjs 生成 src/data/ipa.txt），
 * 打包进单文件，断网可用、不发起任何网络请求。
 */
import ipaRaw from "./data/ipa.txt?raw";
import { ipaOverride } from "./pronunciation";

const DICT = new Map<string, string>();
for (const line of ipaRaw.split("\n")) {
  const tab = line.indexOf("\t");
  if (tab > 0) DICT.set(line.slice(0, tab), line.slice(tab + 1));
}

/** 26 个字母的读音（缩写逐字母朗读时用） */
const LETTER_IPA: Record<string, string> = {
  a: "eɪ", b: "bi", c: "si", d: "di", e: "i", f: "ɛf", g: "dʒi",
  h: "eɪtʃ", i: "aɪ", j: "dʒeɪ", k: "keɪ", l: "ɛl", m: "ɛm", n: "ɛn",
  o: "oʊ", p: "pi", q: "kju", r: "ɑr", s: "ɛs", t: "ti", u: "ju",
  v: "vi", w: "ˈdʌbəlju", x: "ɛks", y: "waɪ", z: "zi",
};

const DIGIT_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
];

export interface PhoneticResult {
  /** 音标串（不含首尾斜杠），查不到的词以 ? 占位 */
  value: string;
  /** 词典中缺失的词，提示用户可手填覆盖 */
  missing: string[];
}

/**
 * 将朗读文本转成 IPA 音标。
 * - 按空白 / 连字符 / 下划线分词，忽略标点
 * - 连续 ≥2 个单字母视为缩写，按字母名读音（A P I → eɪ pi aɪ）
 * - 数字逐位转英文词再查（2 → two）
 * - 全部无法识别时返回 null
 * - 覆盖表中的专有名词优先于词典
 */
export function speakTextToPhonetic(text: string): PhoneticResult | null {
  const tokens = text
    .split(/[\s\-_]+/)
    .map((t) => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ""))
    .filter((t) => t !== "");
  if (tokens.length === 0) return null;

  const isLetter = tokens.map((t) => /^[A-Za-z]$/.test(t));
  const spellOut = isLetter.map((is, i) => is && Boolean(isLetter[i - 1] || isLetter[i + 1]));

  const parts: string[] = [];
  const missing: string[] = [];
  tokens.forEach((token, i) => {
    let ipa: string | undefined;
    if (spellOut[i]) {
      ipa = LETTER_IPA[token.toLowerCase()];
    } else if (/^\d+$/.test(token)) {
      const words = token.split("").map((d) => DICT.get(DIGIT_WORDS[Number(d)]));
      ipa = words.every(Boolean) ? words.join(" ") : undefined;
    } else {
      // 专有名词优先用覆盖表（CMU 收录的读法常与圈内通行读法不同）
      ipa = ipaOverride(token) ?? DICT.get(token.toLowerCase());
    }
    if (ipa) {
      parts.push(ipa);
    } else {
      parts.push("?");
      missing.push(token);
    }
  });

  if (parts.every((p) => p === "?")) return null;
  return { value: parts.join(" "), missing };
}
