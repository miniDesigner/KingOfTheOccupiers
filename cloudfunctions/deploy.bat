@echo off
REM cloudfunctions\deploy.bat — Windows 下同步游戏云函数 shared 并打印部署命令
REM
REM ⚠️ 两套环境禁止混用：
REM   游戏云环境 cloud1-d2gaze6uy943b06ab：login/getProfile/putProfile/settle/initCollections/syncPlatformProfile
REM     由微信开发者工具 CLI 部署（小程序账号登录态），tcb 账号跨账号看不到。
REM     syncPlatformProfile 还需本地 config.json（service_role key，禁止入库）。
REM   平台云环境 mini-management-d0flwzdnf201202a：gmDispatcher（PG 执行端）
REM     只用 tcb 在平台账号下部署，禁止部署到游戏云环境。
REM
REM Usage:
REM   cloudfunctions\deploy.bat          sync shared + print deploy hint
REM   cloudfunctions\deploy.bat gm       sync GM shared + deploy gmDispatcher to platform env
setlocal enabledelayedexpansion

set "ROOT=%~dp0.."
for %%i in ("%ROOT%") do set "ROOT=%%~fi"
cd /d "%ROOT%"
set "CF=%ROOT%cloudfunctions"

echo [1/2] sync game shared\ into each function dir...
for %%f in (login getProfile putProfile settle) do (
  if not exist "%CF%\%%f\shared" mkdir "%CF%\%%f\shared"
  copy /y "%CF%\shared\LadderSystem.js" "%CF%\%%f\shared\" >nul
  copy /y "%CF%\shared\db.js" "%CF%\%%f\shared\" >nul
  copy /y "%CF%\shared\settle-core.js" "%CF%\%%f\shared\" >nul
)
echo     shared sync done

if /i "%~1"=="gm" goto :deploy_gm

echo [2/2] game env deploy hint:
echo   E:\微信web开发者工具\cli.bat cloud functions deploy --env cloud1-d2gaze6uy943b06ab --names login getProfile putProfile settle initCollections syncPlatformProfile realname --remote-npm-install --project "%ROOT%" --port 44044
echo   See docs/project/游戏云环境部署清单-2026-12-02.md
echo done
endlocal
exit /b 0

:deploy_gm
echo [2/2] sync GM shared and deploy gmDispatcher to PLATFORM env...
for %%f in (gmDispatcher) do (
  if not exist "%CF%\%%f\shared" mkdir "%CF%\%%f\shared"
  copy /y "%CF%\shared\pg-db.js" "%CF%\%%f\shared\" >nul
  copy /y "%CF%\shared\gm-config.js" "%CF%\%%f\shared\" >nul
  copy /y "%CF%\shared\gm-core.js" "%CF%\%%f\shared\" >nul
)
echo WARNING: confirm tcb is logged into the platform account / env mini-management-d0flwzdnf201202a.
set /p "CONFIRM=Type yes to deploy gmDispatcher: "
if /i not "%CONFIRM%"=="yes" (
  echo canceled
  endlocal
  exit /b 0
)
call tcb fn deploy gmDispatcher --force
echo done
endlocal
