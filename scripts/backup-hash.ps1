function Get-StoreBackupHash([string]$Path) {
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    $inputStream = [IO.File]::OpenRead($Path)
    try {
        return [BitConverter]::ToString($algorithm.ComputeHash($inputStream)).Replace('-', '')
    } finally {
        $inputStream.Dispose()
        $algorithm.Dispose()
    }
}
