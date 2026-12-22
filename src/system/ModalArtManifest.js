/**
 * 弹窗美术素材注册（完整迁移 Ardot 弹窗设计稿 2026-12-22）。
 * 由 tools/ardot-sync 导出，62 张纯装饰底图/框/图标（无烤死文案）。
 * 在 ArtSystem 实例化后调用 registerModalArt() 注入 ART_INDEX。
 */
import { ART_INDEX } from './ArtManifest.js';

export const MODAL_ART_ENTRIES = {
  'building_attr_row': { key: 'modal/building_attr_row', path: 'modal/building_attr_row.png', w: 915, h: 89, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'building_upgrade_btn': { key: 'modal/building_upgrade_btn', path: 'modal/building_upgrade_btn.png', w: 544, h: 167, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'building_cost_row': { key: 'modal/building_cost_row', path: 'modal/building_cost_row.png', w: 915, h: 103, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'building_icon': { key: 'modal/building_icon', path: 'modal/building_icon.png', w: 728, h: 728, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'building_text_bg': { key: 'modal/building_text_bg', path: 'modal/building_text_bg.png', w: 997, h: 959, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'building_top_glow': { key: 'modal/building_top_glow', path: 'modal/building_top_glow.png', w: 892, h: 557, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_btn_close': { key: 'modal/modal_btn_close', path: 'modal/modal_btn_close.png', w: 84, h: 84, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_btn_close_blue': { key: 'modal/modal_btn_close_blue', path: 'modal/modal_btn_close_blue.png', w: 128, h: 132, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_cost_bar': { key: 'modal/modal_cost_bar', path: 'modal/modal_cost_bar.png', w: 204, h: 80, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_icon_stardust': { key: 'modal/modal_icon_stardust', path: 'modal/modal_icon_stardust.png', w: 90, h: 90, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_icon_gold': { key: 'modal/modal_icon_gold', path: 'modal/modal_icon_gold.png', w: 90, h: 90, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_style_melee': { key: 'modal/modal_style_melee', path: 'modal/modal_style_melee.png', w: 72, h: 80, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_style_ranged': { key: 'modal/modal_style_ranged', path: 'modal/modal_style_ranged.png', w: 72, h: 80, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_style_defense': { key: 'modal/modal_style_defense', path: 'modal/modal_style_defense.png', w: 72, h: 80, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_style_magic': { key: 'modal/modal_style_magic', path: 'modal/modal_style_magic.png', w: 72, h: 80, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_icon_check': { key: 'modal/modal_icon_check', path: 'modal/modal_icon_check.png', w: 61, h: 51, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_level_badge': { key: 'modal/modal_level_badge', path: 'modal/modal_level_badge.png', w: 133, h: 66, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_prog_bg': { key: 'modal/modal_prog_bg', path: 'modal/modal_prog_bg.png', w: 678, h: 40, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_prog_fill': { key: 'modal/modal_prog_fill', path: 'modal/modal_prog_fill.png', w: 673, h: 35, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_ribbon_green': { key: 'modal/modal_ribbon_green', path: 'modal/modal_ribbon_green.png', w: 1250, h: 193, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_section_title_bg': { key: 'modal/modal_section_title_bg', path: 'modal/modal_section_title_bg.png', w: 339, h: 69, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_skill_header': { key: 'modal/modal_skill_header', path: 'modal/modal_skill_header.png', w: 916, h: 84, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_skill_row_bottom': { key: 'modal/modal_skill_row_bottom', path: 'modal/modal_skill_row_bottom.png', w: 916, h: 85, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_skill_row_mid': { key: 'modal/modal_skill_row_mid', path: 'modal/modal_skill_row_mid.png', w: 916, h: 85, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_text_bg': { key: 'modal/modal_text_bg', path: 'modal/modal_text_bg.png', w: 997, h: 1192, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_title_bar_green': { key: 'modal/modal_title_bar_green', path: 'modal/modal_title_bar_green.png', w: 994, h: 81, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_top_glow': { key: 'modal/modal_top_glow', path: 'modal/modal_top_glow.png', w: 986, h: 616, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_bg': { key: 'modal/replace_bg', path: 'modal/replace_bg.png', w: 1088, h: 1420, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_common': { key: 'modal/replace_card_common', path: 'modal/replace_card_common.png', w: 269, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_epic': { key: 'modal/replace_card_epic', path: 'modal/replace_card_epic.png', w: 268, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_fine': { key: 'modal/replace_card_fine', path: 'modal/replace_card_fine.png', w: 268, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_legend': { key: 'modal/replace_card_legend', path: 'modal/replace_card_legend.png', w: 269, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_myth': { key: 'modal/replace_card_myth', path: 'modal/replace_card_myth.png', w: 269, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_card_rare': { key: 'modal/replace_card_rare', path: 'modal/replace_card_rare.png', w: 268, h: 398, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_text_bg': { key: 'modal/replace_text_bg', path: 'modal/replace_text_bg.png', w: 997, h: 1054, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'replace_title_bg': { key: 'modal/replace_title_bg', path: 'modal/replace_title_bg.png', w: 715, h: 69, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_bg': { key: 'modal/synergy_bg', path: 'modal/synergy_bg.png', w: 1088, h: 1659, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_icon': { key: 'modal/synergy_icon', path: 'modal/synergy_icon.png', w: 306, h: 321, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_level_badge': { key: 'modal/synergy_level_badge', path: 'modal/synergy_level_badge.png', w: 191, h: 76, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_list_bg': { key: 'modal/synergy_list_bg', path: 'modal/synergy_list_bg.png', w: 916, h: 564, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_list_row_mid': { key: 'modal/synergy_list_row_mid', path: 'modal/synergy_list_row_mid.png', w: 916, h: 94, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_list_row_top': { key: 'modal/synergy_list_row_top', path: 'modal/synergy_list_row_top.png', w: 916, h: 94, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_ribbon': { key: 'modal/synergy_ribbon', path: 'modal/synergy_ribbon.png', w: 1250, h: 193, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_text_bg': { key: 'modal/synergy_text_bg', path: 'modal/synergy_text_bg.png', w: 997, h: 1030, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_title_bar': { key: 'modal/synergy_title_bar', path: 'modal/synergy_title_bar.png', w: 994, h: 81, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'synergy_top_glow': { key: 'modal/synergy_top_glow', path: 'modal/synergy_top_glow.png', w: 687, h: 449, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_btn_secondary': { key: 'modal/modal_btn_secondary', path: 'modal/modal_btn_secondary.png', w: 458, h: 122, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_btn_secondary_disabled': { key: 'modal/modal_btn_secondary_disabled', path: 'modal/modal_btn_secondary_disabled.png', w: 458, h: 122, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_row': { key: 'modal/modal_stat_row', path: 'modal/modal_stat_row.png', w: 440, h: 94, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_icon_plate': { key: 'modal/modal_stat_icon_plate', path: 'modal/modal_stat_icon_plate.png', w: 82, h: 82, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_attack': { key: 'modal/modal_stat_attack', path: 'modal/modal_stat_attack.png', w: 54, h: 55, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_speed': { key: 'modal/modal_stat_speed', path: 'modal/modal_stat_speed.png', w: 48, h: 59, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_production': { key: 'modal/modal_stat_production', path: 'modal/modal_stat_production.png', w: 57, h: 62, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_hp': { key: 'modal/modal_stat_hp', path: 'modal/modal_stat_hp.png', w: 60, h: 53, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_range': { key: 'modal/modal_stat_range', path: 'modal/modal_stat_range.png', w: 64, h: 62, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'modal_stat_barracks': { key: 'modal/modal_stat_barracks', path: 'modal/modal_stat_barracks.png', w: 61, h: 45, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_art_berserker': { key: 'modal/unit_art_berserker', path: 'modal/unit_art_berserker.png', w: 1010, h: 842, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_bg_blue': { key: 'modal/unit_bg_blue', path: 'modal/unit_bg_blue.png', w: 1088, h: 1907, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_bg_gray': { key: 'modal/unit_bg_gray', path: 'modal/unit_bg_gray.png', w: 1088, h: 1907, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_bg_green': { key: 'modal/unit_bg_green', path: 'modal/unit_bg_green.png', w: 1088, h: 1907, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_bg_orange': { key: 'modal/unit_bg_orange', path: 'modal/unit_bg_orange.png', w: 1088, h: 1907, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
  'unit_bg_purple': { key: 'modal/unit_bg_purple', path: 'modal/unit_bg_purple.png', w: 1088, h: 1907, fmt: "PNG", is9: false, slice: 0, quality: "", source: "ardot-modal-2026-12-22", note: "" },
};

export function registerModalArt() {
  for (const [k, e] of Object.entries(MODAL_ART_ENTRIES)) {
    ART_INDEX[e.key] = e;
  }
  return Object.keys(MODAL_ART_ENTRIES).length;
}
export default registerModalArt;
