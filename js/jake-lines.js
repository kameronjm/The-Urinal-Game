/*
 * What the calculator says in Jake Mode, and what Jake says. The same rules as in
 * js/lines.js: four lines of 22 characters on the smallest screens, of which
 * right gets three and wrong two. A quip sits next to his portrait, where there
 * are four lines of 13. tests/site.test.mjs counts.
 *
 * We laugh about his manners and nothing else.
 */
(function (UG) {
  'use strict';

  UG.jakeLines = {
    // Quoted after a mistake, and the headlines on the RULES screen.
    rules: {
      beside: 'Get right next to somebody.',
      between: 'Two neighbors beat one.',
      tie: 'On a tie, stand by the door.',
      leave: 'Nobody to bother? Leave.',
      big: 'Always next to The Big Guy.',
      talker: 'The Talker does not count.'
    },

    // Below them.
    cards: {
      beside: 'A free spot with nobody next to it is a wasted hello.',
      between: 'One man may walk off. With two, Jake has a spare.',
      tie: 'Equally good spots? Take the one everybody walks past.',
      leave: 'Jake did not come for the urinal. He came for the company.',
      big: 'His side beats everything, even a gap between two men.',
      talker: 'He enjoys it, and that is no fun. Only count the others.'
    },

    // By the rule that decided the scene (see deciding() in js/jake.js).
    right: {
      beside: [
        'The man had to take a call. On his wallet.',
        'The man has to move his car. He came by bus.',
        'Jake introduced himself. The man gave a false name.',
        '"Quick question." It has four parts.',
        'Jake asked for his top five soups. The man is stuck at three.',
        'The man is reading the flush handle. It says FLUSH.',
        'The man picked a tile to stare at. He has named it Greg.',
        'The man said he was just leaving. He just got here.',
        '"Great shoelaces." The man will wear loafers from now on.',
        'It is a long story. There is a map.'
      ],
      between: [
        'One looks left. One looks right. Jake looks happy.',
        'Both men reached for the flush at once. It was a race.',
        'Both men study the ceiling. "What are we looking at?"',
        'Each man hopes Jake came with the other one.',
        'Jake introduced the two men. They came in together.',
        'Both men hummed to drown him out. He took the harmony.',
        'The left man got the story. The right man got the ending.',
        'Jake explains a card game. It needs three players.',
        'They had left a gap. Jake thanked them for saving it.',
        'Jake took a vote. Two abstained. It passed.',
        'They were in the middle of a story. Now Jake is.'
      ],
      tie: [
        'A man came in, saw Jake, and read the door sign again.',
        'He has welcomed nine people. One was a mop.',
        'A man looked in and said his hands were clean enough.',
        'Each new man gets a recap of the story so far.',
        '"Gray hat! Right on time." Gray hat had no appointment.',
        'Every time the door opens, his hair moves. He knows.'
      ],
      leave: [
        'He told the dryer a story. It shut off halfway.',
        '"Is there a busier one?" he asks at the counter.',
        'He said hello. It echoed. They talked for a while.',
        '"Two stars. Nobody to talk to." And he left.',
        'A man came in a minute later. Best break of his life.',
        'He never had to go. He had a story about a bridge.',
        'He walked out. For once we agree, and I hate it.'
      ],
      big: [
        'Nobody had ever used that one. It still had the sticker on.',
        'The Big Guy asked me for help. I am a calculator.',
        '"You play anything?" "Flute." Jake has follow-up questions.',
        '"Guess my name." The Big Guy said no. "Close!"',
        'The Big Guy checked his watch. "Nice! Where did you get it?"',
        'The Big Guy stared at the wall. The wall moved.',
        'The Big Guy sighed. The tiles shook. "Rough week?"',
        '"Hey, chief." Three stall doors locked.',
        'The Big Guy misses his truck. It has one seat.',
        'The Big Guy asked if there was a smaller room.'
      ],
      talker: [
        'Two talkers cancel out. I checked the math.',
        'The Talker wanted to swap stories. Jake only exports.',
        'The Talker had saved him a spot. Jake likes a challenge.',
        'The Talker waved. Jake wants people who do not wave.',
        'The Talker said hi first. That is Jake\'s line.',
        'The Talker is a fan. Jake does not perform for fans.'
      ]
    },

    // By what was wrong with it (see judge() there).
    wrong: {
      timeout: [
        'He asked who was next. He was.',
        'He was still choosing his opening line.',
        '"Long story short." It was not short.',
        'A dozen hellos, and then it was too late.',
        'Now they all give him plenty of room.'
      ],
      taken: [
        'Jake got in line. The line is one man.',
        'One urinal, two men. That does not divide.',
        'Next to him, Jake. Next to.',
        '"After you." The man was already there.',
        '"Scoot over." Urinals do not scoot.'
      ],
      broken: [
        'He read the sign out loud. To the sign.',
        'Even the plumbing gave up on him.',
        '"Out of order? Me too!" Nobody laughed.',
        'Nobody has stood there in weeks. Think, Jake.'
      ],
      left: [
        'That was tact. I had to look it up.',
        '"Good talk!" It had not started yet.',
        'A man had his excuse ready for nothing.',
        '"I will give them space." Since when?',
        'Behind him, a man hugged the hand dryer.'
      ],
      empty: [
        'He just used it. Like a normal person.',
        'Great acoustics. No audience.',
        'He introduced himself to the soap.',
        'Nobody to bother, and he stayed. Why?',
        'He has no reason to be in here.'
      ],
      alone: [
        'Perfect manners. I had to mark it wrong.',
        '"Can you hear me over there?" They said no.',
        'Shoulders went down all over the room.',
        'Ten quiet seconds. Jake counted them.',
        'A man in there got to finish a thought.'
      ],
      talker: [
        '"Finally," said The Talker.',
        'Jake got in two words. They were "oh wow."',
        'They are having lunch on Thursday.',
        '"No, you go first." Both went first.',
        'Somebody asked Jake a question back.'
      ],
      big: [
        'The Big Guy thinks Jake is very polite.',
        'Nobody asked The Big Guy about his day.',
        'The Big Guy missed the one about the goose.',
        '"He looks busy." He was looking at a wall.',
        'Jake left him room. So does everybody.'
      ],
      half: [
        'One man got Jake. One man got away.',
        'The man he skipped owes him a coffee.',
        'Fifty percent. That is a failing grade.',
        '"As I told the other guy." What other guy?',
        'Two men saw that gap. They kept quiet.'
      ],
      tie: [
        'Good company, bad foot traffic.',
        'Three men walked in and never met him.',
        'From back there he has to wave.',
        'Everybody who came in stayed.'
      ]
    },

    // One remark per scene while the clock runs.
    mutter: [
      'Everybody went quiet. Jake thinks it is his turn.',
      'He is looking for a neighbor. Not a urinal.',
      'They all face the wall. Jake thinks they are shy.',
      'I was built for fractions.',
      'He wants everybody to share one fun fact.',
      'He is practicing "fancy meeting you here."',
      'He thinks the exit sign is for other people.',
      'Somebody cleared his throat. Jake said "good point."',
      'Somebody whispered oh no. Jake looked around for the problem.',
      'Somebody is flushing early.',
      'The man at the sink has been washing since Jake came in.',
      'Jake has something new about the weather.',
      'A man is holding up a paper towel. Like a wall.',
      'A man zipped his coat up to his eyebrows.',
      '"Who here likes maps?"',
      '"Pick a number." He did not say what for.',
      'A stall just pulled its feet up.',
      'Jake has a question. It is about your weekend.',
      'Jake checks his grin in the mirror. Still on.',
      '"Stop me if you know this one." They tried.',
      'Jake said hi. A tap dripped. He counts it.'
    ],

    // The same, in a room without people.
    nobody: [
      'Hello? Hello.',
      'It is quiet in here. Jake does not do quiet.',
      'No shoes under any of the stalls. He checked.',
      'He is saving a spot for somebody. Anybody.'
    ],

    // On the card before each venue. Their names are in js/lines.js.
    venues: {
      diner: 'Stand right next to a man, or between two. Faster pays more.',
      office: 'Stand right next to him. That beats everything.',
      bar: 'Check which end it is on. On a tie, Jake wants that end.',
      gas: 'Cannot be used. Nobody stands there, so no neighbor.',
      airport: 'He likes company, so he does not count. Find somebody else.',
      stadium: 'Seven urinals. They came in here for some quiet.',
      overtime: 'Same rules, less time every scene. Word is getting around.'
    },

    // Next to his portrait.
    quips: [
      'Great hair. No brakes.',
      'Rides the elevator facing you.',
      'Reads the room. Out loud.',
      'Thinks his name is "Excuse me."',
      'Says bye five times. Stays.',
      '"I parked next to you!" In an empty lot.',
      'Asked a wet floor sign for its name.',
      'Claps when the hand dryer stops.',
      'Thinks personal space has rockets.',
      '"You look like a Dan." All men are Dan.',
      'Has never met a stranger. They have.',
      'Men have left good umbrellas behind.',
      'The beard has heard every story twice.',
      'The zip stops at a quarter. Jake does not.',
      'His manners are a negative number.',
      'Men hold the door for him. From outside.',
      'Waves back. It was not for him.'
    ],

    // Out loud, in a speech bubble: 11 capitals at most, and no commas. `talker`
    // is for getting past him, `pal` for having picked him.
    says: {
      any: [
        'HI NEIGHBOR', 'KNOCK KNOCK', 'SMALL WORLD', 'GUESS WHAT!', 'ME AGAIN!', 'NO RUSH!', 'BUSY DAY?',
        'GOOD CROWD!', 'NICE TILES!', 'I\'M JAKE!', 'GOT A SEC?', 'MISS ME?', 'TRUE STORY!', 'SO GET THIS',
        'PARTY OF 2?', 'WHAT A DAY!', 'GROUP CHAT!', 'ROLL CALL!'
      ],
      big: [
        'HI UP THERE', 'HEY CHAMP!', 'NEW FRIEND!', 'ROOMMATE!', 'BIG FAN!'
      ],
      talker: [
        'LATER PAL!', 'TELL HIM!', 'HEARD IT!', 'MY TURN!', 'GREAT! BYE!'
      ],
      pal: [
        'SAME HERE!', 'NO WAY!', 'ME TOO!', 'GO ON!', 'YOU TOO?'
      ]
    },

    // Best first.
    titles: [
      'THE END OF ELBOW ROOM',
      'MAYOR OF THE MIDDLE',
      'UNINVITED GUEST SPEAKER',
      'EVERYBODY\'S NEW FRIEND',
      'STORY WITHOUT END',
      'SMALL TALK INTERN',
      'NODS FROM A DISTANCE',
      'A PERFECT GENTLEMAN'
    ],
    over: 'JAKE LEARNED MANNERS',
    won: 'EVERYONE HAS MET JAKE',
    healed: 'Ten in a row. A man said hi back. One nerve restored.'
  };
})(window.UG = window.UG || {});
