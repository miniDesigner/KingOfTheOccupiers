/**
 * Auto-generated from combat.json
 * Do not edit. Regenerate via: npm run build:config
 *
 * 微信小游戏专用: require('../../config/combat.js') 即可加载
 */
module.exports = {
  "_doc": "战斗参数配置 - 遭遇战演出时长和阶段控制",
  "_doc_phases": "approach=接敌接近阶段 resolve=结算阶段 vs_building=vs建筑总时长 vs_warrior=vs战士总时长。注意：approach/resolve 为预留字段，src 全项目零引用，MarchSystem 只消费 vsBuilding/vsWarrior 两项；改这两项不生效。",
  "duration": {
    "vsBuilding": 1.4,
    "vsWarrior": 1.6,
    "approach": 0.7,
    "resolve": 1.2
  },
  "_doc_duration": "各阶段战斗演出时长(秒)。2026-11-26 节奏调慢：vsBuilding/vsWarrior 现由 src/system/MarchSystem.js 读取本配置（原硬编码 0.8/1.0）；调大即放慢战斗结算频率。2026-12-31 节奏改造：vsBuilding 2.0→1.4、vsWarrior 2.5→1.6（与 6f@12fps 攻击动画 0.5s 的 2~3 个循环对齐）。approach/resolve 为预留演出参数。",
  "warriorVsBuilding": {
    "_doc": "战士vs建筑战斗规则【本组字段当前全部未生效：src 全项目零引用；真实攻城伤害由 CombatSystem 队伍总力对决计算，改这里不生效】",
    "warriorAttackBase": 1,
    "_doc_warriorAttackBase": "【未生效·预留】每个战士对建筑的基础攻击力",
    "buildingDefenseReduction": 1,
    "_doc_buildingDefenseReduction": "【未生效·预留】建筑防御减伤系数(1.0=全额减伤)"
  },
  "warriorVsWarrior": {
    "_doc": "战士vs战士战斗规则 - 总力对决模式",
    "_doc_result": "根据双方战力比值判定5档结果: 完胜/大胜/小胜/惨胜/同归于尽"
  },
  "buildingDamageScale": 0.5,
  "_doc_buildingDamageScale": "攻城伤害总系数（作用于所有队伍对建筑的攻击力，不影响兵种 vs 兵种结算）。2026-12-31 节奏改造：「保持血量量级」路线下代替“兵营耐久×3.5/主城HP×5”作为单局时长主旋钮——不动任何 HP 数值，只压缩对建筑伤害来延长攻城耗时，保证单局落在 190s 时间预算内。由 src/config.js getBuildingDamageScale 读取、CombatSystem.calculateBuildingDamage 消费。"
};
