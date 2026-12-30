/*
 * What the calculator says: the jokes, the verdicts and the venue cards. Menus,
 * the house rules and other fixed texts are in main.js.
 *
 * The smallest screens fit four lines of 22 characters, and an answer has to
 * share them: right() gets three of the four, wrong() gets two and the rule gets
 * the other two.
 */
(function (UG) {
  'use strict';

  // In the order the RULES screen numbers them. Wrong answers quote them too.
  var RULES = {
    room: 'Most room wins.',
    tie: 'On a tie, stay away from the door.',
    boxed: 'Keep one side free.',
    leave: 'No good spot? Leave.',
    big: 'Never next to The Big Guy.',
    talker: 'Stay three spots from The Talker.'
  };

  var RIGHT = {
    room: [
      'Maximum distance. Minimum conversation.',
      'Textbook. Nobody even looked up.',
      'He will never know you were here.',
      'Quiet, distant, professional.',
      'An architect would weep.'
    ],
    far: [ // three or more spots from the nearest guy
      'That is practically a private bathroom.',
      'Eyes front. Acres of tile. Lovely.',
      'You could park a car in that gap.'
    ],
    tie: [
      'Same gap, but away from the door. A professional.',
      'Dead even, so you went deep. Correct.',
      'A coin flip for amateurs. Not for you.',
      'Let somebody else guard the door.'
    ],
    squeeze: [
      'One neighbor, one way out. Best of a bad room.',
      'Tight, but you kept a side open.',
      'Not great. Everything else was worse.',
      'Quick in, quick out, no eye contact.'
    ],
    leave: [
      'Nothing decent in there. Nobody saw you.',
      'You fixed your hair and walked out. Flawless.',
      'Sometimes the right urinal is in another building.',
      'You took a pretend phone call. Beautiful.',
      'You can hold it. Probably.'
    ],
    big: [
      'You gave The Big Guy his space. Everybody wins.',
      'Not next to him. Never next to him.',
      'The Big Guy nods. You have earned that nod.',
      'He likes his space. You knew that.'
    ],
    talker: [
      'Out of range. He is telling the wall about his boat.',
      'Safe. He had vacation photos ready.',
      'You will never hear how the fishing trip ended.',
      'He looked around for an audience. Not today.'
    ],
    empty: [
      'Nobody here, and you still took the far end. Respect.',
      'An empty room and perfect form anyway.'
    ]
  };

  var WRONG = {
    timeout: [
      'You thought about it. Your bladder did not.',
      'Tie your jacket around your waist.',
      'That is not a puddle from the sink.'
    ],
    taken: [
      'There is a man there.',
      'That one comes with a person.',
      'Occupied. He felt your breath.',
      'You tapped a stranger on the shoulder.'
    ],
    broken: [
      'It had tape on it.',
      'The sign was not a suggestion.',
      'That one has been broken since March.'
    ],
    left: [
      'You walked out on a perfectly good urinal.',
      'You panicked. There was a spot.',
      'You held it for nothing.'
    ],
    big: [
      'That is his elbow. In your ribs.',
      'No room next to him. There never was.'
    ],
    talker: [
      '"So anyway, the boat." You live here now.',
      '"You a sports guy?" It has begun.',
      'He turned toward you. The whole way.'
    ],
    boxed: [
      'Boxed in. Nowhere to look, nowhere to go.',
      'You picked the middle seat.'
    ],
    cornered: [
      'Wall on one side, a guy on the other.',
      'Cornered. No way out but past him.'
    ],
    close: [
      'Too close. He can hear you thinking.',
      'You had options. He knows you had options.',
      'Of all the spots, you chose his side.'
    ],
    tie: [
      'Right gap, wrong end.',
      'Everybody who walks in walks past you.'
    ]
  };

  // One remark per scene while the clock runs. Nobody has to read them.
  var MUTTER = [
    'Somebody is humming.',
    'It is very quiet in here.',
    'The hand dryer sounds like a jet.',
    'Why is the floor wet.',
    'Someone left a coffee on the ledge.',
    'The light is flickering.',
    'Do not look at your phone.',
    'Act natural.',
    'Eyes on the tile.',
    'No pressure. Some pressure.',
    'A stall door just locked.',
    'You had the large soda.',
    'Your meeting started four minutes ago.',
    'Someone is on a work call.',
    'The soap is empty. Naturally.',
    'Breathe. Pick one.',
    'They are all pretending not to see you.',
    'You should have gone before you left.'
  ];

  // Our own words for the six scenes of the original.
  var CLASSIC = [
    {
      open: 'Somebody is on number 1. Where do you go?',
      right: 'As far away as the wall allows. That is the whole job.',
      wrong: 'It was 6. Five free spots, and you stopped short.'
    },
    {
      open: '3 and 5 are taken. Now what?',
      right: '1 is the only spot with a gap. Eyes front.',
      wrong: 'It was 1. Every other spot rubs elbows with somebody.'
    },
    {
      open: 'Filling up in here.',
      right: 'Everything has a neighbor. 6 has the door too. Be quick.',
      wrong: 'It was 6. One neighbor and an exit beats the middle seat.'
    },
    {
      open: 'Two guys, dead center.',
      right: '1 and 6 have the same gap. 1 is away from the traffic.',
      wrong: 'It was 1. 6 has the same gap, but it is next to the door.'
    },
    {
      open: 'Take your time with this one.',
      right: 'Anywhere but next to The Big Guy. Well spotted.',
      wrong: 'It was 4. The other two are inside The Big Guy\'s airspace.'
    },
    {
      open: 'Last one.',
      right: 'Three spots, all bad. Turn around, come back later.',
      wrong: 'It was the door. There was no good spot in there.'
    }
  ];

  var CLASSIC_RETRY = {
    taken: ['There is a man there. Pick again.', 'Whoa. Occupied. Pick again.'],
    left: ['Come back. There is a good spot in there.', 'Leaving already? One of those works.']
  };

  // Classic Six, by number right.
  var CLASSIC_END = [
    'Zero for six. Please use the stalls.',
    'One for six. People are talking.',
    'Two for six. Consider a disguise.',
    'Three for six. A coin would have tied you.',
    'Four for six. You may use public restrooms, supervised.',
    'Five for six. Nearly civilized.',
    'Six for six. You were raised right.'
  ];

  // name goes in the big banner: 12 characters at most.
  var VENUES = {
    diner: { name: 'DINER', isNew: '', card: 'Pick the right urinal before you burst. Faster pays more.' },
    office: { name: 'OFFICE', isNew: 'THE BIG GUY', card: 'Never stand next to him.' },
    bar: { name: 'BAR', isNew: 'THE DOOR MOVES', card: 'Check which end it is on.' },
    gas: { name: 'GAS STATION', isNew: 'OUT OF ORDER', card: 'Cannot be used. Still counts as a gap.' },
    airport: { name: 'AIRPORT', isNew: 'THE TALKER', card: 'Stay three spots from him: two urinals between, taken or not.' },
    stadium: { name: 'STADIUM', isNew: 'HALFTIME', card: 'Seven urinals. Everybody at once.' },
    overtime: { name: 'OVERTIME', isNew: 'LESS TIME', card: 'Same rules, faster every scene.' }
  };

  // Rush Hour titles, best first.
  var TITLES = [
    [100000, 'GRAND FLUSHMASTER'],
    [60000, 'PORCELAIN DIPLOMAT'],
    [30000, 'BUFFER ZONE BARON'],
    [12000, 'KEEPER OF THE GAP'],
    [5000, 'EYES-FRONT CITIZEN'],
    [2000, 'NERVOUS REGULAR'],
    [600, 'SPACE INVADER'],
    [0, 'PLEASE USE THE STALLS']
  ];

  var recent = {};

  // A random line from a list, but none of the last few.
  function pick(list, key) {
    var heard = recent[key] = recent[key] || [];
    var fresh = list.filter(function (line) { return heard.indexOf(line) < 0; });
    var line = fresh[Math.floor(Math.random() * fresh.length)];
    heard.push(line);
    if (heard.length > list.length / 2) heard.shift();
    return line;
  }

  // The rule to quote after a mistake: the one that was broken, or else the one
  // that settles the scene. `room` is how far the right spot was from anybody.
  var LESSON = {
    big: 'big', talker: 'talker', boxed: 'boxed', tie: 'tie', close: 'room',
    room: 'room', squeeze: 'boxed', leave: 'leave', empty: 'tie'
  };

  function ruleFor(reason, deciding, room) {
    if (reason === 'cornered') return 'The wall is not a free side.';
    if (reason === 'left') return room === 1 ? 'One free side is enough.' : RULES.room;
    return RULES[LESSON[reason] || LESSON[deciding]];
  }

  UG.lines = {
    rules: RULES,
    classic: CLASSIC,
    classicEnd: CLASSIC_END,
    venues: VENUES,
    right: function (reason) { return pick(RIGHT[reason] || RIGHT.room, 'right-' + reason); },
    wrong: function (reason) { return pick(WRONG[reason] || WRONG.close, 'wrong-' + reason); },
    retry: function (reason) { return pick(CLASSIC_RETRY[reason] || CLASSIC_RETRY.taken, 'retry-' + reason); },
    mutter: function () { return pick(MUTTER, 'mutter'); },
    ruleFor: ruleFor,
    title: function (score) {
      for (var i = 0; i < TITLES.length; i++) if (score >= TITLES[i][0]) return TITLES[i][1];
      return TITLES[TITLES.length - 1][1];
    }
  };
})(window.UG = window.UG || {});
