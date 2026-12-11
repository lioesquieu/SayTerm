/**
 * CMU 发音词典（ARPAbet）→ IPA，生成 src/data/ipa.txt。
 * 每行 `word\tipa`，运行时按行解析；比 JSON 省约 20% 体积。
 *
 * 数据来源：npm 包 cmu-pronouncing-dictionary（ISC），底层为 CMU Pronouncing Dictionary
 * （Copyright © 1993–2015 Carnegie Mellon University，BSD 2-Clause），署名要求见 README「许可证」。
 *
 * 更新数据时手动执行：npm run ipa
 */
import { dictionary } from "cmu-pronouncing-dictionary";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const VOWELS = new Set([
  "AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY",
  "IH", "IY", "OW", "OY", "UH", "UW",
]);

const MAP = {
  AA: "ɑ", AE: "æ", AH: "ʌ", AO: "ɔ", AW: "aʊ", AY: "aɪ",
  B: "b", CH: "tʃ", D: "d", DH: "ð", EH: "ɛ", ER: "ɝ", EY: "eɪ",
  F: "f", G: "ɡ", HH: "h", IH: "ɪ", IY: "i", JH: "dʒ", K: "k",
  L: "l", M: "m", N: "n", NG: "ŋ", OW: "oʊ", OY: "ɔɪ", P: "p",
  R: "r", S: "s", SH: "ʃ", T: "t", TH: "θ", UH: "ʊ", UW: "u",
  V: "v", W: "w", Y: "j", Z: "z", ZH: "ʒ",
};

/** 合法英语音节首（ARPAbet），用于确定重音符号插在哪：transform → trænsˈfɔrm 而不是 træˈnsfɔrm */
const LEGAL_ONSETS = new Set([
  "P L", "P R", "B L", "B R", "T R", "D R", "K L", "K R", "G L", "G R",
  "F L", "F R", "TH R", "SH R", "S L", "S P", "S T", "S K", "S M", "S N", "S W",
  "T W", "D W", "K W", "G W", "HH W",
  "S P L", "S P R", "S T R", "S K R", "S K W",
]);

/** 单辅音都可作音节首（NG 除外） */
function isLegalOnset(bases) {
  if (bases.length === 1) return bases[0] !== "NG";
  return LEGAL_ONSETS.has(bases.join(" "));
}

/** ARPAbet 音素串 → IPA；重音符号插到重读音节的起始辅音之前（sprite → ˈspraɪt） */
function toIpa(arpabet) {
  const phones = arpabet.trim().split(/\s+/);
  const marks = new Map();

  phones.forEach((p, i) => {
    const m = /^([A-Z]+)([0-2])$/.exec(p);
    if (!m || (m[2] !== "1" && m[2] !== "2")) return;
    // 从重读元音往前收集辅音，按「最大音节首」原则决定音节起点
    const onset = [];
    let start = i;
    while (start > 0) {
      const prev = /^([A-Z]+)/.exec(phones[start - 1]);
      if (!prev || VOWELS.has(prev[1])) break;
      const next = [prev[1], ...onset];
      if (next.length > 3 || !isLegalOnset(next)) break;
      onset.unshift(prev[1]);
      start--;
    }
    if (!marks.has(start)) marks.set(start, m[2] === "1" ? "ˈ" : "ˌ");
  });

  const out = [];
  phones.forEach((p, i) => {
    if (marks.has(i)) out.push(marks.get(i));
    const m = /^([A-Z]+)([0-2])$/.exec(p);
    const base = m ? m[1] : p;
    const stress = m ? m[2] : "";
    let ipa = MAP[base] ?? base.toLowerCase();
    if (base === "AH" && stress === "0") ipa = "ə";
    if (base === "ER" && stress === "0") ipa = "ɚ";
    out.push(ipa);
  });
  return out.join("");
}

/**
 * 补充表：CMU 词典未收录的常见技术词（人工核对读音）。
 * 只收高频词，避免用户频繁手填；生僻词仍手填。
 */
const EXTRA_IPA = {
  renderer: "ˈrɛndərɚ",
  frustum: "ˈfrʌstəm",
  serialization: "ˌsɪriələˈzeɪʃən",
  deserialize: "diˈsɪriəlaɪz",
  raycast: "ˈreɪˌkæst",
  raycasting: "ˈreɪˌkæstɪŋ",
  framebuffer: "ˈfreɪmˌbʌfɚ",
  batching: "ˈbætʃɪŋ",
  tweening: "ˈtwinɪŋ",
  quaternion: "kwəˈtɝniən",
  tessellation: "ˌtɛsəˈleɪʃən",
  viewport: "ˈvjuˌpɔrt",
  spritesheet: "ˈspraɪtˌʃit",
  pathfinding: "ˈpæθˌfaɪndɪŋ",
  lerp: "lɝp",
  hitbox: "ˈhɪtˌbɑks",
  mipmap: "ˈmɪpˌmæp",
  despawn: "diˈspɔn",
  middleware: "ˈmɪdəlˌwɛr",
};

const lines = [];
for (const [word, arpabet] of Object.entries(dictionary)) {
  // 跳过 WORD(2) 这类变体，保留主读音
  if (word.includes("(")) continue;
  const ipa = toIpa(arpabet);
  if (ipa) lines.push(`${word}\t${ipa}`);
}
const seen = new Set(lines.map((l) => l.slice(0, l.indexOf("\t"))));
for (const [word, ipa] of Object.entries(EXTRA_IPA)) {
  if (!seen.has(word)) lines.push(`${word}\t${ipa}`);
}
lines.sort();

const outFile = resolve(process.cwd(), "src/data/ipa.txt");
mkdirSync(resolve(process.cwd(), "src/data"), { recursive: true });
writeFileSync(outFile, lines.join("\n"), "utf8");

const mb = (Buffer.byteLength(lines.join("\n")) / 1024 / 1024).toFixed(2);
console.log(`生成 ${lines.length} 条音标，${mb} MB → ${outFile}`);
