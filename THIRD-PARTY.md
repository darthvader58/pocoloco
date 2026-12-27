# Software inside Pocoloco

Pocoloco itself is under the [AGPL-3.0](LICENSE). It includes the work of others:

| Software | What it does | License |
|---|---|---|
| [Electron](https://github.com/electron/electron) with Chromium and Node.js | Windows and pages | MIT and others. The full texts come with the app, as `LICENSE.electron.txt` and `LICENSES.chromium.html` |
| [uiohook-napi](https://github.com/SnosMe/uiohook-napi), © 2020 Alexander Drozdov | Connects Poco to libUIOHook | MIT |
| [libUIOHook](https://github.com/kwhat/libuiohook), © 2006–2023 Alexander Barker | Hears keys, clicks and scrolling, if you allow it | [LGPL-3.0](licenses/lgpl-3.0.txt), which builds on the [GPL-3.0](licenses/gpl-3.0.txt) |
| [node-gyp-build](https://github.com/prebuild/node-gyp-build), © 2017 Mathias Buus | Finds the right version of uiohook-napi | MIT |

libUIOHook is used unchanged, as part of uiohook-napi. To use another version of it, replace `uiohook-napi` in `package.json` and run `npm run package`.
