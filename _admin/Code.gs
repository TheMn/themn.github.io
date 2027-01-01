/**
 * Contact form of themn.github.io, runs on Google Apps Script.
 * The admin page (Admin.gs and Index.html) lives in the same project.
 *
 * Setup:
 *   1. Project Settings > Script Properties: add CONTACT_EMAIL with the address
 *      that receives the messages.
 *   2. Deploy > New deployment > Web app, with
 *      "Execute as: Me" and "Who has access: Anyone".
 *   3. Save the web app URL as the CONTACT_SCRIPT_URL secret on GitHub.
 *
 * To update it later, use Deploy > Manage deployments and give the same
 * deployment a new version. A new deployment would change the URL.
 */
var MAX_LENGTH = { name: 100, email: 200, subject: 200, message: 5000 };
var MAX_PER_HOUR = 20;

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var form = {};
    for (var field in MAX_LENGTH) {
      form[field] = String(data[field] || '').trim();
      if (!form[field] || form[field].length > MAX_LENGTH[field]) return jsonResponse_({ status: 'error' });
    }
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(form.email)) return jsonResponse_({ status: 'error' });

    // Keeps a spammer from flooding the inbox or using up the daily email quota.
    var cache = CacheService.getScriptCache();
    var hour  = 'sent-' + Math.floor(Date.now() / 3600000);
    var sent  = Number(cache.get(hour) || 0);
    if (sent >= MAX_PER_HOUR) return jsonResponse_({ status: 'error' });
    cache.put(hour, String(sent + 1), 3600);

    MailApp.sendEmail({
      to: PropertiesService.getScriptProperties().getProperty('CONTACT_EMAIL'),
      subject: 'Contact from site: ' + form.subject.replace(/\s+/g, ' '),
      body: 'From: ' + form.name + ' <' + form.email + '>\n\n' + form.message,
      replyTo: form.email
    });
    return jsonResponse_({ status: 'ok' });
  } catch (err) {
    // The details stay in the execution log, visitors only see that it failed.
    console.error(err);
    return jsonResponse_({ status: 'error' });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// Run this one in the editor to check that the email arrives.
function testDoPost() {
  var response = doPost({
    postData: {
      contents: JSON.stringify({
        name: 'Test User',
        email: 'test@example.com',
        subject: 'Test message',
        message: 'This is a test from the script editor.'
      })
    }
  });
  console.log(response.getContent());
}
