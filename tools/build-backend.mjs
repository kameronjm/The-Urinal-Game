/*
 * Writes backend/Code.gs, the one file that gets pasted into Google Apps Script:
 * setup steps, js/engine.js, backend/server.js.
 *
 *   npm run build
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CODE = new URL('../backend/Code.gs', import.meta.url);

// The first line has to stay first. It limits what Google asks the owner to
// allow to the one Sheet the script belongs to.
const HEADER = `/** @OnlyCurrentDoc */
/*
 * The leaderboard for The Urinal Game. Made by "npm run build" from js/engine.js
 * and backend/server.js, so change those and not this file.
 *
 * SETUP, once, on a computer, with a personal Google account:
 *   1. Make a new Google Sheet. In its menu: Extensions > Apps Script.
 *   2. Select everything in the editor, paste this whole file over it and save.
 *   3. Deploy > New deployment. Click the gear and choose Web app.
 *      Execute as: Me. Who has access: Anyone (not "Anyone with Google account").
 *   4. Click Deploy, then authorize it with your own account. If Google says it
 *      has not verified the app, that is because you are the author: Advanced >
 *      Go to (your project) > Allow.
 *   5. Copy the web app URL, the one ending in /exec, into config.js.
 * To check it, open that URL in a private window. It should show text starting
 * with {"ok":true and there should be a Scores tab in your Sheet.
 *
 * WITHOUT A SHEET: a script made at script.google.com can make its own, called
 * The Urinal Game leaderboard, if you delete the first line of this file. Google
 * then asks for access to all your Sheets, so starting from one is better.
 *
 * TAKING A SCORE DOWN: type anything in its Hide column, or delete the row. The
 * board follows within a minute. Sort and edit the rows as you like, but leave the
 * columns where they are. To look something up use a filter view, because an
 * ordinary filter is removed when the next score comes in.
 *
 * UPDATING: paste the new file over the old one and save. Then Deploy > Manage
 * deployments > pencil > Version: New version > Deploy. Saving alone changes
 * nothing, and New deployment gives you a different URL.
 *
 * TROUBLE: if the URL shows "error":"server", the reason is under Project
 * Settings > Script properties > LAST_ERROR.
 */
`;

// Git may check files out with Windows line endings. Google does not mind, but a
// comparison would.
export const read = (url) => readFileSync(url, 'utf8').replace(/\r\n/g, '\n');

export function build() {
  return [
    HEADER,
    read(new URL('../js/engine.js', import.meta.url)),
    read(new URL('../backend/server.js', import.meta.url))
  ].join('\n');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(CODE, build());
  console.log('Wrote backend/Code.gs');
}
