/**
 * 代码写法 → 朗读文本（只求可用初稿，用户可手动覆盖）。
 *
 * 规则顺序（见需求 6.3）：
 * 1. 去首尾空格
 * 2. 下划线 / 连字符视为分词符
 * 3. 驼峰边界插空格：SpriteFrame → Sprite Frame，HTTPServer → HTTP Server
 * 4. 连续大写缩写逐字母朗读：API → A P I，UI → U I
 * 5. 常见数字读法：2D → two D，3D → three D
 * 6. 统一转小写，保留逐字母缩写与数字后单字母的大写
 * 7. 合并多余空格
 */

const DIGIT_WORDS = [
  "zero", "one", "two", "three", "four",
  "five", "six", "seven", "eight", "nine",
];

export function codeToSpeakText(code: string): string {
  let s = code.trim().replace(/[_-]+/g, " ");

  // 驼峰与小写→大写边界
  s = s.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  // 缩写结尾接新词：HTTPServer → HTTP Server
  s = s.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  // 字母与数字分界：Texture2D → Texture 2 D
  s = s.replace(/([A-Za-z])(\d)/g, "$1 $2").replace(/(\d)([A-Za-z])/g, "$1 $2");

  const tokens = s.split(/\s+/).filter(Boolean);
  const out: string[] = [];

  tokens.forEach((tok, i) => {
    const prev = tokens[i - 1] ?? "";
    const next = tokens[i + 1] ?? "";

    if (/^\d+$/.test(tok)) {
      // 单个数字读作英文单词，多位数保留原样交给 TTS
      out.push(tok.length === 1 ? DIGIT_WORDS[Number(tok)] : tok);
      return;
    }
    // 连续大写缩写：API → A P I
    if (/^[A-Z]{2,}$/.test(tok)) {
      out.push(tok.split("").join(" "));
      return;
    }
    // 紧邻数字的单个字母：2D / 2d → two D
    if (/^[A-Za-z]$/.test(tok) && (/^\d+$/.test(prev) || /^\d+$/.test(next))) {
      out.push(tok.toUpperCase());
      return;
    }
    out.push(tok.toLowerCase());
  });

  return out.join(" ").replace(/\s+/g, " ").trim();
}
