[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/backup-hash.ps1"
$file = (Resolve-Path -LiteralPath $Path).Path
$expected = (Get-Content -LiteralPath "$file.sha256" -Raw).Trim().Split(' ')[0]
if ($expected -ne (Get-StoreBackupHash $file)) { throw 'Backup checksum mismatch.' }
# Only restore into a new disposable instance. No published ports, host mounts or external network.
$name = 'star-restore-' + [guid]::NewGuid().ToString('N')
$id = docker run --detach --network none --name $name --env MYSQL_RANDOM_ROOT_PASSWORD=yes --env MYSQL_DATABASE=rising_star --env MYSQL_USER=verify --env ("MYSQL_PASSWORD=" + [guid]::NewGuid().ToString('N')) mysql:8.0
if ($LASTEXITCODE -or !$id) { throw 'Cannot create isolated restore container' }
try {
    $ready = $false
    for ($attempt=0; $attempt -lt 60; $attempt++) {
        Start-Sleep -Seconds 2
        'SELECT 1' | docker exec -i $id sh -c 'export MYSQL_PWD=$MYSQL_PASSWORD; mysql -h127.0.0.1 -uverify rising_star >/dev/null 2>&1'
        if (!$LASTEXITCODE) { $ready = $true; break }
    }
    if (!$ready) { throw 'Isolated MySQL did not start' }
    docker cp $file "$($id):/tmp/store.sql"
    if ($LASTEXITCODE) { throw 'Copy failed' }
    docker exec $id sh -c 'export MYSQL_PWD=$MYSQL_PASSWORD; mysql -uverify --default-character-set=utf8mb4 rising_star </tmp/store.sql'
    if ($LASTEXITCODE) { throw 'Restore failed' }
    @'
SELECT COUNT(*) AS migrations,MAX(CAST(version AS UNSIGNED)) AS schema_version FROM flyway_schema_history;
SELECT COUNT(*) AS stations FROM billiard_table;
SELECT channel,COUNT(*) AS offers FROM group_package WHERE enabled GROUP BY channel;
SELECT COUNT(*) AS sessions, SUM(actual_amount) AS recorded FROM consumption_order;
SELECT status,COUNT(*) AS refunds FROM refund_order GROUP BY status;
SELECT COUNT(*) AS occupied FROM table_occupancy;
'@ | docker exec -i $id sh -c 'export MYSQL_PWD=$MYSQL_PASSWORD; mysql -uverify rising_star'
    if ($LASTEXITCODE) { throw 'Verification query failed' }
    $errors = @'
SELECT (SELECT COUNT(*) FROM flyway_schema_history WHERE success=0)
 + (SELECT COUNT(*) FROM booking b LEFT JOIN payment_order p ON p.booking_id=b.id WHERE p.payment_no IS NULL OR p.amount<>b.deposit_amount)
 + (SELECT COUNT(*) FROM refund_order r LEFT JOIN payment_order p ON r.payment_no=p.payment_no WHERE p.payment_no IS NULL OR r.amount<>p.amount OR p.booking_id<>r.booking_id);
'@ | docker exec -i $id sh -c 'export MYSQL_PWD=$MYSQL_PASSWORD; mysql -N -uverify rising_star'
    if ($LASTEXITCODE -or $errors -ne '0') { throw 'Restored records require review' }
    Write-Output 'Isolated restore and consistency checks passed.'
} finally {
    docker container rm --force --volumes $id | Out-Null
}
