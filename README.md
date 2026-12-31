# The Urinal Game

Six urinals. One of them is correct.

**[Play it here](https://kameronjm.github.io/The-Urinal-Game/)** on a phone or a computer.

![A calculator screen with six urinals, three men, a door and you](assets/og.png)

The graphing calculator classic, rebuilt for the web. It opens without a signal, which is where it tends to get
played.

- **Classic Six**: the six scenes of the TI-83 game, with the same answers.
- **Rush Hour**: a new bathroom every few seconds until your dignity runs out. Quick answers score more. New trouble
  arrives as you go: The Big Guy, doors that move, urinals out of order, The Talker.
- **Jake Mode**: the rules backwards. Jake came for the company, so make everybody as uncomfortable as you can. Three
  polite answers and he loses his nerve.

Rush Hour and Jake Mode are ranked, each on a leaderboard of its own.

| | Phone | Keyboard |
|---|---|---|
| Pick a urinal | tap it, or the key under it | `1` to `7` |
| Leave | tap the door, or its key | `D` |
| Move and select | ◀ ▶ and 2ND | arrows and `Enter` |
| Pause or go back | CLEAR | `Esc` |

## Put it online

There is nothing to build. In the repository on GitHub: **Settings → Pages → Deploy from a branch → `main`, `/ (root)`
→ Save**. The game is up within ten minutes. Until then its address shows a 404 page.

## Leaderboard

GitHub Pages can only hand out files, and a page that could write to the repository would be handing its password to
every visitor. So scores go to a Google Sheet, through a small script. This game already has both: the address of its
script is in [`config.js`](config.js).

If you copy the game, put your own address there, or none (`''`) to keep each player's scores on their own device. To
make a leaderboard, on a computer, signed in to a personal Google account (work and school accounts often block step 3):

1. Create a new Google Sheet.
2. **Extensions → Apps Script.** Select everything in the editor, paste [`backend/Code.gs`](backend/Code.gs) over it and
   save. GitHub has a **Copy raw file** button above the code.
3. **Deploy → New deployment**, then the gear → **Web app**. Execute as: **Me**. Who has access: **Anyone** (not "Anyone
   with Google account"). **Deploy**.
4. Authorize it. "Google hasn't verified this app" is normal, since you are the author: **Advanced → Go to ... (unsafe) →
   Allow**.
5. Copy the web app URL, the one ending in `/exec`. Open [`config.js`](config.js) on GitHub, click the pencil, paste the
   URL between the two quotes and press **Commit changes**.

A few minutes later HIGH SCORES in the game has the tabs WORLD, WEEK and MINE. The first visit there adds two tabs to the
Sheet: **Scores**, which is for Rush Hour, and **Jake Mode**. If not:

- **It still says THIS DEVICE:** the page is an old copy, so reload it. Otherwise a quote or a bracket went missing in
  `config.js`. The line should read `leaderboardUrl: 'https://script.google.com/macros/s/.../exec'`.
- **CHECK CONFIG.JS:** that is not the web app URL. It ends in `/exec`, not in `/dev` or `/edit`.
- **NO SIGNAL IN HERE, although there is one:** open the URL in a private window. If Google asks you to sign in, the
  access is not set to **Anyone**. If all is well you see text starting with `{"ok":true`.
- **BOARD OUT OF DATE:** the script is older than the game. Update it as described below. Scores wait on the players'
  devices until then.

Good to know:

- **Taking a score down:** delete its row, or type an x in its Hide column.
- **Updating the script:** paste the new `Code.gs`, save, then **Deploy → Manage deployments → pencil → Version: New
  version → Deploy**. Saving alone changes nothing, and a *New deployment* gets a different URL.
- **"This app is blocked":** make sure the first line of `Code.gs` is still `/** @OnlyCurrentDoc */`. If it is, make the
  Sheet from another personal account.
- **Cheating:** a run is sent as its seed and its moves. The script plays them again by the same rules and works out the
  score itself, so nobody can post a number they did not play. It cannot tell a person from a bot.
- **One phone, many friends:** each name gets its own line, its best run. The Sheet keeps every run that was posted.
- **Privacy:** the Sheet can stay private. It holds the name a player typed, their run, when it was posted and a
  scrambled ID for their device, nothing else.

## Working on it

Plain HTML, CSS and JavaScript, no dependencies. The two commands need [Node](https://nodejs.org) 22 or newer.

```bash
npm start
```

```bash
npm test
```

| | |
|---|---|
| `js/engine.js` | the rules, the dealer and the scoring, shared with the leaderboard |
| `js/jake.js` | Jake Mode: the rules backwards, and a dealer to go with them, shared as well |
| `js/art.js` | every pixel in the scene, except Jake |
| `js/jake-art.js` | Jake |
| `js/lines.js` | the jokes, the verdicts and the venue cards |
| `js/jake-lines.js` | Jake's jokes |
| `js/main.js` | the screens, with their menus and rule cards |
| `backend/server.js` | the leaderboard script |

After changing `js/engine.js`, `js/jake.js` or `backend/server.js`, run `npm run build` and paste the new
`backend/Code.gs` into Apps Script.

## Credits

After [The Urinal Game](https://www.ticalc.org/archives/files/fileinfo/197/19726.html) for the TI-83 by Joel
Seligstein (2001), which was modeled on a CleverMedia web game. The code, art and jokes here are new.

Fonts: [Departure Mono](https://departuremono.com) by Helena Zhang and
[Tiny5](https://github.com/Gissio/font_tiny5) by the Tiny5 Project Authors, both under the
[SIL Open Font License](assets/fonts/OFL.txt). Everything else is under the [MIT License](LICENSE).
