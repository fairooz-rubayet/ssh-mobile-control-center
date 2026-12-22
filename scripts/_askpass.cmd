@echo off
setlocal EnableExtensions
rem Generic SSH askpass helper for SSH Mobile Control Center.
rem Reads a local password file and prints it to stdout (used by SSH_ASKPASS).
rem Do NOT commit real password files.

if not "%SMCC_PASSWORD_FILE%"=="" (
  if exist "%SMCC_PASSWORD_FILE%" (
    type "%SMCC_PASSWORD_FILE%"
    exit /b 0
  )
)

rem Default: .device-password.txt in project root (one level up from scripts/)
set "ROOT=%~dp0.."
if exist "%ROOT%\.device-password.txt" (
  type "%ROOT%\.device-password.txt%"
  exit /b 0
)

exit /b 1
