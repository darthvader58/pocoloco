# Changelog

What is new in each version of Pocoloco. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the numbers follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [1.2.0] - 2026-12-28

### Added

- Three new ways to run: a happy trot, a puppy gallop and a proud prance. You can choose one under **Everyday** in the settings, and the run from before is still there as the classic run.
- **Running speed**, also under **Everyday**.
- **How long words stay**, also under **Everyday**: from 5 seconds to 2 minutes.

### Changed

- Poco runs less than half as fast as before, so that you can see the legs move. Long ways no longer make Poco faster.
- Everything Poco says goes away after 30 seconds, or as soon as you click it. Before, each kind of message had its own time. If you are away, news still waits until you are back.
- Poco turns and rolls like a real dog. Before, Poco jumped between a few flat pictures. The new chase after the tail, circles before a nap and victory lap when something is done show Poco from every side, with a back that bends and legs that step.
- Rolling over goes all the way over the back, with paddling legs, and up again on the other side.
- Sniffing keeps the nose on the ground and sweeps it from side to side. Digging and buried treasure begin with a good sniff too, and Poco scoops with one front paw after the other.
- A click on the words of a break reminder only takes them away. To breathe together, click Poco.

### Fixed

- On Linux, **Start when I log in** works for any folder and file name, even with quotes, percent signs or line breaks in it. A line break could have started something else.
- Behind a locked screen Poco really stays quiet. Before, a new trick still drew a picture and could make a sound, and a focus timer kept drawing its clock.
- Running, digging and other repeated movements start and end smoothly. Before, the paws jumped for a moment.
- Damaged settings with far too long texts or lists no longer hold Poco up, and neither does a pipe in place of an agent's file.
- When Poco saves something, a link in place of the new file is no longer followed.
- The start-up test for developers uses a folder with a random name that only you can open.

## [1.1.0] - 2026-12-27

### Added

- Poco keeps watch. The new **Watching** tab in the settings has a switch for each thing, and all of them are off at first.
- Coding agents: besides Claude Code, Poco now watches Codex, Grok Build, Cursor, Gemini CLI, GitHub Copilot CLI, OpenCode and Devin CLI, and says which one is done, has a question or ran into a problem. Warp and any other tool can tell Poco with one short command.
- Long commands: Poco tells you when a command in a terminal ends after 5 minutes or more. You can change the time.
- Busy programs: Poco pants when an app or a command has kept half of the processor cores busy for 10 minutes, and says when it has calmed down. You can change both numbers and leave out programs.
- Docker and Kubernetes, if they run on this computer: Poco tells you when a container crashes, runs out of memory or finishes after a long time, when a job finishes or fails, and when a pod keeps crashing. Poco only asks and never changes anything there.

### Changed

- News waits while you focus or breathe, and stays until you are back if you are away. Several things share one bubble.
- The switch for Claude Code moved to **Watching**. If it was on, it stays on.
- The done dance barks instead of howling, if sound is on.
- The head tilt is new and looks more like a real puppy's: the ears go up first, the head tips over from the neck, and the upper ear flops back down.

### Fixed

- A tilted head keeps its shape in every trick, and the nose and mouth lean along. One cheek used to stick out to the side.

### Removed

- Tug-of-war. It only started when you scrolled with **React to typing** switched on, so hardly anybody ever saw it. Poco no longer notices scrolling at all.

## [1.0.1] - 2026-12-27

### Changed

- Poco is about half as big. Small, medium and large are now 50, 100 and 150 pixels instead of 96, 192 and 288. Poco stays in the same place after the update.
- Poco needs less processor time in everything they do, and draws nothing behind a locked screen.

### Fixed

- Thin lines stay even at every size, and black and white still has exactly two colors.
- The halo of a small Poco is easy to find with the cursor.

## [1.0.0] - 2026-12-27

The first version.

### Added

- Poco, with 51 animations: with you, on their own, small miracles, and helping out.
- Petting, carrying, throwing, playing fetch, and pointing somewhere for Poco to go.
- Reminders to rest, stretch and drink, your own messages, breathing together, and a focus timer.
- Eight coats, your own colors, a pure black and white look, three tails, and a switch for every trick.
- Shortcuts that work in every app.
- Poco thinks along with Claude Code, if you switch it on.
- Downloads for Mac, Windows and Linux.

[Unreleased]: https://github.com/darthvader58/pocoloco/compare/v1.2.0...main
[1.2.0]: https://github.com/darthvader58/pocoloco/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/darthvader58/pocoloco/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/darthvader58/pocoloco/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/darthvader58/pocoloco/releases/tag/v1.0.0
