# ==========================================================
#    Building Albayan Student App (AlbayanStudent.apk)
#    Portable PowerShell Sync, Test & Build Engine
# ==========================================================
$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$StudentRoot = Join-Path $RepoRoot "student_app"
$AndroidRoot = Join-Path $StudentRoot "android"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   Building Albayan Student App (AlbayanStudent.apk)      " -ForegroundColor Yellow
Write-Host "   Application ID: org.albayan.student                    " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

Set-Location $StudentRoot

# Run pre-build Node test suite
if (Get-Command npm -ErrorAction SilentlyContinue) {
    Write-Host "[0/4] Running student_app automated tests..." -ForegroundColor Cyan
    npm test
}

# Configure JAVA_HOME if not already set (JDK 17+ required by Gradle 8+)
if (-not $env:JAVA_HOME) {
    $jdkCandidates = @(
        "C:\Program Files\Android\Android Studio2\jbr",
        "C:\Program Files\Android\Android Studio1\jbr",
        "C:\Program Files\Android\Android Studio\jbr"
    )
    foreach ($candidate in $jdkCandidates) {
        if ((Test-Path "$candidate\bin\java.exe") -and (Test-Path "$candidate\lib\jvm.cfg")) {
            $env:JAVA_HOME = $candidate
            $env:PATH = "$candidate\bin;$env:PATH"
            Write-Host "[1/4] Using JDK: $candidate" -ForegroundColor Green
            break
        }
    }
}

if (-not $env:ANDROID_HOME -and $env:LOCALAPPDATA) {
    $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA "Android\Sdk"
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME

# Ensure ASCII-safe local.properties if SDK exists
if ($env:ANDROID_HOME -and (Test-Path $env:ANDROID_HOME)) {
    $localProps = Join-Path $AndroidRoot "local.properties"
    $escapedSdk = $env:ANDROID_HOME.Replace("\", "/").Replace(":", "\:")
    [System.IO.File]::WriteAllText($localProps, "sdk.dir=$escapedSdk`r`n", [System.Text.Encoding]::ASCII)
}

# 1. Cleanly sync student www to android assets (no stale leftover files)
Write-Host "[2/4] Clean-syncing student assets to Android project..." -ForegroundColor Cyan
$publicAssets = Join-Path $AndroidRoot "app\src\main\assets\public"
if (Test-Path $publicAssets) {
    Remove-Item -Path $publicAssets -Recurse -Force
}
New-Item -ItemType Directory -Path $publicAssets -Force | Out-Null
Copy-Item -Path (Join-Path $StudentRoot "www\*") -Destination $publicAssets -Recurse -Force

$hasReleaseKeystore = $env:ALBAYAN_STUDENT_KEYSTORE_FILE -or $env:ALBAYAN_KEYSTORE_FILE
$gradleTask = if ($hasReleaseKeystore) { "assembleRelease" } else { "assembleDebug" }
$apkRelPath = if ($hasReleaseKeystore) { "app\build\outputs\apk\release\app-release.apk" } else { "app\build\outputs\apk\debug\app-debug.apk" }
$sourceApk = Join-Path $AndroidRoot $apkRelPath

# 2. Gradle Compile
Write-Host "[3/4] Compiling AlbayanStudent.apk ($gradleTask) via Gradle..." -ForegroundColor Cyan
Set-Location $AndroidRoot
& .\gradlew.bat clean $gradleTask --no-daemon
$gradleExit = $LASTEXITCODE
Set-Location $RepoRoot

if ($gradleExit -ne 0 -or -not (Test-Path $sourceApk)) {
    Write-Host "[ERROR] Gradle compilation failed (Exit Code: $gradleExit)!" -ForegroundColor Red
    exit 1
}

# 3. Finalize APK
Write-Host "[4/4] Finalizing APK output..." -ForegroundColor Cyan
$destDir = Join-Path $RepoRoot "static\downloads"
if (-not (Test-Path $destDir)) {
    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
}
$destApk = Join-Path $destDir "AlbayanStudent.apk"
Copy-Item -Path $sourceApk -Destination $destApk -Force
$apkInfo = Get-Item $destApk
$sizeMB = [math]::Round($apkInfo.Length / 1MB, 2)

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " SUCCESS: Albayan Student APK built ($gradleTask)!        " -ForegroundColor Green
Write-Host " Saved to : $destApk"                                      -ForegroundColor Yellow
Write-Host " Size     : $sizeMB MB (Updated: $($apkInfo.LastWriteTime))" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
