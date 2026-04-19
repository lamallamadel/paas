# PaaS CLI installer for Windows (PowerShell)
# Usage: irm https://raw.githubusercontent.com/lamallamadel/paas/master/cli/install.ps1 | iex

$ErrorActionPreference = "Stop"

$Repo = "lamallamadel/paas"
$InstallDir = if ($env:PAAS_INSTALL_DIR) { $env:PAAS_INSTALL_DIR } else { "$env:USERPROFILE\.paas\bin" }

function Get-Arch {
    $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture
    switch ($arch) {
        "X64"   { return "amd64" }
        "Arm64" { return "arm64" }
        default { throw "Unsupported architecture: $arch" }
    }
}

function Main {
    $os = "windows"
    $arch = Get-Arch
    Write-Host "Detected: ${os}/${arch}"

    # Get latest release tag
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest"
    $tag = $release.tag_name
    Write-Host "Latest release: $tag"

    $version = $tag.TrimStart("v")
    $url = "https://github.com/$Repo/releases/download/$tag/paas_${version}_${os}_${arch}.zip"
    Write-Host "Downloading: $url"

    $tmpDir = New-Item -ItemType Directory -Path (Join-Path $env:TEMP "paas-install-$(Get-Random)")
    try {
        $zipPath = Join-Path $tmpDir "paas.zip"
        Invoke-WebRequest -Uri $url -OutFile $zipPath

        Expand-Archive -Path $zipPath -DestinationPath $tmpDir -Force

        New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
        Move-Item -Path (Join-Path $tmpDir "paas.exe") -Destination (Join-Path $InstallDir "paas.exe") -Force

        Write-Host "Installed: $InstallDir\paas.exe"

        # Add to user PATH if not present
        $userPath = [Environment]::GetEnvironmentVariable("PATH", "User")
        if ($userPath -notlike "*$InstallDir*") {
            [Environment]::SetEnvironmentVariable("PATH", "$InstallDir;$userPath", "User")
            Write-Host "Added $InstallDir to user PATH."
            Write-Host "Restart your terminal for PATH changes to take effect."
        }

        Write-Host ""
        Write-Host "Run 'paas setup' to complete initialization."
        Write-Host "Then try 'paas version' to verify."
    }
    finally {
        Remove-Item -Path $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Main
