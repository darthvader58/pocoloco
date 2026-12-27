# Helping Poco

Ideas, bug reports and new tricks are all welcome.

## Getting started

You need [Node.js](https://nodejs.org) 24.

```sh
npm install
npm start          # runs Poco
npm test           # quick tests, about 2 seconds
npm run check      # checks the types
npm run smoke      # runs the real app with a pretend person, about half a minute
npm run package    # builds the installers for your system
```

`npm run smoke` shows a few Pocos running around on your screen. That is normal.

## Where things are

- `clips/` holds the animations, one text file each. Start with [the guide](docs/make-an-animation.md).
- `src/core/` is Poco: drawing, moving and deciding. It never touches the computer, so it is easy to test.
- `src/main/` is the app around Poco: windows, keys, settings and files.
- `src/renderer/` holds the pages: Poco, the speech bubble and the settings.
- `tools/` draws the icon, the pictures in the README and contact sheets of the animations.

## Before you open a pull request

- `npm test`, `npm run check` and `npm run smoke` pass.
- A fix comes with a test that failed before it.
- Poco stays offline. Nothing may open a connection.
- Everything is your own work. Please do not copy code or art from other pets.
- Pictures help. `npm run sheet -- clips your-trick` draws one for you.

## License of your work

By contributing, you agree that your work is released under the [AGPL-3.0](LICENSE), and that the maintainer may also release it under other licenses. You keep your copyright.
