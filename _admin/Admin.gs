/**
 * Private admin page for themn.github.io, runs on Google Apps Script.
 * Jekyll skips folders starting with "_", so this is never part of the website.
 *
 * It lives in the same Apps Script project as the contact form, as extra files.
 *
 * Setup:
 *   1. On GitHub, create a fine-grained token with access to this repository only
 *      and the "Contents: Read and write" permission.
 *   2. In the contact form project, add a script file named "Admin" with this code
 *      and an HTML file named "Index" with the content of Index.html.
 *   3. Project Settings > Script Properties: add GITHUB_TOKEN with the token.
 *   4. Deploy > New deployment > Web app, with
 *      "Execute as: Me" and "Who has access: Only myself".
 *      Leave the existing contact form deployment as it is.
 *   5. Bookmark the new web app URL.
 */
var REPO   = 'TheMn/themn.github.io';
var BRANCH = 'master';

function doGet() {
  checkOwner_();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Website admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function addPost(form) {
  checkOwner_();
  var text = '---\nlayout: post\ntitle: ' + JSON.stringify(form.title) + '\ndate: ' + form.date + '\n---\n\n' + form.content + '\n';
  createFile_('_posts/' + slug_(form) + '.md', Utilities.base64Encode(text, Utilities.Charset.UTF_8), 'Add post: ' + form.title);
  return 'Post published. The website updates in about a minute.';
}

function addPhoto(form) {
  checkOwner_();
  var ext = form.image.getName().split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].indexOf(ext) === -1) throw new Error('Use a JPG, PNG, WebP or GIF image.');

  var path = 'assets/images/gallery/' + slug_(form) + '.' + ext;
  createFile_(path, Utilities.base64Encode(form.image.getBytes()), 'Add gallery photo: ' + form.title);

  var tags = form.tags.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
  // JSON strings and lists are valid YAML, so quotes in the text are safe.
  var entry = '- title: ' + JSON.stringify(form.title) + '\n'
            + '  date: ' + JSON.stringify(form.date) + '\n'
            + '  image: /' + path + '\n'
            + (form.caption ? '  caption: ' + JSON.stringify(form.caption) + '\n' : '')
            + (tags.length ? '  tags: ' + JSON.stringify(tags) + '\n' : '');

  var data    = github_('get', '_data/gallery.yml');
  var current = Utilities.newBlob(Utilities.base64Decode(data.content.replace(/\n/g, ''))).getDataAsString();
  github_('put', '_data/gallery.yml', {
    message: 'Add gallery entry: ' + form.title,
    content: Utilities.base64Encode(entry + '\n' + current, Utilities.Charset.UTF_8),
    sha: data.sha,
    branch: BRANCH
  });
  return 'Photo published. The website updates in about a minute.';
}

/* Functions ending with "_" cannot be called from the page. */

// The contact form deployment is open to anyone and shares this code, so every
// admin function checks that the visitor is the owner.
function checkOwner_() {
  var user = Session.getActiveUser().getEmail();
  if (!user || user !== Session.getEffectiveUser().getEmail()) throw new Error('Not allowed.');
}

function slug_(form) {
  if (!form.title || !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) throw new Error('Title and date are required.');
  var name = form.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return form.date + '-' + (name || Date.now());
}

// GitHub refuses this when the file already exists, so nothing gets overwritten.
function createFile_(path, content, message) {
  github_('put', path, { message: message, content: content, branch: BRANCH });
}

function github_(method, path, body) {
  var url = 'https://api.github.com/repos/' + REPO + '/contents/' + path;
  var options = {
    method: method,
    headers: {
      Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN'),
      Accept: 'application/vnd.github+json'
    },
    muteHttpExceptions: true
  };
  if (body) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
  } else {
    url += '?ref=' + BRANCH;
  }
  var response = UrlFetchApp.fetch(url, options);
  var result   = JSON.parse(response.getContentText());
  if (response.getResponseCode() >= 300) throw new Error('GitHub: ' + result.message);
  return result;
}
