# Contributing

Thanks for helping. Suggestions are welcome as GitHub issues; code changes as pull requests.

By contributing you agree that your contribution is licensed under the project's licence, the GNU General Public License v3.0 or later. Please keep the copyright header at the top of `engine.js`.

## How it works

`engine.js` is one plain JavaScript file with no build step. It holds no game logic of its own:

1. The bookmark loads `version.js`, then the exact release it names (`engine.js` at that commit), from this repository via jsDelivr.
2. `engine.js` loads the released [18xx-JNNstats](https://github.com/mvhjim/18xx-jnnstats) code as a library through its versioned interface, JNN-API (see its `docs/API.md`), and uses the site's own rules engine.
3. For the current step it asks the rules engine which moves are allowed, builds each one as the action the site expects, and tries a chosen move on a copy of the game before showing what it changes.
4. A move is sent to 18xx.games only when sending is switched on, it is your move, and you confirm. The request is the same one the 18xx.games page sends.

## Code style

- Plain JavaScript (ES5 style with `var` and `function`), no build step, so the file in the repository is exactly the file the bookmark runs.
- Formatted with [Prettier](https://prettier.io) using the settings in `.prettierrc.json`: `npx prettier --write engine.js`. Formatting changes only the layout, never the program.
- Every function starts with a one-line comment saying what it does (a group of small helpers shares one comment), and the top of the file has a map of its sections.
- Text a player reads is plain British English and uses the game's own words. The tools are written **JNN-Engine** and **18xx-JNNstats**.
- Never send anything the user has not confirmed, and never send anything to a site other than 18xx.games.

## Testing a change

`tests/run.js` is a console script: on an 18xx.games page it loads the engine, replays finished games of the tested titles and checks that every real move was among the options offered and that every offered choice is accepted by the rules (on a copy; nothing is sent). See [README.md](README.md#tests). Please keep game numbers and player names out of the repository.

## Releasing

1. Update `VERSION` at the top of `engine.js` and add an entry to `CHANGELOG.md`.
2. Commit and push to `main`.
3. Make a second, tiny commit that sets `window.__jnnEngineLatest` and `window.__jnnEngineSha` in `version.js` to the new version and the **full** 40-character hash of the commit from step 2, and push it. Bookmarks then load exactly that release.
