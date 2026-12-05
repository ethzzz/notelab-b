// 爬塔工坊的卡牌与角色数据、卡面文案以及输入净化。

export type CardCategory = "attack" | "defense" | "buff" | "special"

export type EffectType =
  | "damage"          // 伤害
  | "block"           // 获得格挡
  | "draw"            // 抽牌
  | "energy"          // 获得能量
  | "heal"            // 治疗
  | "self-damage"     // 失去生命
  | "apply-vuln"      // 施加易伤（敌方减益）
  | "apply-weak"      // 施加虚弱（敌方减益）
  | "gain-str"        // 获得力量（自身增益，永久）
  | "gain-temp-str"   // 获得本回合力量（自身增益，回合结束消失）
  | "copy-to-discard" // 将本卡复制一张进弃牌堆

/** 作用对象：自身 / 敌方 */
export type EffectTarget = "self" | "enemy"
/** 作用范围：单体 / 群体 / 随机 N（当前单层单敌战斗，all/random 暂按单体结算，为多敌人拓展预留） */
export type EffectScope = { kind: "single" } | { kind: "all" } | { kind: "random"; count: number }

export interface CardEffect {
  type: EffectType
  amount: number
  hits?: number         // 伤害段数（默认 1）
  target?: EffectTarget // 缺省按效果类型取合理方
  scope?: EffectScope
}

// 效果速记构造器（便于卡牌表书写与自定义拓展）
const dm = (amount: number, extra?: Partial<CardEffect>): CardEffect => ({ type: "damage", amount, target: "enemy", scope: { kind: "single" }, ...extra })
const bl = (amount: number): CardEffect => ({ type: "block", amount, target: "self" })
const dr = (amount: number): CardEffect => ({ type: "draw", amount, target: "self" })
const en = (amount: number): CardEffect => ({ type: "energy", amount, target: "self" })
const sd = (amount: number): CardEffect => ({ type: "self-damage", amount, target: "self" })
const vu = (amount: number): CardEffect => ({ type: "apply-vuln", amount, target: "enemy", scope: { kind: "single" } })
const wk = (amount: number): CardEffect => ({ type: "apply-weak", amount, target: "enemy", scope: { kind: "single" } })
const ts = (amount: number): CardEffect => ({ type: "gain-temp-str", amount, target: "self" })
const cp = (): CardEffect => ({ type: "copy-to-discard", amount: 1, target: "self" })

export interface CardDef {
  id: string
  name: string
  icon?: string         // 卡面插画（emoji）
  cost: number          // 能量消耗
  category: CardCategory
  rarity: 0 | 1 | 2     // 0 普通 1 稀有 2 史诗
  effects: CardEffect[] // 按序结算的效果列表
  desc?: string         // 缺省时由 effects 自动生成描述
  spawnOnly?: boolean   // 仅由技能凭空生成，不进入奖励/商店池
  upgraded?: boolean    // 已强化（补给营地/事件强化，效果数值提升）
}

/** 效果 → 文案：修改卡牌数值后描述自动同步 */
const EFFECT_TEXT: Record<EffectType, (e: CardEffect) => string> = {
  "damage": (e) => (e.hits && e.hits > 1 ? `造成 ${e.amount} 点伤害 ${e.hits} 次` : `造成 ${e.amount} 点伤害`),
  "block": (e) => `获得 ${e.amount} 点格挡`,
  "draw": (e) => `抽 ${e.amount} 张牌`,
  "energy": (e) => `获得 ${e.amount} 点能量`,
  "heal": (e) => `回复 ${e.amount} 点生命`,
  "self-damage": (e) => `失去 ${e.amount} 点生命`,
  "apply-vuln": (e) => `施加 ${e.amount} 层易伤`,
  "apply-weak": (e) => `施加 ${e.amount} 层虚弱`,
  "gain-str": (e) => `获得 ${e.amount} 点力量`,
  "gain-temp-str": (e) => `本回合力量 +${e.amount}`,
  "copy-to-discard": () => `将一张本卡放入弃牌堆`,
}

export function cardDesc(def: CardDef): string {
  return def.desc || def.effects.map((e) => EFFECT_TEXT[e.type](e)).join("，")
}

// ---------------- 卡牌表（自定义新卡：追加一条即可，效果/描述全数据驱动） ----------------
const BASE_CARDS: CardDef[] = [
  { id: "strike", name: "打击", icon: "⚔️", cost: 1, category: "attack", rarity: 0, effects: [dm(6)] },
  { id: "defend", name: "防御", icon: "🛡️", cost: 1, category: "defense", rarity: 0, effects: [bl(5)] },
  { id: "bash", name: "痛击", icon: "🔨", cost: 2, category: "attack", rarity: 0, effects: [dm(8), vu(2)] },
  { id: "flex", name: "爆发", icon: "💪", cost: 0, category: "buff", rarity: 0, effects: [ts(2)] },
  { id: "anger", name: "怒火", icon: "😡", cost: 0, category: "attack", rarity: 0, effects: [dm(6), cp()] },
  { id: "heavy", name: "重锤", icon: "🪨", cost: 2, category: "attack", rarity: 1, effects: [dm(14)] },
  { id: "twin", name: "双重打击", icon: "⚡", cost: 1, category: "attack", rarity: 1, effects: [dm(4, { hits: 2 })] },
  { id: "wave", name: "铁壁波动", icon: "🌊", cost: 1, category: "attack", rarity: 1, effects: [dm(5), bl(5)] },
  { id: "shrug", name: "耸肩防御", icon: "🤷", cost: 1, category: "defense", rarity: 1, effects: [bl(8), dr(1)] },
  { id: "blood", name: "放血", icon: "🩸", cost: 0, category: "special", rarity: 1, effects: [sd(3), en(2)] },
  { id: "pommel", name: "剑柄打击", icon: "🗡️", cost: 1, category: "attack", rarity: 1, effects: [dm(9), dr(1)] },
  { id: "armament", name: "武装", icon: "⚙️", cost: 1, category: "defense", rarity: 1, effects: [bl(5), en(1)] },
  { id: "uppercut", name: "上勾拳", icon: "🥊", cost: 2, category: "attack", rarity: 2, effects: [dm(13), wk(1), vu(1)] },
  { id: "carnage", name: "大屠杀", icon: "☠️", cost: 2, category: "attack", rarity: 2, effects: [dm(20)] },
  // 技能生成的专属卡（不进奖励/商店池）
  { id: "shadowstrike", name: "影袭", icon: "🌑", cost: 0, category: "attack", rarity: 1, spawnOnly: true, effects: [dm(10)] },
]
// ---------------- 角色与技能 ----------------
/** 被动触发时机：atk-bonus 全局生效（打出伤害时加成）；block-on-turn-start 回合开始；energy-on-play-count 打出卡片计数；
 *  start-hand-7 尽瘁（开局摸至 7 张 + 每回合准备阶段按卡组攻击卡数回血并观牌重排）；echo-on-play 打出卡片时同调三选一 */
export type PassiveKind =
  | "atk-bonus" | "block-on-turn-start" | "energy-on-play-count"
  | "start-hand-7" | "echo-on-play"
export interface PassiveDef { kind: PassiveKind; name: string; icon: string; desc: string; value: number }

/** 主动技能：冷却就绪后可在战斗中释放；echo-copy 为每轮对战限一次的选牌复制 */
export type SkillKind = "generate-card" | "gain-block" | "draw-cards" | "echo-copy"
export interface SkillDef { kind: SkillKind; name: string; icon: string; desc: string; cooldown: number; value: number; cardId?: string }

export interface CharacterDef {
  id: string
  name: string
  icon: string
  desc: string
  maxHp: number
  startDeck: string[] // 初始卡组（卡牌 id）
  passives: PassiveDef[]
  skill: SkillDef
}

// ---------------- 工坊表单选项与净化 ----------------
export const CATEGORIES: CardCategory[] = ["attack", "defense", "buff", "special"]
export const EFFECT_TYPES: EffectType[] = [
  "damage", "block", "draw", "energy", "heal", "self-damage",
  "apply-vuln", "apply-weak", "gain-str", "gain-temp-str", "copy-to-discard",
]
export const EFFECT_TYPE_LABEL: Record<EffectType, string> = {
  "damage": "伤害", "block": "格挡", "draw": "抽牌", "energy": "能量", "heal": "治疗",
  "self-damage": "自伤", "apply-vuln": "施加易伤", "apply-weak": "施加虚弱",
  "gain-str": "获得力量", "gain-temp-str": "本回合力量", "copy-to-discard": "复制入弃牌堆",
}
export const PASSIVE_KINDS: PassiveKind[] = ["atk-bonus", "block-on-turn-start", "energy-on-play-count", "start-hand-7", "echo-on-play"]
export const PASSIVE_KIND_LABEL: Record<PassiveKind, string> = {
  "atk-bonus": "攻击伤害 +N（全局）", "block-on-turn-start": "回合开始 +N 格挡",
  "energy-on-play-count": "每打 N 张牌 +1 能量", "start-hand-7": "尽瘁套（开局摸 7 + 准备阶段回血观牌）",
  "echo-on-play": "情势（同类牌三选一）",
}
export const SKILL_KINDS: SkillKind[] = ["generate-card", "gain-block", "draw-cards", "echo-copy"]
export const SKILL_KIND_LABEL: Record<SkillKind, string> = {
  "generate-card": "凭空生成指定卡", "gain-block": "立即获得 N 格挡",
  "draw-cards": "立即抽 N 张牌", "echo-copy": "锦囊复刻（每轮限一次选牌复制）",
}

const clampInt = (v: any, lo: number, hi: number, dft: number) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dft
}

/** 净化单条效果：类型/数值非法则丢弃 */
function sanitizeEffect(raw: any): CardEffect | null {
  if (!raw || !EFFECT_TYPES.includes(raw.type)) return null
  const e: CardEffect = { type: raw.type, amount: clampInt(raw.amount, 0, 99, 1) }
  if (raw.type === "damage") e.hits = clampInt(raw.hits, 1, 9, 1)
  if (raw.target === "self" || raw.target === "enemy") e.target = raw.target
  e.scope = { kind: "single" }
  return e
}

/** 净化自定义卡：id/name/至少一条合法效果 缺一不可 */
export function sanitizeCard(raw: any): CardDef | null {
  if (!raw || typeof raw !== "object") return null
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null
  if (!id || !name) return null
  const effects = (Array.isArray(raw.effects) ? raw.effects : []).map(sanitizeEffect).filter(Boolean) as CardEffect[]
  if (effects.length === 0) return null
  return {
    id, name,
    icon: typeof raw.icon === "string" && raw.icon.trim() ? raw.icon.trim() : "🎴",
    cost: clampInt(raw.cost, 0, 9, 1),
    category: CATEGORIES.includes(raw.category) ? raw.category : "attack",
    rarity: raw.rarity === 1 || raw.rarity === 2 ? raw.rarity : 0,
    effects,
    spawnOnly: !!raw.spawnOnly,
  }
}

/** 净化自定义角色：startDeck 过滤为卡池存在的 id，被动/技能类型非法时回退默认 */
export function sanitizeCharacter(raw: any, pool: CardDef[]): CharacterDef | null {
  if (!raw || typeof raw !== "object") return null
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null
  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null
  if (!id || !name) return null
  const ids = new Set(pool.map((c) => c.id))
  let startDeck = (Array.isArray(raw.startDeck) ? raw.startDeck : []).filter((x: any) => typeof x === "string" && ids.has(x))
  if (startDeck.length < 5) startDeck = ["strike", "strike", "strike", "strike", "defend", "defend", "defend", "defend", "bash", "bash"]
  const passives = (Array.isArray(raw.passives) ? raw.passives : [])
    .filter((p: any) => p && PASSIVE_KINDS.includes(p.kind))
    .map((p: any) => ({
      kind: p.kind as PassiveKind,
      name: typeof p.name === "string" && p.name.trim() ? p.name.trim() : PASSIVE_KIND_LABEL[p.kind as PassiveKind],
      icon: typeof p.icon === "string" && p.icon.trim() ? p.icon.trim() : "✨",
      desc: typeof p.desc === "string" ? p.desc : "",
      value: clampInt(p.value, 0, 99, 1),
    }))
  const sk = raw.skill && SKILL_KINDS.includes(raw.skill.kind) ? raw.skill : { kind: "draw-cards" }
  const skill: SkillDef = {
    kind: sk.kind,
    name: typeof sk.name === "string" && sk.name.trim() ? sk.name.trim() : SKILL_KIND_LABEL[sk.kind as SkillKind],
    icon: typeof sk.icon === "string" && sk.icon.trim() ? sk.icon.trim() : "🌟",
    desc: typeof sk.desc === "string" ? sk.desc : "",
    cooldown: clampInt(sk.cooldown, 0, 9, 3),
    value: clampInt(sk.value, 0, 99, 2),
  }
  if (skill.kind === "generate-card") {
    const cid = ids.has(sk.cardId) ? sk.cardId : "shadowstrike"
    skill.cardId = cid
  }
  return {
    id, name,
    icon: typeof raw.icon === "string" && raw.icon.trim() ? raw.icon.trim() : "🧙",
    desc: typeof raw.desc === "string" ? raw.desc : "",
    maxHp: clampInt(raw.maxHp, 30, 200, 80),
    startDeck, passives, skill,
  }
}

/** 合并工坊卡牌与内置卡。同 id 时以工坊内容为准。 */
export function cardPoolOf(cards: readonly CardDef[]): CardDef[] {
  const customIds = new Set(cards.map((card) => card.id))
  return [...BASE_CARDS.filter((card) => !customIds.has(card.id)), ...cards]
}
