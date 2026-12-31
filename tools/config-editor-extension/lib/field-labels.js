'use strict';

/**
 * 配置字段名 → 简短中文标签字典。
 * 编辑器把英文 key 显示为「中文（key）」，鼠标悬浮时优先显示配置内
 * 同级的 _doc_<key> 详细中文说明（由 config-io 读取的原始 JSON 提供），
 * 没有 _doc_ 时用这里的短标签作为兜底说明。
 *
 * 兵种 / 建筑 / 羁绊 / 种族名取自 config/*.json 内已有的中文 name，
 * 通用字段名（gold / cost / level …）按项目语义统一翻译。
 * 纯数字 key（等级 / 数组下标 / 玩家序号）不在此表，渲染时保持原样。
 */
const LABELS = {
  // —— 货币 / 资源 / 经济 ——
  gold: '金币', coin: '金币', diamond: '钻石', stardust: '星尘', starDust: '星尘',
  medal: '勋章', heroTickets: '英雄券', realMoney: '真实货币',
  initialGold: '初始金币', baseGoldRate: '基础金币产出', goldRate: '金币产出速率',
  goldRateModifier: '金币产出修正', killGoldPerWarrior: '单兵击杀赏金',
  killGoldLevelStep: '击杀赏金等级步进', economy: '经济',
  // —— 通用属性 ——
  cost: '消耗', costPerLevel: '每级消耗', upgradeCost: '升级消耗',
  upgradeCostBase: '升级基础消耗', upgradeCostMultiplier: '升级消耗倍率',
  unlockCost: '解锁消耗', value: '数值', valuePerLevel: '每级数值',
  count: '数量', defaultCount: '默认数量', maxCount: '最大数量',
  maxValue: '最大值', minValue: '最小值', cap: '上限', limit: '限制',
  level: '等级', defaultLevel: '默认等级', maxLevel: '最高等级',
  bossLevel: '首领等级', maxQuality: '最高品质', maxUnitLevel: '兵种最高等级',
  maxWarriors: '战士上限', hqCount: '主城数量',
  hp: '生命值', hpCoeff: '生命系数', hpModifier: '生命修正',
  attackDamage: '攻击伤害', attackCoeff: '攻击系数', attackBonus: '攻击加成',
  attackBonusModifier: '攻击加成修正', attackRange: '攻击范围',
  attackCooldown: '攻击冷却', defense: '防御', defenseBonus: '防御加成',
  defenseModifier: '防御修正', armor: '护甲', damageBonus: '伤害加成',
  damageReduction: '伤害减免', damageReflect: '伤害反弹',
  crit: '暴击', critBonus: '暴击加成', critDamageMultiplier: '暴击伤害倍率',
  critIntensity: '暴击强度', speed: '速度', speedBonus: '速度加成',
  speedBonusModifier: '速度加成修正', speedCoeff: '速度系数', speedMult: '速度倍率',
  range: '范围', splash: '溅射', firstStrike: '先手', slowOnHit: '命中减速',
  revive: '复活', reviveChance: '复活概率', reviveCount: '复活次数',
  heal: '治疗', postBattleHeal: '战后治疗', multiplier: '倍率', ratio: '比例',
  weight: '权重', bonus: '加成', bonuses: '加成列表', allStatBonus: '全属性加成',
  mainStat: '主属性', mainStatRange: '主属性范围', subStats: '副属性',
  subStatCount: '副属性数量', statTypes: '属性类型', statsPerLevel: '每级属性',
  baseStats: '基础属性', power: '战力', expPerLevel: '每级经验',
  expSources: '经验来源', productionTime: '生产时间', interval: '间隔',
  cooldown: '冷却', duration: '时长', defaultDuration: '默认时长',
  defaultIntensity: '默认强度', throttle: '节流',
  dailyLimit: '每日上限', dailyPurchaseLimit: '每日限购',
  dailyRefreshHour: '每日刷新时间', refreshInterval: '刷新间隔',
  threshold: '阈值', thresholds: '阈值列表', groupThreshold: '编队阈值',
  groupThresholdReduction: '编队阈值减免', hqBufferMax: '主城缓冲上限',
  unitAttackCoefficient: '单位攻击系数',
  // —— 对局规则 / AI 段位档（2026-12-31 M4/M5/M6）——
  battle: '对局规则', maxDuration: '单局时长上限', buildingDamageScale: '攻城伤害系数',
  firstDecisionSec: 'AI首次决策提前', behaviorFactors: '难度行为倍率', tierLadder: '段位AI养成档',
  key: '标识', equivLevel: 'AI等效等级', hqLevel: 'AI主城等级', warriorAttackBase: '战士基础攻击',
  buildingDefenseReduction: '建筑防御减伤', buildingHpBonus: '建筑生命加成',
  warriorRate: '战士产出', decisionInterval: '决策间隔',
  // —— 地图 / 战斗 ——
  radius: '半径', baseRadius: '基础半径', radiusStep: '半径步进',
  mapRadius: '地图半径', map: '地图', hex: '六边形', size: '尺寸',
  width: '宽度', length: '长度', col: '列', row: '行', q: '列坐标', r: '行坐标',
  position: '位置', initialX: '初始X', initialY: '初始Y',
  minScale: '最小缩放', maxScale: '最大缩放', camera: '镜头',
  march: '行军', speed: '速度', combatStyles: '战斗风格',
  combat_building: '建筑战斗', combat_warrior: '战士战斗',
  vsBuilding: '对建筑时长', vsWarrior: '对战士时长',
  approach: '接敌阶段', resolve: '结算阶段',
  warriorVsBuilding: '战士对建筑', warriorVsWarrior: '战士对战士',
  enemyBase: '敌方基地', playerBase: '玩家基地', enemies: '敌人',
  enemyDifficultyTiers: '敌方难度档位', easy: '简单', normal: '普通',
  hard: '困难', nightmare: '噩梦', winCondition: '胜利条件',
  // —— 动画 / 特效 / 音频 ——
  animation: '动画', flip: '翻转', flipDuration: '翻转时长',
  randomRevealDuration: '随机揭晓时长', ringDuration: '波纹时长',
  particle: '粒子', particleCount: '粒子数量', explosion: '爆炸特效',
  fireworks: '烟花特效', shake: '震动', random: '随机',
  random_reveal: '随机揭晓', ranged_volley: '远程齐射', tower_shoot: '箭塔射击',
  button_click: '按钮点击音', bgm: '背景音乐', sfx: '音效',
  masterVolume: '主音量', bgmVolume: '背景音乐音量', sfxVolume: '音效音量',
  volume: '音量', muted: '静音',
  // —— 美术 / 功能开关 ——
  features: '功能开关', enabled: '启用', shop: '商店', battlePass: '赛季通行证',
  shopDiamondTab: '钻石商店分页', usePlaceholderArt: '使用占位美术',
  artAlpha: '美术透明度', artExtendedLayer: '全量装饰层',
  artLayerAlpha: '装饰层透明度', artSubpageBgAlpha: '子页背景透明度',
  artResultDecor: '结算装饰', artEffectDecor: '特效装饰',
  useAudioAssets: '使用音频素材', useCustomFont: '使用自定义字体',
  // —— 广告 / 任务 / 奖励 ——
  adKey: '广告位ID', rewarded: '激励视频', interstitial: '插屏广告', banner: '横幅广告',
  gachaPull: '抽卡', gachaFreeDraw: '抽卡免费次数', victoryDouble: '胜利翻倍',
  taskRefresh: '任务刷新', reviveContinue: '复活续玩', shopFreeDiamond: '免费钻石',
  shopFreeGold: '免费金币', firstBonus: '首购奖励', freeRewards: '免费奖励',
  premiumRewards: '高级奖励', reward: '奖励', dropTable: '掉落表',
  baseDropRate: '基础掉率', achievements: '成就', dailyQuests: '每日任务',
  weeklyQuests: '每周任务', seasonQuests: '赛季任务',
  dailyQuestCount: '每日任务数', weeklyQuestCount: '每周任务数',
  seasonQuestCount: '赛季任务数', dailyQuestComplete: '每日任务完成',
  chapter: '章节', seasonId: '赛季ID', seasonName: '赛季名称',
  unlockRaceOnComplete: '通关解锁种族', randomTileCost: '随机地块消耗',
  randomTileResults: '随机地块结果',
  // —— 科技 / 建筑 / 装备 ——
  ai: 'AI', command: '统帅科技', military: '军事科技',
  magic: '魔法', build: '建造', destroy: '摧毁', decompose: '分解',
  tiers: '档位', units: '兵种',
  nodes: '节点列表', node: '节点', branches: '分支', prerequisite: '前置条件',
  unlockCondition: '解锁条件', unlockLevel: '解锁等级', unlockLevels: '解锁等级列表',
  unlockRules: '解锁规则', buildingUpgrades: '建筑升级',
  buildingUpgradeSlots: '建筑升级槽', buildingVariants: '建筑变体',
  barracksDurability: '兵营耐久', presetBuildings: '预设建筑',
  presetDistribution: '预设分布', presetEquipments: '预设装备',
  weapon: '武器', accessory: '饰品', slot: '槽位', slots: '槽位列表',
  slotNames: '槽位名称', unitSlots: '兵种槽位', deploymentSlots: '上阵槽位',
  defaultDeployment: '默认上阵', starCriteria: '星级标准',
  starBonusPerStar: '每星奖励', star3Bonus: '三星奖励',
  // —— 种族 / 羁绊 ——
  race: '种族', raceUnits: '种族兵种', raceSynergy: '种族羁绊',
  recommendedRaces: '推荐种族', synergies: '羁绊列表', synergy: '羁绊',
  synergyEffects: '羁绊效果', synergyName: '羁绊名称',
  styleSynergy: '风格羁绊', style: '风格', appliesTo: '适用范围',
  special: '特殊', target: '目标', targetMeta: '目标元数据',
  // —— 关卡/战斗结果 ——
  levels: '关卡', levelComplete: '关卡完成', levelWin: '关卡胜利',
  defeat: '失败', victory: '胜利',
  // —— 通用元数据 ——
  id: '标识', name: '名称', desc: '描述', description: '描述',
  icon: '图标', color: '颜色', colors: '颜色', type: '类型', kind: '类型',
  quality: '品质', qualities: '品质列表', qualityWeights: '品质权重',
  common: '普通', rare: '稀有', epic: '史诗', legendary: '传说',
  mythic: '神话', orange: '橙色品质', purple1: '紫色品质1', purple2: '紫色品质2',
  empty: '空位', categories: '分类', items: '物品', url: '地址',
  player: '玩家', players: '玩家配色', recruitRequired: '需招募',
  orangeQualityAutoUnlock: '橙品自动解锁', time2: '时间点2', time3: '时间点3',
  // —— 兵种（与 deployables.json 中文 name 对齐）——
  swordsman: '剑士', archer: '弓箭手', spearman: '枪兵', scout: '斥候',
  militia: '民兵', slinger: '投石兵', apprentice: '学徒', shieldbearer: '盾兵',
  knight: '骑士', berserker: '狂战士', skeleton: '骷髅兵', warrior: '战士',
  hunter: '猎人', priest: '牧师', guardsman: '卫兵', pirate: '海盗',
  crossbowman: '弩手', ranger: '游侠', pikeman: '长枪兵', marksman: '神射手',
  ice_mage: '冰法师', templar: '圣堂武士', chariot: '战车', beast_tamer: '驯兽师',
  mage: '法师', paladin: '圣骑士', executioner: '刽子手', battle_mage: '战斗法师',
  archmage: '大法师', crusader: '十字军', necromancer: '死灵法师',
  vampire: '吸血鬼', steam_tank: '蒸汽坦克', death_knight: '死亡骑士',
  storm_mage: '风暴法师', war_elephant: '战象', phoenix: '凤凰',
  dragonling: '幼龙', war_titan: '战争泰坦', archdragon: '古龙',
  human: '人族', elf: '精灵', undead: '亡灵', dwarf: '矮人',
  beast: '兽族', dragon: '龙族',
  human_1: '人族兵1', human_2: '人族兵2', human_3: '人族兵3', human_4: '人族兵4',
  elf_1: '精灵兵1', elf_2: '精灵兵2', elf_3: '精灵兵3', elf_4: '精灵兵4',
  undead_1: '亡灵兵1', undead_2: '亡灵兵2', undead_3: '亡灵兵3', undead_4: '亡灵兵4',
  dwarf_1: '矮人兵1', dwarf_2: '矮人兵2', dwarf_3: '矮人兵3', dwarf_4: '矮人兵4',
  beast_1: '兽族兵1', beast_2: '兽族兵2', beast_3: '兽族兵3', beast_4: '兽族兵4',
  dragon_1: '龙族兵1', dragon_2: '龙族兵2', dragon_3: '龙族兵3', dragon_4: '龙族兵4',
  // —— 建筑 ——
  barracks: '兵营', headquarters: '主城', gold_mine: '金矿', arrow_tower: '箭塔',
  barracks_lv1: '兵营1级', barracks_lv2: '兵营2级',
  barracks_lv3: '兵营3级', barracks_lv4: '兵营4级',
  gold_mine_lv1: '金矿1级', gold_mine_lv2: '金矿2级',
  hqIntensity: '主城强度',
  tileBack: '地块底色', tileBackBorder: '地块边框色',
  // —— 羁绊专名 ——
  arcane_surge: '奥术涌动', fortress: '堡垒之盾', warriors_will: '勇士意志',
  // —— 其他 ——
  melee: '近战', ranged: '远程',
};

// 说明兜底：没有 _doc_<key> 时，用中文标签拼一句可读说明
function labelOf(key) {
  return Object.prototype.hasOwnProperty.call(LABELS, key) ? LABELS[key] : null;
}

/**
 * 编辑区展示名：有中文标签则「中文（key）」，否则原样 key。
 * 纯数字 key（等级/下标/玩家序号）保持原样，不加括号。
 */
function displayLabel(key) {
  if (typeof key === 'number' || /^\d+$/.test(String(key))) return String(key);
  const cn = labelOf(String(key));
  return cn ? cn + '（' + key + '）' : String(key);
}

module.exports = { LABELS, labelOf, displayLabel };
