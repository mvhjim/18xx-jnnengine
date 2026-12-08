# JNN-Engine beta: a guide for testers

Thank you for trying JNN-Engine. It is a second window for playing on [18xx.games](https://18xx.games): it draws the game the JNN way, explains what you can do, warns before risky moves and, if you allow it, makes your moves for you. The 18xx.games page stays exactly as it is, so you can always play there instead.

## What you need

- A computer with Chrome, Edge, Firefox or Safari. (The bookmark does not work in phone browsers.)
- An account on 18xx.games, logged in.
- One of the tested titles: **1817, 1846, 1862, The Old Prince 1871, 1849: Kingdom of the Two Sicilies**. Other titles are shown, but moves are never sent there.

## Setting up (two minutes)

1. Create a bookmark in your browser and paste the text of [bookmarklet.txt](../bookmarklet.txt) as its address (URL). Name it "JNN-Engine". (If you made the bookmark before 2 December 2026, make it again: the new one always loads the latest release.)
2. Do the same with [18xx-JNNstats' bookmarklet](https://github.com/mvhjim/18xx-jnnstats/blob/main/bookmarklet.txt) if you want the stats window too.
3. Open one of your games on 18xx.games and click the bookmark. Allow pop-ups for 18xx.games if the browser asks.
4. At the top of the JNN-Engine window (or in the 18xx-JNNstats ⋯ menu), pick your name under **I am**. If you are new to the title, switch **Learning mode** on (beginner or intermediate).
5. If the game page is reloaded, a red *Updates paused* bar appears in JNN-Engine: click the bookmark again.

## How to test

**Week 1: test mode only.** Sending is off when you start (*Sending moves: off (test mode)* in the header). In test mode JNN-Engine only reads: when you press a move, it tries it on a copy of the game and shows exactly what would happen, but nothing is sent. Play as usual on the 18xx.games page, and before each move, check JNN-Engine:

- Is the move you want to make offered? If not, note what was missing.
- When you press it, does *This is what will happen* match what then happens when you make the move on the site?
- Do the warnings make sense? Anything missing or wrong?
- Is anything shown wrongly (board, market, cash, shares, trains)?

**After that: sending on, for simple moves first.** Click *Sending moves: off* in the header to switch sending on. Then a confirmed move is sent to 18xx.games as you, but only when you are logged in, it is your move, and the game has not changed since you looked. Start with simple moves (pass, buy a share, pay out) and keep the 18xx.games page open beside it. Undo works as usual on the site.

### The first real moves: a checklist

**Before you start**
1. Click the JNN-Engine bookmark on the game page. The footer at the bottom should say *JNN-Engine 0.8.5* or later. If it shows an older version, wait a little and click the bookmark again.
2. Be logged in on 18xx.games in the same browser, on the game page itself (not History, and not an older move).
3. Pick your name under **I am** at the top of the window.
4. Keep the 18xx.games page visible beside JNN-Engine, so you see each move arrive there.

**Turn sending on.** Click *Sending moves: off (test mode)* in the header and confirm. It turns green: *Sending moves: on*.

**Your first moves.** Choose easy ones, where a mistake costs nothing:
- in a stock round: **Pass**, or buy one share you meant to buy anyway;
- in an operating round: **pay out or withhold**, or **Pass** on a step you would skip anyway (for example taking a loan).

Save tiles, stations, routes, trains, mergers and auctions for later, once the easy ones work.

**For each move**
1. Press the move. Read *This is what will happen* and any warnings.
2. Press **Send**. You should see *Sent.*, and within a few seconds the move appears in the log on the 18xx.games page, without reloading it, and JNN-Engine moves on to the next step.
3. Check that the 18xx.games page shows **no red error message**.

**If something goes wrong**
- *Not sent: …*: nothing happened on 18xx.games. The message says why (for example, someone moved in between, or it is not your move). Choose again or make the move on the site.
- *Maybe not sent: the connection failed*: look at the game log on the 18xx.games page. If the move is there it went through; if not, nothing changed. Don't send it again before you have looked.
- A move went through but is not what you meant: press **Undo** on the 18xx.games page, as usual.
- The site shows an error or behaves strangely: reload the 18xx.games page, click the JNN-Engine bookmark again, and continue on the site. Then click **Copy a problem report** at the bottom of the JNN-Engine window and send it.

When you are done, click *Sending moves: on* to switch back to test mode if you like.

## Reporting a problem

1. In the JNN-Engine window, click **Copy a problem report** at the bottom.
2. Tick *Include the game number* if you are happy for the person you send it to to open the game.
3. Read the text (error messages can contain player names), press **Copy**, add a line or two on what you did and what went wrong, and send it to Jim.

A screenshot helps too. If you take one, switch on privacy mode in the 18xx-JNNstats ⋯ menu first if the picture will be shared.

## Good to know

- **It is light on the server.** New moves arrive through the site's own live channel, which the page already keeps open, so JNN-Engine adds no requests while you watch.
- **Nothing is stored on a server.** Settings (sending on or off, Learning mode, I am) are kept in your own browser.
- **Going bankrupt** is offered only when the rules allow it, last in the list under *Last resort*, and needs an extra tick before it can be sent.
- If a new version has just been released, the bookmark may load the previous one for a few hours (the code is delivered through the jsDelivr CDN). The version is shown at the bottom of the window.
