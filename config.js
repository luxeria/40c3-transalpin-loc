// Settings for the Transalpin VAN-Transport-Protocol page.
// Edit this file to adapt the tool - no build step needed.

const CONFIG = {
  // Shown in the label header.
  event: '40C3',

  // Submission deadline: sheets, changes and withdrawals mailed after this
  // moment are no longer taken into account. ISO 8601 with UTC offset
  // (+01:00 = Swiss winter time).
  deadline: '2026-12-07T18:00:00+01:00',

  // Where the transport sheets are collected (recipient of the mails, the member is in CC).
  collectorMail: 'transalpin@hatinter.net',

  // Suggestions for the "Club" field: who owns and submits a container.
  // Free text is always allowed.
  clubs: [
    'Basel CCC',
    'CCC-CH',
    'CCCZH',
    'Chaos Computer Club Bern',
    'Luxeria',
    'Odenwilusenz',
    'SGMK',
    'Uwu-Space',
  ],

  // Suggestions for the "Assembly" field: where a container goes at the event.
  // Usually the club itself, but not every assembly is a club (and a club can
  // have several assemblies). Free text is always allowed.
  assemblies: [
    'Basel CCC',
    'CCC-CH',
    'CCCZH',
    'Chaos Computer Club Bern',
    'Lego-Abteil',
    'Luxeria',
    'Odenwilusenz',
    'SGMK',
    'Uwu-Space',
  ],

  // Where the van picks containers up. Only these can be chosen in the form.
  aggregationPoints: [
    'Bitwäscherei, Zürich',
    'Chaostreff Bern',
    'CCC Basel, Muttenz',
  ],

  // Handling flags offered as checkboxes in the "Options" section.
  flags: [
    'FRAGILE',
    'THIS SIDE UP',
    'DO NOT STACK',
    'KEEP DRY',
    'HEAVY - 2 PERSONS',
  ],
};
