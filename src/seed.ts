import { codeToSpeakText } from "./normalizer";
import { Term, TermStatus, uuid } from "./types";

/** 首次打开预置的示例词（需求第 14 节） */
const SEED_ROWS: Array<[string, string, string, string]> = [
  ["SpriteFrame", "sprite frame", "精灵帧", "Cocos 渲染"],
  ["SpriteAtlas", "sprite atlas", "精灵图集", "Cocos 渲染"],
  ["Texture2D", "texture two D", "二维纹理", "Cocos 渲染"],
  ["MeshRenderer", "mesh renderer", "网格渲染器", "Cocos 渲染"],
  ["RenderTexture", "render texture", "渲染纹理", "Cocos 渲染"],
  ["Material", "material", "材质", "Cocos 渲染"],
  ["Shader", "shader", "着色器", "Cocos 渲染"],
  ["DrawCall", "draw call", "绘制调用", "性能"],
  ["Batch", "batch", "合批", "性能"],
  ["Frustum", "frustum", "视锥体", "渲染"],
  ["Occlusion", "occlusion", "遮挡剔除", "渲染"],
  ["Node", "node", "节点", "Cocos 基础"],
  ["Prefab", "prefab", "预制体", "Cocos 基础"],
  ["Component", "component", "组件", "Cocos 基础"],
  ["Director", "director", "导演 / 全局调度", "Cocos 基础"],
  ["AssetBundle", "asset bundle", "资源包", "资源"],
  ["AssetManager", "asset manager", "资源管理器", "资源"],
  ["Instantiate", "instantiate", "实例化", "Cocos 基础"],
  ["Serialization", "serialization", "序列化", "数据"],
  ["Deserialize", "deserialize", "反序列化", "数据"],
  ["RigidBody2D", "rigid body two D", "二维刚体", "物理"],
  ["Collider2D", "collider two D", "二维碰撞体", "物理"],
  ["AnimationClip", "animation clip", "动画剪辑", "动画"],
  ["AnimationState", "animation state", "动画状态", "动画"],
  ["Tween", "tween", "缓动动画", "动画"],
  ["Hierarchy", "hierarchy", "层级面板", "编辑器"],
  ["Inspector", "inspector", "属性面板", "编辑器"],
  ["Widget", "widget", "对齐组件", "UI"],
  ["Canvas", "canvas", "画布", "UI"],
  ["Camera", "camera", "相机", "渲染"],
];

/**
 * 常见读错词（schema v2 新增）。
 * speakText 保留原拼写，音标与朗读由 pronunciation.ts 的覆盖表提供，
 * 因此读法只需在覆盖表里改一处。
 */
const PRONUNCIATION_SEED_ROWS: Array<[string, string, string, string]> = [
  ["Godot", "godot", "Godot 游戏引擎", "易读错"],
  ["GNOME", "gnome", "GNOME 桌面环境", "易读错"],
  ["Cocos", "cocos", "Cocos 游戏引擎", "易读错"],
  ["GNU", "gnu", "GNU 自由软件项目", "易读错"],
  ["Nginx", "nginx", "Nginx 反向代理服务器", "易读错"],
  ["Kubernetes", "kubernetes", "Kubernetes 容器编排平台", "易读错"],
  ["YAML", "yaml", "YAML 配置格式", "易读错"],
  ["JSON", "json", "JSON 数据交换格式", "易读错"],
  ["Qt", "qt", "Qt 跨平台应用框架", "易读错"],
  ["Khronos", "khronos", "Khronos 图形标准组织", "易读错"],
  ["Krita", "krita", "Krita 数字绘画软件", "易读错"],
  ["Aseprite", "aseprite", "Aseprite 像素画工具", "易读错"],
];

function rowsToTerms(rows: Array<[string, string, string, string]>): Term[] {
  const now = new Date().toISOString();
  return rows.map(([code, speakText, meaning, category]) => ({
    id: uuid(),
    code,
    speakText,
    meaning,
    category,
    note: "",
    status: "new" as TermStatus,
    reviewCount: 0,
    lastPracticedAt: null,
    createdAt: now,
    updatedAt: now,
  }));
}

export function buildSeedTerms(): Term[] {
  return rowsToTerms([...SEED_ROWS, ...PRONUNCIATION_SEED_ROWS]);
}

/** 仅供 schema v1 → v2 迁移：老词库只补这批新增词，不重发其它示例词 */
export function buildPronunciationSeedTerms(): Term[] {
  return rowsToTerms(PRONUNCIATION_SEED_ROWS);
}

/** 从批量文本等来源构造一条新词条；speakText 为空时自动生成 */
export function buildTerm(input: {
  code: string;
  speakText?: string;
  phonetic?: string;
  meaning?: string;
  category?: string;
  note?: string;
  status?: TermStatus;
}): Term {
  const now = new Date().toISOString();
  const code = input.code.trim();
  const speakText = (input.speakText ?? "").trim() || codeToSpeakText(code);
  const phonetic = (input.phonetic ?? "").replace(/^\/+|\/+$/g, "").trim();
  return {
    id: uuid(),
    code,
    speakText,
    ...(phonetic ? { phonetic } : {}),
    meaning: (input.meaning ?? "").trim(),
    category: (input.category ?? "").trim() || "未分类",
    note: (input.note ?? "").trim(),
    status: input.status ?? "new",
    reviewCount: 0,
    lastPracticedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}
