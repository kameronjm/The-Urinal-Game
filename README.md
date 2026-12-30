# The Urinal Game

Six urinals. One of them is correct.

**[Play it here](https://kameronjm.github.io/The-Urinal-Game/)** on a phone or a computer.

![A calculator screen with six urinals, three men, a door and you](assets/og.png)

The graphing calculator classic, rebuilt for the web. It opens without a signal, which is where it tends to get
played.

- **Classic Six**: the six scenes of the TI-83 game, with the same answers.
- **Rush Hour**: a new bathroom every few seconds until your dignity runs out. This is the ranked one, and quick
  answers score more. New trouble arrives as you go: The Big Guy, doors that move, urinals out of order, The Talker.

| | Phone | Keyboard |
|---|---|---|
| Pick a urinal | tap it, or the key under it | `1` to `7` |
| Leave | tap the door, or its key | `D` |
| Move and select | ◀ ▶ and 2ND | arrows and `Enter` |
| Pause or go back | CLEAR | `Esc` |

## Put it online

There is nothing to build. In the repository on GitHub: **Settings → Pages → Deploy from a branch → `main`, `/ (root)`
→ Save**. The game is up about a minute later.

## Leaderboard

GitHub Pages can only hand out files, and a page that could write to the repository would be handing its password to
every visitor. So scores go to a Google Sheet you own, through a small script. Until you set it up, each player's
scores stay on their own device.

On a computer, signed in to a personal Google account (work and school accounts often block step 3):

1. Create a new Google Sheet.
2. **Extensions → Apps Script.** Select everything in the editor, paste [`backend/Code.gs`](backend/Code.gs) over it and
   save.
3. **Deploy → New deployment**, then the gear → **Web app**. Execute as: **Me**. Who has access: **Anyone** (not "Anyone
   with Google account"). **Deploy**.
4. Authorize it. "Google hasn't verified this app" is normal, since you are the author: **Advanced → Go to ... (unsafe) →
   Allow**.
5. Put the web app URL, the one ending in `/exec`, into [`config.js`](config.js) and push.

To check it, open that URL in a private window. It should show text starting with `{"ok":true`.

- **Taking a score down:** delete its row, or type an x in its Hide column.
- **Updating the script:** paste the new `Code.gs`, save, then **Deploy → Manage deployments → pencil → Version: New
  version → Deploy**. Saving alone changes nothing, and a *New deployment* gets a different URL.
- **"This app is blocked":** make sure the first line of `Code.gs` is still `/** @OnlyCurrentDoc */`. If it is, make the
  Sheet from another personal account.
- **Cheating:** a run is sent as its seed and its moves. The script plays them again by the same rules and works out the
  score itself, so nobody can post a number they did not play. It cannot tell a person from a bot.
- **Privacy:** the Sheet can stay private. It holds the name a player typed, their run and a scrambled ID for their
  device, nothing else.

## Working on it

Plain HTML, CSS and JavaScript, no dependencies.

```bash
npm start
```

```bash
npm test
```

| | |
|---|---|
| `js/engine.js` | the rules, the dealer and the scoring, shared with the leaderboard |
| `js/art.js` | every pixel in the scene |
| `js/lines.js` | every line of text |
| `backend/server.js` | the leaderboard script |

After changing `js/engine.js` or `backend/server.js`, run `npm run build` and paste the new `backend/Code.gs` into
Apps Script.

## Credits

After [The Urinal Game](https://www.ticalc.org/archives/files/fileinfo/197/19726.html) for the TI-83 by Joel
Seligstein (2001), which was modeled on a CleverMedia web game. The code, art and jokes here are new.

Fonts: [Departure Mono](https://departuremono.com) by Helena Zhang and
[Tiny5](https://github.com/Gissio/font_tiny5) by the Tiny5 Project Authors, both under the
[SIL Open Font License](assets/fonts/OFL.txt). Everything else is under the [MIT License](LICENSE).
