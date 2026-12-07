/**
 * 游戏主类
 * 游戏循环 + 状态管理 + 系统调度
 */

import { HexMap } from '../world/HexMap.js';
import { HexTile } from '../world/HexTile.js';
import { Player } from '../entity/Player.js';
import { AIPlayer } from '../entity/AIPlayer.js';
import { SnapshotPlayer } from '../entity/SnapshotPlayer.js';
import { Building } from '../entity/Building.js';
import { MarchGroup } from '../entity/MarchGroup.js';

import { SessionManager } from '../net/SessionManager.js';
import tracker from '../net/PlatformTracker.js';
import WxUserProfile from '../net/WxUserProfile.js';

import { EconomySystem } from '../system/EconomySystem.js';
import { BuildSystem } from '../system/BuildSystem.js';
import { PathfindingSystem } from '../system/PathfindingSystem.js';
import { MarchSystem } from '../system/MarchSystem.js';
import { CombatSystem } from '../system/CombatSystem.js';
import { TowerSystem } from '../system/TowerSystem.js';
import { SynergySystem } from '../system/SynergySystem.js';
import { SkillSystem } from '../system/SkillSystem.js';
import { InputSystem } from '../system/InputSystem.js';
import { clampSafeArea } from '../system/SafeArea.js';
import { RenderSystem, SUBPAGE_TAB_Y, SUBPAGE_TAB_H, subpageTabY, subpageClipBottom, TECH_NODES_Y, complianceButtonLayout } from '../system/RenderSystem.js';
import { ArtSystem } from '../system/ArtSystem.js';
import { FontSystem } from '../system/FontSystem.js';
import { SCREEN_BG, LOADING_BG, RESULT_BG,
  ART_HOOKS, ART_PREFIXES, ART_ENTRIES } from '../system/ArtManifest.js';
import { APP_ASSETS, FONT_CARDS, UNIT_SMALL_KEYS_ALL,
  BATTLE_TONE_BY_LAYOUT, BG_BY_SCREEN, TERRITORY_EDGE } from '../system/ArtLayer.js';
import { AnimationManager } from '../system/AnimationManager.js';
import AudioManager from '../system/AudioManager.js';
import AdManager from '../system/AdManager.js';
import ComplianceSystem, { AGE_RATING_ART_KEY } from '../system/ComplianceSystem.js';
import RealnameSystem from '../system/RealnameSystem.js';
import RealnameDraft from '../system/RealnameDraft.js';
import { drawHealthAdvice } from '../system/HealthAdvice.js';

import { FLIP_ANIMATION_DURATION, PLAYER_COLORS, getFlipCost,
  getHexSize, syncConfigToStatics } from '../config.js';
import { getRandomBattleConfig,
  syncLevels } from '../data/levels.js';
import { syncRaces, RACES } from '../data/races.js';
import ConfigLoader from '../data/ConfigLoader.js';
import { pixelToHex, hexToPixel } from '../world/HexMath.js';
import { setBattleRng, createRng } from '../utils/rng.js';
import { rowItemWidth, rowStartX, techNodeWidth, techTabWidth, TECH_NODE_H, ladderBarWidth, LAYOUT_DESIGN_MAX, LAYOUT_MIN, lobbyFuncBtnRect as layoutFuncBtnRect, lobbyFuncBottom, lobbyPlayerCardRect as layoutPlayerCardRect, lobbySeasonTop, lobbySeasonCombo as layoutSeasonCombo, lobbyDeployCardY as layoutDeployCardY, lobbyDeployLabelY as layoutDeployLabelY, settingsSplitRect, ANNOUNCE_UI, announcePanelLayout, announceCloseLayout, MAIL_UI, mailPanelLayout, mailCloseLayout, mailClipLayout, mailRowLayout, mailClaimLayout, mailClaimAllLayout, mailDeleteReadLayout, mailMaxScroll, REALNAME_UI, realnamePanelLayout, realnameCloseLayout, realnameFieldLayout, realnameHintLayout, realnameConsentLayout, realnameSubmitLayout } from '../system/Layout.js';

// 局外养成系统
import ProfileManager from '../meta/ProfileManager.js';
import AccountManager from '../meta/AccountManager.js';
import BonusCalculator from '../meta/BonusCalculator.js';
import TechTreeSystem from '../meta/TechTreeSystem.js';
import QuestSystem from '../meta/QuestSystem.js';
import MailSystem from '../meta/MailSystem.js';
import ShopSystem from '../meta/ShopSystem.js';
import BattlePassSystem from '../meta/BattlePassSystem.js';
import DeploymentSystem from '../meta/DeploymentSystem.js';
import * as LadderSystem from '../meta/LadderSystem.js';
import PowerSystem from '../meta/PowerSystem.js';
import ShareSystem from '../meta/ShareSystem.js';
import LeaderboardSystem from '../meta/LeaderboardSystem.js';
import { generateOpponent, searchDelay, RULES_VERSION as ASYNC_RULES_VERSION,
  ASYNC_MATCH_TIMEOUT_MS } from '../meta/AsyncMatchSystem.js';

/**
 * 主包加载页背景 key（boot/loading.jpg，与 assets/bg/loading_art.jpg 同图）。
 * 微信 assets/ 整目录已拆为分包，分包下载完成前只有主包资源可读；
 * renderLoadingScreen 先尝试分包内的正式图，未就绪时回退这张主包图，
 * 保证冷启动第一帧就能看到游戏名称插画，不会闪天蓝底。
 */
export const BOOT_LOADING_BG = 'boot/loading';

export class Game {
  constructor(canvas, ctx, screenWidth, screenHeight, safeArea) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.screenWidth = screenWidth;

    // ===== 安全区适配（方案 B：全局不压缩布局）=====
    // 微信全屏 Canvas 有刘海 / home indicator 物理遮挡。方案 B 把「逻辑屏幕」直接定义为
    // 可见内容区：逻辑屏高 = 物理高 - top - bottom。此后所有布局 / 命中都读 this.screenHeight，
    // 天然按内容区排布，无需逐个改锚点；渲染只 translate(0, top)，图片 1:1 零变形。
    // 浏览器环境 safeArea 全 0 → 逻辑屏高 = 物理屏高，行为完全等同未启用安全区。
    this.applySafeArea(safeArea, screenHeight);

    // 系统（统一用逻辑屏高构造，布局与命中天然对齐）
    this.inputSystem = new InputSystem(canvas, screenWidth, this.screenHeight);
    this.renderSystem = new RenderSystem(ctx, screenWidth, this.screenHeight);
    this.renderSystem.setSafeArea(this.safeArea);
    this.inputSystem.touchTop = this.safeAreaTop;
    this.inputSystem.touchScaleY = 1; // 方案 B：内容不缩放，拖拽 delta 天然 1:1

    // 始终绑定点击事件（handleScreenClick 内部根据 screenState 分发，不存在时机冲突）
    // 方案 B：输入反推 inner_y = screen_y - top（无除法），与渲染 translate 对称
    this.inputSystem.onTileClick = (screenX, screenY) => {
      this.handleScreenClick(screenX, screenY - this.safeAreaTop);
    };
    // 按压状态（按钮按压缩放反馈：记录按下位置与时间，渲染层据此轻微缩放）
    this._press = null;
    this.inputSystem.onPress = (x, y) => {
      this._press = { x, y: y - this.safeAreaTop, t: Date.now() };
    };
    this.inputSystem.onRelease = () => { if (this._press) this._press.t = Date.now(); };
    this.pathfindingSystem = PathfindingSystem;
    this.animManager = new AnimationManager();
    this.audioManager = AudioManager;

    // 连接 CombatSystem → RenderSystem + AnimationManager + AudioManager
    CombatSystem.renderSystem = this.renderSystem;
    CombatSystem.animManager = this.animManager;
    CombatSystem.audioManager = this.audioManager;

    // 连接 SynergySystem → AnimationManager + AudioManager
    SynergySystem.animManager = this.animManager;
    SynergySystem.audioManager = this.audioManager;

    // 连接 RenderSystem → AnimationManager + AudioManager
    this.renderSystem.animManager = this.animManager;
    this.renderSystem.audioManager = this.audioManager;

    // 游戏状态
    this.map = null;
    this.players = [];
    this.marchGroups = [];
    this.gameStatus = 'playing'; // playing / won / lost
    this.elapsedTime = 0;

    // 当前对战配置
    this.currentBattleConfig = null;

    // 对战形态（实时联机已移除）
    this.battleMode = 'ai';          // 'ai'（快速AI对战） | 'snapshot'（异步快照PvP）
    this.localPlayerId = 1;          // 我方恒为 1
    this._opponentTrophies = null;   // 快照对手奖杯分（Elo 结算输入）

    // 异步对战匹配状态：'searching' = 匹配搜索中（overlay 展示），null = 未在匹配
    this._asyncState = null;
    this._asyncStartAt = 0;          // 匹配开始时间戳（内部记录用；overlay 不展示等待秒数）
    this._matchFoundTimer = null;    // 模拟检索延迟定时器（2~4s 找到快照对手）
    this._matchTimeout = null;       // 10s 匹配超时定时器 → 降级 AI

    // 解锁的种族（从ProfileManager同步）
    this.unlockedRaces = ['human', 'beast'];

    // 当前选择的种族阵容（保留兼容，玩家建筑不再依赖此字段）
    this.selectedRace = 'human';

    // 上阵数据包（每局开始时从局外养成生成）
    this.deploymentBundle = null;

    // 屏幕状态: 'lobby' / 'deploy_select' / 'playing' / 'tech_panel' / 'shop' / 'quest' / 'battle_pass' / 'gacha' / 'leaderboard'
    this.screenState = 'lobby';

    // 翻转中的格子队列(等待动画完成)
    this.flippingTiles = [];

    // 暂停状态
    this.paused = false;

    this.metaScrollY = 0;
    this.shopTab = 0;   // P37：商店默认停在「免费」分页（config/shop.json 中 free 排第一）

    // 当前BonusBundle（每局开始时重新计算）
    this.currentBonusBundle = null;

    // Toast 提示（屏幕浮动文字）
    this._toastText = '';
    this._toastTimer = 0;

    // 上阵拖拽状态
    this._deployDrag = { active: false, type: null, id: null, fromSlot: -1, x: 0, y: 0 };
    this._deployPress = null;       // 长按待激活的拖拽候选（兵种专用）
    this._deployPressTimer = null;  // 长按计时器（DEPLOY_LONG_PRESS_MS 后激活拖拽）
    this._lastDeployY = null; // 上阵界面滚动辅助
    // 招募面板开关
    this._showRecruitPanel = false;
    // 兵种详情/升级面板
    this._unitDetailId = null;
    this._buildingDetailType = null;  // P33: 建筑升级详情面板状态('barracks'/'arrow_tower'/'gold_mine'/null)
    this._synergyDetailId = null;      // P35: 羁绊详情面板状态(羁绊ID/null)
    // 抽卡系统状态
    this._gachaResults = null;   // 抽卡结果数组
    this._gachaRevealIdx = 0;    // 当前展示到第几张
    this._gachaAnimating = false; // 抽卡动画进行中

    // 排行榜状态（Phase 5）
    this.leaderboardTab = 0;     // 0=天梯榜 1=战力榜 2=胜场榜 3=收集榜
    this._leaderboardData = null;

    // 新手引导状态（Phase 5）
    this._tutorialActive = false;

    // 设置窗口 / 公告 / 邮箱子窗口（覆盖层，互斥：打开时屏蔽底层界面点击）
    this._settingsOpen = false;
    this._announceOpen = false;
    this._mailOpen = false;
    this._mailScroll = 0;       // 邮箱列表滚动偏移（像素，连续滚动）
    // 实名认证表单子窗口（明文草稿只在 RealnameDraft 内存态，不写本地存档）
    this._realnameOpen = false;
    this._realnameSubmitting = false;
    this._announcements = Game.ANNOUNCEMENTS.slice(); // 游戏内公告界面：内置静态内容

    // 微信账号面板（覆盖层，大厅点击账号信息行打开；仅展示登录身份与资料授权）
    this._accountOpen = false;
    // 微信原生用户资料按钮（UserInfoButton 是覆盖在 Canvas 上的原生层，必须随面板开关创建/销毁）
    this._wxProfileButton = null;
    this._wxProfileButtonKey = '';
    // 登录后自动申请微信资料授权（走 requirePrivacyAuthorize 系统弹窗，无需点游戏内按钮）
    this._wxAutoAuthChecked = false;

    // 系统返回键支持（浏览器 history 占位层 / 微信 Android 返回键）
    this._backEnabled = false;    // 是否启用（浏览器环境自动启用）
    this._lastLayerActive = false; // 上一帧是否有界面层（面板/战斗/窗口）打开
    this._onPopState = null;       // popstate 回调（浏览器返回键）

    // 合规提示层：适龄提示 / 实名引导 / 未成年人保护（前端状态，不收集个人信息）
    ComplianceSystem.init();
  }

  /**
   * 应用安全区并换算逻辑屏高（方案 B 的单一入口）。
   * - 构造期调用：把物理屏高换算为内容区高度，之后所有布局/命中都读 this.screenHeight。
   * - 运行时也可调用：自动化截图模拟刘海时，统一刷新渲染层的 top/bottom 与输入层偏移。
   * @param {object|null|undefined} rawSafeArea 原始安全区（top/bottom 为避让量，逻辑像素）
   * @param {number} physHeight 设备物理屏高（全屏高度）
   */
  applySafeArea(rawSafeArea, physHeight) {
    this.safeArea = rawSafeArea || { top: 0, bottom: 0, left: 0, right: 0 };
    const clamped = clampSafeArea(this.safeArea, physHeight);
    this.safeAreaTop = clamped.top;
    this.safeAreaBottom = clamped.bottom;
    this.safeAreaScaleY = 1;          // 方案 B：恒无缩放（兼容字段）
    this.physScreenHeight = physHeight; // 物理屏高，仅黑底覆盖/调试用
    this.screenHeight = clamped.innerHeight; // 逻辑屏高 = 内容区高度

    if (this.renderSystem) {
      this.renderSystem.screenHeight = clamped.innerHeight; // 渲染布局基准同步（运行时切换安全区也一致）
      this.renderSystem.setSafeArea(this.safeArea);
    }
    if (this.inputSystem) {
      this.inputSystem.touchTop = clamped.top;
      this.inputSystem.touchScaleY = 1;
      this.inputSystem.screenHeight = clamped.innerHeight;
    }
  }

  /**
   * 初始化对战
   * @param {number} [seed] - 对局随机种子（测试复现用；日常对局不传，battleRandom() 回退 Math.random）
   * @param {object|null} [session] - 对局会话：
   *   - null → 快速 AI 对战（「开战」按钮 / 新手引导 / 离线练习）
   *   - { mode: 'snapshot', snapshot } → 异步快照 PvP（SnapshotPlayer 对手 + Elo 结算）
   */
  initBattle(seed, session = null) {
    // 确定性随机源：注入种子后本局所有随机决策（地图/AI/兵种/暴击/复活）走同一随机流
    this.battleSeed = typeof seed === 'number' ? seed : null;
    this.rng = this.battleSeed !== null ? createRng(this.battleSeed) : null;
    setBattleRng(this.rng);

    // 对局形态：ai（快速AI对战）/ snapshot（异步快照PvP）
    // 2026-11 玩法改造：快照带 rulesVersion，跨规则版本的旧快照降级为 AI 对战，
    // 避免战力压缩/小地图规则错配导致强度失真（快照阵容由难度档现算，版本不齐即不可信）
    const RULES_VERSION = ASYNC_RULES_VERSION || 1;
    let isSnapshot = !!(session && session.mode === 'snapshot');
    if (isSnapshot && session.snapshot && session.snapshot.rulesVersion !== undefined
        && session.snapshot.rulesVersion !== RULES_VERSION) {
      console.warn('[Game] Snapshot rulesVersion mismatch (' + session.snapshot.rulesVersion
        + ' != ' + RULES_VERSION + '), fallback to AI battle');
      isSnapshot = false;
      session = null;
    }
    this.battleMode = isSnapshot ? 'snapshot' : 'ai';
    this.localPlayerId = 1;

    // 天梯匹配：按当前奖杯决定对手 AI 难度（段位难度分布，养成模拟，无金币/产兵/技能档位/战力作弊）
    const _profile = ProfileManager.get();
    const _trophies = _profile ? (_profile.trophies || 0) : 0;
    const config = getRandomBattleConfig(_trophies);
    this.currentBattleConfig = config;

    // 技能系统：AI 兵种一致化后，敌方兵种技能由等级自然驱动（getUnitStats→getUnitSkillList），
    // 不再用独立技能档位；setEnemyDifficulty 仅保留难度（种族模式旧链路兼容用）
    SkillSystem.reset();
    SkillSystem.setEnemyDifficulty(
      isSnapshot && session.snapshot
        ? (session.snapshot.difficulty || 'normal')
        : (config.enemies?.[0]?.ai || 'normal'),
    );
    this.gameStatus = 'playing';
    this.screenState = 'playing';
    this.elapsedTime = 0;
    this.marchGroups = [];
    this.flippingTiles = [];
    this.paused = false;

    // 重置战斗招募日志
    EconomySystem.resetRecruitLog();

    // 清除上一局的所有特效
    this.animManager.clear();
    // 角色动画状态属于渲染层私有数据：开局清零，防止上一局队伍被误判为死亡出虚影
    this.renderSystem.resetUnitActors();

    // 播放BGM
    this.audioManager.playBGM();

    // 生成地图（行列制矩形棋盘 + 随机布局的障碍格：山脉/河流，切分进攻战线）
    this.map = new HexMap();
    this.map.generate(config.cols, config.rows, config.obstacles);

    // 保底：玩家大本营周围一圈至少3个一级地块（开局扩张平滑，避免周围全是高级地块卡死前期）
    this.map.ensureLevelOneAround(config.playerBase.q, config.playerBase.r, 3);

    // 战斗开始时只建造大本营，不放置预设建筑
    // if (config.presetBuildings && config.presetBuildings.length > 0) {
    //   for (const pb of config.presetBuildings) {
    //     const tile = this.map.getTile(pb.q, pb.r);
    //     if (tile) {
    //       tile.presetBuilding = { type: pb.type, level: pb.level || 1 };
    //     }
    //   }
    // }

    // 创建玩家(使用上阵系统数据)
    this.players = [];
    const localId = this.localPlayerId; // 恒为 1
    const _localName = (_profile && _profile.nickname) ? _profile.nickname : '玩家';
    const humanPlayer = new Player(localId, _localName, PLAYER_COLORS[localId], false);
    humanPlayer.gold = config.player.initialGold;

    // 生成上阵数据包
    this.deploymentBundle = DeploymentSystem.generateBundle();
    humanPlayer.deploymentBundle = this.deploymentBundle;
    humanPlayer.race = 'custom';
    humanPlayer.raceLineup = ['custom'];
    this.players.push(humanPlayer);

    // 应用局外养成加成
    this.currentBonusBundle = BonusCalculator.calculate();
    BonusCalculator.applyToPlayer(humanPlayer, this.currentBonusBundle);

    // 创建敌方：异步快照局用 SnapshotPlayer（快照阵容 + AI 决策），快速局用 AIPlayer
    if (isSnapshot) {
      const snap = session.snapshot || {};
      const remoteCfg = (config.enemies && config.enemies[0]) || {};
      const enemyId = remoteCfg.id || 2;
      const sp = new SnapshotPlayer(enemyId, snap);
      sp.gold = typeof remoteCfg.initialGold === 'number'
        ? remoteCfg.initialGold
        : (snap.initialGold || config.player.initialGold);
      sp.race = 'custom';
      sp.raceLineup = ['custom'];
      // 战力规则匹配：段位产兵乘数（快照对手用其奖杯分段的天梯曲线值）
      if (typeof snap.warriorRateMult === 'number') {
        sp.warriorRateMult = snap.warriorRateMult;
      } else if (typeof remoteCfg.warriorRateMult === 'number') {
        sp.warriorRateMult = remoteCfg.warriorRateMult;
      }
      // 快照对手阵容：按其难度档生成玩家同款 deploymentBundle（养成模拟，无技能档位/战力比修正）
      sp.deploymentBundle = PowerSystem.generateAiDeployment(sp.aiLevel);
      this.players.push(sp);
      // 对手奖杯分：Elo 结算输入（呈现层 + 结算层，不参与战斗演算）
      this._opponentTrophies = typeof snap.trophies === 'number' ? snap.trophies : null;
    } else {
      // 创建敌方AI
      for (const enemyConfig of config.enemies) {
        const ai = new AIPlayer(enemyConfig.id, enemyConfig.name, enemyConfig.color, enemyConfig.ai);
        ai.gold = enemyConfig.initialGold;
        ai.race = enemyConfig.race;
        ai.raceLineup = [enemyConfig.race];
        // 战力规则匹配：段位产兵乘数（覆盖难度默认值）
        if (typeof enemyConfig.warriorRateMult === 'number') {
          ai.warriorRateMult = enemyConfig.warriorRateMult;
        }
        // AI 兵种一致化：按难度生成玩家同款 deploymentBundle（养成模拟：品质上限+等级基准随难度）
        ai.deploymentBundle = PowerSystem.generateAiDeployment(enemyConfig.ai);
        this.players.push(ai);
      }
    }

    // 世界状态按 playerId 固化：players 数组顺序 canonical（升序）
    this.players.sort((a, b) => a.id - b.id);

    // 设置玩家大本营（本地玩家恒 id=1 拥有 playerBase）
    const playerBaseOwnerId = localId;
    const playerBaseTile = this.map.getTile(config.playerBase.q, config.playerBase.r);
    if (playerBaseTile) {
      const basePlayer = this.players.find(p => p.id === playerBaseOwnerId);
      playerBaseTile.owner = playerBaseOwnerId;
      playerBaseTile.isFlipped = true;
      playerBaseTile.building = new Building('headquarters', 1, 'custom', playerBaseOwnerId, basePlayer ? basePlayer.deploymentBundle : this.deploymentBundle);
      if (basePlayer) basePlayer.setBase(playerBaseTile);
    }

    // 设置敌方大本营（AI 用 config.enemies[0].id；快照局沿用同一 enemy id）
    const firstEnemyId = (config.enemies && config.enemies[0]) ? config.enemies[0].id : 2;
    const enemyBaseTile = this.map.getTile(config.enemyBase.q, config.enemyBase.r);
    if (enemyBaseTile) {
      const enemy = this.players.find(p => p.id === firstEnemyId);
      if (enemy) {
        enemyBaseTile.owner = enemy.id;
        enemyBaseTile.isFlipped = true;
        enemyBaseTile.building = new Building('headquarters', 1, enemy.race, enemy.id, enemy.deploymentBundle);
        enemy.setBase(enemyBaseTile);
      }
    }

    // 多敌人: 其他敌人也设置大本营（仅 AI 模式；快照局只有 1 个对手）
    if (!isSnapshot) {
      for (let i = 1; i < config.enemies.length; i++) {
        const ec = config.enemies[i];
        const enemy = this.players.find(p => p.id === ec.id);
        if (ec.base && enemy) {
          const tile = this.map.getTile(ec.base.q, ec.base.r);
          if (tile) {
            tile.owner = enemy.id;
            tile.isFlipped = true;
            tile.building = new Building('headquarters', 1, enemy.race, enemy.id, enemy.deploymentBundle);
            enemy.setBase(tile);
          }
        }
      }
    }

    // 战斗开始时只建造大本营，不预置其他建筑
    // this.setupInitialTerritory();

    // 设置相机：自动缩放适配整张棋盘（上下布局，上方留出HUD空间），再居中
    const bounds = this.map.getBounds();
    const fitScale = Math.min(
      1,
      this.screenWidth / (bounds.width + 40),
      (this.screenHeight * 0.86) / (bounds.height + 40)
    );
    // 2026-11-21：默认倍率整体 ×1.5（用户要求格子更大更清楚，接受棋盘略超视口、可平移/缩放看全）
    // fitScale 原始适配计算保持不变，仅对最终默认倍率乘系数；钳制 0.5~2.0（与 InputSystem 缩放范围一致）
    this.inputSystem.scale = Math.max(0.5, Math.min(2.0, fitScale * 1.5));
    const centerX = (bounds.minX + bounds.width / 2) * this.inputSystem.scale;
    const centerY = (bounds.minY + bounds.height / 2) * this.inputSystem.scale;
    this.inputSystem.cameraX = this.screenWidth / 2 - centerX;
    this.inputSystem.cameraY = (this.screenHeight * 0.93) / 2 - centerY + this.screenHeight * 0.035;

    const enemyPlayer = this.players.find(p => p.id === firstEnemyId);
    const enemyBundle = enemyPlayer ? enemyPlayer.deploymentBundle : null;
    const aiUnits = enemyBundle ? Object.values(enemyBundle.units || {}).map(u => `${u.name}(Lv${u.level})`).join('/') : '种族固定兵';
    console.log('[Game] Battle initialized | Mode:', this.battleMode,
      '| Enemy:', enemyPlayer ? enemyPlayer.name : '',
      '| AI:', enemyPlayer ? (enemyPlayer.aiLevel || '') : '',
      '| Race:', enemyPlayer ? enemyPlayer.race : '',
      '| Layout:', config.layoutName || `${config.rows}x${config.cols}`, '| Obstacles:', (config.obstacles || []).length,
      '| Enemy Units:', aiUnits);
  }

  // === 异步对战匹配（PvP 快照对手 + 10s 超时降级 AI） ===

  /**
   * 启动异步对战匹配：
   *   0~10s 匹配搜索（模拟 2~4s 检索延迟找到快照对手）→ 快照 PvP；
   *   10s 超时未找到 → 降级本地 AI 对战。
   */
  _startAsyncMatch() {
    this._cancelAsyncMatch();
    this._asyncState = 'searching';
    this._asyncStartAt = Date.now();
    // 模拟检索延迟：2~4s 后「找到」快照对手（营造匹配感；本地生成即得）
    this._matchFoundTimer = setTimeout(() => this._onAsyncOpponentFound(), searchDelay());
    // 10s 匹配超时 → 降级 AI（仅当检索延迟定时器异常未触发时兜底）
    this._matchTimeout = setTimeout(() => {
      this._matchTimeout = null;
      if (this._asyncState === 'searching') {
        this._fallbackToAI();
      }
    }, ASYNC_MATCH_TIMEOUT_MS);
  }

  /** 匹配成功：生成快照对手并进入异步 PvP 对局 */
  _onAsyncOpponentFound() {
    if (this._asyncState !== 'searching') return; // 已取消/已降级
    const opponent = generateOpponent(ProfileManager.get());
    this._cancelAsyncMatch();
    this.initBattle(null, { mode: 'snapshot', snapshot: opponent });
    this.showToast(`⚔ 已匹配对手：${opponent.name}（🏆${opponent.trophies}）`, 2.5);
  }

  /** 取消/清理异步匹配（清定时器 + 复位状态） */
  _cancelAsyncMatch() {
    if (this._matchFoundTimer) { clearTimeout(this._matchFoundTimer); this._matchFoundTimer = null; }
    if (this._matchTimeout) { clearTimeout(this._matchTimeout); this._matchTimeout = null; }
    this._asyncState = null;
    this._asyncStartAt = 0;
  }

  /** 匹配超时：降级本地 AI 对战（按当前奖杯匹配难度） */
  _fallbackToAI() {
    this._cancelAsyncMatch();
    this.showToast('匹配超时，已为你匹配 AI 对手', 2);
    this.initBattle();
  }

  /** 匹配中 overlay 点击（取消按钮；遮罩点击不关闭，避免误触） */
  _handleMatchOverlayClick(screenX, screenY) {
    const { cancelBtn } = RenderSystem.matchOverlayLayout(this.screenWidth, this.screenHeight);
    if (screenX >= cancelBtn.x && screenX <= cancelBtn.x + cancelBtn.w &&
        screenY >= cancelBtn.y && screenY <= cancelBtn.y + cancelBtn.h) {
      this.audioManager.playButtonClick();
      this._cancelAsyncMatch();
      this.showToast('已取消匹配', 1.5);
    }
  }

  /** 绘制异步匹配等待 overlay（匹配成功后自动消失；视觉统一由 RenderSystem 承载） */
  _drawMatchOverlay() {
    this.renderSystem.drawMatchOverlay();
  }

  /**
   * 获取本局对手AI难度（天梯结算用）
   */
  _getEnemyDifficulty() {
    const cfg = this.currentBattleConfig;
    return (cfg && cfg.enemies && cfg.enemies[0] && cfg.enemies[0].ai) || 'normal';
  }

  /**
   * 天梯变动反馈：晋段金光 + toast
   */
  _notifyLadderChange(rewards) {
    if (!rewards) return;
    if (rewards.tierUp) {
      this.animManager.flashScreen('#ffd700', 0.4);
      this.showToast(`⬆ 晋升【${rewards.tier.icon} ${rewards.tier.label}】段位！${rewards.tierUpRewardText ? '奖励 ' + rewards.tierUpRewardText : ''}`, 3);
    } else if (rewards.protectedNotice) {
      // 预留：保段提示（当前静默处理，避免败方连续弹窗）
    }
  }

  /**
   * AI初始占领格子
   * 玩家获得2格，AI获得1格
   */
  setupInitialTerritory() {
    const enemy = this.players.find(p => p.isAI);
    if (!enemy || !enemy.base) return;

    // AI大本营周围占领1个格子
    const neighbors = this.map.getNeighbors(enemy.base.q, enemy.base.r);
    if (neighbors.length > 0) {
      const tile = neighbors[0];
      tile.owner = enemy.id;
      tile.isFlipped = true;

      const preset = tile.presetBuilding;
      let buildingType = 'barracks';
      let buildingLevel = 1;
      if (preset && preset.type !== 'random') {
        buildingType = preset.type;
        buildingLevel = preset.level || 1;
      }
      tile.building = new Building(buildingType, buildingLevel, enemy.race, enemy.id, enemy.deploymentBundle);
      enemy.addTile(tile);
    }

    // 玩家大本营周围给2个格子
    const humanPlayer = this.players.find(p => p.id === this.localPlayerId);
    if (humanPlayer && humanPlayer.base) {
      const playerNeighbors = this.map.getNeighbors(humanPlayer.base.q, humanPlayer.base.r);
      for (let i = 0; i < Math.min(2, playerNeighbors.length); i++) {
        const tile = playerNeighbors[i];
        tile.owner = this.localPlayerId;
        tile.isFlipped = true;
        const preset = tile.presetBuilding;
        let buildingType = 'barracks';
        let buildingLevel = 1;
        if (preset && preset.type !== 'random') {
          buildingType = preset.type;
          buildingLevel = preset.level || 1;
        }
        tile.building = new Building(buildingType, buildingLevel, 'custom', this.localPlayerId, this.deploymentBundle);
        humanPlayer.addTile(tile);
      }
    }
  }

  /**
   * 系统返回键处理（浏览器后退 / Android 物理返回 / 微信侧滑手势）
   * 语义：逐级关闭当前打开的子窗口/界面，主大厅再返回才交还系统退出。
   * @returns {'consumed'|'keep'|'none'}
   *  - 'consumed'：已关闭一个界面层（浏览器占位层自然消费，不再推回）
   *  - 'keep'   ：返回被消费但必须保持页面（战斗暂停/继续，需推回占位层）
   *  - 'none'   ：无可退界面（主大厅），交还系统默认行为（退出页面/小游戏）
   */
  tryBack() {
    // 异步匹配搜索中（大厅模态 overlay）优先取消
    if (this._asyncState === 'searching') {
      this._cancelAsyncMatch();
      this.audioManager.playButtonClick();
      this.showToast('已取消匹配', 1.5);
      return 'consumed';
    }
    // 子窗口优先：邮箱 → 公告 → 设置 → 账号面板（互斥覆盖层，逐层关闭）
    if (this._mailOpen) {
      this._mailOpen = false;
      this.audioManager.playButtonClick();
      return 'consumed';
    }
    if (this._announceOpen) {
      this._announceOpen = false;
      this.audioManager.playButtonClick();
      return 'consumed';
    }
    if (this._settingsOpen) {
      this._settingsOpen = false;
      this.audioManager.playButtonClick();
      return 'consumed';
    }
    if (this._accountOpen) {
      this._accountOpen = false;
      this._destroyWxProfileButton();
      this.audioManager.playButtonClick();
      return 'consumed';
    }
    switch (this.screenState) {
      case 'lobby':
        return 'none';
      case 'playing': {
        if (this.gameStatus !== 'playing') {
          // 战斗结算界面 → 返回大厅。
          // 2026-11 交互改造：画布侧改为只认「返回大厅」按钮（见 handlePlayingClick），
          // 但系统返回键 / 浏览器后退仍保留为关闭通道（避免玩家退不出去）。
          this.audioManager.playButtonClick();
          this.screenState = 'lobby';
          return 'consumed';
        }
        // 战斗进行中 → 保持页面（暂停功能已移除：返回键不呼暂停菜单，仅挡退出）
        return 'keep';
      }
      case 'deploy_select':
        // 子面板优先：兵种详情 → 建筑详情 → 羁绊详情 → 招募面板 → 返回大厅
        if (this._unitDetailId) { this._unitDetailId = null; return 'consumed'; }
        if (this._buildingDetailType) { this._buildingDetailType = null; return 'consumed'; }
        if (this._synergyDetailId) { this._synergyDetailId = null; return 'consumed'; }
        if (this._showRecruitPanel) { this._showRecruitPanel = false; return 'consumed'; }
        this.audioManager.playButtonClick();
        this.screenState = 'lobby';
        return 'consumed';
      case 'gacha':
        // 翻卡结果展示中 → 先关闭结果
        if (this._gachaResults && this._gachaResults.length > 0) {
          this._gachaResults = null;
          this._gachaRevealIdx = 0;
          return 'consumed';
        }
        this.audioManager.playButtonClick();
        this.screenState = 'lobby';
        return 'consumed';
      case 'shop':
      case 'tech_panel':
      case 'leaderboard':
      case 'quest':
      case 'achievement':
      case 'battle_pass':
        this.audioManager.playButtonClick();
        this.screenState = 'lobby';
        return 'consumed';
      default:
        return 'none';
    }
  }

  /**
   * 初始化系统返回键支持
   * 浏览器环境：挂 history 占位层 + popstate——后退键先触发 tryBack 关闭界面；
   * 战斗类返回（keep）推回占位层保持页面；主大厅（none）放行浏览器正常退出。
   * 微信小游戏：Android 返回键由 game.js 监听 wx.onKeyDown 调用 tryBack。
   */
  _initBackHandler() {
    if (typeof window === 'undefined' || !window.history || !window.addEventListener) return;
    this._backEnabled = true;
    this._lastLayerActive = false;
    this._onPopState = () => {
      const result = this.tryBack();
      if (result === 'keep') {
        // 战斗暂停/继续：占位层已被浏览器消费，推回保持页面不退出
        try { window.history.pushState({ tk: 1 }, ''); } catch (err) { /* 忽略 */ }
      }
      // 'consumed'：界面已关闭，占位层自然消费（栈回到初始层）
      // 'none'：主大厅，放行浏览器正常退出
    };
    window.addEventListener('popstate', this._onPopState);
  }

  /**
   * 统一屏幕点击处理(根据屏幕状态分发)
   */
  handleScreenClick(screenX, screenY) {
    // 合规提示层（适龄提示 / 未成年人拦截）：最顶层模态，优先处理并屏蔽底层界面
    const complianceStatus = ComplianceSystem.getStatus();
    if (complianceStatus.needsNotice || complianceStatus.blocked) {
      this._handleComplianceTap(screenX, screenY, complianceStatus);
      return;
    }
    // P38：新手引导激活时，遮罩（高亮区以外）的点击一律吞掉。
    // 之前引导只在大厅分支里做了「未命中就提示」，其它界面/路径根本没挡，
    // 表现为「黑色遮罩能点到后面的按钮」。这里统一在最前面收口。
    if (this._interceptTutorialClick(screenX, screenY)) return;
    // 异步匹配搜索中（大厅模态 overlay）：优先处理（取消按钮），屏蔽底层界面点击
    if (this._asyncState === 'searching') {
      this._handleMatchOverlayClick(screenX, screenY);
      return;
    }
    // 实名认证表单打开时优先处理并屏蔽底层界面点击（最顶层模态）
    if (this._realnameOpen) {
      this._handleRealnameTap(screenX, screenY);
      return;
    }
    // 账号面板打开时优先处理并屏蔽底层界面点击
    if (this._accountOpen) {
      this._handleAccountTap(screenX, screenY);
      return;
    }
    // 设置/公告/邮箱窗口打开时优先处理并屏蔽底层界面点击
    if (this._settingsOpen || this._announceOpen || this._mailOpen) {
      this._handleSettingsTap(screenX, screenY);
      return;
    }
    switch (this.screenState) {
      case 'lobby':
        this.handleLobbyClick(screenX, screenY);
        break;
      case 'playing':
        this.handlePlayingClick(screenX, screenY);
        break;
      case 'tech_panel':
        this.handleTechPanelClick(screenX, screenY);
        break;
      case 'shop':
        this.handleShopClick(screenX, screenY);
        break;
      case 'quest':
        this.handleQuestClick(screenX, screenY);
        break;
      case 'achievement':
        this.handleAchievementClick(screenX, screenY);
        break;
      case 'battle_pass':
        this.handleBattlePassClick(screenX, screenY);
        break;
      case 'gacha':
        this.handleGachaClick(screenX, screenY);
        break;
      case 'leaderboard':
        this.handleLeaderboardClick(screenX, screenY);
        break;
    }
  }

  /**
   * 上阵选择界面点击
   * 玩家在战斗前安排兵种/羁绊上阵
   */
  // === 上阵界面布局常量 ===
  /** 长按激活拖拽的时长（ms）：原地按住满 0.5 秒才拿起，与图鉴上下滑动互斥。
   *  调节手感只需改这里（如 400/600/800），界面提示文案需同步。 */
  static get DEPLOY_LONG_PRESS_MS() { return 500; }

  /** 按下后位移超过该阈值(px)即判定为「滑动列表」，取消长按候选，绝不再拿起卡片 */
  static get DEPLOY_SCROLL_SLOP() { return 8; }

  // === 上阵界面布局 ===
  // P36：垂直锚点（slot/synergy/building/unit 的 y 与 labelY）与横排宽度全部由
  // RenderSystem.deployLayout(w, h) 统一算出，渲染与命中共用同一份，禁止各自硬编码
  // （P33 曾因两边硬编码不同步导致点击错位）。下面两个静态方法仅为兼容旧调用保留。
  static deployLayoutOf(screenW, screenH) {
    return RenderSystem.deployLayout(screenW, screenH);
  }

  /**
   * 布阵图鉴列表的最大滚动量（防止滚过头露出空白）
   * 与 RenderSystem 列表容器高度同源：内容总高 - 可视高，下限 0。
   */
  deployMaxScroll() {
    const layout = RenderSystem.deployLayout(this.screenWidth, this.screenHeight);
    const total = DeploymentSystem.getAllUnitCardList().length;
    const rows = Math.ceil(Math.max(1, total) / Math.max(1, layout.unit.perRow));
    const contentH = rows * (layout.unit.h + layout.unit.gap) - layout.unit.gap + 16;
    const viewH = layout.scrollAreaBottom - layout.unit.listY;
    return Math.max(0, contentH - viewH);
  }

  /** @deprecated 请用 RenderSystem.deployLayout(w, h).slot.w */
  static deployUnitSlotW(screenW) {
    return RenderSystem.deployLayout(screenW, 844).slot.w;
  }
  /** @deprecated 请用 RenderSystem.deployLayout(w, h).unit.w */
  static deployUnitCardW(screenW) {
    return RenderSystem.deployLayout(screenW, 844).unit.w;
  }
  // 注：deploySynSlotW / deploySynCardW 已废弃（2026-09-09 改造：羁绊自动派生，无须 slot/card 布局）

  // === 大厅布局常量（handleLobbyClick 与 RenderSystem.drawLobby 同源使用） ===
  // P9：row.w / nav.w / battle.w 不再用静态数值，而是按屏宽动态计算（见下方静态方法）
  // LOBBY_LAYOUT 仍保留 row/ nav/ battle 对象，但 .w 字段仅作「设计稿参考值」，
  // 运行时命中框全部通过 lobbyRowItemW / lobbyNavItemW / battleBtnW 三个静态方法取值
  static get LOBBY_LAYOUT() {
    return {
      // 功能按钮：分享 / 任务 / 成就 [+通行证]（v2 已改为右上角纵向排列，实际 rect 走 lobbyFuncBtnRect）
      // 下方 w/h/gap/y 仅保留作「设计稿参考值 / 宽度公式兼容」（test-device-matrix 依赖 lobbyRowItemWByCount 公式）
      // P25：battlePass=false 时 count=3，battlePass=true 时 count=4，默认 4 向后兼容
      row: { w: LAYOUT_DESIGN_MAX.lobbyRow, h: 40, gap: 8, y: 262, count: 4 },
      // 开战按钮（底部导航上方）：使用当前布阵直接开战
      battle: { w: LAYOUT_DESIGN_MAX.battle, h: 58, yOffset: 150 },
      // 底部导航：商店 / 招募 / 布阵 / 科技 / 排行榜
      nav: { w: LAYOUT_DESIGN_MAX.lobbyNav, h: 56, gap: 6, count: 5 },
      // 天梯区：大段位徽章 + 奖杯文字 + 段位进度条（v2 已移到屏幕中偏上）
      // badgeR/barH 仅作设计稿参考值；运行时坐标由 Layout.lobbySeasonCombo 统一计算
      ladder: { barH: 20, barGap: 34, badgeR: 54 },
    };
  }

  /** 功能按钮行单按钮自适应宽（按 count 动态） */
  static lobbyRowItemWByCount(count, screenW) {
    return rowItemWidth(count, 8, screenW, 8, LAYOUT_MIN.lobbyRow, LAYOUT_DESIGN_MAX.lobbyRow);
  }
  /** 功能按钮行单按钮自适应宽（跟随 features.battlePass 决定 count，渲染与点击同源） */
  static lobbyRowItemW(screenW) {
    return Game.lobbyRowItemWByCount(Game.lobbyRowCount(), screenW);
  }
  /** 底部 nav 单按钮自适应宽 */
  static lobbyNavItemW(screenW) {
    return rowItemWidth(5, 6, screenW, 8, LAYOUT_MIN.lobbyNav, LAYOUT_DESIGN_MAX.lobbyNav);
  }
  /** 开战按钮自适应宽（padX=16 表示左右各 16，屏宽够大时维持设计稿 220） */
  static battleBtnW(screenW) {
    return rowItemWidth(1, 0, screenW, 16, LAYOUT_MIN.battle, LAYOUT_DESIGN_MAX.battle);
  }

  /** 功能按钮行当前实际 count（依 features.battlePass 决定，4=含通行证/3=折叠） */
  static lobbyRowCount() {
    const _features = ConfigLoader.getSafe('game')?.features || {};
    return _features.battlePass !== false ? 4 : 3;
  }

  /** 功能按钮行第 i 个按钮的 X（跟随 features.battlePass 决定 count，渲染与点击同源） */
  static lobbyRowX(i, screenW) {
    return Game.lobbyRowXByCount(i, Game.lobbyRowCount(), screenW);
  }

  /** 功能按钮行第 i 个按钮的 X（指定 count，count=3 用于折叠通行证场景） */
  static lobbyRowXByCount(i, count, screenW) {
    const r = Game.LOBBY_LAYOUT.row;
    const w = Game.lobbyRowItemWByCount(count, screenW);
    return (screenW - (count * w + (count - 1) * r.gap)) / 2 + i * (w + r.gap);
  }

  /** 段位组合单元布局（大徽章 + 奖杯文字 + 进度条，v2：赛季区中偏上） */
  static lobbyLadderCombo(screenH) {
    // v2：徽章区移到屏幕中偏上，锚点由 Layout.lobbySeasonCombo 统一计算；
    // 传 400 作为参考屏宽（徽章为水平居中，宽高不含屏宽相关项，仅 count 影响顶部区块高度）。
    const screenW = this.screenWidth || 400;
    return layoutSeasonCombo(screenW, screenH, Game.lobbyRowCount());
  }

  /** 段位进度条 Y（徽章下方，跟随徽章） */
  static lobbyLadderBarY(screenH) {
    return Game.lobbyLadderCombo(screenH).barY;
  }

  /** 大段位徽章中心 Y */
  static lobbyBadgeY(screenH) {
    return Game.lobbyLadderCombo(screenH).badgeY;
  }

  /** 大段位徽章半径 */
  static lobbyBadgeRadius(screenH) {
    return Game.lobbyLadderCombo(screenH).badgeR;
  }

  /** 段位进度条宽度（居中，长度随屏宽自适应） */
  static lobbyLadderBarWidth(screenW) {
    return ladderBarWidth(screenW);
  }

  // === 大厅 v2 布局（与 RenderSystem.drawLobby 共用 Layout.js 单一真相源）===
  /** 功能按钮纵列：第 i 个按钮 rect（分享/任务/成就/通行证，右上角纵向） */
  static lobbyFuncBtnRect(i, screenW) {
    return layoutFuncBtnRect(i, screenW, Game.lobbyRowCount());
  }
  /** 功能按钮纵列底部 Y */
  static lobbyFuncBottom(screenW = 390) { return lobbyFuncBottom(Game.lobbyRowCount(), screenW); }
  /** 左上玩家信息卡 rect（账号 + 战力合并） */
  static lobbyPlayerCardRect(screenW) { return layoutPlayerCardRect(screenW); }
  /** 赛季区顶部 Y（徽章上界锚点，替代旧 rowBottom=302） */
  static lobbySeasonTop(screenW) { return lobbySeasonTop(screenW, Game.lobbyRowCount()); }
  /** 上阵卡片顶 Y（开战按钮上方） */
  static lobbyDeployCardY(screenH) { return layoutDeployCardY(screenH); }
  /** 上阵兵种标签 Y */
  static lobbyDeployLabelY(screenH) { return layoutDeployLabelY(screenH); }

  /** 底部导航 Y */
  static lobbyNavY(screenH) { return screenH - 72; }

  /** 底部导航第 i 个按钮的 X（按当前屏宽动态计算） */
  static lobbyNavX(i, screenW) {
    const n = Game.LOBBY_LAYOUT.nav;
    const w = Game.lobbyNavItemW(screenW);
    return (screenW - (n.count * w + (n.count - 1) * n.gap)) / 2 + i * (w + n.gap);
  }

  /** 开战按钮 Y（导航栏上方） */
  static lobbyBattleY(screenH) {
    return screenH - Game.LOBBY_LAYOUT.battle.yOffset;
  }

  /** 返回按钮（左下角）布局常量：距左 16、距底 16，宽 80 高 35（P16，与 RenderSystem._drawBackButton 同源） */
  static get BACK_BUTTON() {
    return { x: 16, w: 80, h: 35, bottomOffset: 16 };
  }

  /** 返回按钮命中判定（左下角，所有子界面共用） */
  static isBackButtonHit(x, y, screenH) {
    const b = Game.BACK_BUTTON;
    return x >= b.x && x <= b.x + b.w &&
           y >= screenH - b.bottomOffset - b.h && y <= screenH - b.bottomOffset;
  }

  /** 滚动列表可见区底部边界 Y（与 RenderSystem._beginScrollClip 底部裁剪同源：返回按钮顶部再留 8px） */
  static scrollViewportBottom(screenH) {
    const b = Game.BACK_BUTTON;
    return screenH - b.bottomOffset - b.h - 8;
  }

  /** 底部分页界面（商店/科技）列表命中底边：与 RenderSystem.subpageClipBottom 同源，不压分页按钮 */
  static subpageViewportBottom(screenH) {
    return subpageClipBottom(screenH);
  }

  // === 设置窗口布局常量（_handleSettingsTap 与 RenderSystem._drawSettingsOverlay 同源使用） ===
  static get SETTINGS_LAYOUT() {
    return {
      panelW: 290,
      panelH: 432,  // 6 行：音效/音乐/震动/(公告|邮箱并排)/实名认证/青少年模式
      rowW: 232,
      rowH: 44,
      rowGap: 14,
      rowStartOffset: 64, // 面板顶到第一行的距离（含标题）
      closeSize: 30,
      splitGap: 10, // 第 3 行「公告」「邮箱」两个半宽按钮的水平间距
    };
  }

  /** 设置窗口面板矩形（居中） */
  static settingsPanel(screenW, screenH) {
    const L = Game.SETTINGS_LAYOUT;
    return {
      x: (screenW - L.panelW) / 2,
      y: (screenH - L.panelH) / 2,
      w: L.panelW,
      h: L.panelH,
    };
  }

  /** 设置窗口第 i 行按钮矩形（0=音效 1=音乐 2=震动 3=公告|邮箱并排 4=实名认证 5=青少年模式） */
  static settingsRowRect(i, screenW, screenH) {
    const L = Game.SETTINGS_LAYOUT;
    const p = Game.settingsPanel(screenW, screenH);
    return {
      x: (screenW - L.rowW) / 2,
      y: p.y + L.rowStartOffset + i * (L.rowH + L.rowGap),
      w: L.rowW,
      h: L.rowH,
    };
  }

  /** 第 3 行左右并排半宽按钮矩形（side: 'left'=公告 / 'right'=邮箱）
   * 与 RenderSystem._drawSettingsOverlay 同源，点击命中与绘制共用此函数。
   */
  static settingsSplitRowRect(side, screenW, screenH) {
    const L = Game.SETTINGS_LAYOUT;
    return settingsSplitRect(Game.settingsRowRect(3, screenW, screenH), side, L.splitGap);
  }

  /** 设置窗口关闭按钮矩形（面板右上角） */
  static settingsCloseRect(screenW, screenH) {
    const L = Game.SETTINGS_LAYOUT;
    const p = Game.settingsPanel(screenW, screenH);
    return { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
  }

  // === 公告子窗口布局（单一真相源在 Layout.js，RenderSystem 与 Game 共用） ===
  static get ANNOUNCE_LAYOUT() { return ANNOUNCE_UI; }
  static announcePanel(list, screenW, screenH) { return announcePanelLayout(list, screenW, screenH); }
  static announceCloseRect(list, screenW, screenH) { return announceCloseLayout(list, screenW, screenH); }

  // === 邮箱子窗口布局（单一真相源在 Layout.js，RenderSystem 与 Game 共用） ===
  static get MAIL_LAYOUT() { return MAIL_UI; }
  static mailPanel(screenW, screenH) { return mailPanelLayout(screenW, screenH); }
  static mailCloseRect(screenW, screenH) { return mailCloseLayout(screenW, screenH); }
  static mailRowRect(i, scrollY, screenW, screenH) { return mailRowLayout(i, scrollY, screenW, screenH); }
  static mailClaimRect(i, scrollY, screenW, screenH) { return mailClaimLayout(i, scrollY, screenW, screenH); }
  static mailClaimAllRect(screenW, screenH) { return mailClaimAllLayout(screenW, screenH); }
  static mailDeleteReadRect(screenW, screenH) { return mailDeleteReadLayout(screenW, screenH); }
  static mailMaxScroll(count, screenW, screenH) { return mailMaxScroll(count, screenW, screenH); }

  // === 实名认证表单布局（_handleRealnameTap 与 RenderSystem._drawRealnameOverlay 同源，几何来自 Layout.js） ===
  static get REALNAME_LAYOUT() { return REALNAME_UI; }
  static realnamePanel(screenW, screenH) { return realnamePanelLayout(screenW, screenH); }
  static realnameCloseRect(screenW, screenH) { return realnameCloseLayout(screenW, screenH); }
  static realnameFieldRect(idx, screenW, screenH) { return realnameFieldLayout(idx, screenW, screenH); }
  static realnameHintRect(screenW, screenH) { return realnameHintLayout(screenW, screenH); }
  static realnameConsentRect(screenW, screenH) { return realnameConsentLayout(screenW, screenH); }
  static realnameSubmitRect(screenW, screenH) { return realnameSubmitLayout(screenW, screenH); }

  // === 微信账号面板布局常量（_handleAccountTap 与 RenderSystem._drawAccountOverlay 同源使用） ===
  // 玩家身份直接取微信 openid，面板不再提供本地登录/切换/注销入口。
  static get ACCOUNT_LAYOUT() {
    return {
      panelW: 300,
      panelH: 258,
      rowH: 70,
      rowStartOffset: 58,
      btnH: 46,
      closeSize: 30,
    };
  }

  /** 账号面板矩形（居中） */
  static accountPanel(screenW, screenH) {
    const L = Game.ACCOUNT_LAYOUT;
    return { x: (screenW - L.panelW) / 2, y: (screenH - L.panelH) / 2, w: L.panelW, h: L.panelH };
  }

  /** 当前微信账号卡片矩形 */
  static accountCardRect(screenW, screenH) {
    const L = Game.ACCOUNT_LAYOUT;
    const p = Game.accountPanel(screenW, screenH);
    return { x: p.x + 12, y: p.y + L.rowStartOffset, w: p.w - 24, h: L.rowH };
  }

  /** 「授权/更新微信资料」按钮矩形（与 RenderSystem._drawAccountOverlay 同源） */
  static accountWxProfileRect(screenW, screenH) {
    const L = Game.ACCOUNT_LAYOUT;
    const p = Game.accountPanel(screenW, screenH);
    return { x: p.x + 16, y: p.y + L.panelH - L.btnH - 24, w: p.w - 32, h: L.btnH };
  }

  /** 账号面板关闭按钮矩形（右上角） */
  static accountCloseRect(screenW, screenH) {
    const L = Game.ACCOUNT_LAYOUT;
    const p = Game.accountPanel(screenW, screenH);
    return { x: p.x + p.w - L.closeSize - 8, y: p.y + 8, w: L.closeSize, h: L.closeSize };
  }

  /** 公告内容（设置窗口 → 公告按钮查看） */
  static get ANNOUNCEMENTS() {
    return [
      {
        date: '2026-08-29',
        title: 'v1.8 天梯段位赛季上线',
        lines: [
          '🏆 8大段位：青铜→白银→黄金→铂金→钻石→大师→宗师→王者',
          '⚔ 胜利赢奖杯，失败扣奖杯（不扣货币），到段不跌段',
          '🎯 对手强度随奖杯匹配：低段练手，高段硬仗',
          '🎁 晋段一次性奖励 + 7天赛季结算，赛季末奖杯软重置',
          '🏅 排行榜新增「天梯榜」',
        ],
      },
      {
        date: '2026-08-29',
        title: 'v1.7 设置窗口上线',
        lines: [
          '右上角按钮升级为 ⚙ 设置窗口',
          '音效 / 背景音乐可独立开关并自动保存',
          '开战入口移至大厅「⚔ 开战」按钮',
        ],
      },
      {
        date: '2026-08-28',
        title: 'v1.6 布阵界面改版',
        lines: [
          '兵种卡显示品质外框与上阵角标',
          '羁绊列表固定显示，不随兵种列表滚动',
          '长按兵种卡 1 秒即可拿起上阵',
        ],
      },
    ];
  }

  /**
   * 游戏内公告界面数据源：内置静态内容。
   * 平台「公告消息」指消息系统，游戏目前没有消息系统，暂不接入；客户端不发任何公告请求。
   */
  _initLocalAnnouncements() {
    this._announcements = Game.ANNOUNCEMENTS.slice();
  }

  /**
   * 每日首次登录自动弹出公告界面（自然日 YYYY-M-D 判定，跨天自动重置）。
   * 存档记录 lastAnnouncePopupDate，重启/当日再次进入不重复弹。
   * Node 测试环境跳过自动弹窗，避免吞掉测试底层点击（28 个测试文件依赖 start()）。
   */
  _checkDailyAnnouncePopup() {
    try {
      if (typeof navigator !== 'undefined' && /node-test/i.test(navigator.userAgent || '')) return;
    } catch (e) { /* 无 navigator 时按非测试环境处理 */ }
    const profile = ProfileManager.get();
    const today = MailSystem.todayKey();
    if (profile.lastAnnouncePopupDate === today) return;
    profile.lastAnnouncePopupDate = today;
    ProfileManager.save();
    // 仅打开公告覆盖层（不打开设置窗口），关闭后直接回大厅
    this._announceOpen = true;
  }

  /**
   * 兵种卡列表起始 Y —— 紧贴自动羁绊预览面板下沿（2026-09-09 改造：羁绊不再占独立行数）
   * （渲染与点击共用，保证布局同源）
   */
  static deployUnitListY(_synCount, screenW = 390, screenH = 844) {
    return RenderSystem.deployLayout(screenW, screenH).unit.listY;
  }

  /**
   * 上阵界面触摸按下
   * - 兵种槽位/羁绊槽位/建筑区/羁绊列表：固定区，无拖拽不滚动，轻点在 DragEnd 中开详情
   * - 兵种卡（未上阵）：原地按住满 1 秒才拿起；先滑动则取消候选只滚列表（与上下滑动互斥）
   * - 已上阵兵种卡：不可拖拽（轻点仍可查看详情，换位请用详情内「上阵」按钮）
   */
  _handleDeployDragStart(x, y) {
    // P38：引导激活时遮罩不可穿透 —— 除高亮区外禁止长按/拖拽拿起卡片
    if (this._interceptTutorialClick(x, y)) {
      this._cancelDeployPress();
      this._deployDrag.active = false;
      return;
    }
    // 如果招募面板打开，不处理拖拽
    if (this._showRecruitPanel) return;
    // 如果详情面板打开，不处理拖拽
    if (this._unitDetailId) return;
    if (this._buildingDetailType) return;
    if (this._synergyDetailId) return;

    const layout = RenderSystem.deployLayout(this.screenWidth, this.screenHeight);
    const w = this.screenWidth;
    const profile = ProfileManager.get();
    const unitListY = layout.unit.listY;

    // === 固定区（兵种槽位/羁绊槽位/建筑强化/羁绊列表）：不产生拖拽候选，不参与滚动 ===
    // 图鉴40张卡后列表变长：滚动区外的卡被clip挡住但命中仍会响应，
    // 上界裁到 scrollAreaBottom，避免点底部提示带误触「看不见的卡」
    if (y < unitListY - 20 || y > layout.scrollAreaBottom) {
      return;
    }

    // === 可滚动区：兵种卡列表 ===
    this._lastDeployY = y; // 用于滚动计算
    const scrollY = this.metaScrollY || 0;
    if (profile) {
      const unitCards = DeploymentSystem.getAllUnitCardList();
      const deployed = profile?.deployment?.units || [];
      const card = layout.unit;
      const cardStartX = (w - (card.perRow * card.w + (card.perRow - 1) * card.gap)) / 2;
      for (let i = 0; i < unitCards.length; i++) {
        const col = i % card.perRow;
        const row = Math.floor(i / card.perRow);
        const cx = cardStartX + col * (card.w + card.gap);
        const cy = unitListY + row * (card.h + card.gap) - scrollY;
        if (x >= cx && x <= cx + card.w && y >= cy && y <= cy + card.h) {
          // 未拥有卡不可拖拽（点击走招募引导）；已上阵卡也不可拖拽（换位请打开详情用「上阵」按钮）
          if (unitCards[i].owned && !deployed.includes(unitCards[i].id)) {
            this._startDeployPress({ type: 'unit', id: unitCards[i].id, fromSlot: -1, x, y });
          }
          return;
        }
      }
    }
  }

  /**
   * 启动长按候选：手指原地按住满 DEPLOY_LONG_PRESS_MS(500ms) 才激活拖拽；
   * 期间松手或先滑动（位移超 DEPLOY_SCROLL_SLOP）都会取消候选，只走列表滚动/点击。
   */
  _startDeployPress(press) {
    this._deployPress = press;
    this._deployPressTimer = setTimeout(() => {
      this._deployPressTimer = null;
      this._activateDeployDrag();
    }, Game.DEPLOY_LONG_PRESS_MS);
  }

  /**
   * 激活拖拽（唯一路径：原地长按到时）
   */
  _activateDeployDrag() {
    if (!this._deployPress) return;
    this._deployDrag = {
      active: true,
      type: this._deployPress.type,
      id: this._deployPress.id,
      fromSlot: this._deployPress.fromSlot,
      x: this._deployPress.x,
      y: this._deployPress.y,
    };
    this._deployPress = null;
    this._lastDeployY = null; // 拖拽期间不参与列表滚动
    this.audioManager.playButtonClick(); // 「拿起」反馈
    this.showToast('已拿起 ⬆ 拖到槽位后松开', 0.8);
  }

  /**
   * 取消长按候选（松手 / 判定为滑动列表 / 离开界面时调用）
   */
  _cancelDeployPress() {
    if (this._deployPressTimer) {
      clearTimeout(this._deployPressTimer);
      this._deployPressTimer = null;
    }
    this._deployPress = null;
  }

  /**
   * 上阵界面拖拽移动
   */
  _handleDeployDragMove(x, y) {
    // 2026-11-24：滑动与拖拽互斥——长按未激活前一旦位移超过 slop，
    // 立刻取消长按候选并转入列表滚动（从卡片上起手也能滑），绝不再拿起卡片。
    // 这样「按住 1 秒」是拿起卡片的唯一入口，不会与图鉴上下滑动冲突。
    if (this._deployPress && !this._deployDrag.active) {
      const dx = Math.abs(x - this._deployPress.x);
      const dy = Math.abs(y - this._deployPress.y);
      if (dx > Game.DEPLOY_SCROLL_SLOP || dy > Game.DEPLOY_SCROLL_SLOP) {
        this._cancelDeployPress();
      }
    }
    if (this._deployDrag.active) {
      this._deployDrag.x = x;
      this._deployDrag.y = y;
    } else if (this._lastDeployY != null) {
      // 没有激活的拖拽 → 滚动列表
      const dy = y - this._lastDeployY;
      // 上滑 dy<0 → scrollY 增 → 内容上移；上界 clamp 到图鉴内容高度，避免滚过头露空白
      this.metaScrollY = Math.min(this.deployMaxScroll(), Math.max(0, this.metaScrollY - dy));
    }
    this._lastDeployY = y;
  }

  /**
   * 上阵界面拖拽结束/点击
   */
  _handleDeployDragEnd(x, y, isDrag) {
    // P38：引导激活时遮罩不可穿透 —— 除高亮区外禁止点击（返回按钮即高亮区，可正常点）
    if (this._interceptTutorialClick(x, y)) {
      this._deployDrag.active = false;
      return;
    }
    this._lastDeployY = null;
    // 松手时取消未触发的长按计时器
    this._cancelDeployPress();
    const w = this.screenWidth;
    const h = this.screenHeight;
    const layout = RenderSystem.deployLayout(w, h);

    // 详情面板打开时，所有点击交给详情面板处理
    if (this._buildingDetailType) {
      this._handleBuildingDetailTap(x, y);
      return;
    }
    if (this._synergyDetailId) {
      this._handleSynergyDetailTap(x, y);
      return;
    }
    if (this._unitDetailId) {
      this._handleUnitDetailTap(x, y);
      return;
    }

    // 招募面板打开时，所有点击交给招募面板处理
    // 注意：不检查 isDrag，因为触摸屏上手指轻触很容易超过3px阈值被误判为拖拽，
    // 导致招募面板内的所有点击（兵种卡片、关闭按钮）永远无法触发
    if (this._showRecruitPanel) {
      this._handleRecruitPanelTap(x, y);
      return;
    }

    // 只要长按拿起了拖拽，松手一律按「拖拽放置」处理（不看 isDrag）：
    // 手指没怎么移动时 InputSystem 会判定为点击，若落入点击分支会在原位误开详情
    if (this._deployDrag.active) {
      // === 拖拽放置 ===
      const drag = this._deployDrag;

      if (drag.type === 'unit') {
        // 检查是否放在兵种槽位上
        // P36：槽位几何与 RenderSystem.drawDeploySelect 同源（避免命中框与渲染位置错位）
        const uslot = layout.slot;
        const uStartX = (w - (uslot.count * uslot.w + (uslot.count - 1) * uslot.gap)) / 2;
        for (let i = 0; i < uslot.count; i++) {
          const sx = uStartX + i * (uslot.w + uslot.gap);
          if (x >= sx && x <= sx + uslot.w && y >= uslot.y && y <= uslot.y + uslot.h) {
            // 放到槽位 i
            const result = DeploymentSystem.setDeployedUnit(i, drag.id);
      this._invalidateDeploymentBundle(); // P35：羁绊预览需重新派生
            if (!result.success) {
              this.showToast(result.reason || '无法上阵', 1.5);
            } else {
              this.audioManager.playButtonClick();
            }
            this._deployDrag.active = false;
            return;
          }
        }
        // 没有放在槽位上 → 视为「放回原处」，不触发点击、不弹详情
        // （从槽位拖出但不放在另一个槽位上，保持原样）
      }
      // 注：羁绊不再支持拖拽，上阵/卸下/换位在羁绊详情面板内操作

      this._deployDrag.active = false;
      return;
    }

    // === 滚动手势（有移动但未长按拿起）→ 不触发点击，避免滚动误开详情 ===
    if (isDrag) {
      this._deployDrag.active = false;
      return;
    }

    // === 点击（非拖拽）===
    // 点击意味着没有进行中的拖拽，复位拖拽状态（避免虚影残留）
    this._deployDrag.active = false;

    // 返回按钮
    if (Game.isBackButtonHit(x, y, h)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      // 新手引导第2步：从布阵界面返回 → 进入大厅第3步（高亮开战）
      const tProf = ProfileManager.get();
      if (tProf && tProf.tutorialStep === 1) {
        tProf.tutorialStep = 2;
        ProfileManager.save();
      }
      return;
    }

    // 注：开始对战入口已移至大厅「开战」按钮，本界面只做布阵

    // 点击已上阵的兵种槽位 → 打开该兵种详情（槽位不可拖拽，替换请长按兵种卡拖入或详情内上阵）
    const clickProfile = ProfileManager.get();
    const uslotClick = layout.slot;
    const uClickStartX = (w - (uslotClick.count * uslotClick.w + (uslotClick.count - 1) * uslotClick.gap)) / 2;
    for (let i = 0; i < uslotClick.count; i++) {
      const sx = uClickStartX + i * (uslotClick.w + uslotClick.gap);
      if (x >= sx && x <= sx + uslotClick.w && y >= uslotClick.y && y <= uslotClick.y + uslotClick.h) {
        const unitId = clickProfile?.deployment?.units?.[i];
        if (unitId) this._openUnitDetail(unitId);
        return;
      }
    }

    // P35: 点击羁绊卡 → 打开羁绊详情面板（激活方式 + 各级效果）
    // 卡片几何与 RenderSystem.autoSynergyCardLayout 同源
    {
      const apc = layout.synergy;
      const synList = SynergySystem.getAutoSynergyPanelData(this.deploymentBundle);
      for (let i = 0; i < apc.count; i++) {
        const sx = apc.startX + i * (apc.size + apc.gap);
        if (x >= sx && x <= sx + apc.size && y >= apc.y && y <= apc.y + apc.size) {
          const syn = synList[i];
          if (syn) this._openSynergyDetail(syn.id);
          return;
        }
      }
    }

    // 点击建筑强化卡 → 打开建筑详情/升级面板(P33: 复用 _unitDetailId 同套机制)
    const bldSlotW = layout.building.w, bldSlotH = layout.building.h, bldGap = layout.building.gap;
    const bldStartX = (w - (3 * bldSlotW + 2 * bldGap)) / 2;
    const bldSlotY = layout.building.y;
    // 2026-12-04：原「兵营强化」卡改为「主城强化」（兵营属性已由兵种决定）
    const bldKeysArr = ['headquarters', 'arrow_tower', 'gold_mine'];
    for (let i = 0; i < 3; i++) {
      const bldType = bldKeysArr[i];
      const sx = bldStartX + i * (bldSlotW + bldGap);
      if (x >= sx && x <= sx + bldSlotW && y >= bldSlotY && y <= bldSlotY + bldSlotH) {
        this._openBuildingDetail(bldType);
        return;
      }
    }

    // 点击兵种卡(可滚动区) → 统一打开详情面板；未拥有卡详情底部提供「前往获取」
    const scrollY = this.metaScrollY || 0;
    const card = layout.unit;
    const unitCards = DeploymentSystem.getAllUnitCardList();
    const unitListY = layout.unit.listY;
    const cardStartX = (w - (card.perRow * card.w + (card.perRow - 1) * card.gap)) / 2;
    for (let i = 0; i < unitCards.length; i++) {
      const col = i % card.perRow;
      const row = Math.floor(i / card.perRow);
      const cx = cardStartX + col * (card.w + card.gap);
      const cy = unitListY + row * (card.h + card.gap) - scrollY;
      // 可视区外卡片不响应点击（clip遮挡区），避免点底部提示带误触
      if (y <= layout.scrollAreaBottom && x >= cx && x <= cx + card.w && y >= cy && y <= cy + card.h) {
        // 已拥有 / 未拥有都展开详情，未拥有的获取入口放在详情底部按钮
        this._openUnitDetail(unitCards[i].id);
        return;
      }
    }
  }

  /**
   * 打开建筑详情/升级面板(P33)
   * 复用 _unitDetailId 同套机制：字段+面板+点击+gameState
   */
  _openBuildingDetail(bldType) {
    this._buildingDetailType = bldType;
    if (this.audioManager) this.audioManager.playButtonClick();
  }

  /**
   * 建筑详情面板点击处理：关闭 / 升级 / 遮罩关闭
   * 面板布局与 _drawBuildingDetailPanel 共享 RenderSystem.buildingDetailPanelLayout
   */
  _handleBuildingDetailTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    const { panelW, panelH, panelX, panelY } = RenderSystem.buildingDetailPanelLayout(w, h);

    // 关闭按钮
    const closeBtnX = panelX + panelW - 35, closeBtnY = panelY + 5, closeBtnSize = 30;
    if (x >= closeBtnX && x <= closeBtnX + closeBtnSize &&
        y >= closeBtnY && y <= closeBtnY + closeBtnSize) {
      this._buildingDetailType = null;
      if (this.audioManager) this.audioManager.playButtonClick();
      return;
    }

    // 背景遮罩点击(关闭面板)
    if (x < panelX || x > panelX + panelW || y < panelY || y > panelY + panelH) {
      this._buildingDetailType = null;
      return;
    }

    // 升级按钮(面板底部居中，命中区由 buildingDetailPanelLayout 统一给出)
    const { btnX, btnY, btnW, btnH } = RenderSystem.buildingDetailPanelLayout(w, h);
    if (x >= btnX && x <= btnX + btnW && y >= btnY && y <= btnY + btnH) {
      const result = DeploymentSystem.upgradeBuilding(this._buildingDetailType);
      this._invalidateDeploymentBundle(); // P35：羁绊预览需重新派生
      if (result.success) {
        if (this.audioManager) this.audioManager.playButtonClick();
        this.showToast(`升级成功 Lv.${result.newLevel}`, 1.5);
      } else {
        this.showToast(result.reason || '升级失败', 1.8);
      }
      return;
    }
  }

  /**
   * 布阵界面需要 deploymentBundle 做羁绊预览
   * 战斗中由 initLevel 注入；布阵界面不在战斗中，此处按需生成（P35）
   */
  _ensureDeploymentBundle() {
    if (!this.deploymentBundle) this.deploymentBundle = DeploymentSystem.generateBundle();
    return this.deploymentBundle;
  }

  /**
   * 上阵/升级/抽卡等养成变更后调用 → 下一帧重新生成 bundle（羁绊预览同步刷新）
   */
  _invalidateDeploymentBundle() {
    this.deploymentBundle = null;
  }

  /**
   * 打开羁绊详情面板(P35)
   * 内容与渲染由 SynergySystem.getSynergyDetail + RenderSystem._drawSynergyDetailPanel 提供
   */
  _openSynergyDetail(synergyId) {
    this._synergyDetailId = synergyId;
    if (this.audioManager) this.audioManager.playButtonClick();
  }

  /**
   * 羁绊详情面板点击处理：关闭按钮 / 遮罩关闭（面板内无交互按钮）
   */
  _handleSynergyDetailTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    const { panelW, panelH, panelX, panelY } = RenderSystem.synergyDetailPanelLayout(w, h);

    // 关闭按钮
    const closeBtnX = panelX + panelW - 35, closeBtnY = panelY + 5, closeBtnSize = 30;
    if (x >= closeBtnX && x <= closeBtnX + closeBtnSize &&
        y >= closeBtnY && y <= closeBtnY + closeBtnSize) {
      this._synergyDetailId = null;
      if (this.audioManager) this.audioManager.playButtonClick();
      return;
    }

    // 点击面板外遮罩 → 关闭
    if (x < panelX || x > panelX + panelW || y < panelY || y > panelY + panelH) {
      this._synergyDetailId = null;
      return;
    }
  }

  /**
   * 打开兵种详情/升级面板
   */
  _openUnitDetail(unitId) {
    this._unitDetailId = unitId;
    this.audioManager.playButtonClick();
  }

  /**
   * 兵种详情面板点击处理
   */
  _handleUnitDetailTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 面板尺寸（与 RenderSystem._drawUnitDetailPanel 共享 unitDetailPanelLayout）
    const { panelW, panelH, panelX, panelY } = RenderSystem.unitDetailPanelLayout(w, h);

    // 关闭按钮
    const closeBtnX = panelX + panelW - 35, closeBtnY = panelY + 5, closeBtnSize = 30;
    if (x >= closeBtnX && x <= closeBtnX + closeBtnSize &&
        y >= closeBtnY && y <= closeBtnY + closeBtnSize) {
      this._unitDetailId = null;
      this.audioManager.playButtonClick();
      return;
    }

    // 背景遮罩点击（关闭面板）
    if (x < panelX || x > panelX + panelW || y < panelY || y > panelY + panelH) {
      this._unitDetailId = null;
      return;
    }

    // === 底部按钮区（几何来自 unitDetailActionLayout，与渲染同源）===
    const acts = RenderSystem.unitDetailActionLayout(w, h);
    const btnY = acts.btnY;
    const btnH = acts.btnH;

    // 未拥有：整行「前往获取」→ 跳招募页
    const detailUnit = DeploymentSystem.getAllUnitCardList().find(u => u.id === this._unitDetailId);
    if (!detailUnit || detailUnit.owned === false) {
      const g = acts.goto;
      if (x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h) {
        this._unitDetailId = null;
        this.metaScrollY = 0;
        this._gachaResults = null;
        this._gachaRevealIdx = 0;
        this.screenState = 'gacha';
        this.audioManager.playButtonClick();
      }
      return;
    }

    // 上阵按钮（左）
    if (x >= acts.deploy.x && x <= acts.deploy.x + acts.deploy.w
        && y >= btnY && y <= btnY + btnH) {
      const profile = ProfileManager.get();
      const deployed = profile?.deployment?.units || [];
      if (deployed.includes(this._unitDetailId)) {
        this.audioManager.playButtonClick();
        this.showToast('该兵种已在阵上', 1.5);
      } else {
        let emptySlot = -1;
        for (let s = 0; s < 6; s++) {
          if (!deployed[s]) { emptySlot = s; break; }
        }
        if (emptySlot >= 0) {
          const result = DeploymentSystem.setDeployedUnit(emptySlot, this._unitDetailId);
      this._invalidateDeploymentBundle(); // P35：羁绊预览需重新派生
          if (result.success) {
            this.audioManager.playButtonClick();
            this.showToast(`已上阵到 #${emptySlot + 1} 槽位`, 1.5);
          } else {
            this.showToast(result.reason || '无法上阵', 1.5);
          }
        } else {
          this.showToast('槽位已满，请返回拖拽替换', 1.5);
        }
      }
      return;
    }

    // 升级按钮（右）
    if (x >= acts.upgrade.x && x <= acts.upgrade.x + acts.upgrade.w
        && y >= btnY && y <= btnY + btnH) {
      const result = DeploymentSystem.upgradeUnit(this._unitDetailId);
      this._invalidateDeploymentBundle(); // P35：羁绊预览需重新派生
      if (result.success) {
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.2);
        this.showToast(`升级成功！现在等级 ${result.newLevel}`, 2.0);
      } else {
        this.audioManager.playButtonClick();
        this.showToast(result.reason || '升级失败', 1.5);
      }
      return;
    }
  }

  /**
   * 招募面板点击处理
   */
  _handleRecruitPanelTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 面板尺寸（与 RenderSystem._drawRecruitPanel 一致）
    const panelW = Math.min(w - 20, 340);
    const panelH = Math.min(h - 80, 460);
    const panelX = (w - panelW) / 2;
    const panelY = 50;

    // 关闭按钮（与渲染位置一致：panelX + panelW - 35, panelY + 5）
    const closeBtnX = panelX + panelW - 35, closeBtnY = panelY + 5, closeBtnSize = 30;
    if (x >= closeBtnX && x <= closeBtnX + closeBtnSize &&
        y >= closeBtnY && y <= closeBtnY + closeBtnSize) {
      this._showRecruitPanel = false;
      this.audioManager.playButtonClick();
      return;
    }

    // 背景遮罩点击（关闭面板）
    if (x < panelX || x > panelX + panelW || y < panelY || y > panelY + panelH) {
      this._showRecruitPanel = false;
      return;
    }

    // 兵种卡片点击 → 招募
    const recruitable = DeploymentSystem.getRecruitableUnits();
    const cardW = 140, cardH = 85, cardGap = 8;
    const cols = Math.floor((panelW - 20) / (cardW + cardGap));
    const listStartY = panelY + 50;  // 与 RenderSystem._drawRecruitPanel 渲染位置一致
    for (let i = 0; i < recruitable.length; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cx = panelX + 10 + col * (cardW + cardGap);
      const cy = listStartY + row * (cardH + cardGap);
      if (x >= cx && x <= cx + cardW && y >= cy && y <= cy + cardH) {
        const unit = recruitable[i];
        const result = DeploymentSystem.unlockUnit(unit.id);
        if (result.success) {
          this.audioManager.playSynergy();
          this.animManager.flashScreen('#ffd700', 0.2);
          this.showToast(`成功招募 ${unit.name}！`, 2.0);
        } else {
          this.audioManager.playButtonClick();
          this.showToast(result.reason || '招募失败', 1.5);
        }
        return;
      }
    }
  }

  /**
   * 合规提示层点击（适龄提示卡 / 未成年人拦截卡）
   * 布局与 RenderSystem._drawComplianceOverlay 同源（complianceButtonLayout）；
   * safeArea 下屏幕坐标需反推回 inner 坐标，与场景输入处理一致。
   */
  _handleComplianceTap(screenX, screenY, status) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    // 注意：InputSystem.onTileClick 已在入口把屏幕坐标反推为 inner 坐标
    // （y - safeAreaTop，见本文件 ~99 行）。这里不能再扣一次，否则有安全区的
    // 机型上按钮命中区整体上移 safeAreaTop，「已知悉，进入游戏」点不中，
    // 表现为清数据后适龄提示弹窗永远无法关闭。
    const innerY = screenY;
    const hit = (r) => screenX >= r.x && screenX <= r.x + r.w && innerY >= r.y && innerY <= r.y + r.h;
    const main = complianceButtonLayout(w, h, 1);

    if (hit(main)) {
      this.audioManager.playButtonClick();
      ComplianceSystem.acceptNotice();
      // 适龄提示确认后才允许弹资料授权引导，避免遮挡合规按钮
      this._maybeAutoRequestWxProfile();
      return;
    }
    if (!status.blocked && hit(complianceButtonLayout(w, h, 0))) {
      // 实名认证引导 → 打开实名表单（适龄提示已确认，ComplianceSystem.acceptNotice 在上方已调用）
      this.audioManager.playButtonClick();
      RealnameDraft.clear();
      this._realnameOpen = true;
      this._refreshRealnameStatus();
      return;
    }
    // 遮罩其他区域不关闭：强制用户确认适龄提示 / 拦截说明
  }

  /**
   * 实名认证表单点击（打开期间屏蔽所有底层界面点击）
   * 布局与 RenderSystem._drawRealnameOverlay 通过 Game.REALNAME_LAYOUT 同源。
   * 明文只在 RealnameDraft 内存草稿中流转，绝不写本地存档。
   */
  _handleRealnameTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    const hit = (r) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

    // 关闭按钮 / 面板外点击 → 关闭并清空明文草稿
    const cb = Game.realnameCloseRect(w, h);
    const p = Game.realnamePanel(w, h);
    if (hit(cb) || x < p.x || x > p.x + p.w || y < p.y || y > p.y + p.h) {
      this._closeRealnameForm();
      return;
    }

    // 知情同意勾选
    if (hit(Game.realnameConsentRect(w, h))) {
      this.audioManager.playButtonClick();
      RealnameDraft.setField('consent', !RealnameDraft.getDraft().consent);
      return;
    }

    // 输入框：真微信调起原生键盘，浏览器预览用隐藏 input；回调写内存草稿
    for (let i = 0; i < 2; i++) {
      if (hit(Game.realnameFieldRect(i, w, h))) {
        this.audioManager.playButtonClick();
        this._requestRealnameInput(i === 0 ? 'realName' : 'idCard');
        return;
      }
    }

    // 提交
    if (hit(Game.realnameSubmitRect(w, h))) {
      this.audioManager.playButtonClick();
      this._submitRealname();
      return;
    }
  }

  /** 关闭实名表单：清空内存明文 */
  _closeRealnameForm() {
    this._realnameOpen = false;
    this._realnameActiveField = null;
    RealnameDraft.clear();
    if (typeof wx !== 'undefined' && typeof wx.hideKeyboard === 'function') {
      try { wx.hideKeyboard({}); } catch (e) { /* 忽略 */ }
    }
  }

  /** 请求键盘输入：真微信 wx.showKeyboard，浏览器预览聚焦隐藏 input */
  _requestRealnameInput(field) {
    const draft = RealnameDraft.getDraft();
    const current = field === 'realName' ? draft.realName : draft.idCard;
    const maxLength = field === 'idCard' ? 18 : 20;
    if (typeof wx !== 'undefined' && typeof wx.showKeyboard === 'function') {
      try {
        // 回调绑定一次（幂等），把输入值直接写内存草稿
        if (!this._realnameKbBound) {
          wx.onKeyboardInput && wx.onKeyboardInput((res) => {
            if (!this._realnameOpen || !this._realnameActiveField) return;
            RealnameDraft.setField(this._realnameActiveField, (res && res.value) || '');
          });
          wx.onKeyboardConfirm && wx.onKeyboardConfirm(() => {
            if (typeof wx.hideKeyboard === 'function') wx.hideKeyboard({});
          });
          this._realnameKbBound = true;
        }
        this._realnameActiveField = field;
        wx.showKeyboard({
          defaultValue: current,
          maxLength,
          multipleLine: false,
          confirmHold: false,
          success: () => {},
          fail: () => this.showToast('无法调起键盘，请检查微信版本', 2),
        });
        return;
      } catch (e) { /* 落到提示 */ }
    }
    this.showToast('请在微信小游戏中输入实名信息', 2.2);
  }

  /** 提交实名信息：内存草稿 → 云函数（明文只走云函数入参，不落本地） */
  async _submitRealname() {
    if (this._realnameSubmitting) return;
    const payload = RealnameDraft.buildPayload();
    if (!payload.realName || !payload.idCard) {
      this.showToast('请填写姓名与身份证号', 2);
      return;
    }
    if (!payload.consent) {
      this.showToast('请先阅读并勾选信息收集告知', 2.2);
      return;
    }
    this._realnameSubmitting = true;
    try {
      const CloudClient = (await import('../net/CloudClient.js')).default;
      const clientVersion = (typeof ConfigLoader !== 'undefined' && ConfigLoader.getSafe)
        ? (ConfigLoader.getSafe('game') || {}).version : null;
      const r = await CloudClient.callFunction('realname', { ...payload, clientVersion });
      if (!r || r.ok === false) {
        this.showToast((r && r.error) || '提交失败，请稍后重试', 2.4);
        return;
      }
      RealnameDraft.applyServerStatus(r);
      // 仅持久化状态到 profile（不含明文）
      const profile = ProfileManager.get();
      if (profile) {
        profile.realnameStatus = { ...RealnameDraft.getStatus() };
        ProfileManager.save();
      }
      this._closeRealnameForm();
      this.showToast('实名信息已提交', 2);
    } catch (e) {
      this.showToast('提交失败：' + ((e && e.message) || '网络异常'), 2.4);
    } finally {
      this._realnameSubmitting = false;
    }
  }

  /** 从服务端刷新实名提交状态（只取状态字段，不含明文）；本地档有值则先展示 */
  async _refreshRealnameStatus(silent = false) {
    const profile = ProfileManager.get();
    if (profile && profile.realnameStatus && profile.realnameStatus.submitted) {
      RealnameDraft.applyServerStatus(profile.realnameStatus);
    }
    if (typeof globalThis === 'undefined' || !globalThis.TK_CLOUD_ENABLED) return RealnameDraft.getStatus();
    try {
      const CloudClient = (await import('../net/CloudClient.js')).default;
      const r = await CloudClient.callFunction('realname', { action: 'status' });
      if (r && r.ok !== false) {
        const next = RealnameDraft.applyServerStatus(r);
        if (profile) {
          profile.realnameStatus = { ...next };
          ProfileManager.save();
        }
        return next;
      }
    } catch (e) { /* 状态同步失败不阻断游戏 */ }
    return RealnameDraft.getStatus();
  }

  /** 设置窗口点击（同时接管公告/邮箱子窗口；打开期间屏蔽所有底层界面点击）
   * 布局与 RenderSystem._drawSettingsOverlay 通过 Game.SETTINGS_LAYOUT / MAIL_LAYOUT 同源
   */
  _handleSettingsTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;

    // --- 邮箱子窗口：翻页 / 领取附件 / 关闭 ---
    if (this._mailOpen) {
      this._handleMailTap(x, y);
      return;
    }

    // --- 公告子窗口：点关闭按钮或面板外任意处关闭（几何用 announcePanel 单一真相源） ---
    if (this._announceOpen) {
      const list = this._announcements || Game.ANNOUNCEMENTS;
      const p = Game.announcePanel(list, w, h);
      const cb = Game.announceCloseRect(list, w, h);
      const insidePanel = x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h;
      if (!insidePanel || (x >= cb.x && x <= cb.x + cb.w && y >= cb.y && y <= cb.y + cb.h)) {
        this._announceOpen = false;
        this.audioManager.playButtonClick();
      }
      return;
    }

    // --- 设置窗口 ---
    const p = Game.settingsPanel(w, h);
    const cb = Game.settingsCloseRect(w, h);

    // 关闭按钮
    if (x >= cb.x && x <= cb.x + cb.w && y >= cb.y && y <= cb.y + cb.h) {
      this._settingsOpen = false;
      this.audioManager.playButtonClick();
      return;
    }
    // 点击面板外 → 关闭
    if (x < p.x || x > p.x + p.w || y < p.y || y > p.y + p.h) {
      this._settingsOpen = false;
      return;
    }

    // 行按钮：0=音效 1=音乐 2=震动 3=公告|邮箱并排 4=实名认证 5=青少年模式
    for (let i = 0; i < 6; i++) {
      const r = Game.settingsRowRect(i, w, h);
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
        const profile = ProfileManager.get();
        if (!profile.settings) profile.settings = { sfx: true, bgm: true, haptic: true };
        if (i === 0) {
          const next = this.audioManager.setSfxEnabled(!this.audioManager.sfxEnabled);
          profile.settings.sfx = next;
          ProfileManager.save();
          this.showToast(next ? '🔔 音效已开启' : '🔕 音效已关闭', 1.2);
        } else if (i === 1) {
          const next = this.audioManager.setBgmEnabled(!this.audioManager.bgmEnabled);
          profile.settings.bgm = next;
          ProfileManager.save();
          this.showToast(next ? '🎵 背景音乐已开启' : '🚫 背景音乐已关闭', 1.2);
        } else if (i === 2) {
          this.audioManager.hapticEnabled = !this.audioManager.hapticEnabled;
          profile.settings.haptic = this.audioManager.hapticEnabled;
          ProfileManager.save();
          this.showToast(this.audioManager.hapticEnabled ? '📳 震动已开启' : '📴 震动已关闭', 1.2);
        } else if (i === 3) {
          // 左半 = 公告，右半 = 邮箱（命中矩形与绘制共用 settingsSplitRowRect）
          const left = Game.settingsSplitRowRect('left', w, h);
          this.audioManager.playButtonClick();
          if (x <= left.x + left.w) {
            this._announceOpen = true;
          } else {
            this._mailOpen = true;
            this._mailScroll = 0;
          }
        } else if (i === 4) {
          // 实名认证：打开表单子窗口（明文只走内存草稿 + 云函数，不落本地）
          this.audioManager.playButtonClick();
          this._settingsOpen = false;
          RealnameDraft.clear();
          this._realnameOpen = true;
          this._refreshRealnameStatus();
        } else if (i === 5) {
          this.audioManager.playButtonClick();
          const on = ComplianceSystem.toggleMinorMode();
          this.showToast(on ? '青少年模式已开启（30分钟/日，限定时段）' : '青少年模式已关闭', 2.2);
        }
        return;
      }
    }
  }

  /**
   * 邮箱子窗口点击：一键领取 / 单封领取 / 标记已读 / 关闭
   * 几何全部来自 Layout.js 的 MAIL_UI（与 RenderSystem 绘制同源）
   */
  _handleMailTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    const p = Game.mailPanel(w, h);
    const cb = Game.mailCloseRect(w, h);
    const hit = (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const profile = ProfileManager.get();
    const mails = MailSystem.getMails(profile);
    const scrollY = this._mailScroll || 0;

    // 关闭按钮 / 面板外 → 关闭
    if (hit(cb) || x < p.x || x > p.x + p.w || y < p.y || y > p.y + p.h) {
      this._mailOpen = false;
      this.audioManager.playButtonClick();
      return;
    }

    // 一键领取（所有未领取附件）
    if (hit(Game.mailClaimAllRect(w, h))) {
      const res = MailSystem.claimAll(profile);
      if (res.ok) {
        this.showToast(`📬 已领取 ${res.count} 封 ${MailSystem.rewardText(res.rewards)}`, 2.4);
        this.audioManager.playButtonClick();
      } else {
        this.showToast('暂无可领取的附件', 1.5);
      }
      return;
    }

    // 删除已读：仅删已读且无待领附件，避免误删奖励
    if (hit(Game.mailDeleteReadRect(w, h))) {
      const res = MailSystem.deleteRead(profile);
      if (res.ok) {
        const left = MailSystem.getMails(profile);
        this._mailScroll = Math.min(Game.mailMaxScroll(left.length, w, h), this._mailScroll || 0);
        this.showToast(res.kept > 0
          ? `✕ 已删除 ${res.count} 封已读（保留 ${res.kept} 封未领附件）`
          : `✕ 已删除 ${res.count} 封已读`, 2.4);
        this.audioManager.playButtonClick();
      } else {
        this.showToast('暂无可删除的已读邮件', 1.5);
      }
      return;
    }

    // 邮件卡片：连续滚动后按实际行位置命中，领取按钮优先，其余区域标记已读
    const clip = mailClipLayout(w, h);
    if (x < clip.x || x > clip.x + clip.w || y < clip.y || y > clip.y + clip.h) return;
    for (let i = 0; i < mails.length; i++) {
      const mail = mails[i];
      const row = Game.mailRowRect(i, scrollY, w, h);
      if (row.y + row.h < clip.y || row.y > clip.y + clip.h) continue;
      if (hit(row)) {
        if (hit(Game.mailClaimRect(i, scrollY, w, h)) && !mail.claimed) {
          const res = MailSystem.claimMail(mail.id, profile);
          if (res.ok) {
            const text = MailSystem.rewardText(res.rewards);
            this.showToast(`📬 领取成功 ${text}`, 2.2);
            this.audioManager.playButtonClick();
          } else {
            this.showToast('该邮件附件已领取', 1.5);
          }
          return;
        }
        // 点击卡片其余区域 → 标记已读（不关闭窗口，便于继续查看）
        if (!mail.read) {
          MailSystem.markRead(mail.id, profile);
          this.audioManager.playButtonClick();
        }
        return;
      }
    }
  }

  /**
   * 游戏中点击
   */
  handlePlayingClick(screenX, screenY) {
    // 对战结束后 → 结算界面。
    // 2026-11 交互改造：只能通过「返回大厅」按钮关闭，点击屏幕空白一律吞掉，
    // 避免看完奖励/战绩时误触退出。按钮几何与 RenderSystem.drawGameOver 共用
    // RenderSystem.gameOverLayout(w, h)（P36 铁律，禁止两边各自硬编码）。
    // （仍放在最前：结算界面不应响应右上角暂停/设置按钮，避免失败后误触暂停）
    if (this.gameStatus !== 'playing') {
      const L = RenderSystem.gameOverLayout(this.screenWidth, this.screenHeight);
      const hit = (r) => screenX >= r.x && screenX <= r.x + r.w &&
        screenY >= r.y && screenY <= r.y + r.h;

      // 战绩分享按钮（仅胜利时显示；失败不显示炫耀入口）
      if (this.gameStatus === 'won' && hit(L.share)) {
        this.audioManager.playButtonClick();
        const enemy = this.players.find(p => p.id !== this.localPlayerId);
        const result = ShareSystem.shareAndReward({ scene: 'victory', enemyName: enemy ? enemy.name : '' });
        this.showToast(result.message, 2.5);
        return;
      }

      // 「返回大厅」主按钮：关闭结算界面的唯一画布入口
      if (hit(L.back)) {
        this.audioManager.playButtonClick();
        this.screenState = 'lobby';
        // 同步重置战斗状态：gameStatus 若残留 won/lost，装饰层会按「结算态」继续把
        // ui/result_* 九宫格与 defeat_* 特效叠到大厅中央，形成半透明虚影（实拍确认）。
        // initBattle 每局也会置 playing，此处补齐保证离开结算后状态立刻归位。
        this.gameStatus = 'playing';
        return;
      }

      // 其余空白区域（含右上角、中部、遮罩）：一律不响应
      return;
    }

    // 战斗界面无设置按钮（2026-11-20 用户要求移除）；设置入口仅保留在大厅右上角。
    // 本区域点击直接落到地图翻译逻辑，不再吞掉。

    // 屏幕坐标 → 世界坐标 → 六边形坐标
    const world = this.inputSystem.screenToWorld(screenX, screenY);
    const hexCoord = pixelToHex(world.x, world.y, this.map.size);
    const tile = this.map.getTile(hexCoord.q, hexCoord.r);

    if (!tile) return;

    // 真人局：翻格收口到命令队列（发帧 + 下一 tick drain 统一执行）

    const player = this.players.find(p => p.id === this.localPlayerId);
    this._executeFlip(tile, player);
  }

  /**
   * 执行翻格（直接执行与命令 apply 共用的统一入口）
   * @param {HexTile} tile
   * @param {Player} player
   * @returns {boolean} 是否成功开始翻转
   */
  _executeFlip(tile, player) {
    const success = BuildSystem.tryFlipTile(tile, player, this.map);
    if (!success) {
      // 归零初始金币后，开局首个可翻格需 5~20 金而玩家没钱，tryFlipTile 静默 return false，
      // 表现为「点击无反应」（新手引导 step3 尤其明显）。这里只对「合法可翻但钱不够」给反馈：
      // 障碍格/已翻格/非相邻格属无效点击，不提示，避免误报刷屏。仅本地玩家提示。
      if (player && player.id === this.localPlayerId &&
          tile && !tile.isObstacle && !tile.isFlipped && !(tile.isFlipping > 0) &&
          tile.isAdjacentTo(this.map, player.id)) {
        let cost = getFlipCost(tile.presetBuilding);
        if (player._metaFlipCostReduction) {
          cost = Math.max(1, Math.round(cost * (1 - player._metaFlipCostReduction)));
        }
        if (player.gold < cost) {
          const tProf = ProfileManager.get();
          const inTutorial = tProf && tProf.tutorialStep === 3;
          this.showToast(
            inTutorial
              ? `金币不足：需 ${Math.ceil(cost - player.gold)} 金，大本营正在产出…`
              : `金币不足，翻转需要 ${cost} 金`,
            1.6
          );
        }
      }
      return false;
    }

    this.flippingTiles.push(tile);
    this.audioManager.playFlip();

    // 仅本地玩家翻格触发这些副作用（震动/任务/新手引导）
    if (player.id === this.localPlayerId) {
      this.audioManager.vibrateLight();
      QuestSystem.trackEvent('tiles_flipped');
      QuestSystem.trackEvent('buildings_built');
      // 新手引导第4步：翻格成功 → 引导完成 + 奖励
      const tProf = ProfileManager.get();
      if (tProf && tProf.tutorialStep === 3) {
        tProf.tutorialStep = 4;
        ProfileManager.save();
        tProf.addCurrency('gold', 100);
        ProfileManager.save();
        this.showToast('新手引导完成！金币+100', 2.5);
        this.audioManager.playVictory();
      }
    }
    return true;
  }

  /**
   * 应用一条翻格命令（命令队列 drain 时逐条调用）
   * @param {{type:string, playerId:number, seq:number, payload:{q:number,r:number}}} cmd
   */
  handleLobbyClick(screenX, screenY) {
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 新手引导（Phase 6 重做）：分步教学——step0 大厅高亮「⚔ 布阵」→ 进布阵界面；
    // step2 大厅高亮「⚔ 开战」→ 开战。step1/3 分别在布阵界面与战斗内处理。
    // tutorialStep：0-3 进行中，4+ 完成，-1 老玩家（跳过）
    const profile = ProfileManager.get();
    const tStep = profile ? (profile.tutorialStep || 0) : 4;
    if (profile && tStep >= 0 && tStep < 4) {
      if (tStep === 0) {
        // 第1步：点击「⚔ 布阵」（底部导航 index 2）
        const nav = Game.LOBBY_LAYOUT.nav;
        const navY = Game.lobbyNavY(h);
        const btnX = Game.lobbyNavX(2, w);
        const navItemW = Game.lobbyNavItemW(w);
        if (screenX >= btnX && screenX <= btnX + navItemW && screenY >= navY && screenY <= navY + nav.h) {
          this.audioManager.playButtonClick();
          profile.tutorialStep = 1;
          ProfileManager.save();
          this.metaScrollY = 0;
          this.screenState = 'deploy_select';
        } else {
          this.showToast('请点击高亮的「⚔ 布阵」按钮', 1.2);
        }
        return;
      }
      if (tStep === 2) {
        // 第3步：点击「⚔ 开战」
        const bl = Game.LOBBY_LAYOUT.battle;
        const blY = Game.lobbyBattleY(h);
        const blW = Game.battleBtnW(w);
        if (screenX >= (w - blW) / 2 && screenX <= (w + blW) / 2 &&
            screenY >= blY && screenY <= blY + bl.h) {
          this.audioManager.playButtonClick();
          profile.tutorialStep = 3;
          ProfileManager.save();
          this.initBattle();
        } else {
          this.showToast('请点击高亮的「⚔ 开战」按钮', 1.2);
        }
        return;
      }
      // tStep 为 1/3 但不在对应界面 → 防御性放行（不屏蔽，避免卡死）
    }

    // 设置按钮（右上角小图标）→ 打开设置窗口
    if (screenX >= w - 45 && screenX <= w - 10 &&
        screenY >= 10 && screenY <= 40) {
      this.audioManager.playButtonClick();
      this._settingsOpen = true;
      return;
    }

    // 左上玩家信息卡（账号 + 战力合并框）→ 打开微信账号面板
    const card = Game.lobbyPlayerCardRect(w);
    if (screenX >= card.x && screenX <= card.x + card.w &&
        screenY >= card.y && screenY <= card.y + card.h) {
      this.audioManager.playButtonClick();
      this._accountOpen = true;
      return;
    }

    // === 功能按钮纵列（右上角）：分享 / 任务 / 成就 [+通行证] ===
    // P25 features 开关：battlePass=false 时该入口完全折叠（count 4→3，i 最大 2）
    const _battlePassEnabled2 = ConfigLoader.getSafe('game')?.features?.battlePass !== false;
    const _rowCount = _battlePassEnabled2 ? 4 : 3;
    for (let i = 0; i < _rowCount; i++) {
      const btn = Game.lobbyFuncBtnRect(i, w);
      if (screenX >= btn.x && screenX <= btn.x + btn.w &&
          screenY >= btn.y && screenY <= btn.y + btn.h) {
        this.audioManager.playButtonClick();
        if (i === 0) {
          // 分享 + 每日奖励
          const result = ShareSystem.shareAndReward({ scene: 'lobby' });
          this.showToast(result.message, 2.5);
        } else if (i === 1) {
          // 任务
          this.metaScrollY = 0;
          QuestSystem.checkDailyRefresh();
          QuestSystem.checkWeeklyRefresh();
          QuestSystem.checkSeasonRefresh();
          this.screenState = 'quest';
        } else if (i === 2) {
          // 成就
          this.metaScrollY = 0;
          this.screenState = 'achievement';
        } else if (i === 3 && _battlePassEnabled2) {
          // 通行证（仅 battlePass=true 时才会进入此分支）
          this.metaScrollY = 0;
          this.screenState = 'battle_pass';
        }
        return;
      }
    }

    // === 大段位徽章（功能行与进度条之间）：点击打开排行榜天梯榜 ===
    // 命中半径放大到 badgeR*1.1：段位城堡图片边长=2R（≈屏宽一半），badgeR 已是视觉半径，
    // 略放大覆盖城堡边角，避免点击边缘无响应（不过度放大以免误触相邻区域）
    const badgeY = Game.lobbyBadgeY(h);
    const badgeR = Game.lobbyBadgeRadius(h) * 1.1;
    const bdx = screenX - w / 2;
    const bdy = screenY - badgeY;
    if (bdx * bdx + bdy * bdy <= badgeR * badgeR) {
      this.audioManager.playButtonClick();
      this.leaderboardTab = 0; // 天梯榜
      this.screenState = 'leaderboard';
      return;
    }

    // === 开战按钮（导航栏上方，居中唯一一级入口）：
    //   异步 PvP 匹配（2~4s 检索 → 快照对手）；10s 超时降级本地 AI 对局 ===
    const bl = Game.LOBBY_LAYOUT.battle;
    const blY = Game.lobbyBattleY(h);
    const blW = Game.battleBtnW(w);
    if (screenX >= (w - blW) / 2 && screenX <= (w + blW) / 2 &&
        screenY >= blY && screenY <= blY + bl.h) {
      this.audioManager.playButtonClick();
      this._startAsyncMatch();
      return;
    }

    // === 底部导航：商店 / 招募 / 布阵 / 科技 / 排行榜 ===
    // P25 features 开关：shop=false 时完全隐藏入口（功能行 4 项）；shopDiamondTab/battlePass 在各自页面内部控制分页可见性
    const _features = ConfigLoader.getSafe('game')?.features || {};
    const _shopEnabled = _features.shop !== false;
    const nav = Game.LOBBY_LAYOUT.nav;
    const navY = Game.lobbyNavY(h);
    const navItems = [];
    if (_shopEnabled) {
      navItems.push({ label: '🏪 商店', action: () => { this.metaScrollY = 0; this.shopTab = 0; this.screenState = 'shop'; } });
    }
    navItems.push({ label: '🎲 招募', action: () => { this.metaScrollY = 0; this._gachaResults = null; this._gachaRevealIdx = 0; this.screenState = 'gacha'; } });
    navItems.push({ label: '⚔ 布阵', action: () => { this.metaScrollY = 0; this.screenState = 'deploy_select'; } });
    navItems.push({ label: '🔬 科技', action: () => { this.metaScrollY = 0; this.screenState = 'tech_panel'; } });
    navItems.push({ label: '🏅 排行榜', action: () => { this.leaderboardTab = 0; this.screenState = 'leaderboard'; } });

    for (let i = 0; i < navItems.length; i++) {
      const x = Game.lobbyNavX(i, w);
      const navItemW = Game.lobbyNavItemW(w);
      if (screenX >= x && screenX <= x + navItemW &&
          screenY >= navY && screenY <= navY + nav.h) {
        this.audioManager.playButtonClick();
        navItems[i].action();
        return;
      }
    }
  }

  /**
   * 微信账号面板点击：仅关闭 / 提示；身份由微信登录决定，不存在本地登录、切换与注销。
   */
  _handleAccountTap(x, y) {
    const w = this.screenWidth;
    const h = this.screenHeight;
    const p = Game.accountPanel(w, h);

    // 关闭按钮
    const cb = Game.accountCloseRect(w, h);
    if (x >= cb.x && x <= cb.x + cb.w && y >= cb.y && y <= cb.y + cb.h) {
      this._accountOpen = false;
      this._destroyWxProfileButton();
      this.audioManager.playButtonClick();
      return;
    }
    // 点击面板外 → 关闭
    if (x < p.x || x > p.x + p.w || y < p.y || y > p.y + p.h) {
      this._accountOpen = false;
      this._destroyWxProfileButton();
      return;
    }

    // 微信真机上该区域被原生 UserInfoButton 覆盖；浏览器预览点这里只给提示。
    const pr = Game.accountWxProfileRect(w, h);
    if (x >= pr.x && x <= pr.x + pr.w && y >= pr.y && y <= pr.y + pr.h) {
      this.showToast(WxUserProfile.isSupported() ? '请在微信授权弹窗中确认' : '请在微信客户端打开以授权资料', 1.6);
      return;
    }
    this.showToast('当前身份由微信账号登录，进度自动云端保存', 1.4);
  }

  /**
   * 同步微信原生用户资料按钮。
   * UserInfoButton 没有 update()，位置/面板状态一变就销毁重建；非微信环境完全无操作。
   * 安全区方案 B：布局 rect 是内容区坐标，原生层需补 safeAreaTop。
   */
  _syncWxProfileButton() {
    if (!WxUserProfile.isSupported()) return;
    const rect = Game.accountWxProfileRect(this.screenWidth, this.screenHeight);
    const top = this.safeAreaTop || 0;
    const key = this._accountOpen
      ? `on|${Math.round(rect.x)}|${Math.round(rect.y + top)}|${Math.round(rect.w)}|${Math.round(rect.h)}`
      : 'off';
    if (key === this._wxProfileButtonKey) return;
    this._destroyWxProfileButton();
    this._wxProfileButtonKey = key;
    if (!this._accountOpen) return;

    // 主动拉起隐私同意（平台弹窗组件/自定义弹窗均可）；拒绝时按钮 tap 会返回失败并提示。
    WxUserProfile.ensurePrivacyAuthorized();
    this._wxProfileButton = WxUserProfile.createAuthorizeButton({
      rect,
      safeAreaTop: top,
      onSuccess: (info) => this._onWxUserProfileAuthorized(info),
      onFail: (err) => {
        const msg = err && err.code === 'cancelled' ? '已取消微信资料授权' : '微信资料授权未完成，请检查隐私授权';
        this.showToast(msg, 1.8);
      },
    });
  }

  /** 销毁原生按钮；切号/关面板/切后台都要调用，避免原生层悬空在 Canvas 上 */
  _destroyWxProfileButton() {
    if (this._wxProfileButton) {
      try { this._wxProfileButton.destroy(); } catch (e) { /* ignore */ }
      this._wxProfileButton = null;
    }
    this._wxProfileButtonKey = '';
  }

  /**
   * v3.10.8：把玩家资源与局外进度作为自定义玩家档案字段上报。
   * fieldKey 需与平台 /api/user-fields/open fields:sync 配置一致；值走 events_raw.extra，
   * 派生玩家「建档」后写入 app_users.extra，运营可在档案维护里查看/编辑。
   * 平台档案维护手工编辑 / GM 指令已通过 syncPlatformProfile 下发到微信云 profiles，
   * 这里只负责把真实值继续上报平台，形成闭环。
   */
  _syncPlatformProfileFields(immediate = true) {
    if (typeof tracker.reportProfileDebounced !== 'function') return;
    const p = ProfileManager.get();
    if (!p) return;
    tracker.reportProfileDebounced({
      gold: Number(p.gold) || 0,
      diamond: Number(p.diamond) || 0,
      stardust: Number(p.stardust) || 0,
      trophies: Number(p.trophies) || 0,
      total_games: Number(p.totalGames) || 0,
    }, immediate);
  }

  /**
   * 局内资源/进度变化后自动同步平台档案字段。
   * 只在身份绑定后订阅，避免临时游客身份污染档案 player_id。
   */
  _bindPlatformProfileAutoSync() {
    if (this._platformProfileUnsubscribe) return;
    if (typeof ProfileManager.addChangeListener !== 'function') return;
    this._platformProfileUnsubscribe = ProfileManager.addChangeListener((snapshot) => {
      if (typeof tracker.reportProfileDebounced !== 'function') return;
      tracker.reportProfileDebounced(snapshot, false);
    });
  }

  /**
   * 在线拉取平台档案变更（运营手工编辑 / GM 指令）并刷新界面。
   * 云函数侧已把变更权威写回微信云 profiles 并消费指令；这里只同步内存与本地档。
   * 战斗中跳过本轮，避免结算途中资源被外部改写；战斗结束后下一轮立即补拉。
   */
  async _pullPlatformProfileChanges() {
    if (typeof ProfileManager.syncPlatformProfile !== 'function') return { applied: {} };
    const r = await ProfileManager.syncPlatformProfile();
    const keys = Object.keys((r && r.applied) || {});
    if (keys.length === 0) return r;
    this.syncProfile();
    this._syncPlatformProfileFields();
    this.showToast('运营已更新您的资源', 2);
    return r;
  }

  /**
   * 平台下发的唯一入口（启动 + 轮询共用）。
   * 云函数冷启动叠加跨环境 PG 查询可能耗时数秒：单飞门禁避免上一轮未结束时重复调用，
   * 启动处也不再 await——慢调用不会把首屏卡住，结果回来后再刷新 HUD/topbar。
   */
  _requestPlatformProfileSync() {
    if (this._platformProfilePulling) return Promise.resolve({ applied: {} });
    this._platformProfilePulling = true;
    return this._pullPlatformProfileChanges().then(
      (r) => { this._platformProfilePulling = false; return r; },
      (e) => { this._platformProfilePulling = false; throw e; },
    );
  }

  /** 启动在线轮询：每 10 秒检查一次平台下发的资源变更 */
  _startPlatformProfilePolling() {
    // 仅真微信云环境启用：非云环境（浏览器预览 / Node 测试）不起定时器，
    // 否则持久 setInterval 会让测试进程无法退出。
    if (!globalThis.TK_CLOUD_ENABLED) return;
    if (this._platformProfileTimer) return;
    this._platformProfileTimer = setInterval(() => {
      if (!globalThis.TK_CLOUD_ENABLED) return;
      if (this.screenState === 'battle' || this._asyncState === 'searching') return;
      this._requestPlatformProfileSync().catch((e) => {
        console.warn('[Platform] poll profile changes failed:', e && e.message || e);
      });
    }, 10000);
  }

  /** 玩家点击原生授权按钮成功：写入档案 + 账号元数据 + 云存档 + 埋点档案 */
  _onWxUserProfileAuthorized(info) {
    ProfileManager.setWxUserInfo(info);
    // 方案 A：昵称随埋点上报，平台 upsert app_users 档案
    tracker.setPlayerNickname(info && info.nickName, info && info.avatarUrl);
    this._syncPlatformProfileFields();
    this.syncProfile();
    this.audioManager.playButtonClick();
    const name = info && info.nickName ? info.nickName : '微信用户';
    this.showToast(`微信资料已授权：${name}`, 1.8);
    // 允许再次点击「更新微信资料」：下一帧按新几何重建按钮
    this._destroyWxProfileButton();
  }

  /**
   * 登录后自动申请微信资料授权。
   * 走微信隐私合规弹窗（wx.requirePrivacyAuthorize）：MP 后台把「昵称、头像」
   * 列为必要隐私项并开启隐私授权弹窗后，微信会在启动时自动弹系统框，
   * 玩家同意后 wx.getUserInfo 可直接取到资料，无需玩家点游戏内按钮。
   * 若未拿到（后台未配置 / 玩家拒绝），静默降级，账号面板仍保留原生按钮兜底。
   */
  async _maybeAutoRequestWxProfile() {
    if (this._wxAutoAuthChecked) return;
    if (!WxUserProfile.isSupported()) return;
    const cs = ComplianceSystem.getStatus();
    if (cs.needsNotice || cs.blocked) return; // 等适龄提示确认后再试
    const prof = ProfileManager.get();
    if (prof && prof.userInfo && prof.userInfo.nickName) return; // 已授权过

    this._wxAutoAuthChecked = true;
    let info = null;
    // 已授权 scope.userInfo → 直接静默取
    try {
      const auth = await WxUserProfile.getAuthorizationState();
      if (auth.authorized) info = await WxUserProfile.fetchAuthorizedUserProfile();
    } catch (e) { /* 静默降级 */ }
    if (info && info.nickName !== '微信用户') {
      this._applyAutoWxProfile(info);
      return;
    }
    // 未授权 → 主动拉起隐私/资料授权弹窗（系统级，无需玩家点游戏内按钮）
    try {
      const ok = await WxUserProfile.ensurePrivacyAuthorized();
      if (!ok) return; // 玩家拒绝或环境不支持，静默降级
      info = await WxUserProfile.fetchAuthorizedUserProfile();
    } catch (e) { return; }
    if (info && info.nickName !== '微信用户') this._applyAutoWxProfile(info);
  }

  /** 自动授权成功：写入档案并同步云存档 + 埋点档案 */
  _applyAutoWxProfile(info) {
    ProfileManager.setWxUserInfo(info);
    tracker.setPlayerNickname(info && info.nickName, info && info.avatarUrl);
    this._syncPlatformProfileFields();
    this.syncProfile();
    this.showToast(`微信资料已授权：${(info && info.nickName) || '微信用户'}`, 1.8);
  }

  /**
   * 商店面板点击
   */
  handleShopClick(screenX, screenY) {
    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    // 分类标签（与 drawShop 共用 shopLayout，5 个分页窄屏也不溢出；页签已下移到底部）
    const cats = ShopSystem.getCategoryNames();
    const L = RenderSystem.shopLayout(this.screenWidth, cats.length, this.screenHeight);
    for (let i = 0; i < cats.length; i++) {
      const tx = L.tabStartX + i * (L.tabW + L.tabGap);
      if (screenX >= tx && screenX <= tx + L.tabW && screenY >= L.tabY && screenY <= L.tabY + L.tabH) {
        this.audioManager.playButtonClick();
        this.shopTab = i;
        this.metaScrollY = 0;
        return;
      }
    }

    // 商品列表点击（先裁底部：点击底部分页按钮/返回按钮区不误命中被裁剪的列表项）
    if (screenY > Game.subpageViewportBottom(this.screenHeight)) return;
    const items = ShopSystem.getShopItems();
    const cat = items[this.shopTab];
    if (!cat) return;
    const startY = RenderSystem.shopItemTop(0, this.metaScrollY, L);
    for (let i = 0; i < cat.items.length; i++) {
      const iy = startY + i * (L.itemH + L.gap);
      if (screenX >= L.cardX && screenX <= L.cardX + L.itemW && screenY >= iy && screenY <= iy + L.itemH) {
        const item = cat.items[i];
        // P37 免费栏位：首次直领，之后需看广告（异步流程）
        if (item.isFree) {
          this._handleShopFreeClaim(item);
          return;
        }
        if (item.canAfford && item.remaining !== 0) {
          const result = ShopSystem.purchase(item.id);
          if (result.success) {
            this.audioManager.playSynergy();
            this.animManager.flashScreen('#ffd700', 0.2);
          } else {
            this.audioManager.playButtonClick();
          }
        }
        return;
      }
    }
  }

  /**
   * P37 商店「免费」栏位领取
   *
   * 规则：
   *   - 每日首次点击 → 直接发放，不弹广告
   *   - 之后每次点击 → 必须看完激励视频（AdManager.showRewarded，isEnded=true）才发放
   *   - 每日次数用完 → 提示明日再来
   * 非真机环境（浏览器预览）无广告 API，降级为直接发放，保证可预览可自测。
   */
  async _handleShopFreeClaim(item) {
    if (!item || item.exhausted) {
      this.showToast('今日免费次数已用完，明天再来', 1.5);
      this.audioManager.playButtonClick();
      return;
    }

    if (item.needAd) {
      if (AdManager.isAvailable()) {
        if (!AdManager.canShowRewarded(item.adKey)) {
          this.showToast('广告暂不可用，请稍后再试', 1.5);
          this.audioManager.playButtonClick();
          return;
        }
        this.audioManager.playButtonClick();
        this.showToast('正在加载广告...', 1.0);
        const res = await AdManager.showRewarded(item.adKey);
        if (!res || !res.isEnded) {
          this.showToast(res && res.reason === 'closed' ? '需看完视频才能领取奖励' : '广告播放失败', 1.5);
          return;
        }
        // 看完了 → 记广告配额（在 purchase 落盘前修改，序列化会带新配额一起保存）
        const p = ProfileManager.get();
        if (p) {
          p.consumeAdQuota(item.adKey);
          ProfileManager.save();
        }
      }
      // 非真机（浏览器预览）：无广告 API，直接发放
    }

    // 广告门槛已在上面过完，adVerified=true 放行发放
    const result = ShopSystem.purchase(item.id, { adVerified: true });
    if (result.success) {
      this.audioManager.playSynergy();
      this.animManager.flashScreen('#ffd700', 0.2);
      const icons = { gold: '◆', diamond: '✧', stardust: '✦', heroTickets: '券' };
      // 2026-11-26 M0-3：英雄券为预留死货币，领取提示中隐藏，避免玩家看到不可用的奖励
      const rw = Object.entries((result.reward && result.reward.currencies) || {})
        .filter(([k]) => k !== 'heroTickets')
        .map(([k, v]) => `${icons[k] || k}+${v}`).join(' ');
      this.showToast(`领取成功 ${rw}（今日 ${result.dailyClaimed}/${item.dailyLimit}）`, 1.5);
    } else {
      this.showToast(result.reason || '领取失败', 1.5);
      this.audioManager.playButtonClick();
    }
  }

  /**
   * 任务面板点击
   */
  handleQuestClick(screenX, screenY) {
    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    const dailyQuests = QuestSystem.getDailyQuests();
    const weeklyQuests = QuestSystem.getWeeklyQuests();
    const seasonQuests = QuestSystem.getSeasonQuests();
    // 与 drawQuest 共享同一布局计算，保证命中区与绘制完全一致
    const layout = RenderSystem.questLayout(dailyQuests, weeklyQuests, seasonQuests, this.metaScrollY || 0, this.screenWidth, this.screenHeight);

    // 一键领取（每日+每周+赛季）：与绘制同源，无可领取项时按钮隐藏且不响应点击
    const claimable = RenderSystem.hasClaimable(dailyQuests) ||
      RenderSystem.hasClaimable(weeklyQuests) ||
      RenderSystem.hasClaimable(seasonQuests);
    const ca = layout.claimAllRect;
    if (claimable && screenX >= ca.x && screenX <= ca.x + ca.w && screenY >= ca.y && screenY <= ca.y + ca.h) {
      const result = QuestSystem.claimAllQuests();
      if (result.count > 0) {
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.2);
        this.showToast(`已领取 ${result.count} 项任务奖励`, 2);
      }
      return;
    }

    // 底部裁剪：点击返回按钮下方空白区不误命中被裁剪的列表项
    if (screenY > Game.scrollViewportBottom(this.screenHeight)) return;

    // 每日任务领取按钮
    dailyQuests.forEach((q, i) => {
      if (!(q.complete && !q.claimed)) return;
      const r = layout.dailyRects[i];
      const btnX = r.x + r.w - 70, btnY = r.y + 10;
      if (screenX >= btnX && screenX <= btnX + 60 && screenY >= btnY && screenY <= btnY + 30) {
        if (QuestSystem.claimDailyReward(q.id)) {
          this.audioManager.playSynergy();
          BattlePassSystem.trackEvent('dailyQuestComplete');
        }
      }
    });

    // 每周任务领取按钮
    weeklyQuests.forEach((q, i) => {
      if (!(q.complete && !q.claimed)) return;
      const r = layout.weeklyRects[i];
      const btnX = r.x + r.w - 70, btnY = r.y + 10;
      if (screenX >= btnX && screenX <= btnX + 60 && screenY >= btnY && screenY <= btnY + 30) {
        if (QuestSystem.claimWeeklyReward(q.id)) {
          this.audioManager.playSynergy();
        }
      }
    });

    // 赛季任务领取按钮
    seasonQuests.forEach((q, i) => {
      if (!(q.complete && !q.claimed)) return;
      const r = layout.seasonRects[i];
      const btnX = r.x + r.w - 70, btnY = r.y + 10;
      if (screenX >= btnX && screenX <= btnX + 60 && screenY >= btnY && screenY <= btnY + 30) {
        if (QuestSystem.claimSeasonReward(q.id)) {
          this.audioManager.playSynergy();
        }
      }
    });
  }

  /**
   * 成就界面点击
   */
  handleAchievementClick(screenX, screenY) {
    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    const achievements = QuestSystem.getAchievements();
    // 与 drawAchievement 共享同一布局计算
    const layout = RenderSystem.achievementLayout(achievements, this.metaScrollY || 0, this.screenWidth, this.screenHeight);

    // 一键领取：与绘制同源，无可领取成就时按钮隐藏且不响应点击
    const claimable = RenderSystem.hasClaimable(achievements);
    const ca = layout.claimAllRect;
    if (claimable && screenX >= ca.x && screenX <= ca.x + ca.w && screenY >= ca.y && screenY <= ca.y + ca.h) {
      const result = QuestSystem.claimAllAchievements();
      if (result.count > 0) {
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.2);
        this.showToast(`已领取 ${result.count} 项成就奖励`, 2);
      }
      return;
    }

    // 底部裁剪：点击返回按钮下方空白区不误命中被裁剪的列表项
    if (screenY > Game.scrollViewportBottom(this.screenHeight)) return;

    // 成就领取按钮
    achievements.forEach((a, i) => {
      if (!(a.complete && !a.claimed)) return;
      const r = layout.rects[i];
      const btnX = r.x + r.w - 70, btnY = r.y + 10;
      if (screenX >= btnX && screenX <= btnX + 60 && screenY >= btnY && screenY <= btnY + 30) {
        if (QuestSystem.claimAchievementReward(a.id)) {
          this.audioManager.playSynergy();
        }
      }
    });
  }

  /**
   * 通行证面板点击
   */
  handleBattlePassClick(screenX, screenY) {
    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    const rewards = BattlePassSystem.getAllRewards();

    // 一键领取：与任务/成就共用右下角布局；保持原有「始终响应点击」行为
    const ca = RenderSystem.claimAllButtonLayout(this.screenWidth, this.screenHeight);
    if (screenX >= ca.x && screenX <= ca.x + ca.w && screenY >= ca.y && screenY <= ca.y + ca.h) {
      const result = BattlePassSystem.claimAll();
      if (result.free > 0 || result.premium > 0) {
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.2);
      } else {
        this.audioManager.playButtonClick();
      }
      return;
    }

    // 单个等级奖励领取（行起点 115 与 drawBattlePass 一致；先裁底部避免误命中被裁剪行）
    if (screenY > Game.scrollViewportBottom(this.screenHeight)) return;
    const rowH = 50, rowGap = 4;
    const startY = 115 - this.metaScrollY;
    for (let i = 0; i < rewards.length; i++) {
      const r = rewards[i];
      const ry = startY + i * (rowH + rowGap);
      // 免费轨道
      if (r.free && r.free.claimable) {
        const fx = 40;
        if (screenX >= fx && screenX <= fx + 120 && screenY >= ry && screenY <= ry + rowH) {
          if (BattlePassSystem.claimReward(r.level, 'free')) {
            this.audioManager.playSynergy();
          }
          return;
        }
      }
      // 高级轨道
      if (r.premium && r.premium.claimable) {
        const px = 180;
        if (screenX >= px && screenX <= px + 120 && screenY >= ry && screenY <= ry + rowH) {
          if (BattlePassSystem.claimReward(r.level, 'premium')) {
            this.audioManager.playSynergy();
          }
          return;
        }
      }
    }
  }

  /**
   * 排行榜面板点击处理（Phase 5）
   */
  handleLeaderboardClick(screenX, screenY) {
    const w = this.screenWidth;

    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    // 榜单标签切换（与 drawLeaderboard 绘制坐标一致；tab数随榜单定义，最多4，已下移到底部）
    const tabW = 80, tabH = SUBPAGE_TAB_H, tabGap = 8;
    const tabCount = Math.min(LeaderboardSystem.BOARDS.length, 4);
    const totalTabW = tabCount * tabW + (tabCount - 1) * tabGap;
    const tabStartX = (w - totalTabW) / 2;
    const tabY = subpageTabY(this.screenHeight);
    for (let i = 0; i < tabCount; i++) {
      const x = tabStartX + i * (tabW + tabGap);
      if (screenX >= x && screenX <= x + tabW &&
          screenY >= tabY && screenY <= tabY + tabH) {
        if (this.leaderboardTab !== i) {
          this.leaderboardTab = i;
          this.audioManager.playButtonClick();
        }
        return;
      }
    }
  }

  /**
   * 抽卡面板点击处理
   */
  handleGachaClick(screenX, screenY) {
    const w = this.screenWidth;
    const h = this.screenHeight;

    // 如果有抽卡结果正在展示，点击切换到下一张或关闭
    if (this._gachaResults && this._gachaResults.length > 0) {
      this._gachaRevealIdx++;
      if (this._gachaRevealIdx >= this._gachaResults.length) {
        // 全部展示完毕，清除结果
        this._gachaResults = null;
        this._gachaRevealIdx = 0;
      }
      this.audioManager.playButtonClick();
      return;
    }

    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    // 单抽按钮
    const info = DeploymentSystem.getGachaInfo();
    if (!info) return;

    // P34：与 RenderSystem.drawGacha 共用 gachaLayout，杜绝命中框与绘制漂移
    const L = RenderSystem.gachaLayout(w, h);
    const { btnW, btnH, singleX, multiX, btnY } = L;

    // 单抽
    if (screenX >= singleX && screenX <= singleX + btnW &&
        screenY >= btnY && screenY <= btnY + btnH) {
      if (info.gold < info.singleCost) {
        this.showToast(`金币不足，需要${info.singleCost}`, 1.5);
        this.audioManager.playButtonClick();
        return;
      }
      const result = DeploymentSystem.gachaDraw();
      this._invalidateDeploymentBundle(); // P35
      if (result.success) {
        this._gachaResults = result.results;
        this._gachaRevealIdx = 0;
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.3);
      } else {
        this.showToast(result.reason || '抽卡失败', 1.5);
      }
      return;
    }

    // 十连
    if (screenX >= multiX && screenX <= multiX + btnW &&
        screenY >= btnY && screenY <= btnY + btnH) {
      if (info.gold < info.multiCost) {
        this.showToast(`金币不足，需要${info.multiCost}`, 1.5);
        this.audioManager.playButtonClick();
        return;
      }
      const result = DeploymentSystem.gachaMultiDraw();
      this._invalidateDeploymentBundle(); // P35
      if (result.success) {
        this._gachaResults = result.results;
        this._gachaRevealIdx = 0;
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.3);
      } else {
        this.showToast(result.reason || '抽卡失败', 1.5);
      }
      return;
    }

    // === 激励视频：看广告免费抽 ===
    // 命中框与 RenderSystem.drawGacha 中广告按钮绘制完全同步（共享 gachaLayout）
    const { adBtnX, adBtnY, adBtnW, adBtnH } = L;
    if (screenX >= adBtnX && screenX <= adBtnX + adBtnW &&
        screenY >= adBtnY && screenY <= adBtnY + adBtnH) {
      this._handleGachaAdFreeDraw(info);
      return;
    }
  }

  /**
   * 抽卡界面：看广告免费抽
   * 流程：AdManager 检查可用性 → 展示激励视频 → onClose.isEnded=true 发奖励（免费单抽）
   */
  async _handleGachaAdFreeDraw(info) {
    if (!info || !info.adsFreeDrawAvailable) {
      this.showToast('今日免费次数已用完，明天再来', 1.5);
      this.audioManager.playButtonClick();
      return;
    }
    if (!AdManager.canShowRewarded('gachaFreeDraw')) {
      this.showToast('广告暂不可用', 1.5);
      this.audioManager.playButtonClick();
      return;
    }

    this.audioManager.playButtonClick();
    this.showToast('正在加载广告...', 1.0);

    const res = await AdManager.showRewarded('gachaFreeDraw');
    if (res && res.isEnded) {
      // 用户完整看完，发奖励：免费单抽（不走金币校验，激励视频专属入口）
      const result = DeploymentSystem.gachaFreeDraw();
      this._invalidateDeploymentBundle(); // P35
      if (result.success) {
        // 扣配额（在 gachaFreeDraw save 之前修改，序列化会带新配额落盘）
        const profile = ProfileManager.get();
        if (profile) {
          profile.consumeAdQuota('gachaFreeDraw');
          ProfileManager.save();
        }
        this._gachaResults = result.results;
        this._gachaRevealIdx = 0;
        this.audioManager.playSynergy();
        this.animManager.flashScreen('#ffd700', 0.3);
      } else {
        this.showToast(result.reason || '抽卡失败', 1.5);
      }
    } else if (res && res.reason === 'closed') {
      this.showToast('需看完视频才能领取奖励', 1.5);
    } else if (res && res.reason === 'unavailable') {
      this.showToast('广告暂不可用，请稍后再试', 1.5);
    } else {
      this.showToast('广告播放失败', 1.5);
    }
  }

  /**
   * 科技树面板点击
   */
  handleTechPanelClick(screenX, screenY) {
    // 返回按钮
    if (Game.isBackButtonHit(screenX, screenY, this.screenHeight)) {
      this.audioManager.playButtonClick();
      this.screenState = 'lobby';
      return;
    }

    // 分支切换标签（与 drawTechPanel 同源，已下移到底部）
    const branches = TechTreeSystem.getBranches();
    const tabW = techTabWidth(this.screenWidth), tabH = SUBPAGE_TAB_H, tabGap = 4;
    const tabStartX = rowStartX(Object.keys(branches).length, tabW, tabGap, this.screenWidth);
    const tabY = subpageTabY(this.screenHeight);
    const branchKeys = Object.keys(branches);

    for (let i = 0; i < branchKeys.length; i++) {
      const x = tabStartX + i * (tabW + tabGap);
      if (screenX >= x && screenX <= x + tabW &&
          screenY >= tabY && screenY <= tabY + tabH) {
        this.selectedTechBranch = branchKeys[i];
        this.metaScrollY = 0;
        this.audioManager.playButtonClick();
        return;
      }
    }

    // 科技节点点击（先裁底部：点击底部分页按钮/返回按钮区不误命中被裁剪节点）
    if (screenY > Game.subpageViewportBottom(this.screenHeight)) return;
    const nodes = TechTreeSystem.getBranchNodes(this.selectedTechBranch);
    const nodeW = techNodeWidth(this.screenWidth), nodeH = TECH_NODE_H, nodeGap = 10;
    const nodeStartX = rowStartX(2, nodeW, nodeGap, this.screenWidth);
    // 与 RenderSystem.drawTechPanel 同源（页签底 107 + 12 gutter）
    const nodesStartY = TECH_NODES_Y - this.metaScrollY;

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const col = Math.min(node.position.col, 1); // 防御：最多两列
      const x = nodeStartX + col * (nodeW + nodeGap);
      const y = nodesStartY + node.position.row * (nodeH + nodeGap);

      if (screenX >= x && screenX <= x + nodeW &&
          screenY >= y && screenY <= y + nodeH) {
        if (node.canUpgrade) {
          const result = TechTreeSystem.upgradeNode(node.id);
          if (result.success) {
            this.animManager.synergyActivation(
              x + nodeW / 2, y + nodeH / 2,
              branches[this.selectedTechBranch].color, 3
            );
            this.audioManager.playSynergy();
            QuestSystem.trackEvent('tech_upgraded');
          }
        } else {
          this.audioManager.playButtonClick();
        }
        return;
      }
    }
  }

  /**
   * 显示屏幕浮动提示
   */
  showToast(text, duration = 2.5) {
    this._toastText = text;
    this._toastTimer = duration;
  }

  /**
   * 从ProfileManager同步数据到Game实例
   */
  syncProfile() {
    const profile = ProfileManager.get();
    this.unlockedRaces = profile.unlockedRaces;
  }

  /**
   * 构建本局招募摘要（供战斗结算界面显示）
   * @returns {Array} [{ icon, name, count }]
   */
  _buildRecruitSummary() {
    const log = EconomySystem.getRecruitLog();
    const entries = Object.entries(log);
    if (entries.length === 0) return [];
    const collected = DeploymentSystem.getCollectedUnitList();
    return entries.map(([id, count]) => {
      const unit = collected.find(u => u.id === id);
      return {
        icon: unit ? unit.icon : '?',
        name: unit ? unit.name : id,
        count,
      };
    });
  }

  /**
   * 启动加载画面（配置加载期间显示，避免冷启动白屏）
   * 独立于 RenderSystem：不依赖任何已加载配置
   * @param {number} progress - 0~1
   */
  renderLoadingScreen(progress) {
    const { ctx } = this;
    const w = this.screenWidth;
    // 加载页是全屏独立绘制，不经过 renderScreen 的 safeArea 包裹（translate(0, top)）。
    // 方案 B 下 this.screenHeight 是「内容区高度」= 物理高 - top - bottom，若拿它当画布高，
    // 顶部 top + 底部 bottom 两段就画不到，露出兜底天蓝 —— 真机表现为底部一条纯色空缺。
    // 加载页背景本就该铺满整屏（刘海/home 区由系统与黑底处理），故用物理屏高。
    // 兼容：Node 测试的 fake 对象只给 screenHeight，回退即可。
    const h = this.physScreenHeight || this.screenHeight;
    const safeBottom = this.safeAreaBottom || 0;

    // 圆角矩形路径（内联，加载页不依赖 RenderSystem）
    const roundRectPath = (x, y, rw, rh, r) => {
      const rr = Math.min(r, rw / 2, rh / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + rw - rr, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + rr);
      ctx.lineTo(x + rw, y + rh - rr);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - rr, y + rh);
      ctx.lineTo(x + rr, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    };

    // 1) 主视觉：晴空乐园竖屏插画全亮度铺满。
    //    2026-11-21：游戏名称/副标题已直接绘制进 assets/bg/loading_art.jpg（飞龙下方云海区），
    //    界面层不再叠 Logo 徽章与标题文字——避免 UI 层文字与插画主体打架，且名称随图缩放永不错位。
    ctx.fillStyle = '#5BB8E8'; // 图片未就绪时的兜底天蓝
    ctx.fillRect(0, 0, w, h);
    // 分包就绪后用正式图；分包下载阶段回退主包 boot 图（同一张插画，视觉连续）。
    if (!ArtSystem.draw(ctx, LOADING_BG, 0, 0, w, h, { fit: 'cover', alpha: 1 })) {
      ArtSystem.draw(ctx, BOOT_LOADING_BG, 0, 0, w, h, { fit: 'cover', alpha: 1 });
    }

    // 1.5) CADPA 官方 8+ 标识：加载页左上角显著位置，尺寸按窄边 1/10 下限取 44~60px。
    //      官方图自带白底黑边，与蓝天插画对比足够；加载失败静默降级，不做自绘仿制。
    const ageH = Math.max(44, Math.min(60, w * 0.13));
    const ageW = ageH * (864 / 1070);
    ArtSystem.draw(ctx, AGE_RATING_ART_KEY, 14, (this.safeAreaTop || 0) + 14, ageW, ageH, {
      alpha: 1, fit: 'contain',
    });

    // 2) 底部蒙层：仅承托进度卡（顶部不再有 UI 文字，撤掉顶部蒙层让插画保持明快）
    const bot = ctx.createLinearGradient(0, h * 0.52, 0, h);
    bot.addColorStop(0, 'rgba(14,26,46,0)');
    bot.addColorStop(1, 'rgba(14,26,46,0.55)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, h * 0.52, w, h * 0.48);

    // 3) 进度卡：云白半透明圆角卡 + 金黄→活力橙渐变胶囊进度条
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cardW = Math.min(260, w * 0.72);
    const cardH = 84;
    const cx = (w - cardW) / 2;
    const cy = h * 0.66;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.25)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    roundRectPath(cx, cy, cardW, cardH, 16);
    ctx.fillStyle = 'rgba(234,248,255,0.92)';
    ctx.fill();
    ctx.restore();

    const p = Math.max(0, Math.min(1, progress));
    const barX = cx + 20;
    const barW = cardW - 40;
    const barH = 12;
    const barY = cy + 28;
    roundRectPath(barX, barY, barW, barH, barH / 2);
    ctx.fillStyle = 'rgba(43,74,111,0.18)';
    ctx.fill();
    if (p > 0) {
      ctx.save();
      roundRectPath(barX, barY, barW, barH, barH / 2);
      ctx.clip();
      const pg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      pg.addColorStop(0, '#FFD23F');
      pg.addColorStop(1, '#FF8C42');
      ctx.fillStyle = pg;
      ctx.fillRect(barX, barY, barW * p, barH);
      ctx.restore();
    }

    // 百分比：数字字体（主包 fonts/number.ttf）
    const pct = Math.round(p * 100);
    ctx.fillStyle = '#2B4A6F';
    ctx.font = FontSystem.font(13, 'bold', 'number');
    ctx.fillText(`加载中... ${pct}%`, w / 2, cy + 60);

    // 4) 健康游戏忠告：标准文案常驻加载页（版号/提审必查项）。
    //    位于底部蒙层内、进度卡下方，浅色小字不遮挡插画主体。
    //    底边距 = home indicator 高度 + 24px 呼吸位，避免被手势区遮挡。
    drawHealthAdvice(ctx, w, h, safeBottom + 24);
  }

  /**
   * 启动游戏循环
   * 异步: 先加载 JSON 配置，再启动
   */
  async start() {
    // 加载页面最小展示时长（ms）：冷启动强制显示满 3 秒，避免一闪而过。
    // Node 测试环境无真实 canvas/图片，加载页无展示意义——跳过等待，避免多次 start() 拖垮测试超时。
    const LOADING_MIN_MS = ArtSystem.available ? 3000 : 0;
    const startTs = Date.now();

    // 0. 先发起加载页素材预载，再绘制首帧。
    //    必须在首帧之前 preload：加载页期间主循环尚未启动（见 2815 行 requestAnimationFrame(loop)），
    //    若等到配置加载完才预载，图片异步完成时就再没有重绘机会 → 背景/名称永远看不到。
    ArtSystem.preload([LOADING_BG, BOOT_LOADING_BG, AGE_RATING_ART_KEY]);
    this.renderLoadingScreen(0);

    // 1. 加载 JSON 配置（带进度回调，每加载一个文件刷新加载画面）
    await ConfigLoader.init((done, total) => {
      this.renderLoadingScreen(done / total);
    });

    // 1.1 强制加载页展示满 3 秒：期间持续重绘，让异步完成的背景图真正显示出来
    this.renderLoadingScreen(1);
    const elapsed = Date.now() - startTs;
    if (elapsed < LOADING_MIN_MS) {
      // 旁挂重绘定时器：加载页期间主循环尚未启动，靠它让异步加载完成的背景真正显示。
      // 与等待 Promise 解耦——Node 测试环境即使不驱动定时器，setTimeout 仍会正常结束。
      const repaint = setInterval(() => this.renderLoadingScreen(1), 60);
      try {
        await new Promise(res => setTimeout(res, LOADING_MIN_MS - elapsed));
      } finally {
        clearInterval(repaint);
      }
    }

    // 2. 同步配置到静态导出变量
    syncConfigToStatics();

    // 2.0.1 实名核验接入层：按 config/game.json 的 realname 段配置。
    //       platform（默认）=微信平台已托管实名，门关不额外判年龄；thirdparty=预留资质通道。
    //       本模块仅记录状态、绝不收集身份证；可选实名登记是独立链路（RealnameDraft，非核验）；
    //       失败/缺失一律 fail-open。
    {
      const _rn = ConfigLoader.getSafe('game')?.realname || {};
      RealnameSystem.configure({ source: _rn.source });
    }

    // 2.05 美术资源层：占位图已全量接入渲染，正式素材「同名覆盖」后无需改代码。
    //      开关 / 叠加不透明度由 config/game.json 的 features 控制；
    //      Node 测试环境无 Image，ArtSystem 自动静默降级，程序化绘制原样兜底。
    {
      const _feat = ConfigLoader.getSafe('game')?.features || {};
      const _on = _feat.usePlaceholderArt !== false;
      ArtSystem.setEnabled(_on);
      this.renderSystem._artEnabled = _on;
      if (typeof _feat.artAlpha === 'number') ArtSystem.setAlpha(_feat.artAlpha);
      if (typeof _feat.artSubpageBgAlpha === 'number') ArtSystem.setSubpageBgAlpha(_feat.artSubpageBgAlpha);

      // 全量装饰层：把上一轮审查判定「有素材但零引用」的 192 张占位图按界面语义叠加。
      // 开关与叠加系数均由 features 注入渲染层；false 时完全退回首轮 139 张核心贴图。
      this.renderSystem._artLayerEnabled = _feat.artExtendedLayer !== false;
      this.renderSystem._artLayerAlpha = (typeof _feat.artLayerAlpha === 'number')
        ? Math.max(0, Math.min(1, _feat.artLayerAlpha)) : 1;
      // 结算装饰层及对应资源已于 2026-11-30 清理：result_star/promote/summary 奶黄九宫格
      // 曾压成悬浮灰框，rank_shine/defeat_* 则是若隐若现的脏斑。
      // config 的 artResultDecor 键保留兼容但不再注入渲染层；结果卡由 RenderSystem 自绘。
      // 占位特效装饰层：effects/* 与 units/* 前缀的占位图带粉紫框/文字，
      // 战斗态叠在棋盘中央会漏水印；默认关闭，待 FX 全系/行动帧出正式图后设 true。
      this.renderSystem._artEffectDecor = _feat.artEffectDecor === true;

      if (_on) {
        ArtSystem.preload(Object.values(SCREEN_BG));
        // 全量可达：34 个元素钩子 + 10 个杂项特效 + 21 个图标族首项一并预加载，
        // 保证 ART_HOOKS / ART_PREFIXES 全部有运行时图片通道；失败静默不影响渲染。
        ArtSystem.preload(Object.values(ART_HOOKS));
        ArtSystem.preload(Object.values(RESULT_BG));
        const _iconProbes = [];
        for (const _p of Object.values(ART_PREFIXES)) {
          const _hit = ART_ENTRIES.find(e => e.key.startsWith(_p));
          if (_hit) _iconProbes.push(_hit.key);
        }
        ArtSystem.preload(_iconProbes);

        if (this.renderSystem._artLayerEnabled) {
          // 装饰层 / 背景层全量预热：避免首次进入某界面时才发起请求导致首帧空白。
          ArtSystem.preload(Object.values(APP_ASSETS));      // icon_432 / splash / share_card
          // 字体说明卡已清理（2026-11-24）：真实 .ttf 在主包由 wx.loadFont 加载
          ArtSystem.preload(UNIT_SMALL_KEYS_ALL);            // 40 张兵种小图（种族图标已清理 2026-11-30）
          ArtSystem.preload([TERRITORY_EDGE]);               // 领土边界纹理
          ArtSystem.preload(Object.values(BG_BY_SCREEN));    // 5 张界面氛围底图
          for (const _pair of Object.values(BATTLE_TONE_BY_LAYOUT)) {
            ArtSystem.preload(_pair);                       // 5 套 × (bg + tiles) 色调
          }
        }
      }
    }

    // 2.06 字体资源层：加载主包 fonts/ 下真实 .ttf；失败静默回退系统 sans-serif。
    //     字体必须在主包（不能放 assets/ 分包）——微信分包资源隔离会让 wx.loadFont 取不到文件。
    //      Node 测试环境无 wx / document，FontSystem.available=false，零副作用。
    if (ConfigLoader.getSafe('game')?.features?.useCustomFont !== false) {
      FontSystem.load({}, { enabled: true });
    }

    // 2.07 应用级资源（打包 / 分享链路）：把 icon_432 / splash / share_card 登记到
    //      运行时常量，供加载页启动图与 ShareSystem 分享卡片使用；不走 Canvas 命中几何。
    this.appAssets = APP_ASSETS;
    syncRaces();
    syncLevels();

    // 2.1 P25 features 兜底：如果 features.shopDiamondTab=false（默认）但上次停留在 diamond 分页，重置到第 0 分页
    //     防御场景：用户上次停在 diamondTab=2，重启后 diamond 被隐藏，越界到不存在分类导致 drawShop 显示空白
    {
      const _feat = ConfigLoader.getSafe('game')?.features || {};
      if (_feat.shopDiamondTab === false) {
        const _cats = ShopSystem.getCategoryNames(); // 已过滤
        if (this.shopTab >= _cats.length) {
          this.shopTab = 0;
        }
      }
    }

    // 3. 初始化音频系统
    //    assets/audio/ 下 17 个 sfx + 1 个 BGM 占位音频已放置；
    //    features.useAudioAssets=false 可一键静音（不删文件，方便正式音源替换前调试）。
    const audioConfig = ConfigLoader.getSafe('audio');
    if (audioConfig) {
      this.audioManager.init(audioConfig);
      if (ConfigLoader.getSafe('game')?.features?.useAudioAssets === false) {
        this.audioManager.wxAudioReady = false;
      }
    }

    // 3.1 初始化广告系统（在 ConfigLoader 完成后才能拿到 ads 配置）
    //     真微信环境预热激励视频，浏览器预览自动 noop
    const adsConfig = ConfigLoader.getSafe('ads');
    AdManager.init(adsConfig);

    // 4. 初始化账号管理器（多账号：加载账号列表 + 旧单账号数据迁移 + 确定当前账号）
    //    必须先于 ProfileManager.load（其存储 key 依赖当前账号 id）和 SessionManager.init（uid 来自账号元数据）。
    AccountManager.init();

    // 4.0 运营埋点初始化：player_id 绑定推迟到云端同步之后（见 4.3），
    //     以确保用稳定的 accountId 而非本地游客 uid 上报，避免换设备断档。
    //     入口暂存的 app_launch/login/register 事件会在此后统一 flush。
    //     埋点模块在 Node 测试/浏览器预览下自动 noop，不影响任何测试契约。

    // 4.1 加载当前账号的玩家存档（key 已按当前账号命名空间）
    ProfileManager.load();
    this.syncProfile();

    // 4.1.2 公告系统：仅使用内置静态公告；平台公告消息（消息系统）暂不接入
    // 注意：写入存档的系统邮件/公告日期必须等 4.3 云同步之后再做，否则会被云端档整体覆盖回滚。
    this._initLocalAnnouncements();

    // 4.2 初始化账号会话（uid 来自 AccountManager，联机「谁是谁」的身份基础）
    this.sessionManager = new SessionManager();
    await this.sessionManager.init();

    // 4.3 云同步（微信环境开启，由 game.js 的 TK_CLOUD_ENABLED 注入）：
    //     登录找回账号 → 拉云端档覆盖本地（云端为真相）；云端无档则推本地备份。
    //     await 完成再绑定埋点 player_id，确保上报的是云端稳定 accountId。
    if (typeof globalThis !== 'undefined' && globalThis.TK_CLOUD_ENABLED) {
      ProfileManager.enableCloud(globalThis.TK_CLOUD_BASE || undefined);
      try {
        const syncResult = await ProfileManager.syncFromCloud();
        if (syncResult && syncResult.source === 'cloud') {
          this.syncProfile();
          // 云档里有已授权昵称时补绑埋点档案（本机缓存被清也能恢复）
          const restored = ProfileManager.get();
          if (restored && restored.userInfo && restored.userInfo.nickName) {
            tracker.setPlayerNickname(restored.userInfo.nickName, restored.userInfo.avatarUrl);
          }
          this._syncPlatformProfileFields();
          console.log('[Cloud] 已从云端恢复存档');
        }
      } catch (e) {
        console.warn('[Cloud] 初始同步失败', e);
      }
      // 4.3.1 平台运营/GM 下发的资源变更（含存量待下发指令）在云同步后立即请求。
      // 必须走 _requestPlatformProfileSync() → _pullPlatformProfileChanges()：后者除了改内存存档，
      // 还会刷新 HUD/topbar；直接调 ProfileManager.syncPlatformProfile() 只改内存，
      // 指令被消费后轮询拿到空 applied，界面会一直显示旧值（gold 1547 vs 云档 15380 的现象）。
      // 不 await：云函数冷启动 + 跨环境查询曾触发 3s 硬超时，不能让首屏陪着等；
      // 放在 try 之外、云开关之内：即使 syncFromCloud 异常，独立的下发链路仍可自愈。
      this._requestPlatformProfileSync().catch((e) => {
        console.warn('[Cloud] 平台档案下发同步失败', e);
      });
      // 4.3.2 实名提交状态：云同步后从服务端拉一次（只回状态，不含明文）。
      // 非阻断，失败保留本地状态；浏览器/无云环境跳过。
      this._refreshRealnameStatus(true).catch((e) => {
        console.warn('[Realname] 状态同步失败', e && e.message);
      });
    }

    // 4.3.3 云同步尘埃落定后再做本地注入：邮箱系统邮件幂等补齐 + 每日公告弹窗判定。
    // 云端有档时 4.3 会整体覆盖本地档，若提前写入，这两项会被回滚（存量账号每天重复弹公告/看不到欢迎邮件）。
    {
      const _mp = ProfileManager.get();
      if (MailSystem.ensureMails(_mp)) ProfileManager.save();
    }
    this._checkDailyAnnouncePopup();

    // 4.3.2 实名核验启动门关（不阻断首屏）：
    //       platform 模式仅记录「平台已托管」状态，不改变拦截行为（真实实名由腾讯健康系统在平台层执行）；
    //       thirdparty 模式预留——由有资质服务端注入年龄段结论，判定未成年时交给合规层按既有规则门关。
    //       check() 内部 fail-open：核验通道不可用不误伤成年玩家。
    if (ConfigLoader.getSafe('game')?.realname?.checkOnStart !== false) {
      try {
        await RealnameSystem.check();
        RealnameSystem.applyToCompliance();
      } catch (e) {
        console.warn('[Realname] 门关检查降级（fail-open）', e);
      }
    }

    // 4.3.2 登录后资料授权引导（微信环境；适龄提示未确认时延后到确认后触发）
    this._maybeAutoRequestWxProfile();

    // 4.3.1 运营埋点：用最终稳定 uid（云端账号为 accountId，本地为游客 uid）绑定 player_id，
    //       并把入口暂存的 app_launch/login/register 一次性发出；随后启动心跳。
    //       必须在 4.3 云同步之后，否则玩家身份切换会让历史埋点归因错位。
    tracker.setPlayerId(AccountManager.getUID());
    // 云身份绑定后，把绑定前的游客 uid 作为一次性过渡对照上报，
    // 让平台能区分「老玩家换 id」与「当天新增」，避免历史 DAU/留存断档。
    const boundAccount = AccountManager.getCurrent();
    if (boundAccount && boundAccount.legacyUid) {
      tracker.track('profile_sync', { extra: { legacy_player_id: boundAccount.legacyUid } });
      tracker.flush();
    }
    // 身份已稳定：此后局内资源变化都会节流上报到平台档案维护
    this._bindPlatformProfileAutoSync();
    tracker.startHeartbeat();
    // 在线玩家也要拿到运营/GM 的资源变更：启动轮询（战斗中自动跳过）
    this._startPlatformProfilePolling();

    // 4.1 恢复音频设置（音效/背景音乐/震动开关，设置窗口保存）
    const savedSettings = ProfileManager.get().settings;
    if (savedSettings) {
      this.audioManager.setSfxEnabled(savedSettings.sfx !== false);
      this.audioManager.setBgmEnabled(savedSettings.bgm !== false);
      this.audioManager.hapticEnabled = savedSettings.haptic !== false;
    }

    // 4.2 天梯赛季检查：到期则结算上赛季（发奖励+软重置），并开始新赛季
    {
      const _p = ProfileManager.get();
      LadderSystem.ensureSeason(_p);
      const _ended = LadderSystem.checkSeasonEnd(_p);
      if (_ended) {
        ProfileManager.save();
        const _rt = LadderSystem.rewardText(_ended.rewards);
        this.showToast(`🏁 第${_ended.season}赛季结束！最高${_ended.tierIcon}${_ended.tierLabel}(${_ended.highestTrophies}杯) 奖励${_rt}，奖杯回落至${_ended.resetTo}`, 5);
      }
    }

    // 4.5 初始化每日任务
    QuestSystem.checkDailyRefresh();

    // 4.6 系统返回键支持：浏览器环境挂 history 占位层 + popstate
    // （返回键先关闭打开的界面，主大厅再返回才真正退出页面）
    this._initBackHandler();

    // 5. 进入主城大厅
    this.screenState = 'lobby';

    // 6. 启动游戏循环（固定时间步长：逻辑帧与渲染帧解耦）
    // 逻辑帧恒用 FIXED_DT 推进——真人联机双端只要「同 seed + 同命令序列 + 同固定步长」，
    // 逐逻辑帧世界状态就确定一致，消除「双端 rAF 帧率/卡顿差异 → dt 漂移 → 演算分叉」。
    // 渲染帧用真实 frameDt 插值动画（视觉平滑），不参与逻辑演算/checksum。
    const FIXED_DT = 1 / 60;
    let lastTime = Date.now();
    let accumulator = 0;
    const loop = () => {
      const now = Date.now();
      const frameDt = Math.min(0.25, (now - lastTime) / 1000);
      lastTime = now;

      accumulator += frameDt;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 10) {
        this.update(FIXED_DT);
        accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= 10) accumulator = 0; // 追帧螺旋保护：积压过多时丢弃

      this.render(frameDt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * 更新逻辑
   */
  update(dt) {
    // 合规：累计当日游玩时长（含大厅停留；异常 dt 由 ComplianceSystem 自行忽略）
    ComplianceSystem.recordPlayTime(dt);
    // Toast 计时器递减（所有屏幕状态通用）
    if (this._toastTimer > 0) {
      this._toastTimer -= dt;
      if (this._toastTimer <= 0) {
        this._toastText = '';
        this._toastTimer = 0;
      }
    }
    // 非游戏状态：仅更新动画系统(用于UI过渡)
    if (this.screenState !== 'playing') {
      this.animManager.update(dt);
      return;
    }

    // 更新动画系统(即使在暂停时也更新，以便播放结束特效)
    this.animManager.update(dt);



    if (this.paused) return;
    if (this.gameStatus !== 'playing') return;

    this.elapsedTime += dt;

    // 恢复本实例随机源：多实例（realtime 双端测试）并行时，每个实例的模拟必须用各自
    // 独立的 RNG 闭包，而非被其它实例覆盖的全局随机流
    setBattleRng(this.rng);


    // 1. 翻转动画更新
    this.updateFlippingTiles(dt);

    // 2. 经济系统(资源产出 + 编组)
    const prevGroupCount = this.marchGroups.length;
    EconomySystem.update(dt, this.players, this.map, this.marchGroups, this.pathfindingSystem);
    // 新编组出发音效
    if (this.marchGroups.length > prevGroupCount) {
      this.audioManager.playMarch();
    }

    // 3. 羁绊系统
    for (const player of this.players) {
      SynergySystem.updatePlayerSynergies(player, this.map);
    }
    SynergySystem.updateGroupSynergies(this.marchGroups, this.players, this.map);

    // 3.5 技能系统(主动技能冷却 + 自动释放；召唤会向 marchGroups 推入新队伍)
    SkillSystem.update(dt, this.marchGroups, this.map, this.players);

    // 4. 行军系统(移动 + 遭遇检测)
    MarchSystem.update(dt, this.marchGroups, this.map, CombatSystem, this.players);

    // 5. 箭塔远程攻击
    TowerSystem.update(dt, this.players, this.map, this.marchGroups, CombatSystem);

    // 6. AI决策
    for (const player of this.players) {
      if (player.isAI && player.isAlive()) {
        if (player.tick(dt)) {
          player.makeDecision(this.map, this, (tile, aiPlayer) => {
            const success = BuildSystem.tryFlipTile(tile, aiPlayer, this.map);
            if (success) {
              this.flippingTiles.push(tile);
              this.audioManager.playFlip();
            }
          });
        }
      }
    }

    // 7. 清理已死亡队伍
    this.marchGroups = this.marchGroups.filter(g =>
      g.state !== 'destroyed' && g.state !== 'disbanded' && g.state !== 'arrived'
    );

    // 8. 胜负判定
    this.checkWinCondition();

    // 9. 当前 ai/snapshot 两种模式都没有战斗超时裁定：胜负只由 checkWinCondition 判定。
    //    realtime 已下线，旧的超时裁定依赖未定义常量且无调用点，已删除。
  }

  /**
   * 更新翻转中的格子
   */
  updateFlippingTiles(dt) {
    for (let i = this.flippingTiles.length - 1; i >= 0; i--) {
      const tile = this.flippingTiles[i];
      const isRandom = tile.presetBuilding && tile.presetBuilding.type === 'random';
      const duration = FLIP_ANIMATION_DURATION;

      // 随机格在翻转动画过半时决定结果
      if (isRandom && !tile.isRandomResult && tile.isFlipping >= 0.5) {
        BuildSystem.rollRandomTile(tile, this.map);
        this.audioManager.playRandomReveal();
      }

      const done = tile.updateFlip(dt, duration);
      if (done) {
        const player = this.players.find(p => p.id === tile.owner);
        if (player) {
          BuildSystem.completeFlip(tile, player, this.map);
          this.audioManager.playBuild();
          this.audioManager.vibrateMedium();

          // 翻转完成时触发小粒子效果
          const pixel = this.map.hexToPixel(tile.q, tile.r);
          const sparkColor = (tile.owner === this.localPlayerId) ? PLAYER_COLORS[1] : PLAYER_COLORS[2];
          this.animManager.spark(pixel.x, pixel.y, sparkColor, 4);
          // 落定光环：随砖体回弹扩散一圈阵营色环，强化"落地定格"的完成反馈
          this.animManager.ringPulse(pixel.x, pixel.y, sparkColor, getHexSize() * 1.05, 0.42);
        }
        this.flippingTiles.splice(i, 1);
      }
    }
  }

  /**
   * 胜负判定（大本营存活）
   */
  checkWinCondition() {
    const humanPlayer = this.players.find(p => p.id === this.localPlayerId);
    const enemies = this.players.filter(p => p.id !== this.localPlayerId);

    if (!humanPlayer.isAlive()) {
      this._finishBattle(false);
    } else if (enemies.every(e => !e.isAlive())) {
      this._finishBattle(true);
    }
  }

  /**
   * 统一对局结算入口（大本营摧毁 / 超时裁定共用）
   * @param {boolean} isWin 本地视角是否胜出
   */
  _finishBattle(isWin) {
    if (this.gameStatus !== 'playing') return;
    this.gameStatus = isWin ? 'won' : 'lost';

    // 当前只有 ai / snapshot 两种模式；快照 PvP 必须原样上报，服务端才会走 Elo 天梯结算
    const mode = this.battleMode === 'snapshot' ? 'snapshot' : 'ai';
    const difficulty = this._getEnemyDifficulty();

    // 运营埋点：对局胜负（看板沿用 level_pass / level_fail 口径）。
    // 只带模式与难度，不带对手昵称 / 玩家昵称等个人信息。
    tracker.track(isWin ? 'level_pass' : 'level_fail', {
      scene: mode,
      extra: { mode, difficulty: String(difficulty || '') },
    });

    // 云端权威结算：只上报「胜负+模式+对手」，服务端重算奖励（防作弊），
    // 返回权威结果覆盖本地；失败降级为本地结算（离线兜底）。
    if (ProfileManager.isCloudEnabled()) {
      ProfileManager.settleAuthoritative(isWin, mode, difficulty, this._opponentTrophies)
        .then(rewards => {
          this._lastRewards = rewards;
          this._notifyLadderChange(rewards);
          this._postSettleCommon(isWin);
        })
        .catch(e => {
          console.warn('[Cloud] 权威结算失败，降级本地结算:', e && e.message || e);
          this._applyLocalSettle(isWin, mode, difficulty);
          this._postSettleCommon(isWin);
        });
      return;
    }

    // 本地结算（默认，离线可用）
    this._applyLocalSettle(isWin, mode, difficulty);
    this._postSettleCommon(isWin);
  }

  /** 本地结算：快照 PvP 走 Elo（对手奖杯分），AI 局走难度档位 */
  _applyLocalSettle(isWin, mode, difficulty) {
    const rewards = mode === 'snapshot'
      ? ProfileManager.grantPvpRewards(isWin, this._opponentTrophies)
      : ProfileManager.grantBattleRewards(isWin, difficulty);
    this._lastRewards = rewards;
    this._notifyLadderChange(rewards);
  }

  /** 结算后的公共流程：招募进度 + 任务/通行证 + 音效特效 */
  _postSettleCommon(isWin) {
    // 招募进度：胜利减半（主要通过抽卡获取兵种），失败全额
    ProfileManager.applyRecruits(EconomySystem.getRecruitLog(), isWin ? 0.5 : 1.0);

    // 任务 + 通行证
    QuestSystem.trackEvent('games_played');
    BattlePassSystem.trackEvent('levelComplete');

    if (isWin) {
      const newRace = ProfileManager.checkRaceUnlock();
      if (newRace) this._newlyUnlockedRace = newRace;
      this.syncProfile();
      QuestSystem.trackEvent('games_won');
      BattlePassSystem.trackEvent('levelWin');
      this.audioManager.stopBGM();
      this.audioManager.playVictory();
      this.audioManager.vibrateStrong();
      this.animManager.victoryFireworks(this.screenWidth, this.screenHeight);
    } else {
      this.audioManager.stopBGM();
      this.audioManager.playDefeat();
      this.audioManager.vibrateStrong();
      this.animManager.defeatEffect(this.screenWidth, this.screenHeight);
    }
  }

  /**
   * 当前引导高亮布局（P38：渲染 RenderSystem._drawTutorialOverlay 与点击命中同源）
   * @returns {object|null} null = 引导未激活或无高亮目标
   */
  _tutorialLayout() {
    const tut = this._buildTutorialState();
    if (!tut) return null;
    const L = RenderSystem.tutorialLayout(tut, this.inputSystem, this.screenWidth, this.screenHeight);
    if (!L) return null;
    L.step = tut.step;
    L.text = tut.text;
    return L;
  }

  /**
   * 判断 inner 坐标是否落在引导高亮区内
   * @returns {boolean|null} null = 引导未激活（调用方按"不拦截"处理）
   */
  _isInTutorialHole(x, y, tol = 6) {
    const L = this._tutorialLayout();
    if (!L) return null;
    if (L.kind === 'circle') {
      const dx = x - L.cx;
      const dy = y - L.cy;
      const rr = L.circleR + tol;
      return dx * dx + dy * dy <= rr * rr;
    }
    return x >= L.holeX - tol && x <= L.holeX + L.holeW + tol &&
           y >= L.holeY - tol && y <= L.holeY + L.holeH + tol;
  }

  /**
   * 引导遮罩点击拦截：引导激活时，高亮区以外的点击一律吞掉（不再穿透到后面的按钮）
   * @param {number} x inner 坐标 X
   * @param {number} y inner 坐标 Y（handleScreenClick / deploy 回调传入的都是已反推的 inner 值）
   * @returns {boolean} true = 已拦截，调用方应直接 return
   */
  _interceptTutorialClick(x, y) {
    const L = this._tutorialLayout();
    if (!L) return false;
    if (this._isInTutorialHole(x, y)) return false;
    // 战斗第 4 步：文案是「相邻的格子都可以翻转」，地图是多点容错的，点击全部放行。
    // 原右上设置按钮拦截随按钮一并移除（2026-11-20）。
    if (L.step === 3) return false;
    this.showToast('\u8bf7\u70b9\u51fb\u9ad8\u4eae\u7684\u533a\u57df\u7ee7\u7eed\u5f15\u5bfc', 1.2);
    return true;
  }

  /**
   * 新手引导分步教学状态（Phase 6 重做）
   * 返回 null（完成/老玩家）或 { step, text, target }：
   *  - step 0：大厅高亮「⚔ 布阵」按钮（底部导航 index 2）
   *  - step 1：布阵界面高亮返回按钮
   *  - step 2：大厅高亮「⚔ 开战」按钮
   *  - step 3：战斗中高亮第一个可翻格子
   */
  _buildTutorialState() {
    const profile = ProfileManager.get();
    const step = profile ? (profile.tutorialStep || 0) : 4;
    if (!profile || step < 0 || step >= 4) return null;
    const w = this.screenWidth;
    const h = this.screenHeight;

    if (step === 0) {
      // 第1步：引导点击「⚔ 布阵」（底部导航 index 2）
      const nav = Game.LOBBY_LAYOUT.nav;
      return {
        step,
        text: '欢迎来到占地之王！点击「⚔ 布阵」配置出战兵种',
        target: { x: Game.lobbyNavX(2, w), y: Game.lobbyNavY(h), w: Game.lobbyNavItemW(w), h: nav.h },
      };
    }
    if (step === 1) {
      // 第2步：布阵界面，引导点击返回按钮（左下角）
      return {
        step,
        text: '这是布阵界面：可以查看兵种与羁绊搭配。确认后点左下角「返回」回到大厅',
        target: { x: 16, y: h - 51, w: 80, h: 35 },
      };
    }
    if (step === 2) {
      // 第3步：大厅，引导点击「⚔ 开战」
      const bl = Game.LOBBY_LAYOUT.battle;
      const blW = Game.battleBtnW(w);
      return {
        step,
        text: '准备好了！点击「⚔ 开战」开始第一场战斗',
        target: { x: (w - blW) / 2, y: Game.lobbyBattleY(h), w: blW, h: bl.h },
      };
    }
    if (step === 3) {
      // 第4步：战斗中，高亮第一个可翻格子（与己方领地相邻的未翻转格）
      const flipTargets = this.map ? this.map.getAdjacentUnflippedTiles(this.localPlayerId) : [];
      const target = flipTargets.length > 0 ? { q: flipTargets[0].q, r: flipTargets[0].r } : null;
      // 归零初始金币后，首个格需攒 5~20 金（约 6~25 秒）。文案带出成本，
      // 让玩家知道「不是坏了，是在攒钱」，配合 _executeFlip 的不足提示形成闭环。
      const localP = this.players && this.players.find(x => x.id === this.localPlayerId);
      let text = '点击高亮的格子翻转让它属于你！相邻的格子都可以翻转';
      if (target && localP) {
        const tile = this.map.getTile(target.q, target.r);
        if (tile) {
          let cost = getFlipCost(tile.presetBuilding);
          if (localP._metaFlipCostReduction) {
            cost = Math.max(1, Math.round(cost * (1 - localP._metaFlipCostReduction)));
          }
          if (localP.gold < cost) {
            text = `大本营正在产出金币，攒够 ${cost} 金后点击高亮格翻转（还差 ${Math.ceil(cost - localP.gold)} 金）`;
          }
        }
      }
      return { step, text, target };
    }
    return null;
  }

  /**
   * 渲染
   */
  render(dt) {
    // 微信原生用户资料按钮随账号面板开关/几何变化同步；必须早于这一帧的画面提交
    this._syncWxProfileButton();

    // 系统返回键：界面层状态变化时同步 history 占位层
    // （从主大厅进入任何界面/窗口 push 一层；回到主大厅 replace 清标记，
    //  保证浏览器后退键「先关界面、主大厅再按才退出页面」）
    if (this._backEnabled && typeof window !== 'undefined' && window.history) {
      const layerActive = this.screenState !== 'lobby'
        || this._settingsOpen
        || this._announceOpen
        || this._accountOpen
        || this._mailOpen
        || this._asyncState === 'searching';
      if (layerActive !== this._lastLayerActive) {
        this._lastLayerActive = layerActive;
        try {
          if (layerActive && !(window.history.state && window.history.state.tk)) {
            window.history.pushState({ tk: 1 }, '');
          } else if (!layerActive && window.history.state && window.history.state.tk) {
            // 手动关闭界面回大厅：清除占位标记（replace 不产生历史，不影响返回语义）
            window.history.replaceState(null, '');
          }
        } catch (err) { /* 隐私模式等异常环境忽略 */ }
      }
    }

    // 任务/成就/商店列表滚动上界：最后一张卡片贴到可视区底就停，避免继续滚到空白。
    // 其他可滚界面（科技/通行证）保持无上界的原有行为。
    let metaMaxScroll = Infinity;
    if (this.screenState === 'quest') {
      metaMaxScroll = RenderSystem.questMaxScroll(
        QuestSystem.getDailyQuests(), QuestSystem.getWeeklyQuests(), QuestSystem.getSeasonQuests(),
        this.screenWidth, this.screenHeight);
    } else if (this.screenState === 'achievement') {
      metaMaxScroll = RenderSystem.achievementMaxScroll(
        QuestSystem.getAchievements(), this.screenWidth, this.screenHeight);
    } else if (this.screenState === 'shop') {
      metaMaxScroll = RenderSystem.shopMaxScroll(
        ShopSystem.getShopItems(), this.shopTab, this.screenWidth, this.screenHeight);
    } else if (this._mailOpen) {
      // 邮箱覆盖层：连续滚动上界由 Layout.js 统一计算（最后一张贴可视区底）
      metaMaxScroll = Game.mailMaxScroll(
        MailSystem.getMails(ProfileManager.get()).length, this.screenWidth, this.screenHeight);
    }

    // 设置输入系统模式
    this.inputSystem.cameraEnabled = (this.screenState === 'playing' && !this.paused);
    const menuScrollable = this._mailOpen || this.screenState === 'tech_panel' || this.screenState === 'shop'
      || this.screenState === 'quest' || this.screenState === 'achievement' || this.screenState === 'battle_pass';
    this.inputSystem.onMenuScroll = menuScrollable
      ? (dy) => {
          if (this._mailOpen) {
            this._mailScroll = Math.min(metaMaxScroll, Math.max(0, this._mailScroll + dy));
          } else {
            this.metaScrollY = Math.min(metaMaxScroll, Math.max(0, this.metaScrollY + dy));
          }
        }
      : null;

    // deploy_select 界面的拖拽回调（方案 B：UI 只 translate(top)，点击反推 inner_y = y - top）
    if (this.screenState === 'deploy_select') {
      this.inputSystem.onDeployTouchStart = (x, y) => this._handleDeployDragStart(x, y - this.safeAreaTop);
      this.inputSystem.onDeployTouchMove = (x, y) => this._handleDeployDragMove(x, y - this.safeAreaTop);
      this.inputSystem.onDeployTouchEnd = (x, y, isDrag) => this._handleDeployDragEnd(x, y - this.safeAreaTop, isDrag);
    } else {
      this.inputSystem.onDeployTouchStart = null;
      this.inputSystem.onDeployTouchMove = null;
      this.inputSystem.onDeployTouchEnd = null;
      this._deployDrag.active = false;
      this._cancelDeployPress();
      this._showRecruitPanel = false;
      this._unitDetailId = null;
    }

    // 获取Profile数据
    const profile = ProfileManager.get();

    // 对手信息
    const enemyPlayer = this.players.find(p => p.id !== this.localPlayerId);

    const gameState = {
      screenState: this.screenState,
      map: this.map,
      players: this.players,
      marchGroups: this.marchGroups,
      gameStatus: this.gameStatus,
      elapsedTime: this.elapsedTime,
      // 本局棋盘布局（上下对战：玩家在下方向上进攻）
      layoutName: this.currentBattleConfig ? (this.currentBattleConfig.layoutName || '') : '',
      // 布局 id：供美术层按 plains / twin_canyon / tri_lanes / river_ford / citadel 选 5 套色调
      layoutId: this.currentBattleConfig ? (this.currentBattleConfig.layoutId || 'plains') : 'plains',
      layoutLanes: this.currentBattleConfig ? (this.currentBattleConfig.layoutLanes || 0) : 0,
      enemyName: enemyPlayer ? enemyPlayer.name : '',
      enemyRace: enemyPlayer ? enemyPlayer.race : '',
      enemyAiLevel: enemyPlayer ? enemyPlayer.aiLevel : '',
      paused: this.paused,
      // 视角镜像（realtime guest 端渲染/输入上下翻转标记 + 翻转中心线世界 Y）
      localPlayerId: this.localPlayerId,
      // 局外养成数据
      profile: profile,
      bonusBundle: this.currentBonusBundle,
      lastRewards: this._lastRewards,
      newlyUnlockedRace: this._newlyUnlockedRace,
      recruitSummary: this._buildRecruitSummary(),
      // 滚动上界：布阵图鉴 / 任务 / 成就都在此收敛，任何来源的越界值都不会让列表滚出可视区露空白
      metaScrollY: Math.min(this.metaScrollY,
        this.screenState === 'deploy_select' ? this.deployMaxScroll() : metaMaxScroll),
      selectedTechBranch: this.selectedTechBranch,
      shopTab: this.shopTab,
      toastText: this._toastText,
      toastTimer: this._toastTimer,
      dailyQuests: this.screenState === 'quest' ? QuestSystem.getDailyQuests() : null,
      weeklyQuests: this.screenState === 'quest' ? QuestSystem.getWeeklyQuests() : null,
      seasonQuests: this.screenState === 'quest' ? QuestSystem.getSeasonQuests() : null,
      achievements: this.screenState === 'achievement' ? QuestSystem.getAchievements() : null,
      battlePassStatus: this.screenState === 'battle_pass' ? BattlePassSystem.getStatus() : null,
      battlePassRewards: this.screenState === 'battle_pass' ? BattlePassSystem.getAllRewards() : null,
      shopItems: this.screenState === 'shop' ? ShopSystem.getShopItems() : null,
      deploymentSummary: (this.screenState === 'deploy_select' || this.screenState === 'lobby') ? DeploymentSystem.getDeploymentSummary() : null,
      collectedUnits: this.screenState === 'deploy_select' ? DeploymentSystem.getCollectedUnitList() : null,
      // 布阵图鉴：全部40种兵种（已拥有+未拥有），供4列大卡列表渲染
      unitCards: this.screenState === 'deploy_select' ? DeploymentSystem.getAllUnitCardList() : null,
      // P35：布阵界面不在战斗中，players[0] 为空 → 必须从 deploymentBundle 派生，
      // 否则羁绊栏拿不到数据会回落到英文 style key 与 ? 图标
      autoSynergies: this.screenState === 'deploy_select'
        ? SynergySystem.getAutoSynergyPanelData(this._ensureDeploymentBundle()) : null,
      synergyDetailId: this._synergyDetailId,
      synergyDetailData: (this.screenState === 'deploy_select' && this._synergyDetailId)
        ? SynergySystem.getSynergyDetail(this._synergyDetailId, this._ensureDeploymentBundle())
        : null,
      recruitableUnits: (this.screenState === 'deploy_select' && this._showRecruitPanel) ? DeploymentSystem.getRecruitableUnits() : null,
      deployDrag: this._deployDrag,
      showRecruitPanel: this._showRecruitPanel,
      unitDetailId: this._unitDetailId,
      // 详情数据取自全量图鉴（含未拥有），未拥有兵种按 Lv.1 属性预览
      unitDetailData: (this.screenState === 'deploy_select' && this._unitDetailId)
        ? (DeploymentSystem.getAllUnitCardList().find(u => u.id === this._unitDetailId) || null)
        : null,
      buildingDetailType: this._buildingDetailType,
      buildingDetailData: (this.screenState === 'deploy_select' && this._buildingDetailType)
        ? (DeploymentSystem.getDeploymentSummary().buildings?.[this._buildingDetailType] || null)
        : null,
      // 抽卡系统
      gachaInfo: this.screenState === 'gacha' ? DeploymentSystem.getGachaInfo() : null,
      gachaResults: this._gachaResults,
      gachaRevealIdx: this._gachaRevealIdx,
      // 排行榜（Phase 5）
      leaderboardTab: this.leaderboardTab,
      leaderboardBoards: this.screenState === 'leaderboard' ? LeaderboardSystem.BOARDS : null,
      leaderboardData: this.screenState === 'leaderboard'
        ? LeaderboardSystem.getLeaderboard(LeaderboardSystem.BOARDS[this.leaderboardTab].key)
        : null,
      // 分享状态（Phase 5）
      shareRewardClaimed: ShareSystem.isDailyRewardClaimed(),
      // 天梯段位（大厅徽章 / 结算界面展示）
      ladderTier: profile ? LadderSystem.getTier(profile.trophies || 0) : null,
      ladderProgress: profile ? LadderSystem.getProgress(profile.trophies || 0) : null,
      seasonDaysLeft: profile ? LadderSystem.seasonDaysLeft(profile) : 0,
      // 战力信息（大厅显示：总战力 + 当前段位参考战力）
      powerInfo: (this.screenState === 'lobby' && profile) ? PowerSystem.getLobbyPowerInfo(profile) : null,
      // 可升级角标（大厅底部导航：布阵=可升级兵种数 / 科技=可升级节点数）
      lobbyBadges: (this.screenState === 'lobby' && profile) ? {
        deploy: DeploymentSystem.getUpgradeableUnitCount(),
        tech: TechTreeSystem.getUpgradeableNodeCount(),
      } : null,
      // 玩家账号信息（大厅显示：昵称 + 本地账号 uid 尾号；呈现层数据，不进 checksum）
      accountInfo: (this.screenState === 'lobby' && profile) ? {
        nickname: (profile.userInfo && profile.userInfo.nickName) || profile.nickname || '领主',
        uid: this.sessionManager ? this.sessionManager.getUID() : null,
        wxAuthorized: !!(profile.userInfo && profile.userInfo.nickName),
      } : null,
      // 微信账号面板（大厅点击账号信息行打开；仅展示，不进 checksum）
      accountOpen: this._accountOpen,
      // 新手引导（Phase 6 重做：分步教学）
      tutorialStep: profile ? (profile.tutorialStep || 0) : 4,
      tutorial: this._buildTutorialState(),
      // 设置窗口 / 公告 / 邮箱子窗口（覆盖层）
      settingsOpen: this._settingsOpen,
      announceOpen: this._announceOpen,
      mailOpen: this._mailOpen,
      audioSfxEnabled: !!this.audioManager.sfxEnabled,
      audioBgmEnabled: !!this.audioManager.bgmEnabled,
      audioHapticEnabled: !!this.audioManager.hapticEnabled,
      press: this._press,
      announcements: (this._settingsOpen || this._announceOpen)
        ? (this._announcements || Game.ANNOUNCEMENTS) : null,
      // 邮箱数据（呈现层，不进 checksum）
      mails: this._mailOpen ? MailSystem.getMails(profile) : null,
      mailScroll: this._mailScroll,
      mailUnread: MailSystem.unreadCount(profile),
      mailClaimable: MailSystem.claimableCount(profile),
      // 合规提示层：适龄提示 / 实名引导 / 未成年人时长与时段管控（前端状态）
      compliance: ComplianceSystem.getStatus(),
      // 实名核验接入层状态（平台托管 / 第三方预留；不含任何个人身份信息）
      realname: RealnameSystem.getStatus(),
      // 实名认证表单子窗口（草稿明文只渲染内存态，不进存档）
      realnameOpen: this._realnameOpen,
      realnameDraft: RealnameDraft.getDraft(),
      realnameStatus: RealnameDraft.getStatus(),
      realnameSubmitting: this._realnameSubmitting,
    };
    this.renderSystem.render(gameState, this.inputSystem, dt);
    // 在最上层绘制 Toast 提示
    this.renderSystem.drawToast(gameState);
    // 异步对战匹配中 overlay（最顶层，取消或匹配成功后自动消失）
    if (this._asyncState === 'searching') {
      this._drawMatchOverlay();
      // 该 overlay 在 renderScreen 之后绘制，需手动补回顶栏，避免设置/标题被压暗
      this.renderSystem.redrawTopChrome({ screenState: this.screenState });
    }
  }
}
