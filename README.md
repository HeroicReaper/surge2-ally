# The Surge 2 Robot Companions v1.0.0

Summon a four-legged Perimeter Guardian or a CREO Advanced Android using two
separate drone modules. Both companions follow you and fight using their
existing attacks and stats.

## Install

1. Close The Surge 2 and extract the entire ZIP into a new folder.
2. Open Windows PowerShell in that folder and run .\Setup.ps1
3. Press Enter to accept the detected Steam folder, or paste your game folder
   when prompted. Wait for "Installed Robot Companions" before starting the game.

The installer uses Windows PowerShell 5.1 or newer. It patches clean Steam
archives for the Metropolis MS31 build, Git build number 1580915673 in
build_info. The installer checks both archives before replacing them and
needs room for an additional copy of those files during installation.

If PowerShell says scripts are disabled, review Setup.ps1, then use
Set-ExecutionPolicy -Scope Process RemoteSigned in the same window.
If your trusted download is marked as an Internet file, you can use
Unblock-File -LiteralPath .\Setup.ps1 after reviewing it.
Microsoft documentation
https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_execution_policies?view=powershell-5.1

## Use the companions

- Fire the Laspistol once with ammo loaded if the Beacons are missing.
- Use the Guardian Beacon or Android Beacon in your Drone Modules Inventory to summon that companion.
- Use the same Beacon nearby to dismiss the companion or from farther away
  to recall it. Use it again to summon a defeated companion.
- A companion that gets stuck while following can recall automatically.

## Restore the original game files

In Steam, right-click The Surge 2, choose Properties, then Installed Files,
then Verify integrity of game files. Keep a pre-mod save if you want to
resume without the custom modules.

## Source

Setup.ps1 is the PowerShell installer. source/archive-edits.json lists the
copy ranges and inserted data for seven archive resources. Text is stored
as text where possible. Hexadecimal values represent binary game data.
The original JavaScript archive and gameplay builders, including the Lua
templates, are in source/. They are included for reference. Setup uses the
JSON file at install time.
