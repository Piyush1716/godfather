// Google Apps Script that receives the bot's log rows. Setup steps: README, "Log sheet".
const KEY = 'CHANGE-ME'; // any long random text; the same text goes at the end of the link: ...exec?key=THAT-TEXT
const HEAD = ['Time', 'Laptop', 'Profile', 'Version', 'Level', 'Event', 'Lead ID', 'Message', 'Details'];
const FULL = 500000; // rows. A spreadsheet holds 10 million cells, so a new file is started well before that.

function doPost(e) {
  const reply = text => ContentService.createTextOutput(text);
  if (KEY === 'CHANGE-ME' || e.parameter.key !== KEY) return reply('wrong key');
  const rows = JSON.parse(e.postData.contents).rows.map(r => HEAD.map((_, i) => (i === 0 ? new Date(r[0]) : safe(r[i]))));
  const lock = LockService.getScriptLock(); // several laptops write at once
  lock.waitLock(25000);
  try {
    const sheet = logSheet();
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, HEAD.length).setValues(rows);
  } finally {
    lock.releaseLock();
  }
  return reply('ok');
}

// Lead titles are typed by strangers: a leading = + - @ must stay text, never run as a formula.
function safe(v) {
  const s = String(v == null ? '' : v).slice(0, 49000);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// Nothing is ever deleted: a full file is kept, and logging continues in a new one in the same Drive.
function logSheet() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('file');
  let file = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  let sheet = file.getSheetByName('log');
  if (sheet && sheet.getLastRow() >= FULL) {
    file = SpreadsheetApp.create('BuyLead log from ' + new Date().toISOString().slice(0, 10));
    props.setProperty('file', file.getId());
    sheet = null;
  }
  if (!sheet) {
    sheet = file.insertSheet('log');
    sheet.deleteColumns(HEAD.length + 1, sheet.getMaxColumns() - HEAD.length); // empty columns count as cells too
    sheet.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss.000');
  }
  return sheet;
}
