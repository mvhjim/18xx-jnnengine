# Changelog
All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [0.9.0] - unreleased (test branch)

### Added
- **Play on an Android phone in Chrome.** On a touch screen the bookmark no longer opens a separate window: JNN-Engine covers the 18xx.games page instead, with a **✕ Close** button that takes you back to the page.
  - Why: phones pause pages in background tabs, and the game page is what brings in the live moves.
  - On a computer nothing changes.
  - **Make the bookmark again** from [bookmarklet.txt](bookmarklet.txt) to get this. Older bookmarks keep working on a computer.
- **Touch support on the map.** Pinch to zoom; tap a hex for details (pointing only works with a mouse).
- **Bigger buttons on touch screens.** On a narrow screen the header scrolls away with the page, and Close stays in the corner.
- **Long move groups are folded.** A group with many moves (a stock round with 14 bids, or 9 ways to sell) shows the first 6, and the rest open with **N more**. The board is then not pushed far down on a phone or tablet. An opened group stays open when the window redraws.
- **An amount and its button form one pill** (bids, prices), so it is clear which box belongs to which move.
- **Tablets:** in portrait, the same single column as phones; in landscape, the two columns from the computer, with the board next to the moves.
- **Starting a company: one row per company with a price menu.** In 1862 a stock round could offer over 300 *Start* buttons (every company at every price); now it is one row per company.
- **Laying a tile on a phone:** after you pick a tile, the board scrolls into view, and the turn / *Lay this tile* / *Cancel* buttons become a bar at the bottom of the screen. You see the tile and its buttons together.
- **Nothing sticks out of a phone screen.** Long move names (private companies sold between players) now wrap, and a hex's details box always stays inside the map. Checked automatically at 25 positions across the five tested titles, with the confirm box, tile picker, ghost tile, hex details and problem report opened at each.
- **The live cards of 18xx-JNNstats, when its window is not open** (always so on a phone). These need 18xx-JNNstats 0.39.0; with an older release they are simply left out.
  - **Since your last turn:** everything that happened after your own last move, newest first. On a narrow screen this comes first; on a wide screen, after the moves.
  - **Watch-outs.**
  - **The stock round helper** (in stock rounds).
  - **The threat radar.**
  - **The game-end clock.**
- **On a phone the header leaves room for the Close button.**
- **Catches up when the screen comes back on.** The window fetches the game as soon as the page is visible again, instead of waiting for the next backup check (up to a minute).

## [0.8.5] - 2026-12-08 (beta)

### Changed
- **Untested titles say *View only* at the top.** Instead of the sending switch, the header shows an orange label: moves are never sent in this title. Before, this was only a line of small print under the moves and in the footer.

## [0.8.4] - 2026-12-08 (beta)

### Fixed (found while preparing the first real moves)
- **Your own 18xx.games page now shows a move you send from JNN-Engine at once.**
  - JNN-Engine sent moves with the page's own client id, as the page itself does.
  - But the page ignores live updates that carry its own id, because it assumes it made those moves itself. So the move reached the server and the other players, but your own page kept showing the old position until reloaded.
  - JNN-Engine now uses an id of its own, like a second browser tab, so the page applies the move like anyone else's.
- **1846: a company forced to buy a train is now offered every train variant the rules allow,** not only the cheapest one. For example, an Erie with too little cash could buy a 7/8 instead of a 6, with the president paying the rest. Most titles do allow only the cheapest train, and JNN-Engine now asks the rules engine which rule applies. Found by the regression test on a finished 1846 game: 364 of 365 moves were offered, and this purchase was the missing one.
- **A dropped connection while sending is no longer reported as "nothing changed".** The move may or may not have reached the server, so the message now says *Maybe not sent*: look at the game log before sending it again.

- **Boxes no longer vanish when the game moves.** The window redraws itself whenever anyone moves, and that used to remove any open box with it: the move you were reading, the answer after sending (including *Not sent* or *Maybe not sent*), or a problem report you were typing. Open boxes now stay.
- **A preview that went out of date can no longer be sent.** If the game changes while the confirm box is open, the box says so, and Send is switched off: close the box and choose again. Before, Send checked the move against the new position and could send it even though the box showed what it would have done before.
- **While a move is being sent, Cancel waits for the answer,** so you always see whether it went through.

### Added
- **Esc closes the confirm box,** except while a move is being sent.

### Changed
- **Code made easier to read; nothing changes for players.**
  - The file is formatted with Prettier. A parser check confirms the program is exactly the same.
  - Every function has a one-line comment, and the top of the file has a map of its sections.
  - Section titles describe what they hold instead of internal work-package codes.
  - An unused table is removed.
- 18xx-JNNstats is called by its real name everywhere (it was "JNN-stats" in places).
- New `CONTRIBUTING.md`: how the code works, its style, testing and releasing.

## [0.8.3] - 2026-12-07 (beta)

### Changed
- **Routes follow the track.** *Find the best routes* draws each route over the real track inside each tile, curves included, the way the tiles lie on the board, with its stops marked. It used to draw straight lines from hex to hex.
- **"What does each tile earn" no longer freezes the window.** It checks one tile layout at a time and pauses in between, so the window stays usable and the numbers appear on the tiles as they come. The button turns into **■ Stop** while it runs. Turns of a tile that give exactly the same track are checked only once, which saves time on symmetric tiles.

### Checked before the first real moves
- The request JNN-Engine sends is the same as the one the 18xx.games page sends: same address, same JSON format, the move written the same way (including the automatic follow-up actions the rules add), and the same client id.
- All 610 moves of a live 1817 game, rebuilt the way JNN-Engine builds them, came out identical to what the site stored. That covers 17 kinds of move, including bids, shares, shorts, loans, mergers, conversions, tiles, stations, routes, trains and dividends.
- The [beta guide](docs/BETA.md) has a checklist for the first real moves.

## [0.8.2] - 2026-12-02

From the first 1817 game played with it.

### Fixed
- **A window that quietly stopped following the game:** when the 18xx.games page was reloaded or closed, the JNN-Engine window kept showing the last position, and its buttons did nothing. It now says *Updates paused* in a red bar, greys out, and stops taking clicks until you click the bookmark again.
- **Settings without JNN-stats:** with JNN-stats closed there was no way to choose *I am* or turn on Learning mode, and the window pointed to a ⋯ menu that was not there. Both are now at the top of the window, shared with JNN-stats. With JNN-stats open they stay in JNN-stats.
- **Board far down in a narrow window:** in a narrow window the board came after the players, companies and explanations. It now comes right after the moves.

## [0.8.1] - 2026-12-02 (beta)

From a last check before playing.

### Fixed
- **The bookmark could load an old JNN-Engine for hours after a release:** the CDN kept serving an old copy of the latest code even after it was told to refresh. The bookmark now reads the small version file first and loads exactly that release, which never goes stale. **Make the bookmark again from [bookmarklet.txt](bookmarklet.txt)**. Older bookmarks also switch to the current release by themselves once they get this version.
- **No more freeze after each move:** the working copy of the game (for the map, tile and station choices) was replayed from the start after every move, about 2.5–4 seconds on a long game. It now follows new moves one by one (about 0.05 seconds).
- Buttons under the ghost tile no longer wrap onto two lines in a narrow window.

### Checked
- Light and dark theme; the map during a stock round (no outlines, details on hover) and at the end of a game; the ghost tile keeps its tile and turn through a redraw; no errors.

## [0.8.0] - 2026-12-02 (beta)

The rest of the map tranche.

### Added
- **Your company's network:** while a company operates, the map dims every hex it cannot reach with its track and rings the hexes with its stations. Switch it off and on with *🕸 network* above the map.
- **Hex details:** point at any hex for its name, tile, what each city, town or off-board area pays (by phase), the stations in each city and free spots, spots kept for a company's home, what building there costs, whether you can build there now and whether the company can reach it. Click a hex to keep the details open.
- **Distances in hexes:** in the details of a hex, *📏 Distances from here* numbers every hex by how many hexes away it is, as far as the longest H train in the game (The Old Prince 1871, 1849) or 6. Remove them with the *from …* button above the map.
- **Readable stations:** when you zoom in, each city shows the letters of the companies with a station there, so it does not depend on colour alone.

## [0.7.0] - 2026-12-02 (beta)

A map tranche, after a fresh check before learning The Old Prince 1871.

### Added
- **One large map you click on.** The Board is now the map you build on: the possible hexes are outlined on it (no more small second map), and it shows the **track already laid**, **town and city names**, **what each stop pays** (e.g. 20 or 20/80) and **terrain costs** (≈ water, ▲ mountains). Names and values appear as you zoom in. Beside JNN-stats, the same map appears in the moves panel when you build or run trains.
- **Zoom and pan:** scroll on the map to zoom where the mouse is, drag to move, + / − / Fit buttons. Picking a hex in the list zooms to it. The view is kept when the window redraws.
- **Ghost tile:** pick a tile and it appears on the map where it would go. Turn it with ⟲ ⟳, the arrow keys or R; Enter lays it (you still see what happens before anything is sent), Esc cancels. One button per tile instead of one per way of turning it.
- **What a tile earns:** 💰 *This way* works out, with the site's own route finder on a copy, how much more the company's best routes would earn this round with the tile on the map turned as shown (about 15 seconds); *💰 What does each tile earn this round?* tries every tile and every way to turn it and marks the best (a few minutes on a big map). A quick search can miss a gain, so a tile never shows a loss.
- **Routes on the map:** *Find the best routes* draws each train's route on the map in its own colour with its revenue, and zooms to them.

### Checked
- Fresh sweep of a whole finished Old Prince game (48 points: auction, stock rounds, splits and their choices, tiles, stations, routes, dividends, trains, buying a private company, game over): no errors, no broken texts, no empty panels. Side by side with JNN-stats: no overflow, lean view correct.

## [0.6.3] - 2026-11-16 (beta)

### Fixed
- After a jsDelivr outage the CDN kept answering "not found" for the short version code of the latest JNN-stats, so JNN-Engine could not start. JNN-Engine now uses full version codes and, if a version still cannot be loaded, tries the known-good one and then the latest, instead of stopping.

## [0.6.2] - 2026-11-16 (beta)

### Added
- **Working beside JNN-stats.** When the JNN-stats window is open, JNN-Engine shows only what you need to act (the moves, and the board when you build); the board, stock market, players, companies and explanations stay in JNN-stats, so nothing is shown twice. Opened alone, JNN-Engine shows everything as before. It switches by itself when JNN-stats is opened or closed.
- **⇆ Arrange side by side** (in the header when JNN-stats is open): JNN-Engine on the left half of the screen, JNN-stats on the right. The first time, JNN-Engine opens on the left half by itself; after that it opens where you last put it.
- **The map picker shows the track already on the board**, so you can see what a new tile connects to.

### Fixed (edge-case review of the five tested titles)
- Tile drawings: sharp curves were drawn as small loops; tiles with several cities showed only one (now placed by their own exits, e.g. 1846 Chicago); towns and other stops were missing on some tiles (1862); narrow gauge (dashed) and dual gauge are now told apart from standard track (1849: Kingdom of the Two Sicilies); the tile number is readable.
- A live refresh could replace a test preview (testing only).

### Needs 18xx-JNNstats 0.37.4
JNN-stats 0.37.4 lists the possible moves only in JNN-Engine while it is open, and points to it in *Your turn, explained*.

## [0.6.1] - 2026-11-16 (beta)

From a UX and completeness review before learning The Old Prince 1871.

### Added
- **Every legal move is offered, also those that are rarely wise.** Learning mode only adds explanations; it never hides a move. New:
  - The Old Prince 1871: offering a private company for auction, splitting a company (and the choices that follow), and the Hunslet's train purchase.
  - **Buying a private company** for a company (all titles), with the price between the rules' limits.
  - **Bankruptcy**, at the end of the list under *Last resort*, only when the rules would accept it, and with a ⚠ warning that needs the tick before it can be sent.
- The self-test now also lists move types JNN-Engine does not make (none left in the tested games).
- Map moves: the possible hexes are also listed as buttons, and when only one hex is possible its tiles open right away.

### Changed
- **On a narrow window (side by side with JNN-stats) the moves come first**, above the board; the long *Your turn, explained* card moved to the end.
- **Looks like JNN-stats:** the same buttons, chips and table text size (tables were larger before), so the two windows read as one.
- Explanations in Learning mode are shown once per kind of move, and *Pass* is explained for the round you are in (auction, stock or operating round).
- A private company exchanged for a share is labelled as an exchange; private company stations follow the power's own rules (for example a second station in Chicago with the C&WI).
- Texts that only make sense in JNN-stats (the ⋯ menu, "make the move on the 18xx.games page") are left out in JNN-Engine.

### Test results
Every real move found in 1846 (388), The Old Prince 1871 (564 and 633) and 1849: Kingdom of the Two Sicilies (614, including a bankruptcy); sample replays 10 of 10.

## [0.6.0] - 2026-11-16 (beta)

### Added
- **Automatic tests on copies of real games (tranche J7):** [tests/run.js](tests/run.js) checks finished games in two ways: every real move was among JNN-Engine's choices, and every choice JNN-Engine offers at 8 positions per game is accepted by the rules engine. It only reads and pauses between games to go easy on the server, and keeps running in a hidden browser window.
- **Beta:** a *Copy a problem report* button at the bottom of the window (version, title, round, step, settings and recent errors; the game number only if you tick it), and a [guide for testers](docs/BETA.md).
- Tile choices show the hex's terrain cost (the most the lay can cost; some titles charge less for some tiles).

### Fixed (found by the new tests)
- Trains a company cannot pay for were offered. Now: offered only when it must buy one and the president may help (and then only the cheapest); a train above the company's cash that it could raise money for (1817 loans) is offered with a note.
- Stations in cities the company is not connected to are marked as such (a home station needs no connection; titles such as 1862 have their own rules for London).
- 1817: no tile offered on a mine; a bridge company is not offered a hex that already has a bridge.
- 1862: the G Hudson dividend is offered only when the rules allow it.

### Test results
10 finished games (1817 3, 1846 1, 1862 2, The Old Prince 1871 2, 1849: Kingdom of the Two Sicilies 2): every real move found (6,507 of 6,507), sample replays 10 of 10 in each game, and every offered choice accepted, apart from the kinds the 18xx.games page also offers and checks only when the move is made (a tile that adds no new track, a station without a connection, a tile lay or train the company cannot pay for yet), which JNN-Engine marks where it can.

## [0.5.0] - 2026-11-16

### Added
- **Warnings before risky moves (tranche J6).** The confirmation now lists what a move changes that is easy to miss, worked out by comparing the game before and after the move on a copy: a phase change, trains that rust (and a company left with no train), presidencies that change hands, share prices that rise or fall, a company entering the acquisition or liquidation zone, new loans and the interest they cost, reaching or going over the certificate limit, debt, and your own money paying toward a train. Short and withhold get a short reminder of what they mean.
- Moves with a ⚠ warning need a tick (*I have read the warnings above*) before *Send* works.
- **Learning mode** (the JNN-stats setting): a one-line explanation for each kind of move in the *Your turn* card, and JNN-stats' plain-words explanation under each line of what the move will do.

## [0.4.0] - 2026-11-16

### Added
- **1817 is a tested title** (moves can be sent there too, once sending is on).
- **Special moves (tranche J5):**
  - Loans: take and pay off loans, both in the operating round and, for the companies you run, in the stock round and the acquisition round.
  - Short a share; convert a company; merge two companies; in acquisitions, choose which company buys.
  - Choices the rules ask for, such as a new company's size (1817) or an amount (The Old Prince 1871).
  - Putting private companies into a new company (1817), and offering a company for sale in an acquisition round.
  - After a merger: choosing which stations to remove, including those of the company taken over. Discarding a train when a company has too many.
  - Auctions of companies (1817): bid on a company being auctioned, or start one.
  - **Private company powers:** using a private company's power now, for example exchanging it for a share, assigning it to a hex or a company, or laying a tile or placing a station with it (press *Use … on the map*).
  - The Old Prince 1871: buying a share for the Union Bank with your own money.
- Self-test results on 12 finished games, every move of every kind JNN-Engine makes: 1817 4 games, 4,287 of 4,287; 1846 402 of 402; 1862 2 games, 807 of 807; 1849: Kingdom of the Two Sicilies 2 games, 1,085 of 1,085; The Old Prince 1871 3 games, 1,383 of 1,383. Sample replays 10 of 10 in each game.

### Not yet
- Going bankrupt is left to the 18xx.games page on purpose.

### Changed
- Uses 18xx-JNNstats 0.37.3 as its known-good fallback.

## [0.3.0] - 2026-11-16

### Added
- **Map moves (tranche J4):** lay or upgrade a tile, place a station, run trains.
  - The hexes you may build on are outlined on the board in the *Your turn* card. Clicking one shows every legal tile in every legal rotation, drawn as it would lie, as asked from the site's own rules engine (the same questions the 18xx.games page asks).
  - Stations: the cities you may place in, with the slot chosen the way the site does (reserved home spots respected).
  - Running trains: *Find the best routes* uses the site's own auto-router on a copy of the game and shows each train's stops and revenue; confirm to run them.
- 1862: choose the number of warranties when buying a train from the bank.
- Self-test also checks tiles (hex, tile and rotation offered) and stations. Results on finished games: 1846 402 moves, 401 found (the miss is a private company's station power, J5); 1862 388/388; 1849: Kingdom of the Two Sicilies 606/606; The Old Prince 1871 213/215 (Union Bank purchases, J5). Sample replays 10/10 each after the warranty fix.
- Test preview for developers: `__jnnEngine.preview(gameNumber, moves)` shows an earlier position of a game (never sends); `__jnnEngine.preview(null)` goes back.

### Changed
- **Easier on the 18xx.games server:** new moves now arrive through the site's own live channel (the page already listens to it) and are applied directly, instead of fetching the whole game every 10 seconds. A full fetch happens only when something does not line up, plus a backup check once a minute.
- Move buttons are always visible (they used to show only when the mouse was over the card, because of a clash with a JNN-stats style).
- Yes/no answers from the rules engine are read the Ruby way (only *nil* and *false* are false), which fixes hexes and choices that could wrongly look allowed.

## [0.2.0] - 2026-11-15

### Added
- **Moves (tranche J3):** pass, buy and sell shares, start a company (par), take or bid on a private company or charter (drafts and auctions), pay out, withhold or pay half, buy a train (from the bank, with its variants, or from another company at an agreed price), and, for companies, issue and buy back shares. The choices are asked from the site's own rules engine, the same way the 18xx.games page does.
- **Every move is tried on a copy of the game first**, and the confirmation shows exactly what will happen (the log lines the move produces) and what would be sent.
- **Sending is off by default (test mode).** With *Sending moves: on*, a confirmed move is sent to 18xx.games as you, but only when: you are logged in on the page, the rules engine says it is your move, the title is tested, and the game is not a pinned one. Right before sending, the game is fetched again and the move checked against the latest state; if anyone moved in between, nothing is sent.
- **Self-test** (`__jnnEngine.selfTest(gameNumber)` in the browser console): walks through a finished game and checks that every move of these kinds was among the choices JNN-Engine would have offered, and replays a sample both ways to check that they do exactly the same. Results on 24 finished games: 1846 and 1862 (4 games each) and 1849: Kingdom of the Two Sicilies (8 games): every move found; The Old Prince 1871 (8 games): about 99%, the rest being the title's private-company exchanges and Union Bank purchases, which come later.

### Not yet
- Tiles, stations and running routes (J4, done in 0.3.0), private company powers and title-specific moves such as Old Prince exchanges and Union Bank purchases (J5): make those on the 18xx.games page; JNN-Engine lists them under "Also possible now".

## [0.1.0] - 2026-11-15

### Added
- First version, **view only** (tranche J2): a JNN game window that opens beside the 18xx.games page and beside 18xx-JNNstats, with the board, the stock market, who is to act and the moves the rules allow right now (shown, not yet clickable), your own position (cash, value, certificates, shares and the companies you run), all players and all companies. With Learning mode on in JNN-stats it also shows the round banner and *Your turn, explained*. Updates every 10 seconds.
- Built on the released 18xx-JNNstats code through JNN-API 1.x: JNN-Engine reads JNN-stats' `version.js`, checks the API version and loads exactly that release, so it follows JNN-stats updates. If a JNN-stats release is not compatible, it stays on a known-good release.
- Tested titles: 1846, 1862, The Old Prince 1871 and 1849: Kingdom of the Two Sicilies. Other titles are shown, but will stay view only.
