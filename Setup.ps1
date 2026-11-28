
#requires -Version 5.1
param([string]$GameFolder)
$ErrorActionPreference = 'Stop'


function BE([byte[]]$b,[int]$p) {
    return ([long]$b[$p]*16777216 + [long]$b[$p+1]*65536 + [long]$b[$p+2]*256 + $b[$p+3])
}
function PutBE([byte[]]$b,[int]$p,[long]$v) {
    for ($i=0;$i -lt 4;$i++) { $b[$p+$i]=[byte](($v -shr (24-8*$i)) -band 255) }
}
function Checksum([byte[]]$b,[int]$start=0) {
    [long]$sum=0
    for ($i=$start;$i -lt $b.Length;$i++) { $sum=($sum*65599L+$b[$i]) -band 4294967295L }
    return $sum
}
function Expand-Lz4([byte[]]$b,[int]$size) {
    if ([BitConverter]::ToUInt32($b,0) -ne 0x184d2204) { throw 'Invalid LZ4 frame.' }
    $out=[byte[]]::new($size)
    $flags=$b[4]; $p=7; $w=0
    if ($flags -band 8) { $p+=8 }
    if ($flags -band 1) { $p+=4 }
    while ($true) {
        $h=[BitConverter]::ToUInt32($b,$p); $p+=4
        if (!$h) { break }
        $len=[int]($h -band 2147483647); $end=$p+$len
        if ($end -gt $b.Length) { throw 'Truncated LZ4 block.' }
        if ($h -gt 2147483647) {
            [Array]::Copy($b,$p,$out,$w,$len); $w+=$len; $p=$end
        } else {
            while ($p -lt $end) {
                $token=$b[$p++]; $lit=$token -shr 4
                if ($lit -eq 15) { do { $n=$b[$p++]; $lit+=$n } while ($n -eq 255) }
                [Array]::Copy($b,$p,$out,$w,$lit); $p+=$lit; $w+=$lit
                if ($p -eq $end) { break }
                $distance=[BitConverter]::ToUInt16($b,$p); $p+=2
                $match=$token -band 15
                if ($match -eq 15) { do { $n=$b[$p++]; $match+=$n } while ($n -eq 255) }
                $match+=4
                if ($distance -eq 0 -or $distance -gt $w -or $w+$match -gt $size) { throw 'Invalid LZ4 match.' }
                $origin=$w-$distance; $available=[int]$distance
                while ($match -gt 0) {
                    $count=[Math]::Min($available,$match)
                    [Array]::Copy($out,$origin,$out,$w,$count)
                    $w+=$count; $match-=$count; $available+=$count
                }
            }
        }
        if ($p -ne $end) { throw 'Invalid LZ4 block boundary.' }
        if ($flags -band 16) { $p+=4 }
    }
    if ($w -ne $size) { throw 'Incorrect LZ4 output length.' }
    return ,$out
}


function Build-Archives($Stock, $Candidate, $PatchPath) {
    $patch = Get-Content -LiteralPath $PatchPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($patch.version -ne 1 -or $patch.records.Count -ne 7) { throw 'Invalid mod patch.' }

    $index = [IO.File]::ReadAllBytes((Join-Path $Stock 'data_bin.toc'))
    $data = [IO.File]::OpenRead((Join-Path $Stock 'data_bin_0.dat'))
    try {
        $output = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $Candidate 'data_bin_0.dat')))
        try {
            $data.CopyTo($output.BaseStream)
            $reader = [IO.BinaryReader]::new($data)
            $resource = 0
            foreach ($entry in $patch.records) {
                $resource++
                Write-Host "Building resource $resource of $($patch.records.Count)..."
                $record = [int]$entry.record
                $size = [int]$entry.size
                $header = [byte]$entry.headerChecksum
                if ($record -lt 24 -or $record -gt $index.Length - 24 -or
                    $size -le 0 -or $size -gt 67108864 -or !$entry.edits.Count) {
                    throw 'Invalid patch record.'
                }

                $offset = (BE $index $record) * 4294967296L + (BE $index ($record + 4))
                $length = BE $index ($record + 8)
                if ($length -lt 7 -or $length -gt 67108864 -or $offset -gt $data.Length - $length) {
                    throw 'Invalid archive range.'
                }
                $data.Position = $offset
                $frame = $reader.ReadBytes([int]$length)
                if ($frame.Length -ne $length) { throw 'Truncated archive frame.' }
                $original = Expand-Lz4 $frame (BE $index ($record + 12))

                $modified = [byte[]]::new($size)
                $written = 0
                foreach ($edit in $entry.edits) {
                    if ($null -ne $edit.offset) {
                        $from = [int]$edit.offset
                        $count = [int]$edit.length
                        if ($from -lt 0 -or $count -le 0 -or $count -gt $size - $written -or
                            $from -gt $original.Length - $count) { throw 'Invalid patch copy range.' }
                        [Array]::Copy($original, $from, $modified, $written, $count)
                        $written += $count
                        continue
                    }
                    if (!$edit.literal.Count) { throw 'Missing patch literal.' }
                    foreach ($part in $edit.literal) {
                        if ($null -ne $part.text) {
                            $bytes = [Text.Encoding]::UTF8.GetBytes($part.text)
                        } else {
                            $hex = [string]$part.hex
                            if ($hex -notmatch '\A(?:[0-9a-fA-F]{2})+\z') { throw 'Invalid hexadecimal patch literal.' }
                            $bytes = [byte[]]::new($hex.Length / 2)
                            for ($i = 0; $i -lt $bytes.Length; $i++) {
                                $bytes[$i] = [Convert]::ToByte($hex.Substring(2 * $i, 2), 16)
                            }
                        }
                        if ($bytes.Length -gt $size - $written) { throw 'Patch literal exceeds the resource size.' }
                        [Array]::Copy($bytes, 0, $modified, $written, $bytes.Length)
                        $written += $bytes.Length
                    }
                }
                if ($written -ne $size) { throw 'Incomplete patch record.' }

                $stream = [IO.MemoryStream]::new()
                $writer = [IO.BinaryWriter]::new($stream)
                try {
                    $writer.Write([byte[]]@(4, 34, 77, 24, 0x60, 0x50, $header))
                    for ($position = 0; $position -lt $size; $position += 262144) {
                        $count = [Math]::Min(262144, $size - $position)
                        $writer.Write([uint32](2147483648L + $count))
                        $writer.Write($modified, $position, $count)
                    }
                    $writer.Write([int]0)
                    $packed = $stream.ToArray()
                } finally { $writer.Dispose() }

                $position = $output.BaseStream.Position
                PutBE $index $record ($position -shr 32)
                PutBE $index ($record + 4) $position
                PutBE $index ($record + 8) $packed.Length
                PutBE $index ($record + 12) $size
                PutBE $index ($record + 16) (Checksum $packed)
                PutBE $index ($record + 20) (Checksum $modified)
                $output.Write($packed)
            }
        } finally { $output.Dispose() }
    } finally { $data.Dispose() }
    [Array]::Copy([BitConverter]::GetBytes([uint32](Checksum $index 24)), 0, $index, 4, 4)
    [IO.File]::WriteAllBytes((Join-Path $Candidate 'data_bin.toc'), $index)
}

function Find-Game {
    $roots=@("$env:SystemDrive\Steam",(Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Steam'))
    foreach ($key in 'HKCU:/Software/Valve/Steam','HKLM:/SOFTWARE/WOW6432Node/Valve/Steam') {
        $entry=Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
        if ($entry.SteamPath) { $roots+=$entry.SteamPath }
        if ($entry.InstallPath) { $roots+=$entry.InstallPath }
    }
    foreach ($root in @($roots | Select-Object -Unique)) {
        $vdf=Join-Path $root 'steamapps/libraryfolders.vdf'
        if (Test-Path -LiteralPath $vdf) {
            foreach ($match in [regex]::Matches([IO.File]::ReadAllText($vdf),'"path"\s*"([^"]+)"')) {
                $roots+=$match.Groups[1].Value.Replace('\\','\')
            }
        }
    }
    foreach ($root in $roots) {
        $game=Join-Path $root 'steamapps/common/The Surge 2'
        if (Test-Path -LiteralPath (Join-Path $game 'bin/TheSurge2.exe') -PathType Leaf) { return $game }
    }
}
function Assert-Closed {
    if (Get-Process -Name TheSurge2 -ErrorAction SilentlyContinue) { throw 'Close The Surge 2 before continuing.' }
}


function Install-Companions([string]$Folder) {
    $game = (Resolve-Path -LiteralPath $Folder.Trim().Trim('"')).Path
    if (!(Test-Path -LiteralPath (Join-Path $game 'bin/TheSurge2.exe') -PathType Leaf)) {
        throw 'Choose the game folder that contains bin and data_packages.'
    }
    Assert-Closed
    $archives = (Resolve-Path -LiteralPath (Join-Path $game 'data_packages/pc')).Path
    $names = 'data_bin_0.dat', 'data_bin.toc'
    $stock = '61C6F1F956439F13BD2D247D0C8B9113C39EA4B3E8542FB463EABA0A022CD525 1961CA0BE44BDDCE0E9884A69F57ADF700904BA93539F5B8D28D2D8A950E4609'
    $mod = 'E49F8CB6CC7BD39EDBA9FBC25AA1877CF3405315665897D023D32DAA13B18DC4 192A04487F5FD264855190ACD49AE147F4B592917C131AB2DEDB3FFE51E91694'
    function Get-ArchiveHashes($Directory) {
        $hashes = foreach ($name in $names) {
            (Get-FileHash -LiteralPath (Join-Path $Directory $name) -Algorithm SHA256).Hash
        }
        $hashes -join ' '
    }

    $lockPath = Join-Path $archives '.robot-companions-powershell-lock'
    $lock = [IO.FileStream]::new($lockPath, 'OpenOrCreate', 'ReadWrite', 'None', 1, 'DeleteOnClose')
    try {
        $before = Get-ArchiveHashes $archives
        if ($before -eq $mod) {
            Write-Host 'Robot Companions is already installed.'
            return
        }
        if ($before -ne $stock) {
            throw 'Setup needs the original archives from the supported game build. Verify game files in Steam and try again.'
        }

        $stage = Join-Path $archives ('.robot-companions-stage-' + [Guid]::NewGuid().ToString('N'))
        $candidate = Join-Path $stage 'candidate'
        $previous = Join-Path $stage 'previous'
        $keepStage = $false
        try {
            [void][IO.Directory]::CreateDirectory($candidate)
            [void][IO.Directory]::CreateDirectory($previous)
            Build-Archives $archives $candidate (Join-Path $PSScriptRoot 'source/archive-edits.json')
            if ((Get-ArchiveHashes $candidate) -ne $mod) { throw 'The generated archives failed verification.' }
            Assert-Closed
            if ((Get-ArchiveHashes $archives) -ne $stock) { throw 'The game archives changed during setup.' }

            try {
                foreach ($name in $names) {
                    [IO.File]::Replace((Join-Path $candidate $name), (Join-Path $archives $name), (Join-Path $previous $name))
                }
                if ((Get-ArchiveHashes $archives) -ne $mod) { throw 'The installed archives failed verification.' }
            } catch {
                $keepStage = $true
                try {
                    foreach ($name in $names) {
                        $original = Join-Path $previous $name
                        if ([IO.File]::Exists($original)) {
                            [IO.File]::Copy($original, (Join-Path $archives $name), $true)
                        }
                    }
                    if ((Get-ArchiveHashes $archives) -ne $stock) { throw 'Recovery verification failed.' }
                    $keepStage = $false
                } finally {
                    if ($keepStage) { Write-Warning "Recovery copies are in $previous. Verify the game files in Steam." }
                }
                throw
            }
        } finally {
            if (!$keepStage) {
                foreach ($directory in $candidate, $previous) {
                    if ([IO.Directory]::Exists($directory)) {
                        foreach ($name in $names) { [IO.File]::Delete((Join-Path $directory $name)) }
                        [IO.Directory]::Delete($directory)
                    }
                }
                if ([IO.Directory]::Exists($stage)) { [IO.Directory]::Delete($stage) }
            }
        }
    } finally { $lock.Dispose() }
    Write-Host 'Installed Robot Companions.'
}

if ($MyInvocation.InvocationName -ne '.') {
    if (!$GameFolder) {
        $found = Find-Game
        if ($found) {
            $GameFolder = Read-Host "Press Enter to use $found, or paste another path"
            if (!$GameFolder) { $GameFolder = $found }
        } else {
            $GameFolder = Read-Host 'Paste the game folder path'
        }
    }
    if (!$GameFolder) { throw 'Choose a game folder.' }
    Install-Companions $GameFolder
}
