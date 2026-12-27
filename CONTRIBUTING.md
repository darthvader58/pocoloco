# Helping Poco

Thank you for wanting to help. You do not need to be a programmer: a good bug report or a funny idea is worth just as much.

| You would like to | Start here |
|---|---|
| Report something odd | [Something is odd](https://github.com/darthvader58/pocoloco/issues/new?template=bug.yml) |
| Suggest something | [An idea](https://github.com/darthvader58/pocoloco/issues/new?template=idea.yml) |
| Make a new trick | [Make your own animation](docs/make-an-animation.md) |
| Fix or build something | [Your first change](#your-first-change) |
| Report a security problem | [Privately, please](SECURITY.md) |

Everybody who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## What fits Poco

- **Poco stays offline.** Nothing may open a connection, not even to look for updates.
- **Poco is kind.** No guilt, no nagging, nothing that gets in the way of work.
- **Poco is yours.** What moves, sounds or interrupts can be switched off.
- **Everything is your own work.** Please do not copy code or art from other pets.
- **Few new packages.** Each one is something to trust and to keep up to date, so please ask first.

A small fix or a new trick can go straight into a pull request. For anything bigger, please open an issue first, so that you do not build something that does not fit.

## Your first change

You need [Node.js](https://nodejs.org) 24 and a Mac, Windows or Linux computer.

1. [Fork](https://github.com/darthvader58/pocoloco/fork) the project and get your copy:

   ```sh
   git clone https://github.com/YOUR-NAME/pocoloco.git
   cd pocoloco
   npm install
   npm start
   ```

2. Make a branch with a name that says what it is about, such as `sneaky-look`.
3. Change something. For a fix, first write a test that fails because of the bug.
4. Run the checks:

   ```sh
   npm test           # quick tests, a few seconds
   npm run check      # checks the types
   npm run smoke      # runs the real app with a pretend person, about half a minute
   ```

   `npm run smoke` shows a few Pocos running around on your screen. That is normal.

5. Open a pull request against `main`, and tick the box about the [contributor agreement](CLA.md).

### What GitHub checks

| Check | What it does | Takes about |
|---|---|---|
| **Contributor agreement** | looks for the ticked box | a few seconds |
| **Types and quick tests** | the same as `npm run check` and `npm test`. If you made or changed a trick, it also draws pictures of it, which you find under **Details**, **Summary** | a minute |
| **Real app** | starts Poco on Mac, Windows and Linux, with a pretend person, before and after packaging | three minutes |

All of them have to pass before a change can get in. For your very first pull request, the maintainer has to start them, so do not worry if nothing happens at once. If a check fails and you cannot see why, just ask in the pull request.

CodeRabbit, an automatic reviewer, may leave comments as well. Those are suggestions. If you disagree with one, say why, and that is fine.

### Two more commands

`npm run sheet -- clips your-trick` draws a picture of a trick, and `npm run package` builds the installers for your system.

## Where things are

- `clips/` holds the animations, one text file each.
- `src/core/` is Poco: drawing, moving and deciding. It never touches the computer, so it is easy to test.
- `src/main/` is the app around Poco: windows, keys, settings and files.
- `src/renderer/` holds the pages: Poco, the speech bubble and the settings.
- `test/` holds the quick tests. The big one, which runs the real app, is `src/main/smoke.ts`.
- `tools/` draws the logo, the icon, the pictures in the README and contact sheets of the animations.

## How we write

- **Code** looks like the code around it. Names say what something is, and comments say why it is there.
- **Words that people read** are short and plain. Poco is "they", never "he", "she" or "it".
- **Commits** start with what they are, then say what they do: `fix: let go of the ball when the screen changes`. We use `feat`, `fix`, `perf`, `docs`, `test` and `chore`.
- **One pull request, one topic.** Two small ones are easier to look at than a big one.
- **AI tools** are fine. You still need to understand what you send, have tried it out, and answer questions about it yourself.

## What happens next

Poco is looked after by [darthvader58](https://github.com/darthvader58) in their spare time, so an answer can take a while. A friendly reminder after two weeks is welcome.

The maintainer decides what goes in. If something does not fit, you will hear why. Once your change is in, it is part of the next version, and the [changelog](CHANGELOG.md) says so.

## License of your work

You keep the copyright of what you contribute. The [contributor agreement](CLA.md) explains what you allow, and you accept it by ticking a box in your pull request. In short:

- Your work is released under the [AGPL-3.0](LICENSE), like the rest of Pocoloco, and that version stays free and open source.
- The maintainer may also release it under other licenses, including ones that are not open source.
- It is your own work, or you have the right to pass it on under these terms.

## Releasing a new version

For the maintainer:

1. In a pull request, raise the version with `npm version patch --no-git-tag-version` (or `minor`, if there is something new), and move the entries under "Unreleased" in the [changelog](CHANGELOG.md) to the new version. Nothing gets into `main` without passing the checks, not even from the maintainer.
2. Merge it. Once the checks on `main` have passed as well, add a tag such as `v1.2.3` and push it. GitHub builds all downloads and keeps them as a draft.
3. Download the files, try them, write the release notes, and publish the draft.
