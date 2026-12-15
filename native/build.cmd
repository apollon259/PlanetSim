@echo off
setlocal
cd /d "%~dp0"
if defined VSCMD_ARG_TGT_ARCH goto configured
for /f "usebackq tokens=*" %%I in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "PT_VS=%%I"
if not defined PT_VS (
 echo Visual Studio mit Desktopentwicklung fuer C++ und Windows SDK erforderlich.
 exit /b 1
)
call "%PT_VS%\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 exit /b 1
:configured
if not exist build mkdir build
pushd build
rem Fachprogramme: GSL 2.9 (fuer Magrathea), Magrathea und VPLanet als eigene Programme in tools
call ..\third_party\gsl-build\build-gsl.cmd "%CD%\gsl" || exit /b 1
if not exist ..\tools mkdir ..\tools
if not exist ..\tools\magrathea.exe (
 if not exist magrathea mkdir magrathea
 pushd magrathea
 cl /nologo /O2 /MT /MP /EHsc /std:c++17 /permissive- /w /DNOMINMAX /D_USE_MATH_DEFINES /I..\..\third_party\compat-msvc /I..\gsl\include ..\..\third_party\Magrathea\src\*.cpp /Fe:..\..\tools\magrathea.exe /link ..\gsl\gsl.lib ws2_32.lib || exit /b 1
 popd
)
if not exist ..\tools\vplanet.exe (
 if not exist vplanet mkdir vplanet
 pushd vplanet
 cl /nologo /O2 /MT /MP /w /DVPLANET_ON_WINDOWS /DVPLANET_VERSION=\"3a1c5cf0\" ..\..\third_party\vplanet-src\src\*.c /Fe:..\..\tools\vplanet.exe || exit /b 1
 popd
)
set "PT_FLAGS=/nologo /O2 /MT /EHsc /std:c++17 /utf-8 /DNDEBUG /DUNICODE /D_UNICODE /DTOPOTOOLBOX_STATICLIB /I..\third_party\FastNoiseLite /I..\third_party\libtopotoolbox /I..\third_party\imgui /I..\third_party\imgui\backends"
cl /nologo /c /O2 /MT /DNDEBUG /DTOPOTOOLBOX_STATICLIB /std:c11 /I..\third_party\libtopotoolbox ..\third_party\libtopotoolbox\flow_accumulation.c || exit /b 1
cl %PT_FLAGS% /MP ..\src\*.cpp ..\third_party\imgui\imgui.cpp ..\third_party\imgui\imgui_draw.cpp ..\third_party\imgui\imgui_tables.cpp ..\third_party\imgui\imgui_widgets.cpp ..\third_party\imgui\backends\imgui_impl_win32.cpp ..\third_party\imgui\backends\imgui_impl_dx11.cpp flow_accumulation.obj /Fe:..\Planetentechnologie.exe /link /SUBSYSTEM:WINDOWS d3d11.lib dxgi.lib d3dcompiler.lib dwmapi.lib user32.lib gdi32.lib imm32.lib
set "PT_RESULT=%errorlevel%"
popd
exit /b %PT_RESULT%
