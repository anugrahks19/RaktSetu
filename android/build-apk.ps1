
[CmdletBinding()]
param(
    [string]$AndroidSdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }),
    [string]$Jdk = $env:JAVA_HOME
)

$ErrorActionPreference = 'Stop'
if (-not $AndroidSdk -or -not $Jdk) {
    throw 'Set ANDROID_HOME and JAVA_HOME or pass -AndroidSdk and -Jdk.'
}

$project = Split-Path -Parent $PSScriptRoot
$source = Join-Path $PSScriptRoot 'app\src\main'
$tools = Join-Path $AndroidSdk 'build-tools\36.1.0'
$platform = Join-Path $AndroidSdk 'platforms\android-34\android.jar'
$javaBin = Join-Path $Jdk 'bin'
$workParent = Join-Path $PSScriptRoot 'app\build\command-line'
$work = Join-Path $workParent ([Guid]::NewGuid().ToString('N'))
$artifact = Join-Path $project 'artifacts\RaktSetu-debug.apk'

function Invoke-BuildStep {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$([IO.Path]::GetFileName($Program)) exited with code $LASTEXITCODE."
    }
}

foreach ($path in @($platform, (Join-Path $javaBin 'javac.exe'), (Join-Path $tools 'aapt2.exe'))) {
    if (-not (Test-Path -LiteralPath $path)) { throw "Missing tool or Android SDK file: $path" }
}

# SDK batch tools locate Java through JAVA_HOME.
$env:JAVA_HOME = (Resolve-Path -LiteralPath $Jdk).Path
New-Item -ItemType Directory -Path $work -Force | Out-Null
try {
    $res = Join-Path $work 'resources.zip'
    $manifest = Join-Path $work 'AndroidManifest.xml'
    $unsigned = Join-Path $work 'unsigned.apk'
    $aligned = Join-Path $work 'aligned.apk'
    $generated = Join-Path $work 'generated'
    $debugResources = Join-Path $work 'res'
    $classes = Join-Path $work 'classes'
    $dex = Join-Path $work 'dex'
    $classArchive = Join-Path $work 'classes.jar'
    $signed = Join-Path $work 'signed.apk'
    New-Item -ItemType Directory -Path $generated, $classes, $dex -Force | Out-Null

    $appBuild = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'app\build.gradle')
    $appId = [regex]::Match($appBuild, "applicationId '([^']+)'").Groups[1].Value
    $minimum = [regex]::Match($appBuild, 'minSdk (\d+)').Groups[1].Value
    $target = [regex]::Match($appBuild, 'targetSdk (\d+)').Groups[1].Value
    $version = [regex]::Match($appBuild, "versionName '([^']+)'").Groups[1].Value
    $versionCode = [regex]::Match($appBuild, 'versionCode (\d+)').Groups[1].Value
    if (-not ($appId -and $minimum -and $target -and $version -and $versionCode)) {
        throw 'Android package metadata is missing from app/build.gradle.'
    }

    $template = Get-Content -Raw -LiteralPath (Join-Path $source 'AndroidManifest.xml')
    Set-Content -LiteralPath $manifest -Encoding utf8NoBOM -Value ($template.Replace('<manifest ', '<manifest package="' + $appId + '" '))
    Copy-Item -LiteralPath (Join-Path $source 'res') -Destination $debugResources -Recurse
    $debugNetworkConfig = Join-Path $PSScriptRoot 'app\src\debug\res\xml\network_security_config.xml'
    Copy-Item -LiteralPath $debugNetworkConfig -Destination (Join-Path $debugResources 'xml\network_security_config.xml') -Force
    Invoke-BuildStep (Join-Path $tools 'aapt2.exe') @('compile','--dir',$debugResources,'-o',$res)
    Invoke-BuildStep (Join-Path $tools 'aapt2.exe') @('link','-I',$platform,'--manifest',$manifest,'--java',$generated,
        '--min-sdk-version',$minimum,'--target-sdk-version',$target,'--version-name',$version,'--version-code',$versionCode,'--debug-mode','-o',$unsigned,$res)

    $debugConfig = 'package ' + $appId + '; public final class BuildConfig { public static final boolean DEBUG = true; public static final String APP_ORIGIN = ""; }'
    Set-Content -LiteralPath (Join-Path $generated 'BuildConfig.java') -Encoding utf8NoBOM -Value $debugConfig
    $javaFiles = @(Get-ChildItem -LiteralPath (Join-Path $source 'java'),$generated -Recurse -Filter '*.java' | ForEach-Object FullName)
    Invoke-BuildStep (Join-Path $javaBin 'javac.exe') (@('-encoding','UTF-8','--release','17','-cp',$platform,'-d',$classes) + $javaFiles)
    Invoke-BuildStep (Join-Path $javaBin 'jar.exe') @('cf',$classArchive,'-C',$classes,'.')
    Invoke-BuildStep (Join-Path $tools 'd8.bat') @('--lib',$platform,'--min-api',$minimum,'--output',$dex,$classArchive)
    Invoke-BuildStep (Join-Path $javaBin 'jar.exe') @('uf',$unsigned,'-C',$dex,'classes.dex')
    Invoke-BuildStep (Join-Path $tools 'zipalign.exe') @('-p','-f','4',$unsigned,$aligned)

    $signingDir = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.android'
    $key = Join-Path $signingDir 'debug.keystore'
    if (-not (Test-Path -LiteralPath $key)) {
        New-Item -ItemType Directory -Path $signingDir -Force | Out-Null
        # This is the Android SDK's conventional development signing keystore.
        Invoke-BuildStep (Join-Path $javaBin 'keytool.exe') @('-genkeypair','-keystore',$key,'-storepass','android',
            '-alias','androiddebugkey','-keypass','android','-keyalg','RSA','-keysize','2048','-validity','10000',
            '-dname','CN=Android Debug, O=Android, C=US','-storetype','JKS')
    }
    Invoke-BuildStep (Join-Path $tools 'apksigner.bat') @('sign','--ks',$key,'--ks-key-alias','androiddebugkey',
        '--ks-pass','pass:android','--key-pass','pass:android','--out',$signed,$aligned)
    Invoke-BuildStep (Join-Path $tools 'apksigner.bat') @('verify','--verbose',$signed)
    New-Item -ItemType Directory -Path (Split-Path -Parent $artifact) -Force | Out-Null
    Copy-Item -LiteralPath $signed -Destination $artifact -Force
    Get-Item -LiteralPath $artifact | Select-Object FullName,Length
} finally {
    $resolved = (Resolve-Path -LiteralPath $work).Path
    $base = (Resolve-Path -LiteralPath $workParent).Path
    if ([IO.Path]::GetDirectoryName($resolved) -eq $base -and [IO.Path]::GetFileName($resolved) -match '^[a-f0-9]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
