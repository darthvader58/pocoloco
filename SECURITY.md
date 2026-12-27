# Security

## Reporting a problem

Please do not open a public issue for something that could harm the people who use Poco. Report it with [this private form](https://github.com/darthvader58/pocoloco/security/advisories/new) instead. Only you and the maintainer can read it.

It helps to say:

- what somebody could do with it, and what they need for that
- the steps to see it happen
- your version of Poco and your system

Poco is looked after by one person in their spare time, so an answer can take a few days. You will hear whether it is a problem, what happens next, and when a fixed version is out. If you like, you are named in the release notes.

## Which versions are looked after

Only the [newest one](https://github.com/darthvader58/pocoloco/releases/latest). Poco never goes online and so cannot tell you about updates. To hear about new versions, choose **Watch**, **Custom**, **Releases** on [the project's page](https://github.com/darthvader58/pocoloco).

## What Poco promises

A way around any of these is a security problem:

- **Poco never goes online.** Every network request is blocked in the app itself. If you switch on Docker or Kubernetes, Poco only asks the ones on this computer, and only reads.
- **Poco does not keep what you type.** With **React to typing, and share keys with other apps** switched on, Poco counts taps. It only looks at which key it was while the two shortcut keys are held.
- **Poco only changes files of its own**, with one exception. For each coding agent that you switch on, Poco adds a few hooks to that agent's settings, and takes them out again when you switch it off. A file that also holds your own settings is copied first. The README lists [every file](README.md#poco-keeps-watch).
- **Poco only watches what you switch on.** Poco sees the names of running programs, but not what was typed after them, and never stops a program.
- **Settings and animations are only data.** Opening one can never run a program.

Your computer's warning when you open Poco for the first time is not a security problem. It appears because Poco has no paid certificate. The README explains [how to open Poco](README.md#opening-poco-for-the-first-time).

## Checking a download

Only download Poco from [the releases page](https://github.com/darthvader58/pocoloco/releases). GitHub shows a SHA-256 checksum next to each file. Compare it with that of your download:

```sh
shasum -a 256 Pocoloco-mac-arm64.dmg            # Mac
sha256sum Pocoloco-linux-amd64.deb              # Linux
Get-FileHash Pocoloco-win-x64.exe               # Windows, in PowerShell
```
