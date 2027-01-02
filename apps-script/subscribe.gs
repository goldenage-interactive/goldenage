/**
 * Golden Age News: sign-up, welcome mail and update mails (Google Apps Script).
 * 1) script.google.com > New project > paste this file
 * 2) Run "setup" once and allow the permissions
 * 3) Deploy > New deployment > Web app > Execute as: Me, Who has access: Anyone
 * 4) Put the /exec URL into NEWS_ENDPOINT in index.html
 */
var ORG = 'goldenage-interactive';
var SITE = 'Golden Age Interactive';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkUpdates').timeBased().everyHours(1).create();
  PropertiesService.getScriptProperties().setProperty('SEEN', JSON.stringify(readRepos()));
}

function doPost(e) {
  var email = String((e.parameter.email || '')).trim().toLowerCase();
  if (e.parameter.website || email.length > 120 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return page('Invalid request.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties();
    var url = ScriptApp.getService().getUrl();
    props.setProperty('WEB_APP_URL', url);
    var old = JSON.parse(props.getProperty('sub:' + email) || 'null');
    // one mail per address per day, so nobody can flood someone else's inbox
    if (old && (old.ok || Date.now() - old.at < 86400000)) return page('Please check your inbox.');
    if (MailApp.getRemainingDailyQuota() < 1) return page('Please try again tomorrow.');
    var token = Utilities.getUuid();
    MailApp.sendEmail(email, 'Welcome to Golden Age News',
      'Welcome to Golden Age News!\n\nConfirm your subscription to get our updates:\n' +
      url + '?a=confirm&t=' + token + '\n\nIf you did not sign up, just ignore this mail.', { name: SITE });
    props.setProperty('sub:' + email, JSON.stringify({ t: token, ok: false, at: Date.now() }));
  } finally {
    lock.releaseLock();
  }
  return page('Please check your inbox.');
}

function doGet(e) {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  for (var key in all) {
    if (key.indexOf('sub:') !== 0) continue;
    var sub = JSON.parse(all[key]);
    if (sub.t !== e.parameter.t) continue;
    if (e.parameter.a === 'confirm') {
      sub.ok = true;
      props.setProperty(key, JSON.stringify(sub));
      return page('Your subscription is confirmed.');
    }
    if (e.parameter.a === 'stop') {
      props.deleteProperty(key);
      return page('You have been unsubscribed.');
    }
  }
  return page('This link is not valid.');
}

function page(text) {
  return HtmlService.createHtmlOutput('<p style="font-family:sans-serif;font-size:18px">' + text + '</p>');
}

// Public repositories only, with the time of their last push
function readRepos() {
  var token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN'); // optional
  var res = UrlFetchApp.fetch('https://api.github.com/orgs/' + ORG + '/repos?type=public&per_page=100',
    token ? { headers: { Authorization: 'Bearer ' + token } } : {});
  var out = {};
  JSON.parse(res.getContentText()).forEach(function (r) {
    if (!r.private) out[r.name] = r.pushed_at;
  });
  return out;
}

function checkUpdates() {
  var props = PropertiesService.getScriptProperties();
  var now = readRepos();
  var seen = JSON.parse(props.getProperty('SEEN') || '{}');
  var changed = Object.keys(now).filter(function (n) { return seen[n] !== now[n]; });
  if (!changed.length) return;

  var all = props.getProperties();
  var subs = Object.keys(all).filter(function (k) { return k.indexOf('sub:') === 0 && JSON.parse(all[k]).ok; });
  // not enough daily quota: keep SEEN as it is and try again next hour
  if (subs.length > MailApp.getRemainingDailyQuota()) return;

  props.setProperty('SEEN', JSON.stringify(now));
  var list = changed.map(function (n) { return '- ' + n + ': https://github.com/' + ORG + '/' + n; }).join('\n');
  subs.forEach(function (key) {
    MailApp.sendEmail(key.slice(4), 'Golden Age News: new update',
      'There is a new update:\n\n' + list + '\n\nUnsubscribe: ' +
      props.getProperty('WEB_APP_URL') + '?a=stop&t=' + JSON.parse(all[key]).t, { name: SITE });
  });
}
