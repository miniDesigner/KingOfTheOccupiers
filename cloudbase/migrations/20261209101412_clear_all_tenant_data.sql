-- 2026-12-09：清空 tenant 5（占地之王）全部后台数据。
-- 用户已确认：不备份；审计日志与历史备份表一并清空。
-- 保留平台运行配置：app_gm_commands（GM 指令定义）、app_user_fields（档案字段配置），
-- 二者删掉会让 GM 与档案页直接失效，不属于玩家数据。
-- 严格 tenant_id=5 隔离，不影响其他租户。

DELETE FROM public.events_raw WHERE tenant_id=5;
DELETE FROM public.events_raw_bak_20261202 WHERE tenant_id=5;
DELETE FROM public.events_raw_bak_20261203 WHERE tenant_id=5;
DELETE FROM public.audit_logs WHERE tenant_id=5;
DELETE FROM public.app_user_changes WHERE tenant_id=5;
DELETE FROM public.app_user_extra_overrides WHERE tenant_id=5;
DELETE FROM public.gm_executions WHERE tenant_id=5;
DELETE FROM public.gm_execution_audit WHERE tenant_id=5;
DELETE FROM public.gm_orders WHERE tenant_id=5;
DELETE FROM public.gm_player_profiles WHERE tenant_id=5;
DELETE FROM public.player_assets WHERE tenant_id=5;
DELETE FROM public.player_identity WHERE tenant_id=5;
DELETE FROM public.stats_daily WHERE tenant_id=5;
DELETE FROM public.heartbeat WHERE tenant_id=5;
DELETE FROM public.economy_ledger WHERE tenant_id=5;
DELETE FROM public.bans WHERE tenant_id=5;
DELETE FROM public.blacklist_devices WHERE tenant_id=5;
DELETE FROM public.risk_players WHERE tenant_id=5;
DELETE FROM public.mails WHERE tenant_id=5;
DELETE FROM public.orders WHERE tenant_id=5;
DELETE FROM public.tickets WHERE tenant_id=5;
DELETE FROM public.gift_claims WHERE tenant_id=5;
DELETE FROM public.scroll_message_reads WHERE tenant_id=5;
DELETE FROM public.app_users WHERE tenant_id=5;
