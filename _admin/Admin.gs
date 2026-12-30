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
 *      The contact form keeps its own deployment.
 *   5. Bookmark the new web app URL.
 */
var OWNER  = 'TheMn';
var REPO   = 'themn.github.io';
var BRANCH = 'master';

var POSTS   = '_posts';
var GALLERY = '_data/gallery.json';
var IMAGES  = 'assets/images/gallery';

function doGet() {
  checkOwner_();
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Website admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* Called from the page */

function load() {
  checkOwner_();
  var site = read_();
  return {
    posts: site.posts.map(function (post) {
      return { path: post.path, sha: post.sha, title: post.title, date: post.date, content: post.content };
    }),
    photos: site.photos,
    gallerySha: site.gallerySha,
    imageBase: 'https://raw.githubusercontent.com/' + OWNER + '/' + REPO + '/' + BRANCH
  };
}

function preview(text) {
  checkOwner_();
  return github_('markdown', { text: text, mode: 'markdown' });
}

// Adds a post, or changes the one in form.path.
function savePost(form) {
  checkOwner_();
  checkTitleAndDate_(form);
  var site = read_();
  var path = form.path;
  var head = 'layout: post';

  if (path) {
    var old = find_(site.posts, 'path', path);
    if (!old || old.sha !== form.sha) throw new Error(CHANGED);
    head = old.head;
  } else {
    path = POSTS + '/' + slug_(form) + '.md';
    if (find_(site.posts, 'path', path)) throw new Error('There is already a post with this title and date.');
  }

  head = setField_(head, 'title', JSON.stringify(form.title));
  head = setField_(head, 'date', form.date);
  var text = '---\n' + head + '\n---\n\n' + form.content.replace(/\r\n/g, '\n').trim() + '\n';

  commit_(site, (form.path ? 'Edit post: ' : 'Add post: ') + form.title, [textFile_(path, text)]);
  return 'Post saved. The website updates in about a minute.';
}

// Adds a photo, or changes the one that uses form.path as its image.
function savePhoto(form) {
  checkOwner_();
  checkTitleAndDate_(form);
  var site    = read_();
  var file    = form.image && form.image.getBytes && form.image.getBytes().length ? form.image : null;
  var added   = [];
  var deleted = [];
  var photo   = {};

  if (form.path) {
    photo = find_(site.photos, 'image', form.path);
    if (!photo || site.gallerySha !== form.sha) throw new Error(CHANGED);
  } else {
    if (!file) throw new Error('Choose an image.');
    site.photos.unshift(photo);
  }

  if (file) {
    var ext = file.getName().split('.').pop().toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp', 'gif'].indexOf(ext) === -1) throw new Error('Use a JPG, PNG, WebP or GIF image.');
    // The time keeps the name unique, so browsers never show an old copy after a replacement.
    var path = IMAGES + '/' + slug_(form) + '-' + Date.now().toString(36) + '.' + ext;
    added.push({ path: path, contents: Utilities.base64Encode(file.getBytes()) });
    if (photo.image && photo.image.indexOf('/' + IMAGES + '/') === 0) deleted.push({ path: photo.image.slice(1) });
    photo.image = '/' + path;
  }

  photo.title   = form.title;
  photo.date    = form.date;
  photo.caption = form.caption.replace(/\r\n/g, '\n').trim();
  photo.tags    = form.tags.split(',').map(function (tag) { return tag.trim(); }).filter(Boolean);
  added.push(textFile_(GALLERY, JSON.stringify(site.photos, null, 2) + '\n'));

  commit_(site, (form.path ? 'Edit photo: ' : 'Add photo: ') + form.title, added, deleted);
  return 'Photo saved. The website updates in about a minute.';
}

/* Functions ending with "_" cannot be called from the page. */

var CHANGED = 'This was changed somewhere else after you opened it. Copy your text, reload the page and try again.';

// The contact form deployment is open to anyone and shares this code, so every
// admin function checks that the visitor is the owner.
function checkOwner_() {
  var user = Session.getActiveUser().getEmail();
  if (!user || user !== Session.getEffectiveUser().getEmail()) throw new Error('Not allowed.');
}

function checkTitleAndDate_(form) {
  form.title = String(form.title || '').replace(/\s+/g, ' ').trim();
  if (!form.title || !/^\d{4}-\d{2}-\d{2}$/.test(form.date)) throw new Error('Title and date are required.');
}

function slug_(form) {
  var name = form.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return form.date + '-' + (name || Date.now());
}

function find_(list, key, value) {
  return list.filter(function (item) { return item[key] === value; })[0];
}

function textFile_(path, text) {
  return { path: path, contents: Utilities.base64Encode(text, Utilities.Charset.UTF_8) };
}

// Changes one line at the top of a post and keeps the others.
function setField_(head, key, value) {
  var line = new RegExp('^' + key + ':.*$', 'm');
  return line.test(head) ? head.replace(line, function () { return key + ': ' + value; }) : head + '\n' + key + ': ' + value;
}

function getField_(head, key) {
  var match = head.match(new RegExp('^' + key + ':[ \\t]*(.*?)[ \\t]*$', 'm'));
  var value = match ? match[1] : '';
  if (/^".*"$/.test(value)) return JSON.parse(value);
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

function parsePost_(entry) {
  var text  = entry.object.text.replace(/\r\n/g, '\n');
  var parts = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/) || [text, 'layout: post', text];
  return {
    path: POSTS + '/' + entry.name,
    sha: entry.oid,
    head: parts[1],
    title: getField_(parts[1], 'title'),
    date: getField_(parts[1], 'date').slice(0, 10) || entry.name.slice(0, 10),
    content: parts[2].trim()
  };
}

// Reads all posts and the photo list in one request.
function read_() {
  var repo = graphql_(
    'query($owner: String!, $name: String!, $branch: String!, $posts: String!, $gallery: String!) {' +
    '  repository(owner: $owner, name: $name) {' +
    '    ref(qualifiedName: $branch) { target { oid } }' +
    '    posts: object(expression: $posts) { ... on Tree { entries { name oid object { ... on Blob { text } } } } }' +
    '    gallery: object(expression: $gallery) { ... on Blob { oid text } }' +
    '  }' +
    '}',
    {
      owner: OWNER,
      name: REPO,
      branch: 'refs/heads/' + BRANCH,
      posts: BRANCH + ':' + POSTS,
      gallery: BRANCH + ':' + GALLERY
    }
  ).repository;

  return {
    head: repo.ref.target.oid,
    posts: (repo.posts ? repo.posts.entries : [])
      .filter(function (entry) { return /\.(md|markdown)$/.test(entry.name); })
      .map(parsePost_)
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; }),
    photos: repo.gallery ? JSON.parse(repo.gallery.text) : [],
    gallerySha: repo.gallery ? repo.gallery.oid : ''
  };
}

// Saves all files in a single commit, so the website never gets half of a change.
function commit_(site, message, additions, deletions) {
  graphql_(
    'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }',
    {
      input: {
        branch: { repositoryNameWithOwner: OWNER + '/' + REPO, branchName: BRANCH },
        message: { headline: message },
        fileChanges: { additions: additions, deletions: deletions || [] },
        expectedHeadOid: site.head
      }
    }
  );
}

function graphql_(query, variables) {
  var result = JSON.parse(github_('graphql', { query: query, variables: variables }));
  if (result.errors) throw new Error('GitHub: ' + result.errors[0].message);
  return result.data;
}

function github_(path, payload) {
  var response = UrlFetchApp.fetch('https://api.github.com/' + path, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN')
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var text = response.getContentText();
  if (response.getResponseCode() >= 300) throw new Error('GitHub: ' + (JSON.parse(text).message || response.getResponseCode()));
  return text;
}
