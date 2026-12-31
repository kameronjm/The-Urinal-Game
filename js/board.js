/*
 * Names, scores and the way to the leaderboard.
 *
 * Phones lose their signal, tabs get closed, and the Google script at the other
 * end can take ten seconds to wake up. None of that may cost anybody a score or
 * hold up the game. So a run is written down here before it is sent, and only
 * crossed off once the script has answered.
 */
(function (UG) {
  'use strict';

  // The ranked games, by the name that goes with a run. Rush Hour was the only
  // one for a while, so its runs come without.
  var RULES = { '': window.UrinalEngine, jake: window.JakeEngine };

  var KEPT = 20;             // runs on a local list
  var PATIENCE_MS = 20000;   // for a script that has to wake up first
  var AGAIN_MS = 1000;       // a dropped connection gets one more try after this
  var RETRY_MS = 60000;      // and whatever is still waiting then, every minute
  var HEAD_START_MS = 4000;  // how long a board waits for a score that is on its way

  // Sending these again would get the same answer. Any other trouble passes, and
  // so does a script that is older than this page: its owner will get round to it.
  var FINAL = ['invalid', 'version', 'name'];

  // Pasting it with quotes around it, inside the quotes that are there, is easily done.
  var url = String((window.UG_CONFIG || {}).leaderboardUrl || '').replace(/^[\s'"]+|[\s'"]+$/g, '');
  // With a work account the owner's domain is in there as well.
  var badUrl = Boolean(url) && !/\/macros\/([\w.-]+\/)?s\/[\w-]+\/exec$/.test(url);

  // ---------------------------------------------------------------- storage

  var unsaved = {}; // what localStorage would not take, because it is blocked or full

  function save(key, value) {
    delete unsaved[key];
    try { window.localStorage.setItem('ug.' + key, JSON.stringify(value)); } catch (e) { unsaved[key] = value; }
  }

  function load(key) {
    if (key in unsaved) return unsaved[key];
    try { return JSON.parse(window.localStorage.getItem('ug.' + key)); } catch (e) { return null; }
  }

  function loadRuns(key) {
    var runs = load(key);
    return Array.isArray(runs) ? runs.filter(function (r) { return r && r.score > 0; }) : [];
  }

  // -------------------------------------------------------------------- you

  // The same rule as cleanName_ in backend/server.js.
  function cleanName(str) {
    return String(str || '')
      .replace(/[\u2018\u2019\u02BC\u00B4`]/g, "'") // phones type curly quotes
      .replace(/[\u2010-\u2015\u2212]/g, '-')       // and long dashes
      .normalize('NFKD')                            // an accented letter is a letter plus a mark
      .toUpperCase()
      .replace(/\s/g, ' ')
      .replace(/[^A-Z0-9 .!?'_-]/g, '')
      .replace(/ +/g, ' ')
      .trim().slice(0, 10).trim();
  }

  function name() { return cleanName(load('name')); }

  function setName(str) { save('name', cleanName(str)); }

  function hex(bytes) {
    return Array.from(bytes, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  /*
   * This device's password, near enough: whoever knows it can post as this
   * player. It goes to the script in the body of a post and nowhere else.
   */
  function pid() {
    var id = load('pid');
    if (!/^[0-9a-f]{32}$/.test(id)) {
      id = hex(window.crypto.getRandomValues(new Uint8Array(16)));
      save('pid', id);
    }
    return id;
  }

  // The public half, which is how players find themselves on a board. Browsers
  // only do SHA-256 over https, so on a plain http address nobody is found.
  function tag() {
    var subtle = window.crypto.subtle;
    if (!subtle) return Promise.resolve('');
    return subtle.digest('SHA-256', new TextEncoder().encode(pid()))
      .then(function (hash) { return hex(new Uint8Array(hash, 0, 5)); });
  }

  // ------------------------------------------------------------ this device

  function localKey(game) { return game ? 'local-' + game : 'local'; }

  function local(game) { return loadRuns(localKey(game)); }

  function addLocal(run) {
    var runs = local(run.game);
    var before = runs.find(function (r) { return r.seed === run.seed; });
    if (before && before.score > run.score) return; // finished in another tab as well
    runs = runs.filter(function (r) { return r !== before; });
    runs.push({
      name: cleanName(run.name), seed: run.seed, score: run.score, scenes: run.scenes,
      bestStreak: run.bestStreak, level: run.level, at: before ? before.at : Date.now()
    });
    runs.sort(function (a, b) { return b.score - a.score || a.at - b.at; });
    save(localKey(run.game), runs.slice(0, KEPT));
  }

  // Jake's best from before he was ranked was a number and nothing else. It is in
  // this file because an old copy of it would put him on Rush Hour's list.
  var best = Number(load('jake'));
  if (best) {
    addLocal({ game: 'jake', name: name(), seed: -1, score: best });
    if (!(localKey('jake') in unsaved)) save('jake', '');
  }

  // ---------------------------------------------------------------- network

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /*
   * Resolves with the JSON the script sent. Everything else is a failure: no
   * signal, no patience left, or one of Google's error pages.
   *
   * Do not add headers. A bare string is something browsers send without asking
   * the other side first, and Apps Script has no way to answer that question.
   */
  function request(body, lastTry) {
    var control = new AbortController();
    var options = { credentials: 'omit', signal: control.signal };
    if (body) {
      options.method = 'POST';
      options.body = body;
    }
    wait(PATIENCE_MS).then(function () { control.abort(); }); // no effect once it has been answered
    return window.fetch(url, options).then(function (response) {
      return response.json();
    }).catch(function (err) {
      if (lastTry || control.signal.aborted) throw err;
      return wait(AGAIN_MS).then(function () { return request(body, true); });
    });
  }

  // ------------------------------------------------------------------ queue

  // One for each game. A tab from before Jake was ranked sends what is in Rush
  // Hour's, and crosses off whatever the script of that time does not know.
  function queueKey(game) { return game ? 'queue-' + game : 'queue'; }

  // The queue without this run. The seed says which run is which.
  function others(entry) {
    return loadRuns(queueKey(entry.game)).filter(function (e) { return e.seed !== entry.seed; });
  }

  var sending = {}; // by game and seed, so that nothing is sent twice at the same time
  var retry = 0;

  // Never rejects. An unanswered run ends up at the back of the queue, so that
  // one the script chokes on cannot hold up the rest.
  function send(entry) {
    var id = (entry.game || '') + entry.seed;
    var behind = false; // the script, that is
    if (sending[id]) return sending[id];
    save(queueKey(entry.game), others(entry).concat(entry));
    sending[id] = request(JSON.stringify(Object.assign({ pid: pid() }, entry))).then(function (answer) {
      behind = answer.error === 'version' && answer.v < entry.v;
      if (!answer.ok && (behind || FINAL.indexOf(answer.error) < 0)) throw new Error(answer.error);
      save(queueKey(entry.game), others(entry));
      return answer.ok
        ? { state: 'ok', rank: answer.rank, players: answer.players, best: answer.best }
        : { state: 'rejected', error: answer.error };
    }).catch(function () {
      clearTimeout(retry);
      retry = setTimeout(flush, RETRY_MS);
      return { state: 'queued', behind: behind };
    }).then(function (result) {
      delete sending[id];
      return result;
    });
    return sending[id];
  }

  function submit(run) {
    if (!url) return Promise.resolve({ state: 'rejected', error: 'offline' });
    return send({
      game: run.game, v: RULES[run.game || ''].VERSION,
      name: cleanName(run.name), seed: run.seed, moves: run.moves, score: run.score
    });
  }

  function sendNext(game) {
    var entry = loadRuns(queueKey(game))[0];
    if (!url || !entry) return Promise.resolve();
    return send(entry).then(function (result) {
      if (result.state !== 'queued') return sendNext(game);
    });
  }

  var flushing = {}; // by game, so that neither has to wait for the other

  function flush() {
    return Promise.all(Object.keys(RULES).map(function (game) {
      if (!flushing[game]) flushing[game] = sendNext(game).then(function () { delete flushing[game]; });
      return flushing[game];
    }));
  }

  // ------------------------------------------------------------------ board

  // A game's part of what the script sends. Rush Hour's is the outside of it.
  function partOf(whole, game) { return game && whole ? whole[game] : whole; }

  function cached(game) {
    var board = partOf(load('board'), game);
    return board && Array.isArray(board.all) && Array.isArray(board.week) ? board : null;
  }

  function fetchBoard() {
    if (!url) return Promise.reject(new Error('No leaderboard'));
    return Promise.race([flush(), wait(HEAD_START_MS)]).then(function () {
      return Promise.all([request(), tag()]);
    }).then(function (results) {
      var answer = results[0];
      var mine = results[1];
      if (!answer.ok) throw new Error(answer.error);
      Object.keys(RULES).forEach(function (game) {
        var theirs = partOf(answer, game);
        if (theirs && theirs.v === RULES[game].VERSION) return;
        console.warn('The leaderboard has ' + (theirs ? 'version ' + theirs.v : 'no version') + ' of the rules for ' +
          (game ? 'Jake Mode' : 'Rush Hour') + ' and this page has version ' + RULES[game].VERSION +
          ', so new scores will not get in. Deploy the latest backend/Code.gs.');
      });
      var ranked = function (row, i) {
        return Object.assign({}, row, { rank: i + 1, me: Boolean(mine) && row.tag === mine });
      };
      var tidy = function (board) {
        return { all: board.all.map(ranked), week: board.week.map(ranked), players: board.players };
      };
      var board = Object.assign(tidy(answer), { at: Date.now() });
      if (answer.jake) board.jake = tidy(answer.jake); // an older script does not have him
      save('board', board);
      return board;
    });
  }

  if (badUrl) {
    console.warn('leaderboardUrl in config.js does not look like a web app URL. Those end in /macros/s/.../exec');
  }

  UG.board = {
    online: Boolean(url), badUrl: badUrl,
    name: name, setName: setName, cleanName: cleanName, tag: tag,
    local: local, addLocal: addLocal,
    cached: cached, fetch: fetchBoard, submit: submit, flush: flush
  };
})(window.UG = window.UG || {});
